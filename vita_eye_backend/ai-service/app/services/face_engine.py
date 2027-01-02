"""OpenCV YuNet face detector + SFace recogniser.

OpenCV DNN network objects are not thread-safe, so a caller borrows a whole set of models for as
long as it holds a slot. Sets are loaded once and reused: network cameras run every frame on a new
thread, which used to load the models again each time. The number of slots caps CPU inference.
"""
from __future__ import annotations

import logging
import math
import threading
from collections import deque
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np

from app.services.quality import QualityReport, assess

log = logging.getLogger("vita.engine")

DETECTOR_FILE = "face_detection_yunet_2023mar.onnx"
RECOGNIZER_FILE = "face_recognition_sface_2021dec.onnx"
MODEL_NAME = "opencv-yunet-sface"
MODEL_VERSION = "yunet-2023mar+sface-2021dec"
MAX_DETECT_SIDE = 1280
# A second pass upscales toward this so a face across the room still crosses YuNet's stride.
DISTANCE_DETECT_SIDE = 1920
DISTANCE_FACE_PX = 96
DETECTOR_SCORE_FLOOR = 0.45
# A pot or a plant can look like a face at one image size only. Each box is scored again with its short
# side at these sizes. For boxes strong enough to match, a real potted plant never passed a mean of 0.25;
# 601 of 604 test faces made dark, blurred, turned or as small as 24 px wide stayed above the limit.
CONFIRM_FACE_SIDES = (40, 56, 80)
CONFIRM_MIN_SCORE = 0.35
CONFIRM_SCORE_FLOOR = 0.05
# A box the detector was unsure about the first time (too weak for live matching) needs a clearer second look.
CONFIRM_WEAK_BELOW = 0.62
CONFIRM_WEAK_MIN_SCORE = 0.50
# An enrollment face fills the guide. YuNet scores such a large face low and places its landmarks loosely:
# the same clear photo scored 0.62-0.74 at full size and 0.91+ at these sizes. The landmarks are the median of the views.
ENROLL_VIEW_SIDES = (640, 960, 480)
# Border added around the photo so a face touching the edge is still seen whole.
ENROLL_VIEW_PAD = 0.25
# Below this share of the photo's long side the face is not a close-up, and the normal detector handles it better.
ENROLL_CLOSE_SHARE = 0.2
# Aligned faces brighter than this are embedded unchanged, so well-lit enrollments stay valid.
LIGHT_LIFT_BELOW = 78.0


@dataclass
class DetectedFace:
    row: np.ndarray  # YuNet row in original-image coordinates (15 floats)

    @property
    def bbox(self) -> tuple[int, int, int, int]:
        x, y, w, h = self.row[:4]
        return int(round(x)), int(round(y)), int(round(w)), int(round(h))

    @property
    def score(self) -> float:
        return float(self.row[14])


class ModelsMissingError(RuntimeError):
    pass


class _Models:
    def __init__(self, detector: Path, recognizer: Path):
        self.detector = cv2.FaceDetectorYN.create(str(detector), "", (320, 320), DETECTOR_SCORE_FLOOR, 0.3, 50)
        self.checker = cv2.FaceDetectorYN.create(str(detector), "", (320, 320), CONFIRM_SCORE_FLOOR, 0.3, 50)
        self.recognizer = cv2.FaceRecognizerSF.create(str(recognizer), "")


class FaceEngine:
    def __init__(self, models_dir: Path, workers: int = 2):
        self.detector_path = models_dir / DETECTOR_FILE
        self.recognizer_path = models_dir / RECOGNIZER_FILE
        missing = [p.name for p in (self.detector_path, self.recognizer_path) if not p.exists()]
        if missing:
            raise ModelsMissingError(
                f"Model files missing in {models_dir}: {', '.join(missing)}. Run: python scripts/download_models.py"
            )
        self._local = threading.local()
        self._slots = threading.BoundedSemaphore(max(1, workers))
        # Most recently used last, so a quiet server keeps using one warm set.
        self._idle: deque[_Models] = deque()
        self.model_name = MODEL_NAME
        self.model_version = MODEL_VERSION
        # Fail fast if the ONNX files are corrupt.
        with self.slot():
            pass
        log.info("Face models loaded (%s)", MODEL_VERSION)

    def _models(self) -> _Models:
        """The set borrowed by this thread's slot. Scripts that hold no slot get a set of their own."""
        borrowed = getattr(self._local, "models", None)
        if borrowed is None:
            borrowed = self._local.models = _Models(self.detector_path, self.recognizer_path)
        return borrowed

    @contextmanager
    def slot(self):
        """Borrow a set of models. A thread that already holds one keeps using it."""
        if getattr(self._local, "held", False):
            yield
            return
        with self._slots:
            try:
                models = self._idle.pop()
            except IndexError:
                models = _Models(self.detector_path, self.recognizer_path)
            previous = getattr(self._local, "models", None)
            self._local.models = models
            self._local.held = True
            try:
                yield
            finally:
                self._local.held = False
                self._local.models = previous
                self._idle.append(models)

    def detect(self, img: np.ndarray) -> list[DetectedFace]:
        prepared = _detection_view(img)
        found = self._detect_scaled(prepared, 1.0, MAX_DETECT_SIDE)
        largest = max((min(face.bbox[2], face.bbox[3]) for face in found), default=0)
        long_side = max(img.shape[:2])
        if largest < DISTANCE_FACE_PX and long_side < DISTANCE_DETECT_SIDE:
            scale = min(1.6, DISTANCE_DETECT_SIDE / float(long_side))
            if scale > 1.08:
                found = _merge_faces(found, self._detect_scaled(prepared, scale, DISTANCE_DETECT_SIDE))
        # Drop nested/ear-sized duplicates so one person does not get two live tracks.
        # Geometry rejects scrambled landmarks; appearance rejects pots, phones and hands
        # that still happen to carry five points in a face-like order.
        human = [
            face
            for face in found
            if _looks_like_face(face.row) and _has_human_appearance(prepared, face.row)
        ]
        return [face for face in _prune_faces(human) if self._holds_at_other_sizes(prepared, face)]

    def detect_enroll(self, img: np.ndarray) -> list[DetectedFace]:
        """Faces in an enrollment photo or guide frame, where one face is close to the camera.

        Both are looked at in the same view sizes, so the guide and the saved photo agree.
        """
        prepared = _detection_view(img)
        pad = int(ENROLL_VIEW_PAD * max(img.shape[:2]))
        padded = cv2.copyMakeBorder(prepared, pad, pad, pad, pad, cv2.BORDER_CONSTANT, value=(114, 114, 114))
        views = [self._detect_scaled(padded, 1.0, side) for side in ENROLL_VIEW_SIDES]
        faces = []
        for first in views[0]:
            rows = [first.row]
            for view in views[1:]:
                same = max(view, key=lambda face: _iou(face, first), default=None)
                if same is not None and _iou(same, first) >= 0.4:
                    rows.append(same.row)
            row = np.median(np.stack(rows), axis=0).astype(np.float32)
            row[[0, 1, *range(4, 14)]] -= pad
            faces.append(DetectedFace(row))
        faces = [
            face
            for face in _prune_faces([f for f in faces if _looks_like_face(f.row) and _has_human_appearance(prepared, f.row)])
            if self._holds_at_other_sizes(prepared, face)
        ]
        largest = max((min(face.bbox[2], face.bbox[3]) for face in faces), default=0)
        if largest < ENROLL_CLOSE_SHARE * max(img.shape[:2]):
            return self.detect(img)
        return faces

    def _holds_at_other_sizes(self, img: np.ndarray, face: DetectedFace) -> bool:
        """True when the detector still sees this face after the box is resized."""
        checker = self._models().checker
        x, y, width, height = (float(value) for value in face.row[:4])
        image_h, image_w = img.shape[:2]
        pad = max(width, height)
        x0, y0 = int(max(0, x - pad)), int(max(0, y - pad))
        x1, y1 = int(min(image_w, x + width + pad)), int(min(image_h, y + height + pad))
        crop = img[y0:y1, x0:x1]
        if crop.size == 0:
            return False
        total = 0.0
        for side in CONFIRM_FACE_SIDES:
            scale = side / min(width, height)
            interpolation = cv2.INTER_AREA if scale < 1 else cv2.INTER_LINEAR
            view = cv2.resize(crop, None, fx=scale, fy=scale, interpolation=interpolation)
            checker.setInputSize((view.shape[1], view.shape[0]))
            _, found = checker.detect(view)
            expected = DetectedFace(np.array([(x - x0) * scale, (y - y0) * scale, width * scale, height * scale], np.float32))
            total += max(
                (hit.score for hit in map(DetectedFace, found if found is not None else ()) if _iou(hit, expected) >= 0.3),
                default=0.0,
            )
        needed = CONFIRM_MIN_SCORE if face.score >= CONFIRM_WEAK_BELOW else CONFIRM_WEAK_MIN_SCORE
        return total / len(CONFIRM_FACE_SIDES) >= needed

    def _detect_scaled(self, img: np.ndarray, scale: float, max_side: int) -> list[DetectedFace]:
        detector = self._models().detector
        height, width = img.shape[:2]
        applied = scale
        if max(height, width) * applied > max_side:
            applied = max_side / float(max(height, width))
        work = img
        if abs(applied - 1.0) > 0.01:
            interpolation = cv2.INTER_AREA if applied < 1 else cv2.INTER_LINEAR
            work = cv2.resize(img, (max(1, int(width * applied)), max(1, int(height * applied))), interpolation=interpolation)
        detector.setInputSize((work.shape[1], work.shape[0]))
        _, faces = detector.detect(work)
        if faces is None:
            return []
        out = []
        for row in faces:
            recovered = row.astype(np.float32).copy()
            if abs(applied - 1.0) > 0.01:
                recovered[:14] /= applied
            out.append(DetectedFace(recovered))
        return out

    def align(self, img: np.ndarray, face: DetectedFace) -> np.ndarray:
        """Upscale only a small face so SFace interpolates from more than a handful of pixels."""
        recognizer = self._models().recognizer
        _x, _y, width, height = face.bbox
        short = min(width, height)
        if short >= DISTANCE_FACE_PX or short < 8:
            return recognizer.alignCrop(img, face.row)
        factor = min(3.0, 140.0 / float(short))
        pad = int(max(width, height) * 0.75)
        image_h, image_w = img.shape[:2]
        x0 = max(0, int(face.row[0]) - pad)
        y0 = max(0, int(face.row[1]) - pad)
        x1 = min(image_w, int(face.row[0] + face.row[2]) + pad)
        y1 = min(image_h, int(face.row[1] + face.row[3]) + pad)
        crop = img[y0:y1, x0:x1]
        if crop.size == 0:
            return recognizer.alignCrop(img, face.row)
        big = cv2.resize(crop, None, fx=factor, fy=factor, interpolation=cv2.INTER_CUBIC)
        row = face.row.astype(np.float32).copy()
        row[0] = (face.row[0] - x0) * factor
        row[1] = (face.row[1] - y0) * factor
        row[2] = face.row[2] * factor
        row[3] = face.row[3] * factor
        for index in range(4, 14, 2):
            row[index] = (face.row[index] - x0) * factor
            row[index + 1] = (face.row[index + 1] - y0) * factor
        return recognizer.alignCrop(big, row)

    def embed_aligned(self, aligned: np.ndarray) -> np.ndarray:
        return self.embed_scored(aligned)[0]

    def embed_scored(self, aligned: np.ndarray) -> tuple[np.ndarray, float]:
        """Unit embedding and its length before scaling. SFace gives a clear face a long vector and an object a short one."""
        recognizer = self._models().recognizer
        feat = recognizer.feature(_compensate_light(aligned)).astype(np.float32).reshape(-1)
        norm = float(np.linalg.norm(feat))
        return (feat / norm if norm > 0 else feat), norm

    def analyse(
        self,
        img: np.ndarray,
        face: DetectedFace,
        min_face_size: int,
        min_detection_score: float,
        target: str | None = None,
    ) -> tuple[np.ndarray, QualityReport]:
        aligned = self.align(img, face)
        return aligned, assess(aligned, face.row, min_face_size, min_detection_score, target)


def _detection_view(img: np.ndarray) -> np.ndarray:
    """Lift a dark frame for the detector only. The embedding is still taken from the original."""
    if float(img.mean()) >= 90.0:
        return img
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
    lightness, green, red = cv2.split(lab)
    lightness = cv2.createCLAHE(clipLimit=2.5, tileGridSize=(8, 8)).apply(lightness)
    return cv2.cvtColor(cv2.merge((lightness, green, red)), cv2.COLOR_LAB2BGR)


def _compensate_light(aligned: np.ndarray) -> np.ndarray:
    """Bring a dark aligned face toward the brightness SFace saw at a normal enrollment.

    A well-lit crop is returned unchanged, so existing gallery templates stay comparable.
    """
    mean = float(cv2.cvtColor(aligned, cv2.COLOR_BGR2GRAY).mean())
    if mean >= LIGHT_LIFT_BELOW or mean < 8.0:
        return aligned
    gamma = min(2.4, max(1.05, math.log(mean / 255.0) / math.log(115.0 / 255.0)))
    lut = np.clip(((np.arange(256, dtype=np.float32) / 255.0) ** (1.0 / gamma)) * 255.0, 0, 255).astype(np.uint8)
    lifted = cv2.LUT(aligned, lut)
    lab = cv2.cvtColor(lifted, cv2.COLOR_BGR2LAB)
    lightness, green, red = cv2.split(lab)
    lightness = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(4, 4)).apply(lightness)
    return cv2.cvtColor(cv2.merge((lightness, green, red)), cv2.COLOR_LAB2BGR)


def _iou(a: DetectedFace, b: DetectedFace) -> float:
    ax, ay, aw, ah = a.bbox
    bx, by, bw, bh = b.bbox
    x1, y1 = max(ax, bx), max(ay, by)
    x2, y2 = min(ax + aw, bx + bw), min(ay + ah, by + bh)
    overlap = max(0, x2 - x1) * max(0, y2 - y1)
    union = aw * ah + bw * bh - overlap
    return overlap / union if union else 0.0


def _box_area(face: DetectedFace) -> float:
    _x, _y, width, height = face.bbox
    return float(max(0, width) * max(0, height))


def _containment_ratio(inner: DetectedFace, outer: DetectedFace) -> float:
    """Fraction of ``inner``'s area that lies inside ``outer``."""
    ax, ay, aw, ah = inner.bbox
    bx, by, bw, bh = outer.bbox
    x1, y1 = max(ax, bx), max(ay, by)
    x2, y2 = min(ax + aw, bx + bw), min(ay + ah, by + bh)
    overlap = max(0, x2 - x1) * max(0, y2 - y1)
    area = _box_area(inner)
    return overlap / area if area else 0.0


def _nested_in(inner: DetectedFace, outer: DetectedFace) -> bool:
    """True when ``inner`` is mostly inside a clearly larger ``outer`` face box."""
    return _box_area(inner) < 0.55 * _box_area(outer) and _containment_ratio(inner, outer) >= 0.65


def _merge_faces(primary: list[DetectedFace], extra: list[DetectedFace]) -> list[DetectedFace]:
    merged = list(primary)
    for face in extra:
        if any(_iou(face, kept) >= 0.4 or _nested_in(face, kept) for kept in merged):
            continue
        # Prefer the larger box when the existing hit is an ear/cheek crop.
        replaced = False
        for index, kept in enumerate(merged):
            if _nested_in(kept, face):
                merged[index] = face
                replaced = True
                break
        if not replaced:
            merged.append(face)
    return merged


def _looks_like_face(row: np.ndarray) -> bool:
    """YuNet also fires on pots, phones and hands. Keep a box only when the five landmarks sit like a face.

    YuNet order is the subject's right eye, left eye, nose, right mouth corner, left mouth corner.
    On a real face those points form a triangle: eyes level and ordered, nose between and below
    them, mouth below the nose and about as wide as the eyes.
    """
    x, y, width, height = (float(value) for value in row[:4])
    if width < 12 or height < 12:
        return False
    ratio = width / height
    if ratio < 0.52 or ratio > 1.55:
        return False
    right_eye, left_eye = row[4:6], row[6:8]
    nose, right_mouth, left_mouth = row[8:10], row[10:12], row[12:14]
    eye_dist = float(np.linalg.norm(left_eye - right_eye))
    if eye_dist < max(6.0, 0.18 * width) or eye_dist > 0.80 * width:
        return False
    # Subject's right eye is on the left of the image. Swapped eyes are a texture, not a face.
    if float(right_eye[0]) >= float(left_eye[0]):
        return False
    if float(right_mouth[0]) >= float(left_mouth[0]):
        return False
    if abs(float(left_eye[1] - right_eye[1])) > 0.50 * eye_dist:
        return False
    eye_y = float(right_eye[1] + left_eye[1]) / 2.0
    nose_y = float(nose[1])
    mouth_y = float(right_mouth[1] + left_mouth[1]) / 2.0
    if nose_y < eye_y + 0.08 * eye_dist:
        return False
    if mouth_y < nose_y + 0.06 * eye_dist:
        return False
    eye_to_nose = nose_y - eye_y
    nose_to_mouth = mouth_y - nose_y
    if eye_to_nose < 0.10 * height or eye_to_nose > 0.50 * height:
        return False
    if nose_to_mouth < 0.06 * height or nose_to_mouth > 0.48 * height:
        return False
    gap_ratio = eye_to_nose / nose_to_mouth
    if gap_ratio < 0.40 or gap_ratio > 2.6:
        return False
    if mouth_y - eye_y < 0.22 * height:
        return False
    # Nose sits between the eyes; mouth is a similar width to the eye line.
    slack = 0.28 * eye_dist
    if not (float(right_eye[0]) - slack <= float(nose[0]) <= float(left_eye[0]) + slack):
        return False
    mouth_width = float(left_mouth[0] - right_mouth[0])
    if mouth_width < 0.40 * eye_dist or mouth_width > 1.85 * eye_dist:
        return False
    eye_mid_x = float(right_eye[0] + left_eye[0]) / 2.0
    if abs(eye_mid_x - (x + width / 2.0)) > 0.26 * width:
        return False
    eye_rel = (eye_y - y) / height
    mouth_rel = (mouth_y - y) / height
    if not (0.12 <= eye_rel <= 0.58):
        return False
    if not (0.48 <= mouth_rel <= 1.08):
        return False
    pad_x, pad_y = 0.22 * width, 0.28 * height
    for point in (right_eye, left_eye, nose, right_mouth, left_mouth):
        px, py = float(point[0]), float(point[1])
        if not (x - pad_x <= px <= x + width + pad_x and y - pad_y <= py <= y + height + pad_y):
            return False
    return True


def _patch_mean(gray: np.ndarray, cx: int, cy: int, radius: int) -> float | None:
    y0, y1 = max(0, cy - radius), min(gray.shape[0], cy + radius + 1)
    x0, x1 = max(0, cx - radius), min(gray.shape[1], cx + radius + 1)
    patch = gray[y0:y1, x0:x1]
    if patch.size == 0:
        return None
    return float(patch.mean())


def _has_human_appearance(img: np.ndarray, row: np.ndarray) -> bool:
    """Reject boxes whose pixels are not a human face.

    A pot, a phone and a plant fail the skin-chrominance test. A hand can pass that test,
    so the eye landmarks must also sit on darker sockets than the nose bridge. A face only
    a few dozen pixels tall is left to the landmark check: the patches are too small to trust.
    """
    x, y, width, height = (int(round(float(value))) for value in row[:4])
    if min(width, height) < 36:
        return True
    image_h, image_w = img.shape[:2]
    x0, y0 = max(0, x), max(0, y)
    x1, y1 = min(image_w, x + max(width, 1)), min(image_h, y + max(height, 1))
    crop = img[y0:y1, x0:x1]
    if crop.size == 0 or crop.shape[0] < 36 or crop.shape[1] < 36:
        return False
    ycrcb = cv2.cvtColor(crop, cv2.COLOR_BGR2YCrCb)
    cr = ycrcb[:, :, 1]
    cb = ycrcb[:, :, 2]
    skin = (cr >= 133) & (cr <= 173) & (cb >= 77) & (cb <= 127)
    mask = np.zeros(skin.shape[:2], np.uint8)
    axes = (max(1, int(skin.shape[1] * 0.36)), max(1, int(skin.shape[0] * 0.42)))
    cv2.ellipse(mask, (skin.shape[1] // 2, skin.shape[0] // 2), axes, 0, 0, 360, 1, -1)
    region = mask.astype(bool)
    covered = int(region.sum())
    if covered < 16:
        return False
    skin_ratio = float(skin[region].mean())

    gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    eye_dist = float(np.linalg.norm(row[6:8] - row[4:6]))
    radius = max(2, int(round(0.11 * eye_dist)))
    right_eye, left_eye, nose = row[4:6], row[6:8], row[8:10]
    eye_left = _patch_mean(gray, int(round(float(right_eye[0]) - x0)), int(round(float(right_eye[1]) - y0)), radius)
    eye_right = _patch_mean(gray, int(round(float(left_eye[0]) - x0)), int(round(float(left_eye[1]) - y0)), radius)
    mid_x = (float(right_eye[0]) + float(left_eye[0])) / 2.0
    mid_y = (float(right_eye[1]) + float(left_eye[1])) / 2.0 * 0.40 + float(nose[1]) * 0.60
    bridge = _patch_mean(gray, int(round(mid_x - x0)), int(round(mid_y - y0)), max(2, int(round(radius * 1.25))))
    if eye_left is None or eye_right is None or bridge is None:
        return False
    eye_contrast = (bridge - eye_left) + (bridge - eye_right)
    # Clear skin and two darker eye sockets. Flat skin (a hand, a terracotta pot) has no sockets.
    if skin_ratio >= 0.32 and eye_contrast >= 6.0:
        return True
    if skin_ratio >= 0.58 and eye_contrast >= 3.0:
        return True
    # Coloured light can push chroma out of the skin band; deep eye sockets still mark a face.
    if skin_ratio >= 0.14 and eye_contrast >= 22.0:
        return True
    return False


def _prune_faces(faces: list[DetectedFace]) -> list[DetectedFace]:
    """Keep the largest/highest-scoring face when boxes overlap or nest."""
    if len(faces) < 2:
        return faces
    ordered = sorted(faces, key=lambda face: (_box_area(face), face.score), reverse=True)
    kept: list[DetectedFace] = []
    for face in ordered:
        if any(_iou(face, other) >= 0.35 or _nested_in(face, other) for other in kept):
            continue
        kept.append(face)
    return kept


def decode_image(data: bytes, max_side: int = 1920) -> np.ndarray:
    arr = np.frombuffer(data, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError("Unsupported or corrupt image")
    h, w = img.shape[:2]
    if max(h, w) > max_side:
        s = max_side / float(max(h, w))
        img = cv2.resize(img, (int(w * s), int(h * s)), interpolation=cv2.INTER_AREA)
    return img

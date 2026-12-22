"""OpenCV YuNet face detector + SFace recogniser.

OpenCV DNN network objects are not thread-safe, so each worker thread lazily creates its own
detector/recogniser pair. A bounded semaphore caps concurrent CPU inference.
"""
from __future__ import annotations

import logging
import math
import threading
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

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
# Minimum for publishing a face box; organization policy may be stricter.
DETECTOR_SCORE_FLOOR = 0.80
# Aligned faces brighter than this are embedded unchanged, so well-lit enrollments stay valid.
LIGHT_LIFT_BELOW = 78.0
# Second stage. YuNet scores hands, the back of a head, plants and phone screens up to ~0.8,
# and their landmarks often pass the geometry check. SFace answers weakly on anything that is
# not a face (raw feature norm), and a real face is found again in a re-centred, zoomed crop.
MIN_FEATURE_NORM = 5.5
VERIFY_CONTEXT = 2.0
VERIFY_FACE_PX = 64
VERIFY_REDETECT = 0.5
VERIFY_STRONG_SCORE = 0.9


@dataclass
class DetectedFace:
    row: np.ndarray  # YuNet row in original-image coordinates (15 floats)
    aligned: Optional[np.ndarray] = None
    feature: Optional[np.ndarray] = None  # raw SFace output for ``aligned``

    @property
    def bbox(self) -> tuple[int, int, int, int]:
        x, y, w, h = self.row[:4]
        return int(round(x)), int(round(y)), int(round(w)), int(round(h))

    @property
    def score(self) -> float:
        return float(self.row[14])


class ModelsMissingError(RuntimeError):
    pass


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
        self.model_name = MODEL_NAME
        self.model_version = MODEL_VERSION
        # Fail fast if the ONNX files are corrupt.
        self._models()
        log.info("Face models loaded (%s)", MODEL_VERSION)

    def _models(self):
        if not hasattr(self._local, "detector"):
            self._local.detector = cv2.FaceDetectorYN.create(
                str(self.detector_path), "", (320, 320), DETECTOR_SCORE_FLOOR, 0.3, 50
            )
            self._local.recognizer = cv2.FaceRecognizerSF.create(str(self.recognizer_path), "")
            side = int(VERIFY_FACE_PX * VERIFY_CONTEXT)
            self._local.verifier = cv2.FaceDetectorYN.create(str(self.detector_path), "", (side, side), 0.3, 0.3, 20)
        return self._local.detector, self._local.recognizer

    @contextmanager
    def slot(self):
        self._slots.acquire()
        try:
            yield
        finally:
            self._slots.release()

    def detect(self, img: np.ndarray, min_detection_score: float = DETECTOR_SCORE_FLOOR) -> list[DetectedFace]:
        prepared = _detection_view(img)
        floor = max(DETECTOR_SCORE_FLOOR, min_detection_score)

        def candidates(scale: float, side: int) -> list[DetectedFace]:
            return [f for f in self._detect_scaled(prepared, scale, side)
                    if f.score >= floor and _looks_like_face(f.row) and self._verify(img, prepared, f)]

        # Reject objects before they can suppress the distance pass or a valid overlapping face.
        found = candidates(1.0, MAX_DETECT_SIDE)
        largest = max((min(face.bbox[2], face.bbox[3]) for face in found), default=0)
        long_side = max(img.shape[:2])
        # Upscale when nobody is close, or when only one face was found so a far companion is
        # not hidden by a near person. Skip when two+ faces are already clear (keeps FPS up).
        need_distance = largest < DISTANCE_FACE_PX or len(found) < 2
        if need_distance and long_side < DISTANCE_DETECT_SIDE:
            scale = min(1.6, DISTANCE_DETECT_SIDE / float(long_side))
            if scale > 1.08:
                found = _merge_faces(found, candidates(scale, DISTANCE_DETECT_SIDE))
        # Drop nested/ear-sized duplicates so one person does not get two live tracks.
        return _prune_faces(found)

    def _detect_scaled(self, img: np.ndarray, scale: float, max_side: int) -> list[DetectedFace]:
        detector, _ = self._models()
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
        _, recognizer = self._models()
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

    def _raw_feature(self, aligned: np.ndarray) -> np.ndarray:
        _, recognizer = self._models()
        return recognizer.feature(_compensate_light(aligned)).astype(np.float32).reshape(-1)

    def embed_aligned(self, aligned: np.ndarray, face: Optional[DetectedFace] = None) -> np.ndarray:
        cached = face is not None and face.aligned is aligned and face.feature is not None
        feat = face.feature if cached else self._raw_feature(aligned)
        norm = float(np.linalg.norm(feat))
        return feat / norm if norm > 0 else feat

    def analyse(
        self, img: np.ndarray, face: DetectedFace, min_face_size: int, min_detection_score: float
    ) -> tuple[np.ndarray, QualityReport]:
        aligned = face.aligned if face.aligned is not None else self.align(img, face)
        return aligned, assess(aligned, face.row, min_face_size, min_detection_score)

    def _verify(self, img: np.ndarray, prepared: np.ndarray, face: DetectedFace) -> bool:
        """Second-stage check that a YuNet box is a human face and not an object or a hand."""
        face.aligned = self.align(img, face)
        face.feature = self._raw_feature(face.aligned)
        if float(np.linalg.norm(face.feature)) < MIN_FEATURE_NORM:
            return False
        return face.score >= VERIFY_STRONG_SCORE or self._redetect_score(prepared, face.row) >= VERIFY_REDETECT

    def _redetect_score(self, img: np.ndarray, row: np.ndarray) -> float:
        """YuNet score for the same face in a re-centred crop where it is VERIFY_FACE_PX wide."""
        self._models()
        verifier = self._local.verifier
        x, y, width, height = (float(value) for value in row[:4])
        long_edge = max(width, height, 1.0)
        span = int(round(VERIFY_CONTEXT * long_edge))
        x0 = int(round(x + width / 2 - span / 2))
        y0 = int(round(y + height / 2 - span / 2))
        padded = cv2.copyMakeBorder(img, span, span, span, span, cv2.BORDER_REPLICATE)
        crop = padded[y0 + span:y0 + 2 * span, x0 + span:x0 + 2 * span]
        if crop.size == 0:
            return 0.0
        side = int(VERIFY_FACE_PX * VERIFY_CONTEXT)
        interpolation = cv2.INTER_AREA if span > side else cv2.INTER_LINEAR
        crop = cv2.resize(crop, (side, side), interpolation=interpolation)
        verifier.setInputSize((side, side))
        _, faces = verifier.detect(crop)
        if faces is None:
            return 0.0
        scale = side / float(span)
        expected = DetectedFace(np.array([
            (x - x0) * scale, (y - y0) * scale, width * scale, height * scale, *([0.0] * 10), 1.0,
        ], dtype=np.float32))
        return max((float(r[14]) for r in faces if _iou(DetectedFace(r), expected) >= 0.3), default=0.0)


def _detection_view(img: np.ndarray) -> np.ndarray:
    """Lift dark or backlit frames for the detector only. Embeddings still use the aligned crop."""
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY) if img.ndim == 3 else img
    mean = float(gray.mean())
    contrast = float(gray.std())
    # Bright outdoor glass doors raise the frame mean while faces stay in shadow.
    if mean >= 90.0 and contrast < 48.0:
        return img
    lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
    lightness, green, red = cv2.split(lab)
    clip = 3.0 if contrast >= 48.0 else 2.5
    lightness = cv2.createCLAHE(clipLimit=clip, tileGridSize=(8, 8)).apply(lightness)
    return cv2.cvtColor(cv2.merge((lightness, green, red)), cv2.COLOR_LAB2BGR)


def _compensate_light(aligned: np.ndarray) -> np.ndarray:
    """Bring a dark or backlit aligned face toward enrollment brightness for SFace.

    A flat, well-lit crop is returned unchanged so existing gallery templates stay comparable.
    Door cameras facing glass often produce high-contrast faces that need shadow lift even when
    the mean brightness looks acceptable.
    """
    gray = cv2.cvtColor(aligned, cv2.COLOR_BGR2GRAY)
    mean = float(gray.mean())
    contrast = float(gray.std())
    if mean < 8.0:
        return aligned
    needs_lift = mean < LIGHT_LIFT_BELOW or (contrast >= 42.0 and mean < 150.0)
    if not needs_lift:
        return aligned
    work = aligned
    if mean < LIGHT_LIFT_BELOW:
        gamma = min(2.4, max(1.05, math.log(mean / 255.0) / math.log(115.0 / 255.0)))
        lut = np.clip(((np.arange(256, dtype=np.float32) / 255.0) ** (1.0 / gamma)) * 255.0, 0, 255).astype(np.uint8)
        work = cv2.LUT(aligned, lut)
    lab = cv2.cvtColor(work, cv2.COLOR_BGR2LAB)
    lightness, green, red = cv2.split(lab)
    clip = 2.5 if contrast >= 42.0 else 2.0
    lightness = cv2.createCLAHE(clipLimit=clip, tileGridSize=(4, 4)).apply(lightness)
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
    """YuNet also fires on posters and furniture. Keep a box only when the five landmarks sit like a face."""
    x, y, width, height = (float(value) for value in row[:4])
    if width < 12 or height < 12:
        return False
    ratio = width / height
    if ratio < 0.5 or ratio > 1.65:
        return False
    right_eye, left_eye = row[4:6], row[6:8]
    nose, right_mouth, left_mouth = row[8:10], row[10:12], row[12:14]
    eye_dist = float(np.linalg.norm(left_eye - right_eye))
    if eye_dist < max(6.0, 0.16 * width):
        return False
    if abs(float(left_eye[1] - right_eye[1])) > 0.55 * eye_dist:
        return False
    eye_y = float(right_eye[1] + left_eye[1]) / 2.0
    if float(nose[1]) < eye_y:
        return False
    mouth_y = float(right_mouth[1] + left_mouth[1]) / 2.0
    # Reject collapsed or reversed landmarks, even when the box itself is face-shaped.
    if (left_eye[0] <= right_eye[0] or left_mouth[0] - right_mouth[0] < 0.18 * eye_dist
            or float(nose[1]) - eye_y < 0.05 * height
            or mouth_y - float(nose[1]) < 0.035 * height
            or mouth_y - eye_y < 0.22 * height):
        return False
    pad_x, pad_y = 0.08 * width, 0.08 * height
    for point in (right_eye, left_eye, nose, right_mouth, left_mouth):
        px, py = float(point[0]), float(point[1])
        if not (x - pad_x <= px <= x + width + pad_x and y - pad_y <= py <= y + height + pad_y):
            return False
    return True


def _prune_faces(faces: list[DetectedFace]) -> list[DetectedFace]:
    """Keep the largest/highest-scoring face when boxes overlap or nest.

    Same-sized people standing close need a higher IoU before one is dropped, otherwise two
    residents walking through a gate collapse into a single track.
    """
    if len(faces) < 2:
        return faces
    ordered = sorted(faces, key=lambda face: (_box_area(face), face.score), reverse=True)
    kept: list[DetectedFace] = []
    for face in ordered:
        drop = False
        face_area = _box_area(face)
        for other in kept:
            if _nested_in(face, other):
                drop = True
                break
            size_ratio = face_area / max(_box_area(other), 1.0)
            # Similar-sized faces: require substantial overlap. Tiny nested crops keep the old bar.
            iou_limit = 0.55 if size_ratio >= 0.45 else 0.35
            if _iou(face, other) >= iou_limit:
                drop = True
                break
        if not drop:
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

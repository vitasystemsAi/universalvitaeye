import cv2
import numpy as np

from app.services.face_engine import _compensate_light, _detection_view, _looks_like_face, _merge_faces, _prune_faces
from app.services.face_engine import DetectedFace, FaceEngine
from app.services.quality import QualityReport


def _report(**kwargs) -> QualityReport:
    base = dict(score=0.3, face_size=48, sharpness=0.2, brightness=0.3, pose_yaw=0.2, detection_score=0.7, issues=["FACE_TOO_SMALL", "TOO_DARK"])
    base.update(kwargs)
    return QualityReport(**base)


def test_distant_dim_face_is_still_matched():
    report = _report(detection_score=0.90)
    assert report.usable(0.5) is False
    assert report.identifiable(64, 0.85) is True
    assert not _report(detection_score=0.81).identifiable(64, 0.85)


def test_unreliable_landmarks_are_never_matched():
    report = _report(face_size=120, detection_score=0.95, score=0.8, issues=["LANDMARKS_UNRELIABLE"])
    assert report.identifiable(64, 0.85) is False


def test_tiny_face_is_rejected():
    assert _report(face_size=24, issues=[]).identifiable(64, 0.85) is False


def test_bright_enrollment_crop_is_unchanged():
    image = np.full((112, 112, 3), 140, np.uint8)
    assert _compensate_light(image) is image


def test_dark_crop_is_lifted_toward_daylight():
    image = np.full((112, 112, 3), 28, np.uint8)
    lifted = _compensate_light(image)
    assert float(cv2.cvtColor(lifted, cv2.COLOR_BGR2GRAY).mean()) > 60


def test_backlit_high_contrast_crop_is_equalized():
    image = np.zeros((112, 112, 3), np.uint8)
    image[:, :] = (40, 40, 40)
    image[:40, :] = (200, 200, 200)
    lifted = _compensate_light(image)
    assert lifted is not image
    assert float(cv2.cvtColor(lifted, cv2.COLOR_BGR2GRAY).std()) >= 1.0


def test_bright_frame_skips_detection_enhancement():
    image = np.full((40, 40, 3), 160, np.uint8)
    assert _detection_view(image) is image


def test_high_contrast_frame_is_enhanced_for_detection():
    image = np.zeros((40, 40, 3), np.uint8)
    image[:, :] = (30, 30, 30)
    image[:20, :] = (200, 200, 200)
    assert _detection_view(image) is not image


def test_overlapping_distance_pass_does_not_duplicate_a_face():
    row = np.array([10, 10, 40, 40, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.9], dtype=np.float32)
    shifted = row.copy()
    shifted[0] = 14
    merged = _merge_faces([DetectedFace(row)], [DetectedFace(shifted)])
    assert len(merged) == 1


def test_nested_ear_box_is_pruned_from_face():
    face = np.array([20, 20, 120, 140, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.92], dtype=np.float32)
    ear = np.array([100, 70, 28, 36, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.55], dtype=np.float32)
    pruned = _prune_faces([DetectedFace(face), DetectedFace(ear)])
    assert len(pruned) == 1
    assert pruned[0].bbox[2] == 120


def test_landmarks_in_a_face_arrangement_are_kept():
    # Box 80x100, eyes level, nose below them, mouth below the nose.
    row = np.array([100, 80, 80, 100, 122, 115, 162, 118, 142, 145, 128, 172, 158, 174, 0.9], dtype=np.float32)
    assert _looks_like_face(row) is True


def test_object_box_without_a_face_arrangement_is_dropped():
    wide = np.array([0, 0, 240, 50, 20, 20, 80, 22, 50, 10, 30, 8, 70, 9, 0.8], dtype=np.float32)
    assert _looks_like_face(wide) is False


def test_extreme_profile_is_not_matched():
    report = _report(face_size=120, detection_score=0.95, score=0.7, pose_yaw=0.72, issues=["POSE_NOT_FRONTAL"])
    assert report.identifiable(64, 0.85) is False


def test_rejected_candidates_do_not_hide_distant_face(monkeypatch):
    engine = object.__new__(FaceEngine)
    row = np.array([0, 0, 120, 130, 35, 40, 85, 40, 60, 65, 40, 93, 80, 93, 0.95], np.float32)
    collapsed = row.copy()
    collapsed[9] = collapsed[11] = collapsed[13] = 40
    weak = row.copy()
    weak[14] = 0.83
    monkeypatch.setattr(engine, "_detect_scaled", lambda _, scale, side: (
        [DetectedFace(collapsed), DetectedFace(weak)] if scale == 1 else [DetectedFace(row)]
    ))
    monkeypatch.setattr(engine, "_verify", lambda *_: True)
    found = engine.detect(np.full((240, 320, 3), 128, np.uint8), 0.90)
    assert len(found) == 1 and found[0].row is row


def test_distance_pass_still_runs_when_a_close_face_is_present(monkeypatch):
    """A near face must not suppress far companions in the same frame."""
    engine = object.__new__(FaceEngine)
    close = np.array([20, 40, 140, 160, 55, 85, 125, 85, 90, 120, 70, 160, 115, 162, 0.96], np.float32)
    far = np.array([420, 80, 48, 56, 432, 96, 452, 96, 442, 110, 434, 124, 450, 125, 0.91], np.float32)
    monkeypatch.setattr(engine, "_detect_scaled", lambda _, scale, side: (
        [DetectedFace(close)] if scale == 1 else [DetectedFace(close), DetectedFace(far)]
    ))
    monkeypatch.setattr(engine, "_verify", lambda *_: True)
    found = engine.detect(np.full((720, 1280, 3), 128, np.uint8), 0.80)
    assert len(found) == 2
    widths = sorted(face.bbox[2] for face in found)
    assert widths == [48, 140]


def test_similar_sized_neighbours_are_not_pruned():
    left = np.array([40, 80, 90, 110, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.93], np.float32)
    right = left.copy()
    right[0] = 79  # ~0.40 IoU — old 0.35 prune would drop one; similar-size bar keeps both
    pruned = _prune_faces([DetectedFace(left), DetectedFace(right)])
    assert len(pruned) == 2


def test_weak_face_shaped_candidates_never_get_a_box(monkeypatch):
    engine = object.__new__(FaceEngine)
    row = np.array([0, 0, 120, 130, 35, 40, 85, 40, 60, 65, 40, 93, 80, 93, 0.68], np.float32)
    monkeypatch.setattr(engine, "_detect_scaled", lambda *_: [DetectedFace(row)])
    monkeypatch.setattr(engine, "_verify", lambda *_: True)
    assert not engine.detect(np.full((240, 320, 3), 128, np.uint8), 0.60)


def _stub_verifier(monkeypatch, norm: float, redetect: float) -> FaceEngine:
    engine = object.__new__(FaceEngine)
    monkeypatch.setattr(engine, "align", lambda img, face: np.zeros((112, 112, 3), np.uint8))
    monkeypatch.setattr(engine, "_raw_feature", lambda aligned: np.full(128, norm / np.sqrt(128), np.float32))
    monkeypatch.setattr(engine, "_redetect_score", lambda img, row: redetect)
    return engine


def test_verifier_rejects_a_box_sface_does_not_see_as_a_face(monkeypatch):
    engine = _stub_verifier(monkeypatch, norm=4.1, redetect=0.95)
    face = DetectedFace(np.array([0, 0, 120, 130, 35, 40, 85, 40, 60, 65, 40, 93, 80, 93, 0.95], np.float32))
    image = np.zeros((240, 320, 3), np.uint8)
    assert engine._verify(image, image, face) is False


def test_verifier_needs_a_redetection_unless_the_detector_is_sure(monkeypatch):
    row = np.array([0, 0, 120, 130, 35, 40, 85, 40, 60, 65, 40, 93, 80, 93, 0.84], np.float32)
    image = np.zeros((240, 320, 3), np.uint8)
    assert _stub_verifier(monkeypatch, 8.0, 0.0)._verify(image, image, DetectedFace(row.copy())) is False
    assert _stub_verifier(monkeypatch, 8.0, 0.7)._verify(image, image, DetectedFace(row.copy())) is True
    sure = row.copy()
    sure[14] = 0.93
    assert _stub_verifier(monkeypatch, 8.0, 0.0)._verify(image, image, DetectedFace(sure)) is True


def test_verified_face_reuses_its_embedding(monkeypatch):
    engine = _stub_verifier(monkeypatch, norm=8.0, redetect=0.9)
    face = DetectedFace(np.array([0, 0, 120, 130, 35, 40, 85, 40, 60, 65, 40, 93, 80, 93, 0.95], np.float32))
    image = np.zeros((240, 320, 3), np.uint8)
    assert engine._verify(image, image, face)
    monkeypatch.setattr(engine, "_raw_feature", lambda aligned: (_ for _ in ()).throw(AssertionError("recomputed")))
    emb = engine.embed_aligned(face.aligned, face)
    assert abs(float(np.linalg.norm(emb)) - 1.0) < 1e-5

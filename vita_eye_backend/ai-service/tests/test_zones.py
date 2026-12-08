import numpy as np

from app.models.schemas import FrameMeta, Policy
from app.pipelines.recognition import RecognitionPipeline
from app.pipelines.zones import crop_window, face_in_zones, shift_row
from app.services.face_engine import decode_image
from app.services.gallery import GalleryStore
from tests.conftest import fixture_bytes

LEFT_HALF = [[0.0, 0.0], [0.5, 0.0], [0.5, 1.0], [0.0, 1.0]]
RIGHT_HALF = [[0.5, 0.0], [1.0, 0.0], [1.0, 1.0], [0.5, 1.0]]


def test_no_zone_means_the_whole_frame():
    assert crop_window((480, 640, 3), None) is None
    assert crop_window((480, 640, 3), [[[0, 0], [1, 0], [1, 1], [0, 1]]]) is None
    assert face_in_zones(None, (10, 10, 20, 20), (480, 640, 3))


def test_crop_window_covers_every_zone_with_a_margin():
    window = crop_window((1000, 2000, 3), [[[0.2, 0.3], [0.4, 0.3], [0.4, 0.5]], [[0.6, 0.6], [0.7, 0.6], [0.7, 0.7]]])
    assert window == (280, 240, 1520, 760)


def test_face_centre_decides_membership():
    triangle = [[[0.0, 0.0], [1.0, 0.0], [0.0, 1.0]]]
    assert face_in_zones(triangle, (10, 10, 40, 40), (400, 400, 3))
    assert not face_in_zones(triangle, (300, 300, 40, 40), (400, 400, 3))


def test_shift_row_moves_box_and_landmarks_only():
    row = np.arange(15, dtype=np.float32)
    shift_row(row, 100, 50)
    assert row[0] == 100 and row[1] == 51
    assert row[2] == 2 and row[3] == 3
    assert row[4] == 104 and row[5] == 55 and row[14] == 14


def test_frame_meta_rejects_a_zone_with_two_points():
    base = {"organizationId": "o", "cameraId": "c", "galleryVersion": "v", "policy": {}}
    assert FrameMeta.model_validate({**base, "zones": [LEFT_HALF]}).zones
    try:
        FrameMeta.model_validate({**base, "zones": [[[0, 0], [1, 1]]]})
    except ValueError:
        return
    raise AssertionError("two-point zone accepted")


def _scene():
    """Portrait on the left of a wide frame, empty wall on the right."""
    face = decode_image(fixture_bytes("person_a_1.jpg"))
    h, w = face.shape[:2]
    scene = np.full((h, w * 2, 3), 120, np.uint8)
    scene[:, :w] = face
    return scene


def _pipeline(engine):
    return RecognitionPipeline(engine, GalleryStore(lambda org, known: {"version": "1", "templates": []}, engine.model_version))


def test_face_outside_the_area_still_gets_a_live_label(engine):
    """Alert zones must not hide live indication — only events stay zone-gated."""
    pipeline = _pipeline(engine)
    out = pipeline.process(_scene(), "org", "cam-zone-out", "1", Policy(), now=1.0, zones=[RIGHT_HALF])
    assert out["events"] == []
    assert len(out["faces"]) == 1
    assert out["faces"][0]["label"] in {"UNKNOWN", "UNCERTAIN", "LOW_QUALITY", "PENDING"}
    assert "Unrecognized" in (out["faces"][0].get("caption") or "Unrecognized") or out["faces"][0]["label"] != "UNKNOWN"


def test_face_inside_the_area_keeps_frame_coordinates(engine):
    scene = _scene()
    whole = _pipeline(engine).process(scene, "org", "cam-zone-all", "1", Policy(), now=1.0)
    zoned = _pipeline(engine).process(scene, "org", "cam-zone-in", "1", Policy(), now=1.0, zones=[LEFT_HALF])
    assert len(whole["faces"]) == 1 and len(zoned["faces"]) == 1
    a, b = np.array(whole["faces"][0]["bbox"]), np.array(zoned["faces"][0]["bbox"])
    assert np.abs(a - b).max() <= max(4, 0.05 * a[2]), (a, b)
    assert zoned["frameSize"] == [scene.shape[1], scene.shape[0]]

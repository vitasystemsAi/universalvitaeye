import numpy as np

from app.pipelines.stream_worker import preview_jpeg


def test_preview_jpeg_fits_the_monitoring_wall():
    frame = np.zeros((1080, 1920, 3), dtype=np.uint8)
    faces = [{"trackId": "t1", "bbox": [100, 200, 300, 400], "label": "UNKNOWN", "personId": None, "similarity": None, "quality": 0.8}]
    encoded = preview_jpeg(frame, faces)
    assert encoded is not None
    jpeg, size, scaled = encoded
    assert jpeg[:2] == b"\xff\xd8"
    assert max(size) <= 960
    assert scaled[0]["bbox"][0] < 100
    assert scaled[0]["bbox"][2] < 300
    assert scaled[0]["caption"] == "Unrecognized"


def test_preview_jpeg_burns_suspended_caption():
    frame = np.full((480, 640, 3), 40, dtype=np.uint8)
    faces = [{
        "trackId": "t2",
        "bbox": [80, 90, 120, 140],
        "label": "KNOWN",
        "personId": "p1",
        "personName": "Ravi",
        "personStatus": "SUSPENDED",
        "similarity": 0.7,
        "quality": 0.9,
    }]
    encoded = preview_jpeg(frame, faces)
    assert encoded is not None
    _jpeg, _size, scaled = encoded
    assert scaled[0]["caption"] == "Ravi · Suspended"

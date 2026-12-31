import numpy as np

from app.pipelines.stream_worker import PREVIEW_CLIMB_AFTER, PREVIEW_LEVELS, PreviewQuality, preview_jpeg


def test_preview_jpeg_fits_the_monitoring_wall():
    frame = np.zeros((1080, 1920, 3), dtype=np.uint8)
    faces = [{"trackId": "t1", "bbox": [100, 200, 300, 400], "label": "UNKNOWN", "personId": None, "similarity": None, "quality": 0.8}]
    encoded = preview_jpeg(frame, faces)
    assert encoded is not None
    jpeg, size, scaled = encoded
    assert jpeg[:2] == b"\xff\xd8"
    assert max(size) == 1280
    assert scaled[0]["bbox"][0] < 100
    assert scaled[0]["bbox"][2] < 300


def test_preview_never_exceeds_the_backend_limit():
    noise = np.random.default_rng(0).integers(0, 256, (1080, 1920, 3), dtype=np.uint8)
    jpeg, _, _ = preview_jpeg(noise, [])
    assert len(jpeg) * 4 / 3 < 1_500_000


def test_preview_does_not_enlarge_a_small_stream():
    _, size, _ = preview_jpeg(np.zeros((360, 640, 3), dtype=np.uint8), [])
    assert size == [640, 360]


def test_quality_climbs_on_a_fast_link_and_drops_on_a_slow_one():
    quality = PreviewQuality()
    for _ in range(PREVIEW_CLIMB_AFTER):
        quality.record(0.05)
    assert quality.current() == PREVIEW_LEVELS[-1]
    quality.record(1.0)
    assert quality.current() == PREVIEW_LEVELS[-2]
    for _ in range(PREVIEW_CLIMB_AFTER):
        quality.record(0.05)
    assert quality.current() == PREVIEW_LEVELS[-2]
    for _ in range(5):
        quality.record(1.0)
    assert quality.current() == PREVIEW_LEVELS[0]

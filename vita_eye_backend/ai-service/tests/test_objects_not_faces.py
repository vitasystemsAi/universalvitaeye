"""Objects that YuNet mistakes for a face at one image size must not reach tracking."""
import cv2
import numpy as np
import pytest

from tests.conftest import fixture_bytes

ZOOMS = [round(0.3 + 0.1 * step, 1) for step in range(23)]


def _load(name):
    return cv2.imdecode(np.frombuffer(fixture_bytes(name), np.uint8), cv2.IMREAD_COLOR)


def _in_frame(img, zoom):
    img = cv2.resize(img, None, fx=zoom, fy=zoom, interpolation=cv2.INTER_AREA if zoom < 1 else cv2.INTER_CUBIC)
    img = img[:700, :900]
    frame = np.full((720, 1280, 3), 110, np.uint8)
    frame[10 : 10 + img.shape[0], 300 : 300 + img.shape[1]] = img
    return frame


def test_potted_plant_is_never_a_face(engine, monkeypatch):
    plant = _load("plant_pot.png")
    frames = [_in_frame(view, zoom) for zoom in ZOOMS for view in (plant, plant[:, ::-1])]
    assert not any(engine.detect(frame) for frame in frames)
    # The photo is a real false alarm: without the second look the same frames do report a face.
    monkeypatch.setattr(type(engine), "_holds_at_other_sizes", lambda *_: True)
    assert any(engine.detect(frame) for frame in frames)


@pytest.mark.parametrize("name", ["person_a_1.jpg", "person_a_2.jpg", "person_b_1.jpg"])
@pytest.mark.parametrize("width", [24, 40, 80])
@pytest.mark.parametrize("blur,light", [(0, 1.0), (1.3, 0.7), (0.8, 0.35)])
def test_small_blurred_and_dark_people_are_kept(engine, name, width, blur, light):
    photo = _load(name)
    frame = _in_frame(photo, width / engine.detect(photo)[0].bbox[2])
    if blur:
        frame = cv2.GaussianBlur(frame, (0, 0), blur)
    assert len(engine.detect((frame * light).astype(np.uint8))) == 1

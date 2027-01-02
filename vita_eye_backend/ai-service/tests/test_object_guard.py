"""A plant that YuNet takes for a face must not reach tracking, and weak real faces must stay."""
import cv2
import numpy as np
import pytest

from app.pipelines.object_guard import ALONE_STRENGTH, CLEAR_STRENGTH, LEAST_STRENGTH, ObjectGuard, is_head_of
from app.services.person_engine import PersonDetector
from tests.conftest import MODELS, fixture_bytes

FRAME = np.zeros((720, 1280, 3), np.uint8)
FACE = (600, 200, 40, 50)


class People:
    def __init__(self, boxes):
        self.boxes, self.calls = boxes, 0

    def detect(self, _img, wait=0.0):
        self.calls += 1
        return self.boxes


def test_head_is_at_the_top_of_the_person():
    man = (500, 100, 200, 500)
    assert is_head_of((580, 110, 50, 60), man)
    assert not is_head_of((640, 300, 50, 60), man)  # a pot beside the arm, inside the person box
    assert not is_head_of((720, 110, 50, 60), man)


def test_clear_face_is_not_checked_and_weak_one_is():
    nobody = People([])
    assert ObjectGuard().is_person(FRAME, FACE, CLEAR_STRENGTH, nobody, 0.0) and nobody.calls == 0
    assert not ObjectGuard().is_person(FRAME, FACE, CLEAR_STRENGTH - 0.1, nobody, 0.0)


def test_answer_is_reused_then_checked_again():
    people, guard = People([]), ObjectGuard()
    for t in (0.0, 0.3, 0.9):
        assert not guard.is_person(FRAME, FACE, 7.5, people, t)
    assert people.calls == 1
    guard.is_person(FRAME, FACE, 7.5, people, 1.5)
    assert people.calls == 2


def test_weakest_is_dropped_even_on_a_person():
    here = People([((0, 0, 400, 400), 0.9)])
    assert not ObjectGuard().is_person(FRAME, FACE, LEAST_STRENGTH - 0.1, here, 0.0)


@pytest.mark.parametrize("persons", [None, People(None)])
def test_without_the_person_model_only_the_weakest_are_dropped(persons):
    assert ObjectGuard().is_person(FRAME, FACE, ALONE_STRENGTH, persons, 0.0)
    assert not ObjectGuard().is_person(FRAME, FACE, ALONE_STRENGTH - 0.1, persons, 0.0)


@pytest.fixture(scope="module")
def persons():
    detector = PersonDetector(MODELS)
    if not detector.available:
        pytest.skip("person model not downloaded")
    return detector


def load(name):
    return cv2.imdecode(np.frombuffer(fixture_bytes(name), np.uint8), cv2.IMREAD_COLOR)


def passed(engine, persons, frame):
    """(faces YuNet reported, faces kept by the guard)"""
    faces = [f for f in engine.detect(frame) if f.score >= 0.62]
    kept = [f for f in faces if ObjectGuard().is_person(frame, f.bbox, engine.embed_scored(engine.align(frame, f))[1], persons, 0.0)]
    return len(faces), len(kept)


@pytest.mark.parametrize("model", ["with", "without"])
def test_lobby_plant_is_dropped(engine, persons, model):
    # This plant raised an alert on a live camera. It passes every check inside the face detector.
    plant = load("plant_pot_lobby.png")
    found = kept = 0
    for width in range(92, 400, 16):
        for view in (plant, plant[:, ::-1]):
            frame = np.full((720, 1280, 3), 110, np.uint8)
            frame[10 : 10 + width, 300 : 300 + width] = cv2.resize(view, (width, width), interpolation=cv2.INTER_AREA)
            a, b = passed(engine, persons if model == "with" else None, frame)
            found, kept = found + a, kept + b
    assert found > 0 and kept == 0


@pytest.mark.parametrize("name", ["person_a_1.jpg", "person_a_2.jpg", "person_b_1.jpg"])
@pytest.mark.parametrize("width,blur,light", [(24, 0, 1.0), (40, 1.3, 0.6), (40, 2.0, 0.5), (80, 2.0, 0.35)])
def test_small_blurred_and_dark_people_are_kept(engine, persons, name, width, blur, light):
    photo = load(name)
    zoom = width / engine.detect(photo)[0].bbox[2]
    small = cv2.resize(photo, None, fx=zoom, fy=zoom, interpolation=cv2.INTER_AREA)[:640, :800]
    frame = np.full((720, 1280, 3), 110, np.uint8)
    frame[40 : 40 + small.shape[0], 300 : 300 + small.shape[1]] = small
    if blur:
        frame = cv2.GaussianBlur(frame, (0, 0), blur)
    found, kept = passed(engine, persons, (frame * light).astype(np.uint8))
    assert found == kept == 1

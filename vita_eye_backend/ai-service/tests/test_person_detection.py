"""Optional person detection: it follows people and supports weak faces, and never raises an event."""
import contextlib
from types import SimpleNamespace

import cv2
import numpy as np
import pytest

from app.models.schemas import FrameResponse, Policy
from app.pipelines.person_tracker import PersonTracker, face_belongs_to, face_on_person
from app.pipelines.recognition import MAX_OVERLAY_BOXES, RecognitionPipeline
from app.services.gallery import GalleryStore
from app.services.person_engine import PERSON_MODELS, PersonDetector
from tests.conftest import MODELS, fixture_bytes

AXES = np.eye(128, dtype=np.float32)
FRAME = np.zeros((720, 1280, 3), np.uint8)
ON = Policy(person_detection=True)
BODY = (300, 100, 200, 500)
FACE = (370, 130, 60, 70)


class Engine:
    model_version = "m"

    def __init__(self):
        self.faces = [(FACE, 0.9)]
        self.embedding = AXES[0]

    def slot(self):
        return contextlib.nullcontext()

    def detect(self, _img):
        return [SimpleNamespace(bbox=b, score=s) for b, s in self.faces]

    def analyse(self, *_args):
        return None, SimpleNamespace(score=0.8, photo_score=lambda: 0.5, identifiable=lambda *_: True)

    def embed_scored(self, _aligned):
        return self.embedding, 13.0


class People:
    def __init__(self, *boxes):
        self.boxes = [(b, 0.9) for b in boxes]
        self.calls = 0

    def detect(self, _img):
        self.calls += 1
        return self.boxes


def make(*boxes):
    engine, people = Engine(), People(*boxes)
    template = {"personId": "p1", "personName": "A", "modelVersion": "m", "embedding": AXES[0].tolist()}
    return engine, people, RecognitionPipeline(engine, GalleryStore(lambda *_: {"version": "1", "templates": [template]}, "m"), people)


def run(pipe, t, policy=ON):
    result = pipe.process(FRAME, "o", "c", "1", policy, t)
    FrameResponse.model_validate(result)
    return result


def test_off_by_default_and_never_called():
    _, people, pipe = make(BODY)
    assert Policy().person_detection is False
    assert [f["label"] for f in run(pipe, 0.0, Policy())["faces"]] == ["KNOWN"]
    assert people.calls == 0


def test_person_without_a_face_is_shown_and_raises_nothing():
    engine, _, pipe = make(BODY)
    engine.faces = []
    results = [run(pipe, i * 3.0) for i in range(6)]
    assert all([f["label"] for f in r["faces"]] == ["PERSON"] and r["events"] == [] for r in results)
    assert len({r["faces"][0]["trackId"] for r in results}) >= 1


def test_name_stays_after_turning_away_and_goes_when_not_recognised():
    engine, _, pipe = make(BODY)
    assert [f["label"] for f in run(pipe, 0.0)["faces"]] == ["KNOWN"]
    engine.faces = []
    turned = run(pipe, 0.5)["faces"]
    assert [(f["label"], f["personName"]) for f in turned] == [("PERSON", "A")]
    engine.faces, engine.embedding = [(FACE, 0.9)], AXES[5]
    for i in range(12):
        run(pipe, 3.0 + i * 0.2)
    engine.faces = []
    assert run(pipe, 5.6)["faces"][0]["personName"] is None


def _face(label, person_id=None):
    return {"bbox": list(FACE), "label": label, "personId": person_id}


def test_one_bad_look_does_not_change_a_name_but_three_in_a_row_do():
    tracker = PersonTracker()
    tracker.update([(BODY, 0.9)], FRAME, 0.0)
    person = tracker.current()[0]

    def look(*faces):
        for face in faces:
            tracker.link([face], lambda pid: pid, 0.0)
        return person.person_id

    unsure, p1, p2 = _face("UNCERTAIN"), _face("KNOWN", "p1"), _face("KNOWN", "p2")
    assert look(p1) == "p1"
    assert look(unsure, unsure) == "p1"
    assert look(p1, unsure, unsure) == "p1", "an agreeing look starts the count again"
    assert look(_face("LOW_QUALITY"), _face("PENDING")) == "p1", "unusable looks are not checks"
    assert look(unsure) is None
    assert look(p2) == "p2"
    assert look(p1, p1) == "p2"
    assert look(p1) == "p1"


def test_face_low_on_a_body_belongs_to_somebody_else():
    assert face_belongs_to(FACE, BODY)
    low = (370, 400, 60, 70)
    assert not face_belongs_to(low, BODY)
    assert face_on_person(low, BODY), "it still counts as a person being there"
    assert face_belongs_to((320, 150, 160, 200), (300, 100, 200, 300)), "close-up: the face fills the box"


def test_people_who_come_close_lose_their_names():
    tracker = PersonTracker()
    tracker.update([((100, 100, 200, 500), 0.9), ((600, 100, 200, 500), 0.9)], FRAME, 0.0)
    for track, name in zip(tracker.current(), ("p1", "p2")):
        track.person_id = name
    tracker.update([((250, 100, 200, 500), 0.9), ((330, 100, 200, 500), 0.9)], FRAME, 0.4)
    assert [t.person_id for t in tracker.current()] == [None, None]


def test_weak_face_needs_a_person_but_a_strong_or_small_one_does_not():
    engine, people, pipe = make()
    engine.faces = [(FACE, 0.7)]
    assert run(pipe, 0.0)["faces"] == []
    engine.faces = [(FACE, 0.9), ((900, 200, 24, 30), 0.7)]
    assert len(run(pipe, 5.0)["faces"]) == 2
    people.boxes = [(BODY, 0.3)]
    engine.faces = [(FACE, 0.7)]
    assert [f["bbox"] for f in run(pipe, 20.0)["faces"]] == [list(FACE)]


def test_faces_carry_on_when_the_person_model_gives_no_answer():
    engine, people, pipe = make(BODY)
    run(pipe, 0.0)
    people.detect = lambda _img: None
    engine.faces = [(FACE, 0.7)]
    assert [f["label"] for f in run(pipe, 1.0)["faces"]] == ["KNOWN"]
    engine.faces = []
    assert run(pipe, 20.0)["faces"] == []


def test_overlay_never_exceeds_what_the_backend_accepts():
    engine, _, pipe = make(*[(x * 30, y * 170, 20, 60) for x in range(12) for y in range(4)])
    engine.faces = []
    assert len(run(pipe, 0.0)["faces"]) == MAX_OVERLAY_BOXES


def test_still_scene_is_checked_rarely_and_a_slow_server_even_less():
    tracker = PersonTracker()
    assert tracker.due(FRAME, 0.0)
    tracker.update([], FRAME, 0.0)
    assert not tracker.due(FRAME, 1.0)
    assert tracker.due(FRAME, 3.0)
    moved = FRAME.copy()
    moved[200:500, 200:400] = 200
    assert tracker.due(moved, 0.5)
    tracker.update([], FRAME, 1.0, took=0.6)
    assert not tracker.due(moved, 3.5)


def test_weak_box_keeps_a_track_but_does_not_start_one():
    tracker = PersonTracker()
    tracker.update([(BODY, 0.3)], FRAME, 0.0)
    assert tracker.current() == []
    tracker.update([(BODY, 0.9)], FRAME, 0.4)
    first = tracker.current()[0].id
    tracker.update([(BODY, 0.3)], FRAME, 0.8)
    assert [t.id for t in tracker.current()] == [first]


def test_missing_model_gives_no_answer(tmp_path):
    detector = PersonDetector(tmp_path)
    assert detector.available is False
    assert detector.detect(FRAME) is None


@pytest.mark.parametrize("model", PERSON_MODELS)
def test_real_model_finds_people_and_not_the_plant(model):
    detector = PersonDetector(MODELS, model)
    if not detector.available:
        pytest.skip(f"{detector.path.name} missing - run scripts/download_models.py")

    def scene(name, height):
        img = cv2.imdecode(np.frombuffer(fixture_bytes(name), np.uint8), cv2.IMREAD_COLOR)
        img = cv2.resize(img, None, fx=height / img.shape[0], fy=height / img.shape[0])
        frame = np.full((720, 1280, 3), 110, np.uint8)
        frame[720 - height :, 700 : 700 + img.shape[1]] = img
        return frame, (700, 720 - height, img.shape[1], height)

    for name in ("person_a_1.jpg", "person_a_2.jpg", "person_b_1.jpg"):
        frame, placed = scene(name, 500)
        found = [b for b, s in detector.detect(frame) if s >= 0.5]
        assert len(found) == 1
        assert face_on_person((placed[0] + placed[2] // 2, placed[1] + 100, 2, 2), found[0])
    assert detector.detect(scene("plant_pot.png", 400)[0]) == []

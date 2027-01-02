"""A far face may be named after several agreeing frames, and never raises an unknown alert."""
import contextlib
from types import SimpleNamespace

import numpy as np

from app.models.schemas import Policy
from app.pipelines.recognition import RecognitionPipeline
from app.services.gallery import GalleryStore

AXES = np.eye(128, dtype=np.float32)
FRAME = np.zeros((240, 320, 3), np.uint8)


class Engine:
    model_version = "m"
    size = 26
    face = AXES[0]

    def slot(self):
        return contextlib.nullcontext()

    def detect(self, _img):
        return [SimpleNamespace(bbox=(40, 40, self.size, self.size + 6))]

    def analyse(self, *_args):
        return None, SimpleNamespace(score=0.4, photo_score=lambda: 0.5, identifiable=lambda *_: True)

    def embed_scored(self, _aligned):
        return self.face, 13.0


def pipeline():
    engine = Engine()
    template = {"personId": "p1", "personName": "A", "modelVersion": "m", "embedding": AXES[0].tolist()}
    return engine, RecognitionPipeline(engine, GalleryStore(lambda *_: {"version": "1", "templates": [template]}, "m"))


def run(pipe, t):
    result = pipe.process(FRAME, "o", "c", "1", Policy(), t)
    return result["faces"][0], result["events"]


def test_far_registered_person_is_named_after_three_frames():
    _, pipe = pipeline()
    steps = [run(pipe, i / 5) for i in range(4)]
    assert [f["label"] for f, _ in steps] == ["PENDING", "PENDING", "KNOWN", "KNOWN"]
    assert steps[2][0]["personName"] == "A"
    assert [len(e) for _, e in steps] == [0, 0, 1, 0]


def test_far_stranger_stays_verifying_without_an_alert():
    engine, pipe = pipeline()
    engine.face = AXES[1]
    steps = [run(pipe, i / 5) for i in range(12)]
    assert all(f["label"] == "PENDING" and f["personName"] is None and not e for f, e in steps)


def test_stranger_is_reported_once_close_enough():
    engine, pipe = pipeline()
    engine.face = AXES[1]
    for i in range(3):
        run(pipe, i / 5)
    engine.size = 60
    events = [e for i in range(3, 8) for e in run(pipe, i / 5)[1]]
    assert [e["eventType"] for e in events] == ["UNKNOWN"]


def test_name_from_close_up_stays_when_the_person_walks_away():
    engine, pipe = pipeline()
    engine.size = 60
    assert run(pipe, 0.0)[0]["label"] == "KNOWN"
    engine.size = 26
    engine.face = AXES[2]
    assert run(pipe, 0.2)[0]["label"] == "KNOWN"

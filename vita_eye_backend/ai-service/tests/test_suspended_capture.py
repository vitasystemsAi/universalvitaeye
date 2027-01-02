from types import SimpleNamespace

import numpy as np

from app.models.schemas import Policy
from app.pipelines.recognition import RecognitionPipeline
from app.services.gallery import GalleryStore

FACE = np.eye(128, dtype=np.float32)[0]


class Engine:
    model_version = "m"

    def slot(self):
        import contextlib

        return contextlib.nullcontext()

    def detect(self, _img):
        return [SimpleNamespace(bbox=(40, 40, 80, 80))]

    def analyse(self, *_args):
        return None, SimpleNamespace(score=0.8, photo_score=lambda: 0.5, identifiable=lambda *_: True)

    def embed_scored(self, _aligned):
        return FACE, 13.0


def seen(suspended: bool) -> dict:
    template = {"personId": "p1", "personName": "A", "modelVersion": "m", "embedding": FACE.tolist(), "suspended": suspended}
    store = GalleryStore(lambda *_: {"version": "1", "templates": [template]}, "m")
    result = RecognitionPipeline(Engine(), store).process(np.zeros((240, 320, 3), np.uint8), "o", "c", "1", Policy(), 0.0)
    (event,) = result["events"]
    return event


def test_suspended_person_is_named_with_a_photo():
    event = seen(True)
    assert event["eventType"] == "KNOWN" and event["personId"] == "p1"
    assert event["evidenceFaceJpegB64"] and event["evidenceJpegB64"]


def test_other_registered_people_are_not_photographed():
    event = seen(False)
    assert event["eventType"] == "KNOWN" and event["evidenceFaceJpegB64"] is None and event["evidenceJpegB64"] is None

import numpy as np

from app.models.schemas import Policy
from app.pipelines.recognition import RecognitionPipeline
from app.services.gallery import GalleryStore
from tests.test_suspended_capture import FACE, Engine

IMG = np.zeros((240, 320, 3), np.uint8)


def person(person_id: str, face: np.ndarray) -> dict:
    return {"personId": person_id, "personName": person_id, "modelVersion": "m", "embedding": face.tolist()}


def test_someone_who_moved_out_is_reported_as_unknown():
    other = person("p2", np.eye(128, dtype=np.float32)[1])
    for remaining in ([], [other]):  # also when nobody else is registered
        galleries = {"1": [person("p1", FACE), *remaining], "2": remaining}
        live = {"version": "1"}
        store = GalleryStore(lambda *_: {"version": live["version"], "templates": galleries[live["version"]]}, "m")
        pipeline = RecognitionPipeline(Engine(), store)

        (before,) = pipeline.process(IMG, "o", "c", "1", Policy(), 0.0)["events"]
        assert before["eventType"] == "KNOWN" and before["personId"] == "p1"

        live["version"] = "2"
        events, faces = [], []
        for frame in range(12):
            result = pipeline.process(IMG, "o", "c", "2", Policy(), 60.0 + frame * 0.5)
            events += result["events"]
            faces = result["faces"]
        (after,) = events
        assert after["eventType"] == "UNKNOWN" and after["personId"] is None
        assert faces[0]["label"] == "UNKNOWN" and faces[0]["personName"] is None

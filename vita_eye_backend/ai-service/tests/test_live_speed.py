"""Live recognition works on fresh pictures, reports early, and improves the photo afterwards."""
import contextlib
import threading
import time
from types import SimpleNamespace

import numpy as np

from app.models.schemas import FrameResponse, Policy
from app.pipelines import stream_worker
from app.pipelines.recognition import RecognitionPipeline
from app.pipelines.stream_worker import LatestFrame, MotionGate, StreamConfig, StreamWorker
from app.services.gallery import GalleryStore
from app.services.quality import QualityReport

FACE = np.eye(128, dtype=np.float32)[0]
IMG = np.zeros((240, 320, 3), np.uint8)
POLICY = Policy(unknown_cooldown_sec=0)


class Engine:
    model_version = "m"

    def __init__(self, work=0.0):
        self.photo, self.visible, self.work = 0.3, True, work

    def slot(self):
        return contextlib.nullcontext()

    def detect(self, _img):
        time.sleep(self.work)
        return [SimpleNamespace(bbox=(40, 40, 80, 80))] if self.visible else []

    def analyse(self, *_args):
        return None, SimpleNamespace(score=0.8, photo_score=lambda: self.photo, identifiable=lambda *_: True)

    def embed_scored(self, _aligned):
        return FACE, 13.0


def pipe(engine, templates=()):
    return RecognitionPipeline(engine, GalleryStore(lambda *_: {"version": "1", "templates": list(templates)}, "m"))


def run(p, t):
    result = p.process(IMG, "o", "c", "1", POLICY, t)
    FrameResponse.model_validate(result)
    return result


def test_two_looks_on_a_slow_server_are_enough():
    p = pipe(Engine())
    assert run(p, 0.0)["events"] == []
    assert [e["eventType"] for e in run(p, 0.8)["events"]] == ["UNKNOWN"]


def test_one_look_is_reported_soon_after_leaving_and_only_once():
    engine = Engine()
    p = pipe(engine)
    run(p, 0.0)
    engine.visible = False
    assert run(p, 0.2)["events"] == []
    assert len(run(p, 0.7)["events"]) == 1
    assert all(run(p, t)["events"] == [] for t in (1.0, 3.0, 9.0))


def test_same_stranger_has_one_face_key_on_every_camera():
    p = pipe(Engine())
    events = [e for camera in ("gate", "lift") for t in (0.0, 0.1, 0.2) for e in p.process(IMG, "o", camera, "1", POLICY, t)["events"]]
    assert len(events) == 2 and events[0]["faceKey"] and events[0]["faceKey"] == events[1]["faceKey"]


def test_clearer_photo_follows_the_event():
    engine = Engine()
    p = pipe(engine)
    events = [e for t in (0.0, 0.1, 0.2) for e in run(p, t)["events"]]
    assert len(events) == 1 and events[0]["evidenceFaceJpegB64"]
    engine.photo = 0.33  # not clearly better
    assert run(p, 1.0)["photos"] == []
    engine.photo = 0.7
    (photo,) = run(p, 1.9)["photos"]
    assert photo["trackId"] == events[0]["trackId"]
    engine.photo = 0.95
    assert run(p, 2.0)["photos"] == []  # held back, still improving
    engine.visible = False
    assert len([x for t in (3.0, 9.0, 12.0) for x in run(p, t)["photos"]]) == 1


def test_no_photo_of_a_registered_person_follows():
    engine = Engine()
    template = {"personId": "p1", "personName": "A", "modelVersion": "m", "embedding": FACE.tolist()}
    p = pipe(engine, [template])
    photos = []
    for i in range(20):
        engine.photo = 0.1 + i * 0.04
        photos += run(p, i * 0.3)["photos"]
    assert photos == []


def test_repeat_visit_that_is_not_reported_sends_no_photo():
    engine = Engine()
    p = pipe(engine)
    policy = Policy(unknown_cooldown_sec=120)
    for t in (0.0, 0.1, 0.2):
        p.process(IMG, "o", "c", "1", policy, t)
    engine.visible = False
    p.process(IMG, "o", "c", "1", policy, 10.0)
    engine.visible, engine.photo = True, 0.9
    out = [p.process(IMG, "o", "c", "1", policy, 11.0 + i * 0.1) for i in range(40)]
    engine.visible = False
    out.append(p.process(IMG, "o", "c", "1", policy, 30.0))
    assert all(r["events"] == [] and r["photos"] == [] for r in out)


def test_photo_score_prefers_sharp_near_and_facing():
    def score(lap=400.0, size=100, yaw=0.0):
        return QualityReport(0.8, size, 1.0, 1.0, yaw, 0.9, [], lap, 120.0).photo_score()

    assert score() > score(lap=60) and score() > score(size=30) and score() > score(yaw=0.5)


def test_still_picture_is_searched_rarely_and_movement_at_once():
    gate, still = MotionGate(), np.full((720, 1280, 3), 90, np.uint8)
    assert gate.should_search(still, 0.0, False)
    assert not gate.should_search(still, 0.3, False)
    assert gate.should_search(still, 0.3, True)
    moved = still.copy()
    moved[300:420, 600:660] = 200
    assert gate.should_search(moved, 0.4, False)
    assert gate.should_search(moved, 1.5, False)


def test_frame_is_newer_than_the_request():
    latest = LatestFrame()
    latest.put("old")
    assert not latest.wanted() and latest.next(0.01) is None
    threading.Timer(0.05, latest.put, ["new"]).start()
    assert latest.next(1.0)[0] == "new"


class Camera:
    """25 pictures a second."""

    def __init__(self):
        self.converted = 0

    def grab(self):
        time.sleep(0.04)
        return True

    def retrieve(self):
        self.converted += 1
        img = np.random.default_rng(self.converted).integers(0, 255, (240, 320, 3), np.uint8)
        return True, img

    def release(self):
        pass


def test_slow_saving_does_not_slow_recognition(monkeypatch):
    camera, sent, started = Camera(), [], time.time()
    monkeypatch.setattr(stream_worker, "open_working_capture", lambda url: (camera, url, None))

    def save(payload):
        sent.append((time.time() - started, payload["events"]))
        time.sleep(0.5)

    backend = SimpleNamespace(post_camera_status=lambda *_: None, post_preview=lambda *_: 0, post_detections=save, post_photos=lambda _p: None)
    worker = StreamWorker(StreamConfig("cam-0001", "o", "rtsp://x", 15, "1", POLICY), pipe(Engine(work=0.15)), backend, lambda *_: None)
    worker.start()
    time.sleep(2.0)
    worker.stop()
    worker.join(3)
    assert sent and sent[0][0] < 1.2, sent[:1]
    assert worker.frames_processed >= 7
    assert camera.converted < 25, "only the pictures that are used are converted"

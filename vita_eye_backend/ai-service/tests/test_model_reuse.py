"""Models are loaded once and shared safely between the short-lived threads of network cameras."""
import threading
from concurrent.futures import ThreadPoolExecutor

import cv2
import numpy as np
import pytest

from app.services import face_engine
from app.services.face_engine import FaceEngine
from tests.conftest import MODELS, fixture_bytes


def test_new_threads_reuse_loaded_models(engine, monkeypatch):
    fresh = FaceEngine(MODELS, workers=2)
    loads = []
    original = face_engine._Models
    monkeypatch.setattr(face_engine, "_Models", lambda *a: loads.append(1) or original(*a))
    photo = cv2.imdecode(np.frombuffer(fixture_bytes("person_a_1.jpg"), np.uint8), cv2.IMREAD_COLOR)
    found = []

    def frame():
        with fresh.slot():
            face = fresh.detect(photo)[0]
            found.append(fresh.embed_aligned(fresh.align(photo, face)))

    for _ in range(4):
        thread = threading.Thread(target=frame)
        thread.start()
        thread.join()
    assert loads == []
    with ThreadPoolExecutor(8) as pool:
        for job in [pool.submit(frame) for _ in range(24)]:
            job.result()
    assert len(loads) <= 1, "never more sets than workers"
    assert len(found) == 28
    assert all(np.allclose(vector, found[0], atol=1e-5) for vector in found)


def test_a_failed_frame_returns_its_models(engine):
    fresh = FaceEngine(MODELS, workers=1)
    with pytest.raises(ValueError):
        with fresh.slot():
            raise ValueError
    assert len(fresh._idle) == 1
    with fresh.slot():
        assert not fresh._idle

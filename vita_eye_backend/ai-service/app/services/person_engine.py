"""YOLOX person detector (Apache-2.0). Face recognition also works without it, with a simpler object check.

One network is shared by every camera. A camera that finds it busy skips person detection for that
frame instead of waiting, so faces are never delayed by another camera.
"""
from __future__ import annotations

import logging
import threading
import time
from pathlib import Path
from typing import Optional

import cv2
import numpy as np

log = logging.getLogger("vita.person")

# name -> (file, square input side)
PERSON_MODELS = {"tiny": ("yolox_tiny.onnx", 416), "s": ("yolox_s.onnx", 640)}
PERSON_CLASS = 0
# Weak boxes only keep an existing track alive. A new person needs NEW_PERSON_SCORE (see person_tracker).
MIN_SCORE = 0.25
NMS_IOU = 0.5
RETRY_AFTER_ERROR_SEC = 60.0

PersonBox = tuple[tuple[int, int, int, int], float]


def decode(output: np.ndarray, side: int, scale: float, shape: tuple[int, int]) -> list[PersonBox]:
    """Turn the raw YOLOX grid output into person boxes in original-image pixels."""
    grids = []
    for stride in (8, 16, 32):
        cells = side // stride
        ys, xs = np.divmod(np.arange(cells * cells), cells)
        grids.append(np.column_stack([xs, ys, np.full(cells * cells, stride)]))
    grid = np.concatenate(grids).astype(np.float32)
    classes = output[:, 5:] * output[:, 4:5]
    scores = classes[:, PERSON_CLASS]
    keep = (scores >= MIN_SCORE) & (classes.argmax(axis=1) == PERSON_CLASS)
    if not keep.any():
        return []
    output, grid, scores = output[keep], grid[keep], scores[keep]
    centre = (output[:, :2] + grid[:, :2]) * grid[:, 2:]
    size = np.exp(output[:, 2:4]) * grid[:, 2:]
    corners = np.hstack([centre - size / 2, centre + size / 2]) / scale
    height, width = shape
    corners[:, 0::2] = corners[:, 0::2].clip(0, width)
    corners[:, 1::2] = corners[:, 1::2].clip(0, height)
    boxes = np.hstack([corners[:, :2], corners[:, 2:] - corners[:, :2]])
    chosen = cv2.dnn.NMSBoxes(boxes.tolist(), scores.tolist(), MIN_SCORE, NMS_IOU)
    return [
        (tuple(int(round(v)) for v in boxes[i]), float(scores[i]))  # type: ignore[misc]
        for i in np.asarray(chosen).reshape(-1)
        if boxes[i][2] >= 1 and boxes[i][3] >= 1
    ]


class PersonDetector:
    def __init__(self, models_dir: Path, model: str = "tiny"):
        name, self.side = PERSON_MODELS[model]
        self.path = models_dir / name
        self._net = None
        self._lock = threading.Lock()
        self._blocked_until = 0.0

    @property
    def available(self) -> bool:
        return self.path.exists()

    def detect(self, img: np.ndarray, wait: float = 0.0) -> Optional[list[PersonBox]]:
        """People in the frame, or None when no answer is available (busy for longer than wait seconds, missing model, error)."""
        if time.monotonic() < self._blocked_until or not self._lock.acquire(timeout=wait):
            return None
        try:
            if self._net is None:
                self._net = cv2.dnn.readNetFromONNX(str(self.path))
                log.info("Person model loaded (%s)", self.path.name)
            height, width = img.shape[:2]
            scale = min(self.side / height, self.side / width)
            view = cv2.resize(img, (max(1, int(width * scale)), max(1, int(height * scale))))
            canvas = np.full((self.side, self.side, 3), 114, np.uint8)
            canvas[: view.shape[0], : view.shape[1]] = view
            self._net.setInput(cv2.dnn.blobFromImage(canvas))
            return decode(self._net.forward()[0], self.side, scale, (height, width))
        except Exception as exc:  # noqa: BLE001 - people are optional, faces must carry on
            self._net = None
            self._blocked_until = time.monotonic() + RETRY_AFTER_ERROR_SEC
            log.error("Person detection unavailable, retrying in %.0fs: %s", RETRY_AFTER_ERROR_SEC, exc)
            return None
        finally:
            self._lock.release()

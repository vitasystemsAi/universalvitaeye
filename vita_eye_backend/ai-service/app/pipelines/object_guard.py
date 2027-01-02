"""Stops a plant, pot or other object that YuNet took for a face from reaching tracking and alerts.

YuNet can score a plant as high as a blurred person, so its own score cannot decide. Two independent
signs are used: the length of the SFace vector (test plants 3-7, clear faces 12-14), and, for a face
that is not clearly strong, whether the person model finds a person whose head is at that place.
"""
from __future__ import annotations

from typing import Optional

import numpy as np

from app.pipelines.tracker import iou
from app.services.person_engine import PersonDetector

Box = tuple[int, int, int, int]

# At or above this the face needs no second opinion. No plant or pot tested came near it.
CLEAR_STRENGTH = 9.0
# Below this nothing counts as a face, even beside a person: a real face this blurred cannot be recognised either.
LEAST_STRENGTH = 6.0
# Used only when the person model cannot answer (missing, failed or busy).
ALONE_STRENGTH = 7.0
# The person model looks at a square of this many face sizes, so a distant person is large enough for it.
VIEW_FACES = 6.0
VIEW_ABOVE = 0.42  # share of that square above the face centre
# A head centre is within this many face heights of the top of the person. Lower down is a hand, a bag or a pot.
HEAD_DEPTH = 1.2
WAIT_SEC = 0.3
# An answer is reused for the same place this long, so a plant is not checked on every frame.
REUSE_SEC = 1.0
REUSE_IOU = 0.5


def is_head_of(face: Box, person: Box) -> bool:
    fx, fy, fw, fh = face
    x, y, w, _h = person
    cx, cy = fx + fw / 2, fy + fh / 2
    return x <= cx <= x + w and y - 0.3 * fh <= cy <= y + HEAD_DEPTH * fh


class ObjectGuard:
    """One per camera."""

    def __init__(self) -> None:
        self._answers: list[tuple[float, Box, bool]] = []

    def is_person(self, img: np.ndarray, face: Box, strength: float, persons: Optional[PersonDetector], now: float) -> bool:
        if strength >= CLEAR_STRENGTH:
            return True
        if strength < LEAST_STRENGTH:
            return False
        self._answers = [a for a in self._answers if 0 <= now - a[0] <= REUSE_SEC]
        for _at, box, answer in self._answers:
            if iou(box, face) >= REUSE_IOU:
                return answer
        view, local = _view(img, face)
        people = persons.detect(view, wait=WAIT_SEC) if persons is not None else None
        if people is None:
            return strength >= ALONE_STRENGTH
        answer = any(is_head_of(local, box) for box, _score in people)
        self._answers.append((now, face, answer))
        return answer


def _view(img: np.ndarray, face: Box) -> tuple[np.ndarray, Box]:
    x, y, w, h = face
    side = VIEW_FACES * max(w, h)
    cx, cy = x + w / 2, y + h / 2
    height, width = img.shape[:2]
    x0, x1 = int(max(0, cx - side / 2)), int(min(width, cx + side / 2))
    y0, y1 = int(max(0, cy - side * VIEW_ABOVE)), int(min(height, cy + side * (1 - VIEW_ABOVE)))
    return img[y0:y1, x0:x1], (x - x0, y - y0, w, h)

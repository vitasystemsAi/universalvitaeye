"""Follows people between frames and links them to the faces the recognition pipeline names.

The association follows ByteTrack: confident boxes are matched first, then weak boxes may only keep
an existing track alive, so a person who is partly hidden is not lost. People never create events.
"""
from __future__ import annotations

import uuid
from dataclasses import dataclass
from typing import Callable, Optional

import cv2
import numpy as np

from app.pipelines.tracker import iou
from app.services.person_engine import PersonBox

Box = tuple[int, int, int, int]

NEW_PERSON_SCORE = 0.5
MATCH_IOU = 0.2
TRACK_TTL_SEC = 2.0
# With movement the frame is searched this often; a still scene is only checked now and then.
MOVING_INTERVAL_SEC = 0.4
STILL_INTERVAL_SEC = 3.0
# Person detection may use at most about a fifth of one camera's time on a slow server.
MAX_TIME_SHARE = 0.2
MOTION_PIXEL_DELTA = 14
MOTION_MIN_SHARE = 0.004
# A name is changed or removed only after this many face checks in a row disagree with it.
NAME_CHANGE_CHECKS = 3
# Two people this close may have been swapped by the tracker, so neither keeps a name.
CROSSING_IOU = 0.3
# A face under this detector score must sit on a person, when it is large enough for the person
# model to be reliable (share of the long side of the frame).
WEAK_FACE_SCORE = 0.80
WEAK_FACE_MIN_SHARE = 0.028


@dataclass
class PersonTrack:
    id: str
    bbox: Box
    last_seen: float
    velocity: tuple[float, float] = (0.0, 0.0)
    person_id: Optional[str] = None
    disagreeing: int = 0

    def name(self, person_id: Optional[str]) -> None:
        self.person_id, self.disagreeing = person_id, 0

    def check(self, person_id: Optional[str]) -> bool:
        """Apply one face check (None: a clear face that was not recognised). True when it names this person."""
        if person_id == self.person_id or self.person_id is None:
            self.name(person_id)
        else:
            self.disagreeing += 1
            if self.disagreeing >= NAME_CHANGE_CHECKS:
                self.name(person_id)
        return person_id is not None and self.person_id == person_id

    def predicted(self, now: float) -> Box:
        dt = min(max(now - self.last_seen, 0.0), 1.0)
        x, y, w, h = self.bbox
        return int(x + self.velocity[0] * dt), int(y + self.velocity[1] * dt), w, h

    def move(self, bbox: Box, now: float) -> None:
        dt = now - self.last_seen
        if dt > 0:
            old, new = _centre(self.bbox), _centre(bbox)
            self.velocity = ((new[0] - old[0]) / dt, (new[1] - old[1]) / dt)
        self.bbox, self.last_seen = bbox, now


def _centre(b: Box) -> tuple[float, float]:
    return b[0] + b[2] / 2, b[1] + b[3] / 2


def face_on_person(face: Box, person: Box) -> bool:
    """The face centre is inside the person box, with some room for movement between the two checks."""
    cx, cy = _centre(face)
    x, y, w, h = person
    return x - 0.15 * w <= cx <= x + 1.15 * w and y - 0.15 * h <= cy <= y + h


def face_belongs_to(face: Box, person: Box) -> bool:
    """Stricter than face_on_person: a face low on a body is usually somebody standing in front."""
    if not face_on_person(face, person):
        return False
    _x, y, _w, h = person
    close_up = h < 2.5 * face[3]
    return close_up or _centre(face)[1] <= y + 0.5 * h


class PersonTracker:
    def __init__(self) -> None:
        self.tracks: dict[str, PersonTrack] = {}
        self._last_run = float("-inf")
        self._interval = MOVING_INTERVAL_SEC
        self._thumb: Optional[np.ndarray] = None
        self._boxes: list[Box] = []

    def due(self, img: np.ndarray, now: float) -> bool:
        waited = now - self._last_run
        if waited < self._interval:
            return False
        return waited >= STILL_INTERVAL_SEC or self._moved(img)

    def _moved(self, img: np.ndarray) -> bool:
        if self._thumb is None:
            return True
        delta = cv2.absdiff(_thumbnail(img), self._thumb)
        return float((delta > MOTION_PIXEL_DELTA).mean()) >= MOTION_MIN_SHARE

    def ready(self, now: float) -> bool:
        """The detector may run again without using more than its share of time."""
        return now - self._last_run >= self._interval

    def update(self, boxes: list[PersonBox], img: np.ndarray, now: float, took: float = 0.0) -> None:
        self._last_run = now
        self._boxes = [b for b, _score in boxes]
        self._interval = max(MOVING_INTERVAL_SEC, took / MAX_TIME_SHARE)
        self._thumb = _thumbnail(img)
        free = dict(self.tracks)
        strong = [b for b, score in boxes if score >= NEW_PERSON_SCORE]
        weak = [b for b, score in boxes if score < NEW_PERSON_SCORE]
        for bbox in self._match(strong, free, now):
            track = PersonTrack(uuid.uuid4().hex[:14], bbox, now)
            self.tracks[track.id] = track
        self._match(weak, free, now)
        ttl = max(TRACK_TTL_SEC, 2.5 * self._interval)
        self.tracks = {tid: t for tid, t in self.tracks.items() if now - t.last_seen <= ttl}
        current = self.current()
        for i, a in enumerate(current):
            for b in current[i + 1 :]:
                if iou(a.bbox, b.bbox) >= CROSSING_IOU:
                    a.name(None)
                    b.name(None)

    def _match(self, boxes: list[Box], free: dict[str, PersonTrack], now: float) -> list[Box]:
        """Greedy IoU match against predicted positions. Returns the boxes left over."""
        pairs = sorted(
            ((iou(b, t.predicted(now)), i, tid) for i, b in enumerate(boxes) for tid, t in free.items()), reverse=True
        )
        done: set[int] = set()
        for score, i, tid in pairs:
            if score < MATCH_IOU:
                break
            if i in done or tid not in free:
                continue
            free.pop(tid).move(boxes[i], now)
            done.add(i)
        return [b for i, b in enumerate(boxes) if i not in done]

    def current(self) -> list[PersonTrack]:
        """People seen in the latest search."""
        return [t for t in self.tracks.values() if t.last_seen == self._last_run]

    def supports(self, face: Box) -> bool:
        """Even a weak person box is enough to keep a face."""
        return any(face_on_person(face, box) for box in self._boxes)

    def link(self, faces: list[dict], name_for: Callable[[Optional[str]], Optional[str]], now: float) -> list[dict]:
        """Put face results on people, and return the people whose face is not visible now.

        A name comes only from a recognised face. It stays through a single bad look, and changes
        after NAME_CHANGE_CHECKS face checks in a row disagree.
        """
        # Boxes from a detector that stopped answering must not stay on screen.
        if now - self._last_run > STILL_INTERVAL_SEC + 2.5 * self._interval:
            return []
        people = self.current()
        with_face: set[str] = set()
        for face in faces:
            owners = [t for t in people if face_belongs_to(tuple(face["bbox"]), t.bbox)]
            with_face.update(t.id for t in owners)
            if len(owners) != 1:
                continue
            if face["label"] == "KNOWN":
                if owners[0].check(face["personId"]):
                    for other in people:
                        if other is not owners[0] and other.person_id == face["personId"]:
                            other.name(None)
            elif face["label"] in ("UNKNOWN", "UNCERTAIN"):
                owners[0].check(None)
        return [
            {
                "trackId": f"person-{t.id}",
                "bbox": list(t.bbox),
                "label": "PERSON",
                "personId": t.person_id,
                "personName": name_for(t.person_id),
                "similarity": None,
                "quality": 0.0,
            }
            for t in people
            if t.id not in with_face
        ]


def is_weak_face(bbox: Box, score: float, frame_shape: tuple[int, ...]) -> bool:
    return score < WEAK_FACE_SCORE and min(bbox[2], bbox[3]) >= WEAK_FACE_MIN_SHARE * max(frame_shape[:2])


def _thumbnail(img: np.ndarray) -> np.ndarray:
    small = cv2.resize(img, (96, 54), interpolation=cv2.INTER_AREA)
    return cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)

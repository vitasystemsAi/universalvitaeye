"""Tells whether an unregistered face was already seen today, so one person is shown once.

Each organization has its own short memory, shared by all its cameras. It lives in RAM only: nothing
here is written to disk, and a restart simply starts new groups. A key is random and says nothing
about the face.
"""
from __future__ import annotations

import threading
import time
import uuid
from collections import OrderedDict
from dataclasses import dataclass
from typing import Optional

import numpy as np

# Stricter than the live "known" limit. Two cards for one person is a smaller mistake than hiding a
# stranger behind somebody else's card.
SAME_FACE = 0.5
KEEP_SEC = 24 * 3600
MAX_GROUPS = 3000
# The stored face stops moving after this many sightings, so a group cannot drift to another person.
MAX_SAMPLES = 8


@dataclass
class _Group:
    face: np.ndarray  # unit mean of the sightings
    samples: int
    last_seen: float


class FaceGroups:
    def __init__(self) -> None:
        self._orgs: dict[str, OrderedDict[str, _Group]] = {}
        self._lock = threading.Lock()

    def key_for(self, organization_id: str, face: Optional[np.ndarray], now: Optional[float] = None) -> Optional[str]:
        """The key of the person this face belongs to; a new key when nobody seen so far is close enough."""
        if face is None:
            return None
        norm = float(np.linalg.norm(face))
        if not np.isfinite(norm) or norm == 0:
            return None
        face = (face / norm).astype(np.float32)
        now = time.time() if now is None else now
        with self._lock:
            groups = self._orgs.setdefault(organization_id, OrderedDict())
            # Ordered by last sighting, so the oldest are always first.
            while groups and next(iter(groups.values())).last_seen < now - KEEP_SEC:
                groups.popitem(last=False)
            if groups:
                keys = list(groups)
                scores = np.stack([groups[k].face for k in keys]) @ face
                best = int(np.argmax(scores))
                if float(scores[best]) >= SAME_FACE:
                    key = keys[best]
                    self._add(groups[key], face, now)
                    groups.move_to_end(key)
                    return key
            key = uuid.uuid4().hex
            groups[key] = _Group(face, 1, now)
            while len(groups) > MAX_GROUPS:
                groups.popitem(last=False)
            return key

    @staticmethod
    def _add(group: _Group, face: np.ndarray, now: float) -> None:
        group.last_seen = max(group.last_seen, now)
        if group.samples >= MAX_SAMPLES:
            return
        mean = group.face * group.samples + face
        group.face = (mean / float(np.linalg.norm(mean))).astype(np.float32)
        group.samples += 1

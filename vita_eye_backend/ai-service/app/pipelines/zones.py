"""Per-camera detection areas.

A zone is a polygon in normalised frame coordinates (0..1). Detection runs only on the part of the
frame that holds the zones, and a face counts only when the centre of its box lies inside one.
Cropping first also gives distant faces in the area more pixels before the detector's size cap.
"""
from __future__ import annotations

from typing import Optional, Sequence

import numpy as np

Zone = Sequence[Sequence[float]]

# Padding around the zones' bounding box, as a fraction of the frame, so a face on the zone edge
# is still seen whole by the detector.
CROP_MARGIN = 0.06
# A crop this close to the whole frame is not worth the copy.
FULL_FRAME_SHARE = 0.92


def crop_window(shape: tuple[int, ...], zones: Optional[Sequence[Zone]]) -> Optional[tuple[int, int, int, int]]:
    """Pixel window (x0, y0, x1, y1) that contains every zone plus a margin; None for the full frame."""
    if not zones:
        return None
    height, width = shape[:2]
    xs = [float(p[0]) for zone in zones for p in zone]
    ys = [float(p[1]) for zone in zones for p in zone]
    x0 = max(0.0, min(xs) - CROP_MARGIN)
    y0 = max(0.0, min(ys) - CROP_MARGIN)
    x1 = min(1.0, max(xs) + CROP_MARGIN)
    y1 = min(1.0, max(ys) + CROP_MARGIN)
    if (x1 - x0) * (y1 - y0) >= FULL_FRAME_SHARE:
        return None
    left, top = int(x0 * width), int(y0 * height)
    right, bottom = max(left + 1, int(round(x1 * width))), max(top + 1, int(round(y1 * height)))
    return left, top, right, bottom


def _inside(zone: Zone, x: float, y: float) -> bool:
    """Even-odd ray casting; points on an edge may fall either way."""
    inside = False
    count = len(zone)
    for i in range(count):
        ax, ay = float(zone[i][0]), float(zone[i][1])
        bx, by = float(zone[i - 1][0]), float(zone[i - 1][1])
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
            inside = not inside
    return inside


def face_in_zones(zones: Optional[Sequence[Zone]], bbox: tuple[int, int, int, int], shape: tuple[int, ...]) -> bool:
    if not zones:
        return True
    height, width = shape[:2]
    x, y, w, h = bbox
    cx, cy = (x + w / 2.0) / width, (y + h / 2.0) / height
    return any(_inside(zone, cx, cy) for zone in zones)


def shift_row(row: np.ndarray, dx: int, dy: int) -> None:
    """Move a YuNet row from crop to frame coordinates in place (x/y and the five landmarks)."""
    row[[0, 4, 6, 8, 10, 12]] += dx
    row[[1, 5, 7, 9, 11, 13]] += dy

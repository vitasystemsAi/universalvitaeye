"""End-to-end frame processing: detect -> quality -> embed -> match -> track -> temporal decision."""
from __future__ import annotations

import base64
import threading
import time
from datetime import datetime, timezone
from typing import Optional, Sequence

import cv2
import numpy as np

from app.models.schemas import Policy
from app.pipelines.classifier import classify, resolve_uncertain
from app.pipelines.tracker import CameraTracker, Decision, Observation, Track
from app.pipelines.zones import Zone, crop_window, face_in_zones, shift_row
from app.services.face_engine import DetectedFace, FaceEngine, _merge_faces
from app.services.gallery import Gallery, GalleryStore

# Live wall labels for a one-frame glance (no track yet / outside the alert zone).
_LIVE_LABELS = {
    "KNOWN": "Registered",
    "UNKNOWN": "Unrecognized",
    "UNCERTAIN": "Uncertain",
    "LOW_QUALITY": "Low quality",
    "PENDING": "Verifying…",
}


SCENE_MAX_SIDE = 1920
CLOSEUP_SIZE = 480
CLOSEUP_CONTEXT = 1.9  # crop side as a multiple of the face box: whole head, hair and chin
# Earlier embeddings of the same track averaged into the gallery probe. One CCTV frame is noisy;
# the fused probe separates lookalikes in a large gallery far better.
FUSE_FRAMES = 4
# An earlier embedding this far from the current face is not the same person (swapped track).
FUSE_AGREE = 0.5


def track_probe(track: Track, embedding: np.ndarray, quality: float, now: float, policy: Policy) -> np.ndarray:
    """Quality-weighted mean of this face and its recent agreeing embeddings on the track."""
    vectors, weights = [embedding], [max(quality, 0.05)]
    for obs in reversed(track.observations):
        if len(vectors) > FUSE_FRAMES:
            break
        if obs.embedding is None or now - obs.t > policy.temporal_window_sec:
            continue
        if float(obs.embedding @ embedding) < FUSE_AGREE:
            continue
        vectors.append(obs.embedding)
        weights.append(max(obs.quality, 0.05))
    if len(vectors) == 1:
        return embedding
    fused = np.average(np.vstack(vectors), axis=0, weights=np.asarray(weights, dtype=np.float32))
    norm = float(np.linalg.norm(fused))
    return (fused / norm).astype(np.float32) if norm > 0 else embedding


def _encode(img: np.ndarray, quality: int) -> bytes:
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, quality])
    return buf.tobytes() if ok else b""


def _scene_jpeg(img: np.ndarray, bbox: tuple[int, int, int, int]) -> bytes:
    """Full frame with the detected face outlined, capped at SCENE_MAX_SIDE."""
    h, w = img.shape[:2]
    scale = min(1.0, SCENE_MAX_SIDE / max(h, w))
    scene = cv2.resize(img, (round(w * scale), round(h * scale)), interpolation=cv2.INTER_AREA) if scale < 1 else img.copy()
    x, y, bw, bh = (round(v * scale) for v in bbox)
    thickness = max(2, round(max(scene.shape[:2]) / 400))
    cv2.rectangle(scene, (x, y), (x + bw, y + bh), (0, 200, 255), thickness, cv2.LINE_AA)
    return _encode(scene, 85)


def _closeup_jpeg(img: np.ndarray, bbox: tuple[int, int, int, int]) -> bytes:
    """Square zoomed crop centred on the face, resized to CLOSEUP_SIZE; never stretched."""
    h, w = img.shape[:2]
    x, y, bw, bh = bbox
    side = min(round(max(bw, bh) * CLOSEUP_CONTEXT), w, h)
    cx, cy = x + bw / 2, y + bh / 2
    x0 = int(min(max(cx - side / 2, 0), w - side))
    y0 = int(min(max(cy - side / 2, 0), h - side))
    crop = img[y0 : y0 + side, x0 : x0 + side]
    if side < CLOSEUP_SIZE:
        crop = cv2.resize(crop, (CLOSEUP_SIZE, CLOSEUP_SIZE), interpolation=cv2.INTER_CUBIC)
        blur = cv2.GaussianBlur(crop, (0, 0), 1.2)
        crop = cv2.addWeighted(crop, 1.4, blur, -0.4, 0)
    elif side > CLOSEUP_SIZE:
        crop = cv2.resize(crop, (CLOSEUP_SIZE, CLOSEUP_SIZE), interpolation=cv2.INTER_AREA)
    return _encode(crop, 92)


class RecognitionPipeline:
    def __init__(self, engine: FaceEngine, galleries: GalleryStore):
        self.engine = engine
        self.galleries = galleries
        self._trackers: dict[str, CameraTracker] = {}
        self._locks: dict[str, threading.Lock] = {}
        self._guard = threading.Lock()

    def _camera(self, camera_id: str) -> tuple[CameraTracker, threading.Lock]:
        with self._guard:
            if camera_id not in self._trackers:
                self._trackers[camera_id] = CameraTracker()
                self._locks[camera_id] = threading.Lock()
            return self._trackers[camera_id], self._locks[camera_id]

    def reset_camera(self, camera_id: str) -> None:
        with self._guard:
            self._trackers.pop(camera_id, None)
            self._locks.pop(camera_id, None)

    def process(
        self,
        img: np.ndarray,
        organization_id: str,
        camera_id: str,
        gallery_version: str,
        policy: Policy,
        now: Optional[float] = None,
        zones: Optional[Sequence[Zone]] = None,
    ) -> dict:
        now = time.time() if now is None else now
        gallery = self.galleries.get(organization_id, gallery_version)
        tracker, lock = self._camera(camera_id)

        with self.engine.slot():
            # Full-frame detect so the live wall can label every visible person. Zones only gate
            # which faces create alerts — a tight doorway zone must not hide lobby faces.
            faces = self._detect_faces(img, policy, zones)
            analysed = []
            for f in faces:
                aligned, q = self.engine.analyse(img, f, policy.min_face_size, policy.min_detection_score)
                ok = q.identifiable(policy.min_face_size, policy.min_detection_score)
                emb = self.engine.embed_aligned(aligned, f) if ok else None
                analysed.append((f, q, ok, emb))

        face_results = []
        events = []
        shape = img.shape
        with lock:
            for gone in tracker.expire(now, policy):
                decision = tracker.finalize(gone, policy)
                if decision:
                    decision = self._confirm_uncertain(gone, decision, gallery, policy)
                    events.append(self._event(gone, decision, gone.last_seen, policy))

            in_zone = [row for row in analysed if face_in_zones(zones, row[0].bbox, shape)]
            out_zone = [row for row in analysed if not face_in_zones(zones, row[0].bbox, shape)]

            tracks = tracker.assign(
                [f.bbox for f, *_ in in_zone],
                now,
                policy,
                [emb if ok else None for (_, _, ok, emb) in in_zone],
            )
            matched = []
            for (f, q, ok, emb), track in zip(in_zone, tracks):
                probe = track_probe(track, emb, q.score, now, policy) if emb is not None else None
                person_id, best, second = gallery.match(probe) if probe is not None else (None, None, None)
                label = classify(ok, best, second, policy, gallery.person_count)
                matched.append(
                    {
                        "face": f,
                        "quality": q,
                        "ok": ok,
                        "embedding": emb,
                        "track": track,
                        "person_id": person_id,
                        "best": best,
                        "label": label,
                    }
                )
            # One registered person cannot be two faces in the same frame. The stronger face
            # keeps the name; the other is left uncertain instead of borrowing it.
            claimed: dict[str, int] = {}
            for index, item in enumerate(matched):
                person_id = item["person_id"]
                if item["label"] != "KNOWN" or not person_id:
                    continue
                previous = claimed.get(person_id)
                score = item["best"] if item["best"] is not None else -1.0
                if previous is None:
                    claimed[person_id] = index
                    continue
                previous_score = matched[previous]["best"] if matched[previous]["best"] is not None else -1.0
                loser = previous if score >= previous_score else index
                if score >= previous_score:
                    claimed[person_id] = index
                matched[loser]["label"] = "UNCERTAIN"
                matched[loser]["person_id"] = None

            for item in matched:
                f = item["face"]
                q = item["quality"]
                label = item["label"]
                track = item["track"]
                person_id = item["person_id"] if label == "KNOWN" else None
                track.observations.append(
                    Observation(
                        t=now,
                        label=label,
                        person_id=person_id,
                        similarity=item["best"],
                        quality=q.score,
                        embedding=item["embedding"],
                    )
                )
                if policy.capture_evidence and item["ok"] and label != "KNOWN" and q.score > track.best_quality:
                    # Keep a reference only; JPEG encoding is deferred until an event is emitted.
                    track.best_quality = q.score
                    track.evidence_frame = img
                    track.evidence_bbox = f.bbox

                decision = tracker.evaluate(track, policy, now)
                if decision:
                    decision = self._confirm_uncertain(track, decision, gallery, policy)
                    events.append(self._event(track, decision, now, policy))

                display, disp_person, disp_sim = track.display_label()
                # Show Unrecognized on the live box as soon as the track majority says so.
                # Event emit still waits for the unknown frame floor inside the tracker.
                if display != "KNOWN":
                    disp_person = None
                face_results.append(
                    self._face_payload(
                        track.id,
                        f.bbox,
                        display,
                        disp_person,
                        gallery,
                        disp_sim,
                        q.score,
                    )
                )

            # People outside the alert zone still get a live label (Registered / Suspended /
            # Unrecognized) so the wall always indicates who is on camera.
            for f, q, ok, emb in out_zone:
                person_id, best, second = gallery.match(emb) if emb is not None else (None, None, None)
                label = classify(ok, best, second, policy, gallery.person_count)
                pid = person_id if label == "KNOWN" else None
                face_results.append(
                    self._face_payload(
                        f"viz-{int(f.bbox[0])}-{int(f.bbox[1])}-{int(f.bbox[2])}-{int(f.bbox[3])}",
                        f.bbox,
                        label,
                        pid,
                        gallery,
                        best,
                        q.score,
                    )
                )

        h, w = img.shape[:2]
        return {"faces": face_results, "events": events, "frameSize": [w, h], "modelVersion": self.engine.model_version}

    def _face_payload(
        self,
        track_id: str,
        bbox: tuple[int, int, int, int],
        display: str,
        person_id: Optional[str],
        gallery: Gallery,
        similarity: Optional[float],
        quality: float,
    ) -> dict:
        known = display == "KNOWN" and person_id
        return {
            "trackId": track_id,
            "bbox": list(bbox),
            "label": display,
            "personId": person_id if known else None,
            "personName": gallery.name_for(person_id) if known else None,
            "personStatus": gallery.status_for(person_id) if known else None,
            "similarity": None if similarity is None else round(float(similarity), 4),
            "quality": round(quality, 4),
            "caption": self._caption(display, gallery.name_for(person_id) if known else None, gallery.status_for(person_id) if known else None),
        }

    @staticmethod
    def _caption(label: str, person_name: Optional[str], person_status: Optional[str]) -> str:
        if label == "KNOWN" and person_name:
            if person_status == "SUSPENDED":
                return f"{person_name} · Suspended"
            if person_status == "INACTIVE":
                return f"{person_name} · Inactive"
            return person_name
        return _LIVE_LABELS.get(label, label)

    def _confirm_uncertain(self, track: Track, decision: Decision, gallery: Gallery, policy: Policy) -> Decision:
        """Re-check Uncertain against the gallery within the same frame budget.

        Clear enrolled hit → KNOWN (drops off Unknown Alerts). Otherwise → UNKNOWN.
        """
        if decision.event_type != "UNCERTAIN":
            return decision
        embs = [o.embedding for o in track.observations if o.embedding is not None]
        if not embs:
            return Decision("UNKNOWN", None, decision.confidence, decision.quality, decision.frames_observed)
        weights = np.asarray([max(o.quality, 0.05) for o in track.observations if o.embedding is not None], dtype=np.float32)
        fused = np.average(np.vstack(embs), axis=0, weights=weights)
        norm = float(np.linalg.norm(fused))
        probe = (fused / norm).astype(np.float32) if norm > 0 else embs[-1]
        person_id, best, second = gallery.match(probe)
        label, pid, conf = resolve_uncertain(person_id, best, second, policy, gallery.person_count)
        return Decision(label, pid, conf, decision.quality, decision.frames_observed)

    def _detect_faces(self, img: np.ndarray, policy: Policy, zones: Optional[Sequence[Zone]]) -> list[DetectedFace]:
        """Detect everyone in the picture; optionally merge a zone crop for distant doorway faces."""
        faces = self.engine.detect(img, policy.min_detection_score)
        window = crop_window(img.shape, zones)
        if window is None:
            return faces
        x0, y0, x1, y1 = window
        # Skip a second pass when the zone already covers almost the whole frame.
        if (x1 - x0) * (y1 - y0) >= 0.85 * img.shape[0] * img.shape[1]:
            return faces
        cropped = self.engine.detect(np.ascontiguousarray(img[y0:y1, x0:x1]), policy.min_detection_score)
        for face in cropped:
            shift_row(face.row, x0, y0)
        return _merge_faces(faces, cropped)

    def _event(self, track: Track, decision: Decision, at: float, policy: Policy) -> dict:
        scene = face = None
        if policy.capture_evidence and decision.event_type != "KNOWN" and track.evidence_frame is not None and track.evidence_bbox is not None:
            scene = base64.b64encode(_scene_jpeg(track.evidence_frame, track.evidence_bbox)).decode()
            face = base64.b64encode(_closeup_jpeg(track.evidence_frame, track.evidence_bbox)).decode()
        track.evidence_frame = None
        track.evidence_bbox = None
        return {
            "trackId": track.id,
            "eventType": decision.event_type,
            "personId": decision.person_id,
            "confidence": None if decision.confidence is None else round(decision.confidence, 4),
            "quality": round(decision.quality, 4),
            "framesObserved": decision.frames_observed,
            "timestamp": datetime.fromtimestamp(at, tz=timezone.utc).isoformat(),
            "modelVersion": self.engine.model_version,
            "evidenceJpegB64": scene,
            "evidenceFaceJpegB64": face,
        }

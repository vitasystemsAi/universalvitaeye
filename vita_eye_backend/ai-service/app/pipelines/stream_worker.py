"""Network camera ingestion (RTSP / ONVIF RTSP profiles / HTTP MJPEG).

One daemon thread per camera. Each worker keeps only the latest frame (grab/retrieve), samples
at the configured rate, reconnects with exponential backoff and reports health to the backend.
A failing camera never blocks other workers; inference concurrency is bounded by FaceEngine.
"""
from __future__ import annotations

import logging
import os
import queue
import threading
import time
from dataclasses import dataclass
from typing import Callable, Optional

import cv2

from app.models.schemas import Policy
from app.pipelines.capture import open_working_capture, public_stream_url
from app.pipelines.recognition import RecognitionPipeline
from app.services.backend_client import BackendClient

log = logging.getLogger("vita.stream")

# Keep FFmpeg from waiting indefinitely on unreachable RTSP sources.
os.environ.setdefault(
    "OPENCV_FFMPEG_CAPTURE_OPTIONS",
    "rtsp_transport;tcp|stimeout;5000000|max_delay;0|reorder_queue_size;0|analyzeduration;0|probesize;32768|fflags;nobuffer|flags;low_delay|flush_packets;1",
)
MAX_BACKOFF_SEC = 60
HEARTBEAT_SEC = 20
GALLERY_POLL_SEC = 60
# (longest edge, JPEG quality), lightest first. The worker climbs while uploads are quick and
# steps down when the link to the backend is slow, so a weak site uplink stays live.
PREVIEW_LEVELS = ((720, 46), (960, 70), (1280, 82))
PREVIEW_START_LEVEL = 1
PREVIEW_FAST_SEC = 0.15
PREVIEW_SLOW_SEC = 0.4
PREVIEW_CLIMB_AFTER = 20
PREVIEW_CLIMB_AFTER_MAX = 1280
PREVIEW_INTERVAL_SEC = 0.08
PREVIEW_PROBE_SEC = 1.0
# A still picture with nobody in it is only searched this often, which leaves the CPU to cameras where somebody moves.
STILL_CHECK_SEC = 1.0
MOTION_SIZE = (192, 108)
MOTION_PIXEL_DELTA = 12
MOTION_MIN_SHARE = 0.001
FRAME_WAIT_SEC = 1.0
MAX_WAITING_REPORTS = 50


def redact(url: str) -> str:
    if "@" not in url:
        return url
    scheme, _, rest = url.partition("://")
    return f"{scheme}://***@{rest.split('@', 1)[1]}"


class LatestFrame:
    """Hands over the newest picture. The reader converts a frame only when somebody is waiting for one,
    because converting every frame of a large stream takes the CPU that recognition needs."""

    def __init__(self) -> None:
        self._ready = threading.Condition()
        self._waiting = 0
        self._count = 0
        self._frame = None
        self._at = 0.0

    def wanted(self) -> bool:
        return self._waiting > 0

    def put(self, frame) -> None:
        with self._ready:
            self._frame, self._at = frame, time.time()
            self._count += 1
            self._ready.notify_all()

    def next(self, timeout: float = FRAME_WAIT_SEC):
        """(frame, time) of the next picture from the camera, or None. Callers must not draw on it."""
        with self._ready:
            seen = self._count
            self._waiting += 1
            try:
                return (self._frame, self._at) if self._ready.wait_for(lambda: self._count != seen, timeout) else None
            finally:
                self._waiting -= 1


class MotionGate:
    def __init__(self) -> None:
        self._last = None
        self._checked = float("-inf")

    def should_search(self, frame, now: float, watching: bool) -> bool:
        small = cv2.cvtColor(cv2.resize(frame, MOTION_SIZE, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
        moved = self._last is None or float((cv2.absdiff(small, self._last) > MOTION_PIXEL_DELTA).mean()) >= MOTION_MIN_SHARE
        if not (moved or watching or now - self._checked >= STILL_CHECK_SEC):
            return False
        self._last, self._checked = small, now
        return True


class PreviewQuality:
    """Picks the preview level from how long recent uploads took."""

    def __init__(self) -> None:
        self.level = PREVIEW_START_LEVEL
        self._fast = 0
        self._climb_after = PREVIEW_CLIMB_AFTER

    def current(self) -> tuple[int, int]:
        return PREVIEW_LEVELS[self.level]

    def record(self, seconds: float) -> None:
        if seconds >= PREVIEW_SLOW_SEC:
            self._fast = 0
            if self.level > 0:
                self.level -= 1
                # Wait longer before retrying a level the link could not carry.
                self._climb_after = min(self._climb_after * 2, PREVIEW_CLIMB_AFTER_MAX)
        elif seconds > PREVIEW_FAST_SEC:
            self._fast = 0
        elif self.level < len(PREVIEW_LEVELS) - 1:
            self._fast += 1
            if self._fast >= self._climb_after:
                self._fast = 0
                self.level += 1


def preview_jpeg(
    frame, faces: list[dict], max_edge: int = PREVIEW_LEVELS[-1][0], quality: int = PREVIEW_LEVELS[-1][1]
) -> Optional[tuple[bytes, list[int], list[dict]]]:
    """Downscale a frame for the monitoring wall and scale face boxes to match."""
    height, width = frame.shape[:2]
    scale = min(1.0, max_edge / max(height, width))
    image = frame
    if scale < 1:
        image = cv2.resize(frame, (max(1, round(width * scale)), max(1, round(height * scale))), interpolation=cv2.INTER_AREA)
    ok, buf = cv2.imencode(".jpg", image, [int(cv2.IMWRITE_JPEG_QUALITY), quality])
    if not ok:
        return None
    scaled: list[dict] = []
    for face in faces:
        scaled.append({
            **face,
            "bbox": [round(float(v) * scale, 1) for v in face["bbox"]],
            "personName": face.get("personName"),
        })
    return buf.tobytes(), [int(image.shape[1]), int(image.shape[0])], scaled


def test_stream(url: str) -> dict:
    cap, resolved, error = open_working_capture(url)
    if cap is None:
        return {"ok": False, "error": error or "Unable to connect to stream"}
    try:
        ok, frame = cap.read()
        if not ok or frame is None:
            return {"ok": False, "error": "Stream opened but no frame could be read"}
        height, width = frame.shape[:2]
        result = {"ok": True, "width": int(width), "height": int(height)}
        opened = public_stream_url(resolved or url)
        if opened != public_stream_url(url):
            result["streamUrl"] = opened
        return result
    finally:
        cap.release()


@dataclass
class StreamConfig:
    camera_id: str
    organization_id: str
    url: str
    sampling_fps: float
    gallery_version: str
    policy: Policy


class StreamWorker(threading.Thread):
    def __init__(
        self,
        cfg: StreamConfig,
        pipeline: RecognitionPipeline,
        backend: BackendClient,
        gallery_version_probe: Callable[[str, str], Optional[str]],
    ):
        super().__init__(name=f"stream-{cfg.camera_id[:8]}", daemon=True)
        self.cfg = cfg
        self.pipeline = pipeline
        self.backend = backend
        self.probe = gallery_version_probe
        self._stop_event = threading.Event()
        self.status = "STARTING"
        self.error: Optional[str] = None
        self.frames_processed = 0
        self.events_sent = 0
        self.last_frame_at: Optional[float] = None
        self._last_gallery_poll = 0.0
        self._preview_viewers = 0
        self._last_preview = 0.0
        self._preview_busy = threading.Lock()
        self._preview_quality = PreviewQuality()
        self._marks: list[dict] = []
        self._marks_lock = threading.Lock()
        self._motion = MotionGate()
        self._reports: queue.Queue = queue.Queue(MAX_WAITING_REPORTS)

    def stop(self) -> None:
        self._stop_event.set()

    def update_policy(self, policy: Policy, gallery_version: str) -> None:
        self.cfg.policy = policy
        self.cfg.gallery_version = gallery_version

    def _set_status(self, status: str, error: Optional[str] = None) -> None:
        changed = status != self.status or error != self.error
        self.status, self.error = status, error
        if changed:
            self.backend.post_camera_status(self.cfg.camera_id, status, error, self.cfg.organization_id)

    def info(self) -> dict:
        return {
            "cameraId": self.cfg.camera_id,
            "organizationId": self.cfg.organization_id,
            "status": self.status,
            "error": self.error,
            "samplingFps": self.cfg.sampling_fps,
            "framesProcessed": self.frames_processed,
            "eventsSent": self.events_sent,
            "lastFrameAt": self.last_frame_at,
        }

    def _report_loop(self) -> None:
        """Sends results in order, apart from recognition, so a slow save does not cost frames."""
        while True:
            result = self._reports.get()
            if result is None:
                return
            self._deliver(result)

    def run(self) -> None:
        threading.Thread(target=self._report_loop, name=f"report-{self.cfg.camera_id[:8]}", daemon=True).start()
        try:
            self._run()
        finally:
            try:
                self._reports.put(None, timeout=30)
            except queue.Full:
                log.error("Camera %s: results could not be delivered before stopping", self.cfg.camera_id)

    def _run(self) -> None:
        backoff = 2.0
        while not self._stop_event.is_set():
            cap, resolved, error = open_working_capture(self.cfg.url)
            if cap is None:
                self._set_status("ERROR", error or "Unable to connect to stream")
                log.warning("Camera %s: %s (%s); retry in %.0fs", self.cfg.camera_id, error or "connect failed", redact(self.cfg.url), backoff)
                self._stop_event.wait(backoff)
                backoff = min(backoff * 2, MAX_BACKOFF_SEC)
                continue
            if resolved != self.cfg.url:
                log.info("Camera %s: video feed is %s", self.cfg.camera_id, redact(resolved))
                self.cfg.url = resolved

            backoff = 2.0
            self._set_status("ONLINE")
            last_heartbeat = time.time()
            interval = 1.0 / max(self.cfg.sampling_fps, 0.1)
            next_sample = 0.0
            latest = LatestFrame()
            failure: list[BaseException] = []
            stop_read = threading.Event()
            infer_gate = threading.Lock()

            def reader() -> None:
                try:
                    while not self._stop_event.is_set() and not stop_read.is_set():
                        if not cap.grab():
                            failure.append(ConnectionError("Stream read failed"))
                            return
                        if not latest.wanted():
                            continue
                        ok, frame = cap.retrieve()
                        if not ok or frame is None:
                            failure.append(ConnectionError("Frame decode failed"))
                            return
                        latest.put(frame.copy())
                except Exception as exc:  # noqa: BLE001
                    failure.append(exc)
                finally:
                    try:
                        cap.release()
                    except Exception:  # noqa: BLE001
                        pass

            reader_thread = threading.Thread(target=reader, name=f"read-{self.cfg.camera_id[:8]}", daemon=True)
            reader_thread.start()
            try:
                while not self._stop_event.is_set():
                    if failure or not reader_thread.is_alive():
                        raise failure[0] if failure else ConnectionError("Stream read failed")
                    now = time.time()
                    if self._preview_viewers <= 0 and now - self._last_preview >= PREVIEW_PROBE_SEC:
                        self._last_preview = now
                        self._preview_viewers = self.backend.post_preview(self.cfg.camera_id, self.cfg.organization_id)
                    want_preview = (
                        self._preview_viewers > 0
                        and now - self._last_preview >= PREVIEW_INTERVAL_SEC
                        and not self._preview_busy.locked()
                    )
                    want_infer = now >= next_sample and not infer_gate.locked()
                    if want_infer and infer_gate.acquire(blocking=False):
                        next_sample = now + interval

                        def recognize(source=latest) -> None:
                            try:
                                # Anything that waits for the backend happens before a model is taken.
                                self._refresh_gallery(time.time())
                                # Wait for a free model first and take the picture after that. The other way
                                # round, a busy server recognises a picture that is already old.
                                with self.pipeline.engine.slot():
                                    taken = source.next(0.3)
                                    if taken and self._motion.should_search(*taken, self.pipeline.watching(self.cfg.camera_id)):
                                        self._recognize(*taken)
                            finally:
                                infer_gate.release()

                        threading.Thread(target=recognize, name=f"infer-{self.cfg.camera_id[:8]}", daemon=True).start()
                    if want_preview:
                        taken = latest.next(0.5)
                        if taken:
                            self._publish_latest(taken[0], time.time())
                    if now - last_heartbeat > HEARTBEAT_SEC:
                        self.backend.post_camera_status(self.cfg.camera_id, "ONLINE", None, self.cfg.organization_id)
                        last_heartbeat = now
                    self._stop_event.wait(0.02)
            except Exception as exc:  # noqa: BLE001 - any stream failure triggers reconnect
                log.warning("Camera %s: %s; reconnecting", self.cfg.camera_id, exc)
                self._set_status("ERROR", str(exc)[:200])
                self._stop_event.wait(backoff)
            finally:
                stop_read.set()
                interrupt = getattr(cap, "interrupt", None)
                if callable(interrupt):
                    interrupt()
                reader_thread.join(timeout=9)
        self._set_status("OFFLINE")
        self.pipeline.reset_camera(self.cfg.camera_id)

    def _refresh_gallery(self, now: float) -> None:
        if now - self._last_gallery_poll > GALLERY_POLL_SEC:
            self._last_gallery_poll = now
            latest = self.probe(self.cfg.organization_id, self.cfg.gallery_version)
            if latest:
                self.cfg.gallery_version = latest
        self.pipeline.galleries.get(self.cfg.organization_id, self.cfg.gallery_version)

    def _recognize(self, frame, now: float) -> None:
        try:
            result = self.pipeline.process(
                frame, self.cfg.organization_id, self.cfg.camera_id, self.cfg.gallery_version, self.cfg.policy, now
            )
        except Exception as exc:  # noqa: BLE001
            log.error("Camera %s: recognition failed: %s", self.cfg.camera_id, exc)
            return
        self.frames_processed += 1
        self.last_frame_at = now
        with self._marks_lock:
            self._marks = list(result.get("faces") or [])
        if result["events"] or result["photos"]:
            try:
                self._reports.put_nowait(result)
            except queue.Full:
                log.error("Camera %s: backend too slow, %d event(s) dropped", self.cfg.camera_id, len(result["events"]))

    def _deliver(self, result: dict) -> None:
        if result["events"]:
            try:
                self.backend.post_detections(
                    {
                        "organizationId": self.cfg.organization_id,
                        "cameraId": self.cfg.camera_id,
                        "events": result["events"],
                    }
                )
                self.events_sent += len(result["events"])
            except Exception as exc:  # noqa: BLE001
                log.error("Camera %s: failed to deliver %d event(s): %s", self.cfg.camera_id, len(result["events"]), exc)
        if result["photos"]:
            try:
                self.backend.post_photos(
                    {"organizationId": self.cfg.organization_id, "cameraId": self.cfg.camera_id, "photos": result["photos"]}
                )
            except Exception as exc:  # noqa: BLE001 - the event keeps its first photo
                log.warning("Camera %s: clearer photo not saved: %s", self.cfg.camera_id, exc)

    def _publish_latest(self, frame, now: float) -> None:
        """Send the newest picture on a steady clock. Face boxes update when recognition finishes."""
        if self._preview_viewers <= 0:
            if now - self._last_preview < PREVIEW_PROBE_SEC:
                return
            self._last_preview = now
            self._preview_viewers = self.backend.post_preview(self.cfg.camera_id, self.cfg.organization_id)
            return
        if now - self._last_preview < PREVIEW_INTERVAL_SEC:
            return
        if not self._preview_busy.acquire(blocking=False):
            return
        self._last_preview = now
        with self._marks_lock:
            marks = [dict(face) for face in self._marks]

        def send(img=frame, overlay=marks) -> None:
            try:
                encoded = preview_jpeg(img, overlay, *self._preview_quality.current())
                if encoded is None:
                    return
                jpeg, size, scaled = encoded
                started = time.monotonic()
                self._preview_viewers = self.backend.post_preview(
                    self.cfg.camera_id, self.cfg.organization_id, jpeg, scaled, size
                )
                self._preview_quality.record(time.monotonic() - started)
            finally:
                self._preview_busy.release()

        threading.Thread(target=send, name=f"preview-{self.cfg.camera_id[:8]}", daemon=True).start()


class StreamManager:
    def __init__(self, pipeline: RecognitionPipeline, backend: BackendClient, max_streams: int):
        self.pipeline = pipeline
        self.backend = backend
        self.max_streams = max_streams
        self._workers: dict[str, StreamWorker] = {}
        self._lock = threading.Lock()

    def _probe(self, organization_id: str, known: str) -> Optional[str]:
        try:
            data = self.backend.fetch_gallery(organization_id, known)
            return str(data["version"]) if data.get("version") else None
        except Exception:  # noqa: BLE001
            return None

    def start(self, cfg: StreamConfig) -> None:
        with self._lock:
            existing = self._workers.get(cfg.camera_id)
            if existing and existing.is_alive():
                existing.stop()
            elif len([w for w in self._workers.values() if w.is_alive()]) >= self.max_streams:
                raise RuntimeError(f"Maximum concurrent streams reached ({self.max_streams})")
            worker = StreamWorker(cfg, self.pipeline, self.backend, self._probe)
            self._workers[cfg.camera_id] = worker
            worker.start()

    def stop(self, camera_id: str) -> bool:
        with self._lock:
            worker = self._workers.pop(camera_id, None)
        if worker:
            worker.stop()
            return True
        return False

    def update_policy(self, organization_id: str, policy: Policy, gallery_version: str) -> int:
        n = 0
        with self._lock:
            for w in self._workers.values():
                if w.cfg.organization_id == organization_id:
                    w.update_policy(policy, gallery_version)
                    n += 1
        return n

    def list(self) -> list[dict]:
        with self._lock:
            return [w.info() for w in self._workers.values()]

    def stop_all(self) -> None:
        with self._lock:
            workers = list(self._workers.values())
            self._workers.clear()
        for w in workers:
            w.stop()

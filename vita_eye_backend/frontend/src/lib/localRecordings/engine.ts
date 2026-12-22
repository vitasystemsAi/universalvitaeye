import type { FaceLabel, FrameFace } from '@/lib/types';
import { pruneOlderThan, writeSegment } from './folder';
import { getPreviewSurface } from './surfaces';
import {
  MOTION_TAIL_MS,
  RECORD_FPS,
  SEGMENT_MS,
  timeKey,
  type PaintSource,
  type RecordingMode,
  type RecordingTarget,
} from './types';

const FACE_COLORS: Record<FaceLabel, string> = {
  KNOWN: '#34d399',
  UNKNOWN: '#f87171',
  UNCERTAIN: '#fbbf24',
  LOW_QUALITY: '#8b98b6',
  PENDING: '#60a5fa',
};

/** Fixed encode size — resizing a canvas kills MediaRecorder captureStream tracks. */
const RECORD_WIDTH = 1280;
const RECORD_HEIGHT = 720;

/** Downscaled grayscale sample for cheap frame-to-frame motion scoring. */
const MOTION_W = 64;
const MOTION_H = 36;
/** Mean absolute pixel delta (0–255) that counts as movement. */
const MOTION_THRESHOLD = 14;

/** Restart continuous capture if the recorder stalls. */
const WATCHDOG_MS = 2_000;

function pickMime(): string {
  const options = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  return options.find((type) => MediaRecorder.isTypeSupported(type)) ?? '';
}

function drawFaces(ctx: CanvasRenderingContext2D, faces: FrameFace[], width: number, height: number, mirror: boolean, srcW: number, srcH: number) {
  const sx = width / Math.max(1, srcW);
  const sy = height / Math.max(1, srcH);
  const fs = Math.max(12, width / 55);
  for (const face of faces) {
    const [fx, fy, fw, fh] = face.bbox;
    const x = (mirror ? srcW - fx - fw : fx) * sx;
    const y = fy * sy;
    const w = fw * sx;
    const h = fh * sy;
    const restricted = face.label === 'KNOWN' && (face.personStatus === 'SUSPENDED' || face.personStatus === 'INACTIVE');
    const color = restricted
      ? face.personStatus === 'SUSPENDED'
        ? '#fbbf24'
        : '#94a3b8'
      : FACE_COLORS[face.label];
    const standing = face.personStatus === 'SUSPENDED' ? ' · Suspended' : face.personStatus === 'INACTIVE' ? ' · Inactive' : '';
    const label = face.label === 'KNOWN' && face.personName ? `${face.personName}${standing}` : face.label;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, width / 320);
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = color;
    const textW = Math.max(w, (label.length + 4) * fs * 0.55);
    ctx.fillRect(x, Math.max(0, y - fs * 1.6), textW, fs * 1.5);
    ctx.fillStyle = '#05080f';
    ctx.font = `600 ${fs}px system-ui, sans-serif`;
    ctx.fillText(label, x + fs * 0.3, Math.max(fs * 1.1, y - fs * 0.45));
  }
}

function meanAbsDiff(prev: Float32Array, next: Float32Array): number {
  const n = Math.min(prev.length, next.length);
  if (!n) return 999;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += Math.abs(prev[i] - next[i]);
  return sum / n;
}

export class LocalRecordingEngine {
  private root: FileSystemDirectoryHandle | null = null;
  private retentionDays = 5;
  private mode: RecordingMode = 'continuous';
  private target: RecordingTarget | null = null;
  private source: PaintSource | null = null;
  private video: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private sampleCanvas: HTMLCanvasElement | null = null;
  private recorder: MediaRecorder | null = null;
  private captureStream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private paintTimer: number | null = null;
  private rotateTimer: number | null = null;
  private motionTimer: number | null = null;
  private watchdogTimer: number | null = null;
  private startedAt: Date | null = null;
  private onError: ((message: string) => void) | null = null;
  private onSegment: ((info: { fileName: string; bytes: number; pruned: number }) => void) | null = null;
  private onMotionState: ((active: boolean) => void) | null = null;
  private running = false;
  private capturing = false;
  private rotating = false;
  private lastMotionAt = 0;
  private lastChunkAt = 0;
  private prevGray: Float32Array | null = null;
  private motionActive = false;
  private frameSerial = 0;

  configure(root: FileSystemDirectoryHandle, retentionDays: number, mode: RecordingMode = this.mode) {
    this.root = root;
    this.retentionDays = retentionDays;
    this.mode = mode;
  }

  setMode(mode: RecordingMode) {
    this.mode = mode;
  }

  setHandlers(handlers: {
    onError?: (message: string) => void;
    onSegment?: (info: { fileName: string; bytes: number; pruned: number }) => void;
    onMotionState?: (active: boolean) => void;
  }) {
    this.onError = handlers.onError ?? null;
    this.onSegment = handlers.onSegment ?? null;
    this.onMotionState = handlers.onMotionState ?? null;
  }

  setSource(source: PaintSource | null) {
    this.source = source;
    if (!source?.stream) {
      if (this.video) {
        this.video.srcObject = null;
      }
      return;
    }
    if (!this.video) {
      this.video = document.createElement('video');
      this.video.muted = true;
      this.video.playsInline = true;
    }
    if (this.video.srcObject !== source.stream) {
      this.video.srcObject = source.stream;
      void this.video.play().catch(() => undefined);
    }
  }

  isRecording() {
    return this.running;
  }

  isCapturing() {
    return this.capturing;
  }

  currentTarget() {
    return this.target;
  }

  currentMode() {
    return this.mode;
  }

  startedAtIso() {
    return this.startedAt?.toISOString() ?? null;
  }

  async start(target: RecordingTarget, mode: RecordingMode = this.mode) {
    if (!this.root) throw new Error('Choose a local folder before recording');
    if (this.running) await this.stop();
    this.target = target;
    this.mode = mode;
    this.startedAt = new Date();
    this.running = true;
    this.capturing = false;
    this.rotating = false;
    this.lastMotionAt = 0;
    this.lastChunkAt = 0;
    this.prevGray = null;
    this.motionActive = false;
    this.frameSerial = 0;
    this.ensureCanvas();
    this.startPaintLoop();
    if (this.mode === 'continuous') {
      await this.beginSegment();
      this.startRotateTimer();
      this.startWatchdog();
    } else {
      this.startMotionWatch();
    }
  }

  async stop() {
    this.running = false;
    this.clearTimers();
    await this.finishSegment();
    this.releaseCaptureStream();
    this.capturing = false;
    this.setMotionActive(false);
    this.target = null;
    this.startedAt = null;
    this.prevGray = null;
  }

  private clearTimers() {
    if (this.rotateTimer != null) {
      window.clearInterval(this.rotateTimer);
      this.rotateTimer = null;
    }
    if (this.paintTimer != null) {
      window.clearInterval(this.paintTimer);
      this.paintTimer = null;
    }
    if (this.motionTimer != null) {
      window.clearInterval(this.motionTimer);
      this.motionTimer = null;
    }
    if (this.watchdogTimer != null) {
      window.clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }

  private startRotateTimer() {
    if (this.rotateTimer != null) window.clearInterval(this.rotateTimer);
    this.rotateTimer = window.setInterval(() => {
      void this.rotateSegment();
    }, SEGMENT_MS);
  }

  private startMotionWatch() {
    if (this.motionTimer != null) window.clearInterval(this.motionTimer);
    this.motionTimer = window.setInterval(() => {
      void this.tickMotionGate();
    }, 250);
  }

  private startWatchdog() {
    if (this.watchdogTimer != null) window.clearInterval(this.watchdogTimer);
    this.watchdogTimer = window.setInterval(() => {
      void this.tickWatchdog();
    }, WATCHDOG_MS);
  }

  private async tickWatchdog() {
    if (!this.running || this.mode !== 'continuous' || this.rotating) return;
    const recorderDead = !this.recorder || this.recorder.state === 'inactive';
    const stalled = this.capturing && this.lastChunkAt > 0 && Date.now() - this.lastChunkAt > 8_000;
    if (!this.capturing || recorderDead || stalled) {
      try {
        if (this.recorder && this.recorder.state !== 'inactive') await this.finishSegment();
        if (this.running && this.mode === 'continuous') await this.beginSegment();
      } catch (err) {
        this.onError?.((err as Error).message || 'Continuous recording stalled and could not restart');
      }
    }
  }

  private setMotionActive(active: boolean) {
    if (this.motionActive === active) return;
    this.motionActive = active;
    this.onMotionState?.(active);
  }

  private ensureCanvas() {
    if (!this.canvas) {
      this.canvas = document.createElement('canvas');
    }
    // Never change these while a MediaRecorder is attached — resize blanks the track.
    if (this.canvas.width !== RECORD_WIDTH || this.canvas.height !== RECORD_HEIGHT) {
      this.canvas.width = RECORD_WIDTH;
      this.canvas.height = RECORD_HEIGHT;
    }
  }

  private ensureSampleCanvas() {
    if (!this.sampleCanvas) {
      this.sampleCanvas = document.createElement('canvas');
      this.sampleCanvas.width = MOTION_W;
      this.sampleCanvas.height = MOTION_H;
    }
    return this.sampleCanvas;
  }

  private startPaintLoop() {
    if (this.paintTimer != null) window.clearInterval(this.paintTimer);
    this.paintTimer = window.setInterval(() => this.paintFrame(), 1000 / RECORD_FPS);
  }

  private sampleGray(): Float32Array | null {
    if (!this.canvas || this.canvas.width < 2 || this.canvas.height < 2) return null;
    const sample = this.ensureSampleCanvas();
    const ctx = sample.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(this.canvas, 0, 0, MOTION_W, MOTION_H);
    const { data } = ctx.getImageData(0, 0, MOTION_W, MOTION_H);
    const gray = new Float32Array(MOTION_W * MOTION_H);
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      gray[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    }
    return gray;
  }

  private frameHasMotion(faces: FrameFace[]): boolean {
    if (faces.length > 0) return true;
    const gray = this.sampleGray();
    if (!gray) return false;
    if (!this.prevGray || this.prevGray.length !== gray.length) {
      this.prevGray = gray;
      return false;
    }
    const score = meanAbsDiff(this.prevGray, gray);
    this.prevGray = gray;
    return score >= MOTION_THRESHOLD;
  }

  private async tickMotionGate() {
    if (!this.running || this.mode !== 'motion' || !this.target || this.rotating) return;
    const surface = getPreviewSurface(this.target.cameraId);
    const faces = this.source?.faces?.length ? this.source.faces : (surface?.getFaces?.() ?? []);
    const moving = this.frameHasMotion(faces);
    const now = Date.now();
    if (moving) {
      this.lastMotionAt = now;
      this.setMotionActive(true);
      if (!this.capturing) {
        await this.beginSegment();
        this.startRotateTimer();
      }
      return;
    }
    if (this.capturing && this.lastMotionAt && now - this.lastMotionAt >= MOTION_TAIL_MS) {
      if (this.rotateTimer != null) {
        window.clearInterval(this.rotateTimer);
        this.rotateTimer = null;
      }
      await this.finishSegment();
      this.capturing = false;
      this.setMotionActive(false);
    } else if (!this.capturing) {
      this.setMotionActive(false);
    }
  }

  private paintFrame() {
    if (!this.canvas || !this.target) return;
    this.ensureCanvas();
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;

    const surface = getPreviewSurface(this.target.cameraId);
    const preview = this.source?.getCanvas?.() ?? surface?.getCanvas() ?? null;
    const video = this.video;
    const mirror = Boolean(this.source?.mirror ?? surface?.mirror);
    const faces = this.source?.faces?.length ? this.source.faces : (surface?.getFaces?.() ?? []);
    const width = RECORD_WIDTH;
    const height = RECORD_HEIGHT;
    let srcW = width;
    let srcH = height;
    let drew = false;

    ctx.fillStyle = '#05080f';
    ctx.fillRect(0, 0, width, height);

    if (preview && preview.width > 0 && preview.height > 0) {
      srcW = preview.width;
      srcH = preview.height;
      ctx.drawImage(preview, 0, 0, width, height);
      drew = true;
    } else if (video && video.readyState >= 2 && video.videoWidth > 0) {
      srcW = video.videoWidth;
      srcH = video.videoHeight;
      if (mirror) {
        ctx.save();
        ctx.translate(width, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(video, 0, 0, width, height);
        ctx.restore();
      } else {
        ctx.drawImage(video, 0, 0, width, height);
      }
      drew = true;
    }

    if (!drew) {
      ctx.fillStyle = '#8b98b6';
      ctx.font = '20px system-ui, sans-serif';
      ctx.fillText('Waiting for live picture…', 24, 48);
    } else if (faces.length) {
      drawFaces(ctx, faces, width, height, mirror, srcW, srcH);
    }

    // Tiny changing pixel keeps captureStream emitting even on a still scene.
    this.frameSerial = (this.frameSerial + 1) % 256;
    ctx.fillStyle = `rgb(${this.frameSerial},${this.frameSerial},${this.frameSerial})`;
    ctx.fillRect(width - 2, height - 2, 2, 2);

    const stamp = new Date().toLocaleString();
    const modeTag = this.mode === 'motion' ? (this.capturing ? 'MOTION' : 'ARMED') : '24/7';
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(12, height - 36, Math.min(width - 24, stamp.length * 9 + 80), 24);
    ctx.fillStyle = '#fff';
    ctx.font = '12px ui-monospace, monospace';
    ctx.fillText(`${this.target.cameraName} · ${modeTag} · ${stamp}`, 20, height - 20);
  }

  private releaseCaptureStream() {
    if (this.captureStream) {
      for (const track of this.captureStream.getTracks()) track.stop();
      this.captureStream = null;
    }
  }

  private async beginSegment() {
    if (!this.canvas || !this.running) return;
    this.ensureCanvas();
    // Fresh captureStream each segment — never resize the canvas underneath an active one.
    this.releaseCaptureStream();
    this.captureStream = this.canvas.captureStream(RECORD_FPS);
    const mime = pickMime();
    this.chunks = [];
    this.lastChunkAt = Date.now();
    this.recorder = mime
      ? new MediaRecorder(this.captureStream, { mimeType: mime, videoBitsPerSecond: 2_500_000 })
      : new MediaRecorder(this.captureStream);
    this.recorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        this.chunks.push(event.data);
        this.lastChunkAt = Date.now();
      }
    };
    this.recorder.onerror = () => this.onError?.('Local recording failed while writing video');
    this.recorder.start(1000);
    this.capturing = true;
    if (this.mode === 'continuous') this.onMotionState?.(true);
  }

  private async finishSegment() {
    const recorder = this.recorder;
    const target = this.target;
    const root = this.root;
    this.recorder = null;
    this.releaseCaptureStream();
    if (!recorder || !target || !root) {
      this.chunks = [];
      return;
    }
    if (recorder.state === 'inactive') {
      this.chunks = [];
      return;
    }
    const blob = await new Promise<Blob | null>((resolve) => {
      recorder.onstop = () => {
        const type = recorder.mimeType || 'video/webm';
        resolve(this.chunks.length ? new Blob(this.chunks, { type }) : null);
      };
      try {
        recorder.stop();
      } catch {
        resolve(null);
      }
    });
    this.chunks = [];
    if (!blob || blob.size < 1024) return;
    try {
      const fileName = `${timeKey()}.webm`;
      const written = await writeSegment(root, target.cameraId, target.cameraName, fileName, blob);
      const pruned = await pruneOlderThan(root, this.retentionDays);
      this.onSegment?.({ fileName: written.fileName, bytes: written.bytes, pruned });
    } catch (err) {
      this.onError?.((err as Error).message || 'Could not save the recording segment to the folder');
    }
  }

  private async rotateSegment() {
    if (!this.running || !this.capturing || this.rotating) return;
    this.rotating = true;
    try {
      await this.finishSegment();
      if (!this.running) {
        this.capturing = false;
        return;
      }
      if (this.mode === 'continuous' || this.motionActive || Date.now() - this.lastMotionAt < MOTION_TAIL_MS) {
        await this.beginSegment();
      } else {
        this.capturing = false;
        this.setMotionActive(false);
      }
    } finally {
      this.rotating = false;
    }
  }
}

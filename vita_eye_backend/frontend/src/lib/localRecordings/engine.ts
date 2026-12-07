import type { FaceLabel, FrameFace } from '@/lib/types';
import { pruneOlderThan, writeSegment } from './folder';
import { getPreviewSurface } from './surfaces';
import { RECORD_FPS, SEGMENT_MS, timeKey, type PaintSource, type RecordingTarget } from './types';

const FACE_COLORS: Record<FaceLabel, string> = {
  KNOWN: '#34d399',
  UNKNOWN: '#f87171',
  UNCERTAIN: '#fbbf24',
  LOW_QUALITY: '#8b98b6',
  PENDING: '#60a5fa',
};

function pickMime(): string {
  const options = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  return options.find((type) => MediaRecorder.isTypeSupported(type)) ?? '';
}

function drawFaces(ctx: CanvasRenderingContext2D, faces: FrameFace[], width: number, height: number, mirror: boolean) {
  const fs = Math.max(12, width / 55);
  for (const face of faces) {
    const [, y, w, h] = face.bbox;
    const x = mirror ? width - face.bbox[0] - w : face.bbox[0];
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

export class LocalRecordingEngine {
  private root: FileSystemDirectoryHandle | null = null;
  private retentionDays = 5;
  private target: RecordingTarget | null = null;
  private source: PaintSource | null = null;
  private video: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private paintTimer: number | null = null;
  private rotateTimer: number | null = null;
  private startedAt: Date | null = null;
  private onError: ((message: string) => void) | null = null;
  private onSegment: ((info: { fileName: string; bytes: number; pruned: number }) => void) | null = null;
  private running = false;

  configure(root: FileSystemDirectoryHandle, retentionDays: number) {
    this.root = root;
    this.retentionDays = retentionDays;
  }

  setHandlers(handlers: { onError?: (message: string) => void; onSegment?: (info: { fileName: string; bytes: number; pruned: number }) => void }) {
    this.onError = handlers.onError ?? null;
    this.onSegment = handlers.onSegment ?? null;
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

  currentTarget() {
    return this.target;
  }

  startedAtIso() {
    return this.startedAt?.toISOString() ?? null;
  }

  async start(target: RecordingTarget) {
    if (!this.root) throw new Error('Choose a local folder before recording');
    if (this.running) await this.stop();
    this.target = target;
    this.startedAt = new Date();
    this.running = true;
    this.ensureCanvas();
    this.startPaintLoop();
    await this.beginSegment();
    this.rotateTimer = window.setInterval(() => {
      void this.rotateSegment();
    }, SEGMENT_MS);
  }

  async stop() {
    this.running = false;
    if (this.rotateTimer != null) {
      window.clearInterval(this.rotateTimer);
      this.rotateTimer = null;
    }
    if (this.paintTimer != null) {
      window.clearInterval(this.paintTimer);
      this.paintTimer = null;
    }
    await this.finishSegment();
    this.target = null;
    this.startedAt = null;
  }

  private ensureCanvas() {
    if (!this.canvas) {
      this.canvas = document.createElement('canvas');
      this.canvas.width = 1280;
      this.canvas.height = 720;
    }
  }

  private startPaintLoop() {
    if (this.paintTimer != null) window.clearInterval(this.paintTimer);
    this.paintTimer = window.setInterval(() => this.paintFrame(), 1000 / RECORD_FPS);
  }

  private paintFrame() {
    if (!this.canvas || !this.target) return;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;

    const surface = getPreviewSurface(this.target.cameraId);
    const preview = this.source?.getCanvas?.() ?? surface?.getCanvas() ?? null;
    const video = this.video;
    const mirror = Boolean(this.source?.mirror ?? surface?.mirror);
    const faces = this.source?.faces?.length ? this.source.faces : (surface?.getFaces?.() ?? []);
    let width = this.canvas.width;
    let height = this.canvas.height;
    let drew = false;

    if (preview && preview.width > 0 && preview.height > 0) {
      if (this.canvas.width !== preview.width || this.canvas.height !== preview.height) {
        this.canvas.width = preview.width;
        this.canvas.height = preview.height;
      }
      width = preview.width;
      height = preview.height;
      ctx.drawImage(preview, 0, 0);
      drew = true;
    } else if (video && video.readyState >= 2 && video.videoWidth > 0) {
      if (this.canvas.width !== video.videoWidth || this.canvas.height !== video.videoHeight) {
        this.canvas.width = video.videoWidth;
        this.canvas.height = video.videoHeight;
      }
      width = video.videoWidth;
      height = video.videoHeight;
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
      ctx.fillStyle = '#05080f';
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#8b98b6';
      ctx.font = '20px system-ui, sans-serif';
      ctx.fillText('Waiting for live picture…', 24, 48);
      return;
    }

    if (faces.length) drawFaces(ctx, faces, width, height, mirror);

    // Timestamp burn-in so offline playback is self-describing.
    const stamp = new Date().toLocaleString();
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(12, height - 36, Math.min(width - 24, stamp.length * 9 + 24), 24);
    ctx.fillStyle = '#fff';
    ctx.font = '12px ui-monospace, monospace';
    ctx.fillText(`${this.target.cameraName} · ${stamp}`, 20, height - 20);
  }

  private async beginSegment() {
    if (!this.canvas || !this.running) return;
    const stream = this.canvas.captureStream(RECORD_FPS);
    const mime = pickMime();
    this.chunks = [];
    this.recorder = mime ? new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2_500_000 }) : new MediaRecorder(stream);
    this.recorder.ondataavailable = (event) => {
      if (event.data.size > 0) this.chunks.push(event.data);
    };
    this.recorder.onerror = () => this.onError?.('Local recording failed while writing video');
    this.recorder.start(1000);
  }

  private async finishSegment() {
    const recorder = this.recorder;
    const target = this.target;
    const root = this.root;
    this.recorder = null;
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
    if (!this.running) return;
    await this.finishSegment();
    if (this.running) await this.beginSegment();
  }
}

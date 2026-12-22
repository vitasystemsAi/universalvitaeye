import type { FrameFace } from '@/lib/types';

export const LOCAL_RETENTION_MIN = 1;
export const LOCAL_RETENTION_MAX = 30;
export const LOCAL_RETENTION_DEFAULT = 5;
/** One file per segment keeps long days playable and easy to prune. */
export const SEGMENT_MS = 5 * 60 * 1000;
export const RECORD_FPS = 12;
/** Keep writing for this long after the last motion / person detection. */
export const MOTION_TAIL_MS = 8_000;
export const SETTINGS_FILE = '.vita-eye-local.json';

/** Motion = clips only while activity is seen; continuous = 24/7 local recording. */
export type RecordingMode = 'motion' | 'continuous';

export interface LocalRecordingSettings {
  retentionDays: number;
  recordingMode: RecordingMode;
  folderName: string;
  updatedAt: string;
}

export interface LocalClip {
  cameraId: string;
  cameraName: string;
  day: string;
  fileName: string;
  pathLabel: string;
  startedAt: string;
  bytes: number;
}

export interface RecordingTarget {
  cameraId: string;
  cameraName: string;
}

/** Survives browser/OS restarts so recording can resume after a power cut. */
export interface DesiredRecording extends RecordingTarget {
  startedAt: string;
  updatedAt: string;
  recordingMode?: RecordingMode;
}

export interface PaintSource {
  /** Live browser / USB camera stream when available. */
  stream: MediaStream | null;
  /** Preview canvas for network cameras (or the painted local canvas). */
  getCanvas: (() => HTMLCanvasElement | null) | null;
  faces: FrameFace[];
  mirror: boolean;
}

export type RecorderPhase = 'idle' | 'arming' | 'recording' | 'stopping';

export function dayKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function timeKey(date = new Date()): string {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  const s = String(date.getSeconds()).padStart(2, '0');
  return `${h}-${m}-${s}`;
}

export function safeName(value: string, fallback = 'camera'): string {
  const cleaned = value.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  return cleaned || fallback;
}

export function supportsLocalFolderRecording(): boolean {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function' && typeof MediaRecorder !== 'undefined';
}

export function clampRetention(days: number): number {
  if (!Number.isFinite(days)) return LOCAL_RETENTION_DEFAULT;
  return Math.min(LOCAL_RETENTION_MAX, Math.max(LOCAL_RETENTION_MIN, Math.round(days)));
}

export function normalizeRecordingMode(value: unknown): RecordingMode {
  return value === 'motion' ? 'motion' : 'continuous';
}

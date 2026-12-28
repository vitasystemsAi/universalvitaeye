import { z } from 'zod';
import type { FaceQuality, PoseTarget } from '../services/ai.client';

export const POSE_ORDER = ['straight', 'left', 'right', 'up', 'down'] as const satisfies readonly PoseTarget[];

const POSE_LABEL: Record<PoseTarget, string> = {
  straight: 'look straight',
  left: 'turn left',
  right: 'turn right',
  up: 'chin up',
  down: 'chin down',
};

/** Comma-separated pose per uploaded image, in the same order as the images. A blank entry is a photo with no guided pose. */
export const posesField = z
  .string()
  .max(100)
  .optional()
  .transform((v, ctx) => {
    if (!v) return undefined;
    const parts = v.split(',').map((p) => p.trim());
    if (parts.some((p) => p && !(POSE_ORDER as readonly string[]).includes(p))) {
      ctx.addIssue({ code: 'custom', message: 'Unknown face angle' });
      return z.NEVER;
    }
    return parts.map((p) => (p ? (p as PoseTarget) : undefined));
  });

export interface EnrollResult {
  index: number;
  fileName: string;
  pose?: PoseTarget;
  accepted: boolean;
  quality?: FaceQuality;
  reasons?: string[];
  message?: string;
}

/** Tells the person which angles to retake, by name when the pose is known. */
export function retakeMessage(results: EnrollResult[]): string {
  const failed = results.filter((r) => !r.accepted);
  const names = failed.map((r) => (r.pose ? POSE_LABEL[r.pose] : `photo ${r.index + 1}`));
  return `Retake ${failed.length === 1 ? 'this angle' : 'these angles'}: ${names.join(', ')}. The other photos passed.`;
}

/** Numbers and reason codes only. Never the photo, the embedding, the file name or the person's details. */
export function rejectionLog(r: EnrollResult) {
  return {
    index: r.index,
    pose: r.pose ?? null,
    issues: r.reasons ?? [],
    score: r.quality?.score ?? null,
    sharpness: r.quality?.sharpness ?? null,
    brightness: r.quality?.brightness ?? null,
    faceSize: r.quality?.faceSize ?? null,
    detectionScore: r.quality?.detectionScore ?? null,
    poseYaw: r.quality?.poseYaw ?? null,
  };
}

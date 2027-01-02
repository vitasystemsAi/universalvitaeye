import { z } from 'zod';
import type { FaceQuality, PoseTarget } from '../services/ai.client';

export const POSE_ORDER = ['straight', 'left', 'right', 'up', 'down'] as const satisfies readonly PoseTarget[];

/** The capture page guides these, and they must pass. Chin up and chin down are still accepted but no longer asked for. Their number is VITA_EYE_FACE_MIN in Vita Stay. */
export const REQUIRED_POSES = ['straight', 'left', 'right'] as const satisfies readonly PoseTarget[];
export const MAX_ENROLL_FACES = POSE_ORDER.length;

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

/** Required angles with no accepted photo. */
export function missingPoses(results: EnrollResult[]): PoseTarget[] {
  return REQUIRED_POSES.filter((pose) => !results.some((r) => r.accepted && r.pose === pose));
}

/** Names the required angles still to be captured or retaken. */
export function retakeMessage(missing: PoseTarget[]): string {
  return `Straight, left and right photos are required. Still needed: ${missing.map((pose) => POSE_LABEL[pose]).join(', ')}.`;
}

/** Names the required angles that did not match the straight photo. */
export function mismatchMessage(poses: PoseTarget[]): string {
  return `These photos do not match your straight photo: ${poses.map((pose) => POSE_LABEL[pose]).join(', ')}. Retake them with a smaller head turn. If it happens again, retake the straight photo too.`;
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

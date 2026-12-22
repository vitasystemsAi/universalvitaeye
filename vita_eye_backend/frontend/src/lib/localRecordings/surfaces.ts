import type { FrameFace } from '@/lib/types';

export interface PreviewSurface {
  getCanvas: () => HTMLCanvasElement | null;
  getFaces?: () => FrameFace[];
  mirror?: boolean;
}

const surfaces = new Map<string, PreviewSurface>();

/** Preview tiles register their painted canvas so network cameras can be recorded too. */
export function registerPreviewSurface(cameraId: string, surface: PreviewSurface) {
  surfaces.set(cameraId, surface);
  return () => {
    if (surfaces.get(cameraId) === surface) surfaces.delete(cameraId);
  };
}

export function getPreviewSurface(cameraId: string): PreviewSurface | null {
  return surfaces.get(cameraId) ?? null;
}

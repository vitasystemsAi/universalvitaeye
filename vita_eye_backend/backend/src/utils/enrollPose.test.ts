import { describe, expect, it } from 'vitest';
import { posesField, rejectionLog, retakeMessage, type EnrollResult } from './enrollPose';

const quality = { score: 0.51, sharpness: 0.02, brightness: 0.9, faceSize: 210, detectionScore: 0.91, poseYaw: 0.28, issues: ['BLURRY'] };
const failed: EnrollResult = { index: 1, fileName: 'someone.jpg', pose: 'left', accepted: false, reasons: ['BLURRY'], quality, message: 'Hold still' };

describe('enrollment poses', () => {
  it('reads one pose per image and allows a photo without a pose', () => {
    expect(posesField.parse('straight,left, right')).toEqual(['straight', 'left', 'right']);
    expect(posesField.parse('straight,,up')).toEqual(['straight', undefined, 'up']);
    expect(posesField.parse(undefined)).toBeUndefined();
    expect(posesField.safeParse('straight,sideways').success).toBe(false);
  });

  it('names only the angles that failed', () => {
    const ok: EnrollResult = { index: 0, fileName: 'a.jpg', pose: 'straight', accepted: true };
    expect(retakeMessage([ok, failed])).toBe('Retake this angle: turn left. The other photos passed.');
    expect(retakeMessage([ok, failed, { ...failed, index: 2, pose: undefined }])).toContain('these angles: turn left, photo 3');
  });

  it('logs measurements without the file name', () => {
    const line = rejectionLog(failed);
    expect(line).toMatchObject({ index: 1, pose: 'left', issues: ['BLURRY'], score: 0.51, sharpness: 0.02, brightness: 0.9, faceSize: 210, detectionScore: 0.91, poseYaw: 0.28 });
    expect(JSON.stringify(line)).not.toContain('someone');
    expect(rejectionLog({ index: 0, fileName: 'x', accepted: false, reasons: ['NO_FACE'] }).score).toBeNull();
  });
});

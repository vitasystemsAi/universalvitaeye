import { describe, expect, it } from 'vitest';
import { zonesFrom } from '../services/ai.client';
import { detectionZonesSchema, updateCameraSchema } from './cameras.validators';

const door = { name: 'Entrance', points: [[0.2, 0.1], [0.6, 0.1], [0.6, 0.9], [0.2, 0.9]] };

describe('detection zones', () => {
  it('accepts a polygon in frame coordinates and null for the whole frame', () => {
    expect(detectionZonesSchema.parse([door])).toHaveLength(1);
    expect(detectionZonesSchema.parse(null)).toBeNull();
    expect(updateCameraSchema.parse({ detectionZones: [door] }).detectionZones).toHaveLength(1);
  });

  it('rejects points outside the picture, too few points and slivers', () => {
    expect(() => detectionZonesSchema.parse([{ ...door, points: [[0, 0], [1.2, 0], [1, 1]] }])).toThrow();
    expect(() => detectionZonesSchema.parse([{ ...door, points: [[0, 0], [1, 1]] }])).toThrow();
    expect(() => detectionZonesSchema.parse([{ ...door, points: [[0, 0], [1, 0], [1, 0.001]] }])).toThrow();
  });

  it('caps the number of zones', () => {
    expect(() => detectionZonesSchema.parse(Array.from({ length: 9 }, () => door))).toThrow();
  });

  it('sends only the points to the AI service', () => {
    expect(zonesFrom([door as never])).toEqual([door.points]);
    expect(zonesFrom([])).toBeNull();
    expect(zonesFrom(null)).toBeNull();
  });
});

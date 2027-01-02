import type { ReviewStatus } from '../models/DetectionEvent';

export interface Sighting {
  id: string;
  cameraId: string;
  at: Date;
  reviewStatus: ReviewStatus;
}

export interface FaceGroup {
  faceKey: string | null;
  /** Latest first. */
  sightings: Sighting[];
  /** waiting: nobody looked yet · checking: an admin is on it · resolved: nothing new since it was resolved. */
  state: 'waiting' | 'checking' | 'resolved';
}

/**
 * One group per person, latest first. Resolving a sighting settles that person's earlier sightings
 * too; when they are seen again after it, they need attention again.
 */
export function groupSightings(sightings: Sighting[], keys: Map<string, string>): FaceGroup[] {
  const groups = new Map<string, FaceGroup>();
  const latestFirst = [...sightings].sort((a, b) => b.at.getTime() - a.at.getTime());
  for (const sighting of latestFirst) {
    const faceKey = keys.get(sighting.id) ?? null;
    const id = faceKey ?? sighting.id;
    const group = groups.get(id);
    if (group) group.sightings.push(sighting);
    else groups.set(id, { faceKey, sightings: [sighting], state: 'waiting' });
  }
  for (const group of groups.values()) {
    const settled = group.sightings.findIndex((s) => s.reviewStatus === 'RESOLVED');
    const open = settled === -1 ? group.sightings : group.sightings.slice(0, settled);
    if (!open.length) group.state = 'resolved';
    else if (open.some((s) => s.reviewStatus !== 'NEW')) group.state = 'checking';
  }
  return [...groups.values()];
}

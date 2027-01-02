import { Op, type WhereOptions } from 'sequelize';
import { Camera, DetectionEvent, EventEvidence, RegisteredPerson } from '../models';
import type { AuthContext } from '../types/auth';
import { groupSightings } from '../utils/faceGroups';
import { presentEventSummary, redactPerson } from './detections.service';
import { readFaceKeys } from './faceKeys';
import { cameraScopeWhere } from './scope';

/** Far above a busy day. It only stops one request from reading without limit. */
const MAX_SIGHTINGS = 20_000;
const SIGHTINGS_LISTED = 20;

/** Unrecognized people since `from`: one entry per person with all their sightings, and the day's totals. */
export async function facesToday(ctx: AuthContext, q: { from: Date; type: Array<'UNKNOWN' | 'UNCERTAIN'>; cameraId?: string; limit: number }) {
  const cameras = await Camera.findAll({
    where: { ...(cameraScopeWhere(ctx) as object), ...(q.cameraId ? { id: q.cameraId } : {}) } as WhereOptions<Camera>,
    attributes: ['id', 'cameraName'],
    paranoid: false,
  });
  const cameraName = new Map(cameras.map((c) => [c.id, c.cameraName]));
  const rows = cameras.length
    ? await DetectionEvent.findAll({
        where: {
          organizationId: ctx.organizationId,
          eventType: { [Op.in]: q.type },
          eventTimestamp: { [Op.gte]: q.from },
          cameraId: { [Op.in]: [...cameraName.keys()] },
        },
        attributes: ['id', 'cameraId', 'eventTimestamp', 'reviewStatus'],
        order: [['eventTimestamp', 'DESC']],
        limit: MAX_SIGHTINGS,
      })
    : [];
  const groups = groupSightings(
    rows.map((e) => ({ id: e.id, cameraId: e.cameraId, at: new Date(e.eventTimestamp), reviewStatus: e.reviewStatus })),
    await readFaceKeys(rows.map((e) => e.id)),
  );
  const shown = groups.filter((g) => g.state !== 'resolved').slice(0, q.limit);
  const latest = shown.length
    ? await DetectionEvent.findAll({
        where: { id: { [Op.in]: shown.map((g) => g.sightings[0].id) }, organizationId: ctx.organizationId },
        include: [
          { model: Camera, as: 'camera', paranoid: false },
          { model: RegisteredPerson, as: 'person', paranoid: false, required: false },
          { model: EventEvidence, as: 'evidence', required: false, attributes: ['id', 'evidenceType', 'expiresAt'] },
        ],
      })
    : [];
  const byId = new Map(latest.map((e) => [e.id, e]));
  const count = (state: string) => groups.filter((g) => g.state === state).length;
  return {
    items: shown.flatMap((g) => {
      const event = byId.get(g.sightings[0].id);
      if (!event) return [];
      return [
        {
          ...redactPerson(ctx, presentEventSummary(event)),
          faceKey: g.faceKey,
          beingChecked: g.state === 'checking',
          sightings: g.sightings.length,
          firstSeenAt: g.sightings[g.sightings.length - 1].at,
          recentSightings: g.sightings.slice(0, SIGHTINGS_LISTED).map((s) => ({ id: s.id, at: s.at, cameraName: cameraName.get(s.cameraId) ?? null })),
        },
      ];
    }),
    totals: { people: groups.length, sightings: rows.length, waiting: count('waiting'), checking: count('checking'), resolved: count('resolved') },
  };
}

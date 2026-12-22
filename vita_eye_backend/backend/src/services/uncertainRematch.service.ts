import fs from 'node:fs/promises';
import { Op } from 'sequelize';
import { logger } from '../config/logger';
import { DetectionEvent, EventEvidence, RegisteredPerson } from '../models';
import { emitToOrg } from '../sockets/emitter';
import { cipher, evidenceAad } from '../utils/cipher';
import { identifyFace, policyFrom } from './ai.client';
import { resolveStorage } from './evidence.service';
import { galleryVersion } from './gallery.service';
import { countUnrecognizedToday, notifyForEvent } from './notifications.service';
import { getSettings } from './settings.service';
import { forEachTenant } from './tenancy.service';
import { Camera } from '../models';

/**
 * Re-validates one open Uncertain event against the enrolled gallery within seconds.
 * Clear hit → KNOWN (leaves Unknown Alerts). Otherwise → UNKNOWN (Unrecognized).
 */
export async function rematchUncertainEvent(eventId: string, organizationId: string): Promise<'KNOWN' | 'UNKNOWN' | null> {
  const event = await DetectionEvent.findOne({
    where: { id: eventId, organizationId, eventType: 'UNCERTAIN', reviewStatus: { [Op.in]: ['NEW', 'ACKNOWLEDGED', 'INVESTIGATING'] } },
    include: [
      { model: Camera, as: 'camera', paranoid: false },
      { model: EventEvidence, as: 'evidence' },
    ],
  });
  if (!event?.camera) return null;

  const face = (event.evidence ?? []).find((e) => e.evidenceType === 'FACE') ?? (event.evidence ?? [])[0];
  if (!face) {
    await promoteUncertain(event, 'UNKNOWN', null, event.confidenceScore);
    return 'UNKNOWN';
  }

  const stored = await EventEvidence.scope('withStorage').findByPk(face.id);
  if (!stored?.storageReference) {
    await promoteUncertain(event, 'UNKNOWN', null, event.confidenceScore);
    return 'UNKNOWN';
  }

  let jpeg: Buffer;
  try {
    jpeg = cipher.decryptBuffer(await fs.readFile(resolveStorage(stored.storageReference)), evidenceAad(stored.id));
  } catch (err) {
    logger.warn({ err: (err as Error).message, eventId }, 'Uncertain rematch skipped: evidence unreadable');
    return null;
  }

  const settings = await getSettings(organizationId);
  let result: Awaited<ReturnType<typeof identifyFace>>;
  try {
    result = await identifyFace(jpeg, 'image/jpeg', {
      organizationId,
      galleryVersion: await galleryVersion(organizationId),
      policy: policyFrom(settings),
    });
  } catch (err) {
    logger.warn({ err: (err as Error).message, eventId }, 'Uncertain rematch identify failed');
    return null;
  }

  const nextType = result.eventType === 'KNOWN' ? 'KNOWN' : 'UNKNOWN';
  const personId = nextType === 'KNOWN' ? result.personId : null;
  if (personId) {
    const person = await RegisteredPerson.findOne({ where: { id: personId, organizationId } });
    if (!person) {
      await promoteUncertain(event, 'UNKNOWN', null, result.confidence);
      return 'UNKNOWN';
    }
    await promoteUncertain(event, 'KNOWN', personId, result.confidence, person.status);
    return 'KNOWN';
  }
  await promoteUncertain(event, 'UNKNOWN', null, result.confidence);
  return 'UNKNOWN';
}

async function promoteUncertain(
  event: DetectionEvent,
  eventType: 'KNOWN' | 'UNKNOWN',
  personId: string | null,
  confidence: number | null,
  personStatus: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE' | null = null,
) {
  const activeKnown = eventType === 'KNOWN' && personStatus === 'ACTIVE';
  await event.update({
    eventType,
    registeredPersonId: personId,
    personStatus: eventType === 'KNOWN' ? personStatus : null,
    confidenceScore: confidence,
    reviewStatus: activeKnown ? 'RESOLVED' : event.reviewStatus,
    resolution: activeKnown ? 'AUTO_KNOWN' : event.resolution,
  });

  const full = await DetectionEvent.findByPk(event.id, {
    include: [
      { model: Camera, as: 'camera', paranoid: false },
      { model: RegisteredPerson, as: 'person', paranoid: false },
      { model: EventEvidence, as: 'evidence' },
    ],
  });
  if (!full) return;

  emitToOrg(event.organizationId, 'event:updated', {
    id: full.id,
    eventType: full.eventType,
    reviewStatus: full.reviewStatus,
    confidenceScore: full.confidenceScore,
    registeredPersonId: full.registeredPersonId,
    personStatus: full.personStatus,
    person: full.person
      ? { id: full.person.id, name: full.person.personName, referenceId: full.person.referenceId, department: full.person.department, deleted: !!full.person.deletedAt }
      : null,
  });

  if (eventType === 'UNKNOWN' && full.camera) {
    const tally = await countUnrecognizedToday(event.organizationId, event.eventTimestamp).catch(() => undefined);
    void notifyForEvent(full, full.camera, tally);
  }
}

/** Rematch a small batch of open Uncertain alerts so the Unknown Alerts list settles in seconds. */
export async function rematchOpenUncertain(limit = 20) {
  let rematched = 0;
  await forEachTenant(async (tenant) => {
    const rows = await DetectionEvent.findAll({
      where: {
        organizationId: tenant.organizationId,
        eventType: 'UNCERTAIN',
        reviewStatus: { [Op.in]: ['NEW', 'ACKNOWLEDGED', 'INVESTIGATING'] },
      },
      order: [['eventTimestamp', 'DESC']],
      limit,
      attributes: ['id'],
    });
    for (const row of rows) {
      try {
        const result = await rematchUncertainEvent(row.id, tenant.organizationId);
        if (result) rematched++;
      } catch (err) {
        logger.warn({ err: (err as Error).message, eventId: row.id }, 'Uncertain rematch failed');
      }
    }
  });
  if (rematched) logger.info({ rematched }, 'Uncertain alerts rematched');
  return rematched;
}

import { Op } from 'sequelize';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { FaceTemplate, Organization, RegisteredPerson } from '../models';
import { cipher, templateAad } from '../utils/cipher';
import { chunks } from '../utils/batch';
import { AppError } from '../utils/errors';
import { eraseFace } from './faceErase.service';
import { bumpGalleryVersion } from './gallery.service';
import { syncPolicyToStreams } from './ingestion.service';
import { rememberSuspension } from './suspensionReason';
import { runInTenant } from './tenancy.service';
import { fetchStayStandings, notifyStayEnrollment, type StayStanding } from './vitaStayLink';
import { mobileDigits, stayPlace } from './vitaStayLinkCode';

async function galleryChanged(organizationId: string) {
  try {
    const version = await bumpGalleryVersion(organizationId);
    await syncPolicyToStreams(organizationId, version);
  } catch (err) {
    logger.warn({ err: (err as Error).message }, 'Gallery version bump/sync failed after Stay sync');
  }
}

export async function notifyStayOfEnrollment(organizationId: string, personId: string) {
  const org = await Organization.findByPk(organizationId);
  if (!org?.vitaStayLinkCode) return;
  await runInTenant(organizationId, async () => {
    const person = await RegisteredPerson.findOne({
      where: { id: personId, organizationId },
      include: [{ model: FaceTemplate.scope('withEmbedding'), as: 'templates' }],
    });
    if (!person || person.enrollmentStatus !== 'ENROLLED') return;
    const mobile = mobileDigits(person.referenceId);
    if (!mobile) return;
    const templates = [...(person.templates ?? [])].sort((a, b) => (b.qualityScore ?? 0) - (a.qualityScore ?? 0));
    const best = templates[0];
    if (!best?.encryptedEmbedding) return;
    const embedding = cipher.decryptEmbedding(best.encryptedEmbedding, templateAad(best.id, person.id));
    await notifyStayEnrollment(org.vitaStayLinkCode!, {
      mobile,
      name: person.personName,
      roomNumber: person.department,
      embedding,
      modelName: best.modelName,
      modelVersion: best.modelVersion,
      faceCount: templates.length,
    });
  });
}

export async function listStayEnrollments(hostelId: number | null, code: string | null) {
  const org = await Organization.findOne({
    where: {
      [Op.or]: [
        ...(hostelId ? [{ vitaStayHostelId: hostelId }] : []),
        ...(code ? [{ vitaStayLinkCode: code }] : []),
      ],
    },
  });
  if (!org) throw new AppError(404, 'NOT_FOUND', 'This hostel is not linked to Vita Eye');
  return runInTenant(org.id, async () => {
    const persons = await RegisteredPerson.findAll({
      where: { organizationId: org.id, enrollmentStatus: 'ENROLLED', deletedAt: { [Op.is]: null } },
      include: [{ model: FaceTemplate.scope('withEmbedding'), as: 'templates' }],
    });
    return persons.flatMap((person) => {
      const mobile = mobileDigits(person.referenceId);
      const templates = [...(person.templates ?? [])].sort((a, b) => (b.qualityScore ?? 0) - (a.qualityScore ?? 0));
      const best = templates[0];
      if (!mobile || !best?.encryptedEmbedding) return [];
      try {
        return [{
          mobile,
          name: person.personName,
          roomNumber: person.department,
          status: person.status,
          embedding: cipher.decryptEmbedding(best.encryptedEmbedding, templateAad(best.id, person.id)),
          modelName: best.modelName,
          modelVersion: best.modelVersion,
          faceCount: templates.length,
        }];
      } catch {
        return [];
      }
    });
  });
}

export async function applyStayStandings(orgId: string, standings: StayStanding[]) {
  if (!env.BACKGROUND_SYNC_ENABLED) return { updated: 0, statusChanged: 0 };
  let changed = 0;
  let facesErased = 0;
  await runInTenant(orgId, async () => {
    const mobiles = [...new Set(standings.flatMap((row) => mobileDigits(row.mobile) || []))];
    const byMobile = new Map<string, RegisteredPerson>();
    for (const part of chunks(mobiles)) {
      const found = await RegisteredPerson.findAll({ where: { organizationId: orgId, referenceId: { [Op.in]: part } } });
      for (const person of found) byMobile.set(person.referenceId, person);
    }
    for (const row of standings) {
      const mobile = mobileDigits(row.mobile);
      if (!mobile) continue;
      const person = byMobile.get(mobile);
      if (!person) continue;
      await rememberSuspension(person.id, row.status, row.reason);
      const patch: { personName?: string; department?: string | null; status?: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE'; statusChangedAt?: Date } = {};
      if (row.name) patch.personName = String(row.name).slice(0, 160);
      if (row.roomNumber !== undefined) patch.department = stayPlace(row) || null;
      if (row.status && person.status !== row.status) {
        patch.status = row.status;
        patch.statusChangedAt = new Date();
      }
      if (Object.keys(patch).length) {
        await person.update(patch);
        if (patch.status) changed += 1;
      }
      // Vita Stay sends one standing per mobile, so INACTIVE means no current stay or job here.
      if (row.status === 'INACTIVE' && person.enrollmentStatus === 'ENROLLED') {
        try {
          await eraseFace(person, 'LEFT_HOSTEL');
          facesErased += 1;
        } catch (err) {
          logger.error({ err: (err as Error).message, personId: person.id }, 'Could not erase the face of someone who left; the next sync tries again');
        }
      }
    }
  });
  if (facesErased) logger.info({ organizationId: orgId, facesErased }, 'Erased faces of people who left');
  if (changed) await galleryChanged(orgId);
  return { updated: standings.length, statusChanged: changed };
}

export async function pullAndApplyStandings(code: string) {
  const org = await Organization.findOne({ where: { vitaStayLinkCode: code } });
  if (!org) throw new AppError(404, 'NOT_FOUND', 'This hostel is not linked to Vita Eye');
  const standings = await fetchStayStandings(code);
  return applyStayStandings(org.id, standings);
}

/** Registered faces Vita Stay does not have yet. Moved-out residents are skipped: Vita Stay refuses them. */
export function missingInStay(
  standings: StayStanding[],
  enrolled: Array<{ personId: string; mobile: string | null; faceCount: number }>,
): string[] {
  const byMobile = new Map(standings.flatMap((row) => {
    const mobile = mobileDigits(row.mobile);
    return mobile ? [[mobile, row] as const] : [];
  }));
  return enrolled.flatMap(({ personId, mobile, faceCount }) => {
    const row = mobile ? byMobile.get(mobile) : undefined;
    if (!row || row.status === 'INACTIVE' || row.faceInStay === undefined) return [];
    return !row.faceInStay || (row.faceCountInStay ?? 0) < faceCount ? [personId] : [];
  });
}

/**
 * Keeps a linked hostel in step even when an instant update was lost: copies who is allowed or
 * restricted from Vita Stay, then sends any registered face Vita Stay is missing.
 */
export async function reconcileWithStay(organizationId: string) {
  const org = await Organization.findByPk(organizationId);
  if (!org?.vitaStayLinkCode) return null;
  const standings = await fetchStayStandings(org.vitaStayLinkCode);
  const { statusChanged } = await applyStayStandings(org.id, standings);
  const enrolled = await runInTenant(org.id, async () => {
    const persons = await RegisteredPerson.findAll({
      where: { organizationId: org.id, enrollmentStatus: 'ENROLLED' },
      include: [{ model: FaceTemplate, as: 'templates', attributes: ['id'] }],
    });
    return persons.map((person) => ({
      personId: person.id,
      mobile: mobileDigits(person.referenceId),
      faceCount: person.templates?.length ?? 0,
    }));
  });
  let facesSent = 0;
  for (const personId of missingInStay(standings, enrolled)) {
    try {
      await notifyStayOfEnrollment(org.id, personId);
      facesSent += 1;
    } catch (err) {
      logger.warn({ err: (err as Error).message, personId }, 'Vita Stay did not accept a registered face');
    }
  }
  if (statusChanged || facesSent) logger.info({ organizationId, statusChanged, facesSent }, 'Matched with Vita Stay');
  return { statusChanged, facesSent };
}

export async function rotateLinkedCode(input: { hostelId?: number; previous?: string | null; code: string }) {
  const org = await Organization.findOne({
    where: {
      [Op.or]: [
        ...(input.previous ? [{ vitaStayLinkCode: input.previous }] : []),
        ...(input.hostelId ? [{ vitaStayHostelId: input.hostelId }] : []),
      ],
    },
  });
  if (!org) return { updated: false };
  await org.update({ vitaStayLinkCode: input.code, vitaStayHostelId: input.hostelId ?? org.vitaStayHostelId });
  return { updated: true, organizationId: org.id };
}

export async function eraseLinkedHostel(hostelId: number | null, code: string | null) {
  const org = await Organization.findOne({
    where: {
      [Op.or]: [
        ...(hostelId ? [{ vitaStayHostelId: hostelId }] : []),
        ...(code ? [{ vitaStayLinkCode: code }] : []),
      ],
    },
  });
  if (!org) return { erased: 0 };
  let erased = 0;
  await runInTenant(org.id, async () => {
    const persons = await RegisteredPerson.findAll({ where: { organizationId: org.id } });
    for (const person of persons) {
      await eraseFace(person, 'HOSTEL_ERASED');
      erased += 1;
    }
  });
  if (erased) await galleryChanged(org.id);
  return { erased };
}

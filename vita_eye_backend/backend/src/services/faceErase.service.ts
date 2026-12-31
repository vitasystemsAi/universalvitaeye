import { logger } from '../config/logger';
import { FaceTemplate, RegisteredPerson, sequelize } from '../models';
import { audit } from './audit.service';
import { removePortraitFiles } from './portrait';
import { fetchStayStandings } from './vitaStayLink';
import { mobileDigits } from './vitaStayLinkCode';

export type EraseReason = 'LEFT_HOSTEL' | 'HOSTEL_ERASED';

/**
 * Permanently removes a person's face templates and photo files. The record itself stays, without
 * consent, so someone who comes back has to agree and enroll again. Run inside the tenant.
 */
export async function eraseFace(person: RegisteredPerson, reason: EraseReason): Promise<void> {
  const where = { registeredPersonId: person.id };
  const photos = await sequelize.transaction(async (transaction) => {
    const templates = await FaceTemplate.findAll({ where, attributes: ['id', 'previewReference'], transaction });
    await FaceTemplate.destroy({ where, transaction });
    if ((await FaceTemplate.count({ where, transaction })) !== 0) throw new Error(`Face erase could not be verified for ${person.id}`);
    await person.update(
      { status: 'INACTIVE', ...(person.status === 'INACTIVE' ? {} : { statusChangedAt: new Date() }), enrollmentStatus: 'REVOKED', legalBasis: null, consentReference: null, consentRecordedAt: null },
      { transaction },
    );
    await audit(
      { organizationId: person.organizationId, action: 'BIOMETRIC_TEMPLATES_DELETED', entityType: 'registered_person', entityId: person.id, metadata: { reason, templates: templates.length } },
      transaction,
    );
    return templates.map((template) => template.previewReference);
  });
  await removePortraitFiles(photos);
}

/**
 * Erases the face of someone Vita Stay reported as gone. One mobile can have an old record that moved
 * out and a current one, and an erase cannot be undone, so Vita Stay is asked for the overall standing
 * first. If it does not answer, nothing is erased now: the regular sync does it later.
 * `goneIfMissing` is for staff: someone moved to another PG is no longer on this PG's list at all.
 */
export async function eraseFaceIfLeft(code: string | null, person: RegisteredPerson, { goneIfMissing = false } = {}): Promise<boolean> {
  try {
    const mobile = mobileDigits(person.referenceId);
    if (!code || !mobile || person.enrollmentStatus !== 'ENROLLED') return false;
    const standing = (await fetchStayStandings(code)).find((row) => mobileDigits(row.mobile) === mobile);
    if (standing ? standing.status !== 'INACTIVE' : !goneIfMissing) return false;
    await eraseFace(person, 'LEFT_HOSTEL');
    return true;
  } catch (err) {
    logger.warn({ err: (err as Error).message, personId: person.id }, 'Face not erased yet after leaving; the next sync tries again');
    return false;
  }
}

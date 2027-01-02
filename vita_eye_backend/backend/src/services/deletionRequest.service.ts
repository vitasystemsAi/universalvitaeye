import { Op } from 'sequelize';
import { env } from '../config/env';
import { AuditLog, RegisteredPerson, sequelize } from '../models';
import { AppError } from '../utils/errors';
import { audit } from './audit.service';
import { notifyPrivacyAdmins } from './notifications.service';

export const DELETION_REQUESTED = 'FACE_DELETION_REQUESTED';

/** When the person last asked for deletion of the face on file now, or null. */
export async function deletionRequestedAt(person: RegisteredPerson): Promise<Date | null> {
  if (person.enrollmentStatus !== 'ENROLLED') return null;
  const row = await AuditLog.findOne({
    where: {
      organizationId: person.organizationId,
      entityType: 'registered_person',
      entityId: person.id,
      action: DELETION_REQUESTED,
      ...(person.consentRecordedAt ? { createdAt: { [Op.gte]: person.consentRecordedAt } } : {}),
    },
    order: [['createdAt', 'DESC']],
  });
  return row?.createdAt ?? null;
}

/** Records the request in the audit log and tells the people who can act on it. Run inside the tenant. */
export async function requestDeletion(organizationId: string, mobile: string, ip: string | null) {
  const person = await RegisteredPerson.findOne({ where: { organizationId, referenceId: mobile } });
  if (!person || person.enrollmentStatus !== 'ENROLLED') {
    throw new AppError(404, 'NO_FACE_ON_FILE', 'There is no face on file for this mobile at this hostel.');
  }
  const earlier = await deletionRequestedAt(person);
  if (earlier) return { requestedAt: earlier, alreadyRequested: true };
  // In a transaction a failed write is an error, so nobody is told a request was saved when it was not.
  await sequelize.transaction((transaction) =>
    audit(
      { organizationId, action: DELETION_REQUESTED, entityType: 'registered_person', entityId: person.id, ipAddress: ip, metadata: { by: 'self' } },
      transaction,
    ),
  );
  await notifyPrivacyAdmins(
    organizationId,
    'Face deletion requested',
    `${person.personName}${person.department ? ` (${person.department})` : ''} asked for their face data to be deleted, using only their mobile number. Check with them first, then open the registration to delete it: ${env.PUBLIC_APP_URL.replace(/\/$/, '')}/persons/${person.id}`,
  );
  return { requestedAt: new Date(), alreadyRequested: false };
}

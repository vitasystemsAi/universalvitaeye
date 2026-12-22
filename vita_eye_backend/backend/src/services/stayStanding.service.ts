import { Op } from 'sequelize';
import { logger } from '../config/logger';
import { Organization, RegisteredPerson, sequelize } from '../models';
import { statusAuditAction } from '../utils/personStatus';
import { standingChange, type StayStanding } from '../utils/stayStanding';
import { audit } from './audit.service';
import { galleryChanged, withLinkedStay } from './persons.service';
import { runInTenant } from './tenancy.service';
import { fetchStayStandings } from './vitaStayLink';

export interface StandingSyncResult {
  checked: number;
  updated: number;
  statusChanges: number;
}

/**
 * Applies Vita Stay tenant standings (active, suspended at the gate, inactive) to this
 * organization's registered people. Runs inside the organization's tenant context.
 */
export async function syncStayStandings(organizationId: string, userId: string | null = null): Promise<StandingSyncResult> {
  const rows = await withLinkedStay(organizationId, userId, fetchStayStandings);
  const byMobile = new Map<string, StayStanding>();
  rows.forEach((row) => {
    if (row.mobile) byMobile.set(row.mobile, { mobile: row.mobile, status: row.status, reason: row.reason });
  });
  const persons = await RegisteredPerson.findAll({
    where: { organizationId },
    attributes: ['id', 'referenceId', 'status', 'statusChangedAt', 'stayStatus', 'stayReason', 'staySyncedAt'],
  });
  let updated = 0;
  let statusChanges = 0;
  for (const person of persons) {
    const standing = byMobile.get(person.referenceId);
    // An empty list is more likely a Vita Stay glitch than every tenant leaving at once.
    if (!standing && byMobile.size === 0) continue;
    const change = standingChange(person, standing);
    if (!change) continue;
    const from = person.status;
    const now = new Date();
    await sequelize.transaction(async (transaction) => {
      await person.update(
        {
          stayStatus: change.stayStatus,
          stayReason: change.stayReason,
          staySyncedAt: now,
          ...(change.status ? { status: change.status, statusChangedAt: now } : {}),
        },
        { transaction },
      );
      if (change.status) {
        await audit(
          {
            organizationId,
            userId,
            action: statusAuditAction(from, change.status),
            entityType: 'registered_person',
            entityId: person.id,
            ipAddress: null,
            metadata: { from, to: change.status, source: 'VITA_STAY', reason: change.stayReason },
          },
          transaction,
        );
      }
    });
    updated += 1;
    if (change.status) statusChanges += 1;
  }
  if (statusChanges) await galleryChanged(organizationId);
  if (updated) logger.info({ organizationId, updated, statusChanges }, 'Vita Stay standings applied');
  return { checked: persons.length, updated, statusChanges };
}

/** Scheduled: every active organization linked to a Vita Stay hostel. One failure never stops the rest. */
export async function syncAllStayStandings() {
  const orgs = await Organization.findAll({
    where: { status: 'ACTIVE', vitaStayLinkCode: { [Op.ne]: null } },
    attributes: ['id'],
  });
  for (const org of orgs) {
    try {
      await runInTenant(org.id, () => syncStayStandings(org.id));
    } catch (err) {
      logger.warn({ organizationId: org.id, err: (err as Error).message }, 'Vita Stay standing sync skipped');
    }
  }
}

import { Op } from 'sequelize';
import { LoginPopup } from '../models';
import type { LoginPopupInput } from '../validators/loginPopup.validators';
import { AppError } from '../utils/errors';
import { platformAudit } from './platformAuth.service';

interface Actor {
  admin: { id: string };
  ip: string | null;
}

/** More than this in a row after one sign-in would only get in the way. */
const MAX_PER_LOGIN = 3;

const isMissingTable = (err: unknown) => (err as { original?: { code?: string } })?.original?.code === 'ER_NO_SUCH_TABLE';

/** The app can be updated before its database is. Say so instead of showing a general error. */
async function needsTable<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (isMissingTable(err)) throw AppError.unavailable('DATABASE_UPDATE_NEEDED', 'Popup messages need a database update first: the login_popups table is missing.');
    throw err;
  }
}

/** JSON columns come back as text on some MySQL-compatible servers. */
const json = <T>(value: T): T => (typeof value === 'string' ? (JSON.parse(value) as T) : value);

function forClient(row: LoginPopup, hasImage: boolean) {
  return {
    id: row.id,
    title: row.title,
    message: row.message ?? '',
    template: row.template,
    design: json(row.design),
    buttonLabel: row.buttonLabel ?? '',
    buttonUrl: row.buttonUrl,
    frequency: row.frequency,
    timesPerDay: row.timesPerDay,
    version: row.version,
    hasImage,
  };
}

const forAdmin = (row: LoginPopup, hasImage: boolean) => ({
  ...forClient(row, hasImage),
  organizationIds: json(row.organizationIds),
  isActive: row.isActive,
  startsAt: row.startsAt,
  endsAt: row.endsAt,
  createdAt: row.createdAt,
});

const withoutImage = {
  include: [[LoginPopup.sequelize!.literal('image IS NOT NULL'), 'hasImage']] as Array<[ReturnType<NonNullable<typeof LoginPopup.sequelize>['literal']>, string]>,
  exclude: ['image'],
};
const hasImage = (row: LoginPopup) => Boolean(Number(row.get('hasImage' as keyof LoginPopup)));

const showingNow = () => {
  const now = new Date();
  return {
    isActive: true,
    [Op.and]: [{ [Op.or]: [{ startsAt: null }, { startsAt: { [Op.lte]: now } }] }, { [Op.or]: [{ endsAt: null }, { endsAt: { [Op.gt]: now } }] }],
  };
};

const reaches = (row: LoginPopup, organizationId: string) => {
  const ids = json(row.organizationIds);
  return !ids || ids.includes(organizationId);
};

export async function activePopups(organizationId: string) {
  try {
    const rows = await LoginPopup.findAll({ where: showingNow(), attributes: withoutImage, order: [['id', 'DESC']] });
    return rows.filter((row) => reaches(row, organizationId)).slice(0, MAX_PER_LOGIN).map((row) => forClient(row, hasImage(row)));
  } catch (err) {
    // Clients must be able to work normally until the table exists.
    if (isMissingTable(err)) return [];
    throw err;
  }
}

export async function activePopupImage(id: number, organizationId: string) {
  const row = await LoginPopup.findOne({ where: { ...showingNow(), id } });
  if (!row?.image || !reaches(row, organizationId)) throw AppError.notFound('Picture');
  return { image: row.image };
}

export const listPopups = () =>
  needsTable(async () => {
    const rows = await LoginPopup.findAll({ attributes: withoutImage, order: [['id', 'DESC']], limit: 200 });
    return rows.map((row) => forAdmin(row, hasImage(row)));
  });

async function find(id: number) {
  const row = await LoginPopup.findByPk(id);
  if (!row) throw AppError.notFound('Popup message');
  return row;
}

export const getPopup = (id: number) =>
  needsTable(async () => {
    const row = await find(id);
    return { ...forAdmin(row, Boolean(row.image)), image: row.image };
  });

const auditDetails = (row: LoginPopup) => ({ popupId: row.id, title: row.title, active: row.isActive, clients: json(row.organizationIds)?.length ?? 'all' });

export const createPopup = ({ showAgain: _showAgain, ...input }: LoginPopupInput, actor: Actor) =>
  needsTable(async () => {
    const row = await LoginPopup.create({ ...input, image: input.image ?? null, createdBy: actor.admin.id });
    await platformAudit({ platformAdminId: actor.admin.id, action: 'LOGIN_POPUP_CREATED', ipAddress: actor.ip, metadata: auditDetails(row) });
    return forAdmin(row, Boolean(row.image));
  });

export const updatePopup = (id: number, { showAgain, image, ...input }: LoginPopupInput, actor: Actor) =>
  needsTable(async () => {
    const row = await find(id);
    await row.update({ ...input, ...(image === undefined ? {} : { image }), ...(showAgain ? { version: row.version + 1 } : {}) });
    await platformAudit({ platformAdminId: actor.admin.id, action: 'LOGIN_POPUP_UPDATED', ipAddress: actor.ip, metadata: auditDetails(row) });
    return forAdmin(row, Boolean(row.image));
  });

export const setPopupActive = (id: number, isActive: boolean, actor: Actor) =>
  needsTable(async () => {
    const row = await find(id);
    await row.update({ isActive });
    await platformAudit({ platformAdminId: actor.admin.id, action: isActive ? 'LOGIN_POPUP_STARTED' : 'LOGIN_POPUP_STOPPED', ipAddress: actor.ip, metadata: auditDetails(row) });
    return forAdmin(row, Boolean(row.image));
  });

export const deletePopup = (id: number, actor: Actor) =>
  needsTable(async () => {
    const row = await find(id);
    await row.destroy();
    await platformAudit({ platformAdminId: actor.admin.id, action: 'LOGIN_POPUP_DELETED', ipAddress: actor.ip, metadata: auditDetails(row) });
    return { deleted: true };
  });

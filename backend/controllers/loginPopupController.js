const { LoginPopup, sequelize } = require('../models');
const { hostelIdsFor } = require('../helpers/hostelAccess');
const { createAuditLog } = require('../helpers/audit');
const { success, created } = require('../utils/response');
const {
  MAX_PER_LOGIN, fail, forAdmin, forClient, reaching, readPopup, showingNow,
} = require('../services/loginPopups');

const guard = (fn) => (req, res, next) => fn(req, res).catch(next);

const withoutImage = {
  include: [[sequelize.literal('image IS NOT NULL'), 'has_image']],
  exclude: ['image'],
};

const find = async (id, options = {}) => {
  const row = await LoginPopup.findByPk(Number(id) || 0, options);
  if (!row) fail('Popup message not found', 404);
  return row;
};
const summary = (id) => find(id, { attributes: withoutImage }).then(forAdmin);

const audit = (req, action, row) => createAuditLog({
  userId: req.user.id,
  action,
  entityType: 'login_popup',
  entityId: row.id,
  newValues: { title: row.title, is_active: row.is_active },
  req,
});

exports.active = guard(async (req, res) => {
  const rows = await LoginPopup.findAll({ where: showingNow(), attributes: withoutImage, order: [['id', 'DESC']] });
  const mine = await reaching(rows, req.user.role, () => hostelIdsFor(req));
  return success(res, mine.slice(0, MAX_PER_LOGIN).map(forClient));
});

exports.activeImage = guard(async (req, res) => {
  const row = await LoginPopup.findOne({ where: { ...showingNow(), id: Number(req.params.id) || 0 } });
  const [mine] = row?.image ? await reaching([row], req.user.role, () => hostelIdsFor(req)) : [];
  if (!mine) fail('Picture not found', 404);
  return success(res, { image: mine.image });
});

exports.list = guard(async (req, res) => {
  const rows = await LoginPopup.findAll({ attributes: withoutImage, order: [['id', 'DESC']], limit: 200 });
  return success(res, rows.map(forAdmin));
});

exports.get = guard(async (req, res) => {
  const row = await find(req.params.id);
  return success(res, { ...(await summary(row.id)), image: row.image });
});

exports.create = guard(async (req, res) => {
  const row = await LoginPopup.create({ ...readPopup(req.body), created_by: req.user.id });
  await audit(req, 'create', row);
  return created(res, await summary(row.id));
});

exports.update = guard(async (req, res) => {
  const values = readPopup(req.body);
  const row = await find(req.params.id);
  await row.update({ ...values, ...(req.body.showAgain === true ? { version: row.version + 1 } : {}) });
  await audit(req, 'update', row);
  return success(res, await summary(row.id));
});

exports.setActive = guard(async (req, res) => {
  if (typeof req.body.isActive !== 'boolean') fail('Say whether the message is on or off');
  const row = await find(req.params.id, { attributes: withoutImage });
  await row.update({ is_active: req.body.isActive });
  await audit(req, 'update', row);
  return success(res, await summary(row.id));
});

exports.remove = guard(async (req, res) => {
  const row = await find(req.params.id, { attributes: withoutImage });
  await row.destroy();
  await audit(req, 'delete', row);
  return success(res, { deleted: true });
});

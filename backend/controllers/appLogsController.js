const { Op } = require('sequelize');
const dayjs = require('dayjs');
const { ApplicationLog } = require('../models');
const { success, error } = require('../utils/response');
const { recordAppLog } = require('../services/appLogger');

const SORT_COLUMNS = new Set([
  'id',
  'created_at',
  'level',
  'source',
  'status_code',
  'error_name',
  'method',
  'resolved',
]);

exports.list = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
    const offset = (page - 1) * limit;

    const where = {};
    if (req.query.level && ['fatal', 'error', 'warn', 'info'].includes(req.query.level)) {
      where.level = req.query.level;
    }
    if (req.query.source && ['backend', 'frontend'].includes(req.query.source)) {
      where.source = req.query.source;
    }
    if (req.query.statusCode && /^\d{3}$/.test(String(req.query.statusCode))) {
      where.status_code = Number(req.query.statusCode);
    }
    if (req.query.method) {
      where.method = String(req.query.method).toUpperCase().slice(0, 12);
    }
    if (req.query.resolved === '1' || req.query.resolved === 'true') {
      where.resolved = true;
    } else if (req.query.resolved === '0' || req.query.resolved === 'false') {
      where.resolved = false;
    }
    if (req.query.role) {
      where.user_role = String(req.query.role).slice(0, 32);
    }
    if (req.query.hostelId && /^\d+$/.test(String(req.query.hostelId))) {
      where.hostel_id = Number(req.query.hostelId);
    }

    const createdAt = {};
    if (req.query.dateFrom && dayjs(req.query.dateFrom).isValid()) {
      createdAt[Op.gte] = dayjs(req.query.dateFrom).startOf('day').toDate();
    }
    if (req.query.dateTo && dayjs(req.query.dateTo).isValid()) {
      createdAt[Op.lte] = dayjs(req.query.dateTo).endOf('day').toDate();
    }
    if (Object.keys(createdAt).length || Object.getOwnPropertySymbols(createdAt).length) {
      where.created_at = createdAt;
    }

    const q = String(req.query.search || '').trim().slice(0, 120);
    if (q) {
      const like = { [Op.like]: `%${q}%` };
      where[Op.or] = [
        { message: like },
        { url: like },
        { error_name: like },
        { user_email: like },
        { stack: like },
      ];
    }

    const sortBy = SORT_COLUMNS.has(req.query.sortBy) ? req.query.sortBy : 'created_at';
    const sortDir = String(req.query.sortDir || 'desc').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

    const todayStart = dayjs().startOf('day').toDate();
    const [{ rows, count }, unresolvedCount, backendCount, frontendCount, todayCount] = await Promise.all([
      ApplicationLog.findAndCountAll({
        where,
        order: [[sortBy, sortDir], ['id', 'DESC']],
        limit,
        offset,
      }),
      ApplicationLog.count({ where: { resolved: false } }),
      ApplicationLog.count({ where: { source: 'backend' } }),
      ApplicationLog.count({ where: { source: 'frontend' } }),
      ApplicationLog.count({ where: { created_at: { [Op.gte]: todayStart } } }),
    ]);

    const normalizedLogs = rows.map((row) => {
      const json = row.toJSON();
      return { ...json, created_at: json.created_at || json.createdAt || null };
    });

    return success(res, {
      logs: normalizedLogs,
      summary: {
        total_matching: count,
        unresolved: unresolvedCount,
        backend: backendCount,
        frontend: frontendCount,
        today: todayCount,
      },
      pagination: {
        page,
        limit,
        total: count,
        totalPages: Math.max(1, Math.ceil(count / limit)),
      },
    });
  } catch (err) {
    return next(err);
  }
};

exports.resolve = async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!id) return error(res, 'Invalid log ID', 400);
    const log = await ApplicationLog.findByPk(id);
    if (!log) return error(res, 'Log entry not found', 404);
    const resolved = req.body?.resolved !== false;
    await log.update({
      resolved,
      resolved_at: resolved ? new Date() : null,
      resolved_by: resolved ? req.user.id : null,
    });
    return success(res, { log }, resolved ? 'Marked as resolved' : 'Reopened log');
  } catch (err) {
    return next(err);
  }
};

exports.cleanup = async (req, res, next) => {
  try {
    const days = Math.min(365, Math.max(1, parseInt(req.query.days, 10) || 30));
    const cutoff = dayjs().subtract(days, 'day').toDate();
    const deleted = await ApplicationLog.destroy({
      where: {
        resolved: true,
        created_at: { [Op.lt]: cutoff },
      },
    });
    return success(res, { deleted, older_than_days: days }, `Removed ${deleted} resolved log(s)`);
  } catch (err) {
    return next(err);
  }
};

exports.ingestClientLog = async (req, res) => {
  const body = req.body || {};
  const message = String(body.message || '').trim();
  if (!message) return error(res, 'message is required', 400);
  recordAppLog({
    level: ['fatal', 'error', 'warn', 'info'].includes(body.level) ? body.level : 'error',
    source: 'frontend',
    method: body.method || 'UI',
    url: body.url || req.headers.referer || null,
    status_code: body.status_code || null,
    error_name: body.error_name || 'ClientError',
    message,
    stack: body.stack || null,
    request_payload: body.request_payload || null,
    user_id: req.user?.id || body.user_id || null,
    user_email: req.user?.email || body.user_email || null,
    user_role: req.user?.role || body.user_role || null,
    hostel_id: body.hostel_id || null,
    ip_address: req.ip || req.headers['x-forwarded-for'] || null,
    user_agent: req.headers['user-agent'] || null,
    metadata: body.metadata || null,
  });
  return success(res, { ok: true }, 'Logged');
};

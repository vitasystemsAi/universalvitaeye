const { error } = require('../utils/response');

const authorize = (...roles) => {
  return async (req, res, next) => {
    if (!req.user) {
      return error(res, 'Unauthorized', 401);
    }
    if (roles.includes(req.user.role)) {
      return next();
    }
    if (req.user.role === 'staff' && roles.includes('supervisor')) {
      const { Staff } = require('../models');
      const staff = await Staff.findOne({ where: { user_id: req.user.id }, attributes: ['allowed_pages'] });
      if (staff && Array.isArray(staff.allowed_pages) && staff.allowed_pages.length > 0) {
        return next();
      }
    }
    return error(res, 'Forbidden: insufficient permissions', 403);
  };
};

const PERMISSIONS = {
  super_admin: ['*'],
  owner: ['*'],
  supervisor: [
    'hostels:read', 'rooms:*', 'beds:*', 'tenants:*', 'staff:*',
    'rent:*', 'expenses:*', 'visitors:*', 'complaints:*', 'maintenance:*',
    'notices:*', 'attendance:*', 'inventory:*', 'reports:read', 'documents:*',
  ],
  tenant: [
    'profile:read', 'profile:update', 'rent:read', 'rent:pay',
    'complaints:create', 'complaints:read', 'visitors:create', 'visitors:read',
    'documents:read', 'notices:read', 'notifications:read',
  ],
  staff: [
    'attendance:read', 'complaints:read', 'maintenance:read', 'notices:read',
    'visitors:create', 'visitors:read', 'visitors:checkout',
  ],
  seeker: [
    'profile:read', 'profile:update', 'notifications:read', 'bookings:*',
  ],
};

const checkPermission = (permission) => {
  return (req, res, next) => {
    const userPerms = PERMISSIONS[req.user.role] || [];
    const hasPermission = userPerms.includes('*')
      || userPerms.includes(permission)
      || userPerms.some((p) => {
        const [module] = permission.split(':');
        return p === `${module}:*`;
      });

    if (!hasPermission) {
      return error(res, 'Forbidden: insufficient permissions', 403);
    }
    next();
  };
};

const requirePageAccess = (pageKey) => {
  return async (req, res, next) => {
    if (!req.user) return error(res, 'Unauthorized', 401);
    if (['super_admin', 'owner'].includes(req.user.role)) return next();
    if (['staff', 'supervisor'].includes(req.user.role)) {
      const { Staff } = require('../models');
      const staff = await Staff.findOne({ where: { user_id: req.user.id }, attributes: ['allowed_pages'] });
      if (staff && Array.isArray(staff.allowed_pages) && staff.allowed_pages.length > 0) {
        if (!staff.allowed_pages.includes(pageKey)) {
          return error(res, `Forbidden: no access to ${pageKey}`, 403);
        }
      }
    }
    return next();
  };
};

module.exports = { authorize, checkPermission, requirePageAccess, PERMISSIONS };

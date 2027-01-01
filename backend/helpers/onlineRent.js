const { locateTenant } = require('./deskRecord');

/**
 * Gateway orders and autopay read invoices from the main database only. A PG with its own database numbers its invoices
 * separately, so paying there could settle a different person's invoice. Refuse clearly until orders carry the PG.
 */
const refuseIfSeparate = async (user) => {
  const stay = await locateTenant(user.id);
  if (!stay?.ctx.isolated) return;
  throw Object.assign(new Error('Online payment is not available for this PG yet. Please pay at the PG desk.'), { statusCode: 409 });
};

module.exports = { refuseIfSeparate };

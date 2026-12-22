/**
 * BIC-053 — deposit held = opening deposit_amount until the first ledger row,
 * then deposit_balance after each collect / deduct / refund / forfeit.
 */
const KINDS = new Set(['collect', 'deduct', 'refund', 'forfeit']);
const METHODS = new Set(['cash', 'upi', 'bank', 'adjustment']);

const httpError = (status, message) => {
  const err = new Error(message);
  err.statusCode = status;
  throw err;
};

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const heldOf = (tenant) => (
  tenant.deposit_balance == null ? round2(tenant.deposit_amount) : round2(tenant.deposit_balance)
);

const statusOf = (held, rows) => {
  if (held > 0) return 'held';
  const last = rows[0];
  if (!last) return 'none';
  if (last.kind === 'refund') return 'refunded';
  if (last.kind === 'forfeit' || last.kind === 'deduct') return 'forfeited';
  return 'none';
};

const list = async (tenant, Ledger) => {
  const DepositLedger = Ledger || require('../models').DepositLedger;
  const rows = await DepositLedger.findAll({
    where: { tenant_id: tenant.id },
    order: [['id', 'DESC']],
    limit: 50,
  });
  const held = heldOf(tenant);
  return {
    held,
    contract: round2(tenant.deposit_amount),
    status: statusOf(held, rows),
    entries: rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      amount: Number(row.amount),
      method: row.method,
      note: row.note,
      created_at: row.createdAt,
    })),
  };
};

const post = async ({ tenant, user, body, Ledger }) => {
  const kind = String(body.kind || '').toLowerCase();
  if (!KINDS.has(kind)) httpError(422, 'kind must be collect, deduct, refund, or forfeit');
  const amount = round2(body.amount);
  if (!(amount > 0)) httpError(422, 'amount must be greater than 0');
  const method = METHODS.has(body.method) ? body.method : 'cash';
  const held = heldOf(tenant);
  const next = kind === 'collect' ? round2(held + amount) : round2(held - amount);
  if (next < 0) httpError(422, 'That is more than the deposit held');
  if (kind === 'refund') {
    const { MoveInspection } = require('../models');
    const inspected = await MoveInspection.findOne({ where: { tenant_id: tenant.id, kind: 'out' } });
    if (!inspected) httpError(422, 'Move-out inspection is required before a deposit refund');
  }

  const DepositLedger = Ledger || require('../models').DepositLedger;
  const row = await DepositLedger.create({
    tenant_id: tenant.id,
    hostel_id: tenant.hostel_id,
    kind,
    amount,
    method,
    note: String(body.note || '').slice(0, 500) || null,
    created_by: user?.id || null,
  });
  await tenant.update({ deposit_balance: next });
  const view = await list(tenant, Ledger);
  view.entry = { id: row.id, kind, amount, method };
  return view;
};

module.exports = { list, post, heldOf };

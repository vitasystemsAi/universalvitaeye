/**
 * Move imported previous balances onto their own old-due invoices.
 * Preview: node scripts/splitOldDues.js --hostel=16
 * Write:   node scripts/splitOldDues.js --hostel=16 --apply
 */
const { getModelsForHostel } = require('../helpers/hostelContext');
const { splitOldDues } = require('../services/oldDues');

(async () => {
  const hostelId = Number((process.argv.find((arg) => arg.startsWith('--hostel=')) || '').split('=')[1]);
  const apply = process.argv.includes('--apply');
  if (!hostelId) throw new Error('Pass --hostel=<id>');
  const ctx = await getModelsForHostel(hostelId);
  if (!ctx.hostel) throw new Error('Hostel not found');
  const { split, review } = await splitOldDues(ctx.models, { hostelId, apply });
  const sum = split.reduce((total, row) => total + row.old_due, 0);
  console.log(`${apply ? 'APPLIED' : 'PREVIEW ONLY'} · ${ctx.hostel.name}`);
  console.log(`Split: ${split.length} invoice(s), old due total ₹${sum}`);
  split.forEach((row) => console.log(JSON.stringify(row)));
  console.log(`Left for review: ${review.length}`);
  review.forEach((row) => console.log(JSON.stringify(row)));
  process.exit(0);
})().catch((err) => { console.error(err.message); process.exit(1); });

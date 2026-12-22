/**
 * Single-page rate card: people (Vita Stay) × cameras (VITA EYE)
 * Run: node generate-pricing-pdf.js
 */
const PDFDocument = require('pdfkit');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, 'VitaStay-VitaEye-Capacity-Pricing.pdf');

const NAVY = '#0B1D3A';
const GREEN = '#2E7D1B';
const INK = '#0F172A';
const MUTED = '#475569';
const LINE = '#94A3B8';
const CREAM = '#F7F2E2';
const WHITE = '#FFFFFF';
const ROW_ALT = '#EEF2FF';

/** People bands (Vita Stay capacity) */
const PEOPLE = [50, 100, 200, 300, 500, 750, 1000];

/** Camera counts (VITA EYE) */
const CAMS = [1, 2, 3, 4, 6, 8];

/**
 * Combined monthly INR (excl. GST), gunshot.
 * Base = Stay Gold-equivalent for that headcount (marketplace + gate entitlement)
 * + camera compute (₹799 / cam after first included gate station).
 *
 * First camera is lightly discounted (gate station in Gold); each extra cam +799.
 */
function stayBase(people) {
  if (people <= 50) return 3999;
  if (people <= 100) return 4999;
  if (people <= 200) return 7499;
  if (people <= 300) return 9999;
  if (people <= 500) return 14999;
  if (people <= 750) return 17999;
  return 19999; // 1000
}

function combinedPrice(people, cams) {
  const base = stayBase(people);
  // 1 cam included at Gold gate rate; each additional +799
  const camExtra = Math.max(0, cams - 1) * 799;
  // denser sites need slightly more AI headroom from cam 1
  const dense = people >= 500 && cams >= 4 ? 500 : 0;
  return base + camExtra + dense;
}

function fmt(n) {
  return '₹' + n.toLocaleString('en-IN');
}

const doc = new PDFDocument({
  size: 'A4',
  layout: 'landscape',
  margins: { top: 28, bottom: 28, left: 28, right: 28 },
  info: {
    Title: 'Vita Stay + VITA EYE — People × Cameras Pricing',
    Author: 'VITA Systems',
    Subject: 'Single-page combined capacity rate card',
  },
});

const stream = fs.createWriteStream(OUT);
doc.pipe(stream);

const pageW = 841.89;
const pageH = 595.28;

// Header bar
doc.rect(0, 0, pageW, 44).fill(NAVY);
doc.fillColor(WHITE).font('Helvetica-Bold').fontSize(14).text('VITA SYSTEMS', 28, 10);
doc.font('Helvetica').fontSize(8).fillColor('#A7F3A0').text('Vita Stay  +  VITA EYE  ·  Combined capacity pricing', 28, 28);
doc.font('Helvetica-Bold').fontSize(9).fillColor(WHITE)
  .text('SINGLE PAGE  ·  INR excl. GST  ·  per site / month', 480, 16, { width: 330, align: 'right' });

doc.fillColor(INK);
doc.font('Helvetica').fontSize(8).fillColor(MUTED)
  .text(
    'Rows = people / beds (Vita Stay). Columns = cameras (VITA EYE). Price = Stay Gold base for that headcount + cameras (1st cam in gate rate; +₹799 each extra). Yearly = 10× monthly.',
    28,
    52,
    { width: 785 }
  );

// Matrix
const originX = 28;
const originY = 72;
const labelW = 88;
const colW = (785 - labelW) / CAMS.length;
const headerH = 22;
const rowH = 28;

// Corner + camera headers
doc.rect(originX, originY, labelW, headerH).fill(NAVY);
doc.fillColor(WHITE).font('Helvetica-Bold').fontSize(7.5)
  .text('People \\ Cams', originX + 4, originY + 7, { width: labelW - 8, align: 'left' });

CAMS.forEach((c, i) => {
  const x = originX + labelW + i * colW;
  doc.rect(x, originY, colW, headerH).fill(NAVY);
  doc.fillColor(WHITE).font('Helvetica-Bold').fontSize(8)
    .text(c + ' cam' + (c > 1 ? 's' : ''), x + 2, originY + 7, { width: colW - 4, align: 'center' });
});

PEOPLE.forEach((p, ri) => {
  const y = originY + headerH + ri * rowH;
  const bg = ri % 2 === 0 ? CREAM : WHITE;

  doc.rect(originX, y, labelW, rowH).fill(NAVY);
  doc.fillColor(WHITE).font('Helvetica-Bold').fontSize(9)
    .text(p.toLocaleString('en-IN') + ' people', originX + 4, y + 9, { width: labelW - 8, align: 'left' });

  CAMS.forEach((c, ci) => {
    const x = originX + labelW + ci * colW;
    const price = combinedPrice(p, c);
    doc.save().rect(x, y, colW, rowH).fill(bg).restore();
    doc.save().strokeColor(LINE).lineWidth(0.5).rect(x, y, colW, rowH).stroke().restore();

    doc.fillColor(INK).font('Helvetica-Bold').fontSize(9)
      .text(fmt(price), x + 2, y + 6, { width: colW - 4, align: 'center' });
    doc.fillColor(MUTED).font('Helvetica').fontSize(6.5)
      .text('yr ' + fmt(price * 10), x + 2, y + 17, { width: colW - 4, align: 'center' });
  });
});

const matrixBottom = originY + headerH + PEOPLE.length * rowH;

// Legend / notes strip
const noteY = matrixBottom + 10;
doc.rect(28, noteY, 785, 52).fill('#E8F5E9');
doc.fillColor(GREEN).font('Helvetica-Bold').fontSize(8).text('HOW TO READ', 36, noteY + 6);
doc.fillColor(INK).font('Helvetica').fontSize(7.5).text(
  'Example: 100 people + 1 camera = ' + fmt(combinedPrice(100, 1)) +
    ' / mo   ·   100 people + 4 cameras = ' + fmt(combinedPrice(100, 4)) +
    ' / mo   ·   500 people + 1 camera = ' + fmt(combinedPrice(500, 1)) +
    ' / mo   ·   500 people + 4 cameras = ' + fmt(combinedPrice(500, 4)) + ' / mo',
  36,
  noteY + 18,
  { width: 770 }
);
doc.font('Helvetica').fontSize(7).fillColor(MUTED).text(
  'Includes Vita Stay Gold (ERP + online booking + tenant portal + Eye gate) for that headcount, plus listed cameras. ' +
    'Extra camera beyond 8 → +₹799/cam. GST 18% extra. No booking commission. One fee per site. Accuracy: list ±5%. 07 Mar 2026 · VITA Systems · Confidential',
  36,
  noteY + 34,
  { width: 770 }
);

// Quick reference chips
const chipY = noteY + 62;
doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(7.5).text('STAY BASE (0–1 cam gate):', 28, chipY);
const bases = [
  ['≤50', stayBase(50)],
  ['100', stayBase(100)],
  ['200', stayBase(200)],
  ['300', stayBase(300)],
  ['500', stayBase(500)],
  ['750', stayBase(750)],
  ['1000', stayBase(1000)],
];
let bx = 150;
bases.forEach(([label, price]) => {
  doc.roundedRect(bx, chipY - 3, 88, 16, 3).fill(CREAM);
  doc.fillColor(INK).font('Helvetica').fontSize(7)
    .text(label + ' → ' + fmt(price), bx + 4, chipY + 1, { width: 80 });
  bx += 94;
});

doc.end();

stream.on('finish', () => {
  console.log('Wrote', OUT);
  // Also print a few cells for sanity
  console.log('Sample 100p×1=', combinedPrice(100, 1), '100p×4=', combinedPrice(100, 4));
  console.log('Sample 500p×1=', combinedPrice(500, 1), '500p×4=', combinedPrice(500, 4));
});

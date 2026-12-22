/**
 * BIC-057 — pull amount / vendor / date out of text sitting in a bill file.
 * shortcut: no OCR engine; a photo with no embedded text returns blanks and save still works.
 */
const scanBuffer = (buf) => {
  const text = Buffer.isBuffer(buf) ? buf.toString('latin1') : String(buf || '');
  const amountMatch = text.match(/(?:Rs\.?|INR|Total)\s*:?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i);
  const vendorMatch = text.match(/Vendor\s*:\s*([A-Za-z0-9 .&-]{2,40})/);
  const dateMatch = text.match(/(20\d{2}-\d{2}-\d{2})/);
  const amount = amountMatch ? Number(amountMatch[1].replace(/,/g, '')) : null;
  return {
    amount: Number.isFinite(amount) ? amount : null,
    vendor: vendorMatch ? vendorMatch[1].trim() : null,
    expense_date: dateMatch ? dateMatch[1] : null,
    ocr: Boolean(amountMatch || vendorMatch),
  };
};

module.exports = { scanBuffer };

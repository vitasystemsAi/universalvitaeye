/**
 * Booking, receipt and invoice numbers are unique columns, so a repeat refuses a real booking or payment.
 */
const { generateReceiptNumber, generateInvoiceNumber } = require('../helpers/token');

describe('document numbers', () => {
  test.each([
    ['BKG', () => generateReceiptNumber('BKG')],
    ['RCP', () => generateReceiptNumber()],
    ['INV', () => generateInvoiceNumber()],
    ['VS', () => generateInvoiceNumber('VS')],
  ])('%s carries the date and 8 random digits', (prefix, make) => {
    expect(make()).toMatch(new RegExp(`^${prefix}-\\d{8}-\\d{8}$`));
  });
});

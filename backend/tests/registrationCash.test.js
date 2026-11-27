const { splitRegistrationCash } = require('../services/registrationCash');

describe('registration cash', () => {
  test('rent and deposit paid together are separate income rows', () => {
    const rows = splitRegistrationCash(
      [{ method: 'cash', amount: 13000 }],
      8000,
      5000,
    );
    expect(rows).toEqual([
      { method: 'cash', amount: 8000, category: 'rent' },
      { method: 'cash', amount: 5000, category: 'deposit' },
    ]);
  });

  test('a short payment stays on rent until rent is covered', () => {
    const rows = splitRegistrationCash(
      [{ method: 'upi', amount: 6000, reference: 'U1' }],
      8000,
      5000,
    );
    expect(rows).toEqual([
      { method: 'upi', amount: 6000, reference: 'U1', category: 'rent' },
    ]);
  });
});

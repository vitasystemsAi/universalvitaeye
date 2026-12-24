const { cleanTenantName, displayTenantName } = require('../utils/tenantDisplayName');

describe('tenant Name + Room display', () => {
  test('renders clean name plus the current room number', () => {
    expect(displayTenantName('Basha', 'G1')).toBe('Basha G1');
    expect(displayTenantName('Gopal Krishna', '101')).toBe('Gopal Krishna 101');
    expect(displayTenantName('Vinay 409', '409')).toBe('Vinay 409');
  });

  test('updates automatically after a room transfer without rewriting the stored name', () => {
    const stored = cleanTenantName('Basha G1', 'G1');
    expect(stored).toBe('Basha');
    expect(displayTenantName(stored, 'G1')).toBe('Basha G1');
    expect(displayTenantName(stored, '101')).toBe('Basha 101');
  });
});

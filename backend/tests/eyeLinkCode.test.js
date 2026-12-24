const { ensureEyeLinkCode, ensureEyeLinkCodeForGold, regenerateEyeLinkCode } = require('../services/eyeLinkCode');

const hostelStub = (code = null, plan = 'gold') => {
  const hostel = {
    eye_link_code: code,
    plan,
    update: jest.fn(async (values) => {
      Object.assign(hostel, values);
      return hostel;
    }),
  };
  return hostel;
};

describe('eyeLinkCode', () => {
  it('keeps an existing 12-digit code', async () => {
    const hostel = hostelStub('123456789012');
    await expect(ensureEyeLinkCode(hostel)).resolves.toBe('123456789012');
    expect(hostel.update).not.toHaveBeenCalled();
  });

  it('issues a code on Gold when none exists', async () => {
    const hostel = hostelStub(null, 'gold');
    const code = await ensureEyeLinkCodeForGold(hostel);
    expect(code).toMatch(/^\d{12}$/);
    expect(hostel.eye_link_code).toBe(code);
  });

  it('does not issue a Gold code for Silver', async () => {
    const hostel = hostelStub(null, 'silver');
    await expect(ensureEyeLinkCodeForGold(hostel)).resolves.toBeNull();
    expect(hostel.update).not.toHaveBeenCalled();
  });

  it('replaces a leaked code with a different 12-digit value', async () => {
    const hostel = hostelStub('123456789012');
    const rotated = await regenerateEyeLinkCode(hostel);
    expect(rotated.previous).toBe('123456789012');
    expect(rotated.code).toMatch(/^\d{12}$/);
    expect(rotated.code).not.toBe('123456789012');
    expect(hostel.eye_link_code).toBe(rotated.code);
  });
});

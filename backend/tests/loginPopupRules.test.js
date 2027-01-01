const { isPopupImage, isPopupLink, reaching, readPopup } = require('../services/loginPopups');

const PNG = `data:image/png;base64,${Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').toString('base64')}`;
const valid = {
  title: 'Happy Diwali!',
  message: 'Warm wishes',
  template: 'diwali',
  design: {
    from: '#3b0a45', to: '#16062b', accent: '#ffb52e', art: 'diya', effect: 'lanterns', entrance: 'pop', textEffect: 'shimmer', imageEffect: 'float', layout: 'card',
  },
  roles: ['owner'],
  hostelIds: null,
  frequency: 'once',
  isActive: true,
};
const problem = (change) => {
  try {
    readPopup({ ...valid, ...change });
    return null;
  } catch (err) {
    return `${err.statusCode} ${err.message}`;
  }
};

describe('login popup rules', () => {
  test('a valid message becomes table columns', () => {
    expect(readPopup(valid)).toMatchObject({ title: 'Happy Diwali!', roles: ['owner'], hostel_ids: null, button_url: null, starts_at: null, is_active: true });
  });

  test('"no picture sent" keeps the stored one and null removes it', () => {
    expect(readPopup(valid)).not.toHaveProperty('image');
    expect(readPopup({ ...valid, image: null }).image).toBeNull();
    expect(readPopup({ ...valid, image: PNG }).image).toBe(PNG);
  });

  test('text escaped by xss-clean is restored', () => {
    expect(readPopup({ ...valid, title: 'Rent &lt; 5000' }).title).toBe('Rent < 5000');
  });

  test('each mistake is named', () => {
    expect(problem({ title: ' ' })).toBe('422 Write a title');
    expect(problem({ roles: [] })).toBe('422 Choose who sees the message');
    expect(problem({ roles: ['super_admin'] })).toBe('422 Choose a valid group of people');
    expect(problem({ timesPerDay: 0 })).toBe('422 Use 1 to 20 times a day');
    expect(problem({ timesPerDay: 2 })).toBeNull();
    expect(problem({ hostelIds: [] })).toBe('422 Choose at least one PG');
    expect(problem({ design: { ...valid.design, from: 'red;}' } })).toBe('422 Choose all three colours');
    expect(problem({ design: undefined })).toBe('422 Choose all three colours');
    expect(problem({ startsAt: '2027-01-14', endsAt: '2027-01-13' })).toBe('422 The end must be after the start');
    expect(problem({ image: 'https://example.com/a.png' })).toBe('422 Use a JPG, PNG, WebP or GIF picture');
  });

  test('only real pictures and safe links are accepted', () => {
    expect(isPopupImage(PNG)).toBe(true);
    expect(isPopupImage(PNG.replace('png', 'jpeg'))).toBe(false);
    expect(isPopupImage(`data:image/svg+xml;base64,${Buffer.from('<svg/>').toString('base64')}`)).toBe(false);
    expect(isPopupLink('/rent')).toBe(true);
    expect(isPopupLink('https://vitastay.in/offer')).toBe(true);
    ['javascript:alert(1)', '//evil.example', '/\\evil.example', 'http://vitastay.in', 'rent'].forEach((bad) => expect(isPopupLink(bad)).toBe(false));
  });

  test('a message reaches only its roles and PGs, and looks PGs up only when needed', async () => {
    const all = { id: 1, roles: ['owner'], hostel_ids: null };
    const tenants = { id: 2, roles: ['tenant'], hostel_ids: null };
    const one = { id: 3, roles: '["owner"]', hostel_ids: '[16]' };
    const lookup = jest.fn().mockResolvedValue([7]);
    expect(await reaching([all, tenants], 'owner', lookup)).toEqual([all]);
    expect(lookup).not.toHaveBeenCalled();
    expect(await reaching([all, one], 'owner', lookup)).toEqual([all]);
    expect(await reaching([one], 'owner', async () => [16])).toEqual([one]);
  });
});

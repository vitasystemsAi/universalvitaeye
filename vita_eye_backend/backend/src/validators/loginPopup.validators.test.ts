import { describe, expect, it } from 'vitest';
import { isPopupImage, isPopupLink, loginPopupSchema } from './loginPopup.validators';

const PNG = `data:image/png;base64,${Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').toString('base64')}`;
const valid = {
  title: 'Happy Diwali!',
  template: 'diwali',
  design: { from: '#3b0a45', to: '#16062b', accent: '#ffb52e', art: 'diya', effect: 'lanterns', entrance: 'pop', textEffect: 'shimmer', imageEffect: 'float', layout: 'card' },
  frequency: 'once',
  isActive: true,
};
const problems = (change: object) => loginPopupSchema.safeParse({ ...valid, ...change }).error?.issues.map((i) => i.path.join('.')) ?? [];

describe('login popup input', () => {
  it('accepts a message with only the needed parts and fills the rest', () => {
    expect(loginPopupSchema.parse(valid)).toMatchObject({ message: null, buttonUrl: null, organizationIds: null, startsAt: null, endsAt: null, showAgain: false });
  });

  it('keeps "no picture sent" apart from "remove the picture"', () => {
    expect(loginPopupSchema.parse(valid).image).toBeUndefined();
    expect(loginPopupSchema.parse({ ...valid, image: null }).image).toBeNull();
  });

  it('names the field that is wrong', () => {
    expect(problems({ title: ' ' })).toEqual(['title']);
    expect(problems({ design: { ...valid.design, from: 'red;}' } })).toEqual(['design.from']);
    expect(problems({ startsAt: '2027-01-14', endsAt: '2027-01-13' })).toEqual(['endsAt']);
    expect(problems({ organizationIds: [] })).toEqual(['organizationIds']);
    expect(problems({ timesPerDay: 0 })).toEqual(['timesPerDay']);
    expect(problems({ timesPerDay: 2 })).toEqual([]);
  });

  it('accepts real pictures only', () => {
    expect(isPopupImage(PNG)).toBe(true);
    expect(isPopupImage(PNG.replace('png', 'jpeg'))).toBe(false);
    expect(isPopupImage(`data:image/svg+xml;base64,${Buffer.from('<svg/>').toString('base64')}`)).toBe(false);
  });

  it('accepts app pages and https links only', () => {
    expect(isPopupLink('/alerts')).toBe(true);
    expect(isPopupLink('https://vitastay.in/offer')).toBe(true);
    for (const bad of ['javascript:alert(1)', '//evil.example', '/\\evil.example', 'http://vitastay.in', 'offer']) expect(isPopupLink(bad)).toBe(false);
  });
});

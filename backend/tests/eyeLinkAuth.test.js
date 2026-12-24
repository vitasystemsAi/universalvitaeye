const { safeEqual, linkConfigured, keyMatches } = require('../services/eyeLinkAuth');

describe('eyeLinkAuth', () => {
  const previous = {
    current: process.env.VITA_LINK_SECRET,
    prior: process.env.VITA_LINK_SECRET_PREVIOUS,
  };

  afterEach(() => {
    if (previous.current === undefined) delete process.env.VITA_LINK_SECRET;
    else process.env.VITA_LINK_SECRET = previous.current;
    if (previous.prior === undefined) delete process.env.VITA_LINK_SECRET_PREVIOUS;
    else process.env.VITA_LINK_SECRET_PREVIOUS = previous.prior;
  });

  it('compares secrets without depending on length', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abcd')).toBe(false);
    expect(safeEqual('abc', 'xyz')).toBe(false);
  });

  it('accepts the current and previous link keys', () => {
    process.env.VITA_LINK_SECRET = 'current-link-key';
    process.env.VITA_LINK_SECRET_PREVIOUS = 'previous-link-key';
    expect(linkConfigured()).toBe(true);
    expect(keyMatches('current-link-key')).toBe(true);
    expect(keyMatches('previous-link-key')).toBe(true);
    expect(keyMatches('wrong-key')).toBe(false);
  });

  it('treats an empty current and previous key as not configured', () => {
    process.env.VITA_LINK_SECRET = '';
    process.env.VITA_LINK_SECRET_PREVIOUS = '';
    expect(linkConfigured()).toBe(false);
    expect(keyMatches('anything')).toBe(false);
  });
});

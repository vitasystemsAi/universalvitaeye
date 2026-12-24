const client = require('../services/vitaEyeClient');

describe('vitaEyeClient', () => {
  const previous = {
    url: process.env.VITA_EYE_URL,
    api: process.env.VITA_EYE_API_URL,
    secret: process.env.VITA_LINK_SECRET,
    fetch: global.fetch,
  };

  afterEach(() => {
    if (previous.url === undefined) delete process.env.VITA_EYE_URL;
    else process.env.VITA_EYE_URL = previous.url;
    if (previous.api === undefined) delete process.env.VITA_EYE_API_URL;
    else process.env.VITA_EYE_API_URL = previous.api;
    if (previous.secret === undefined) delete process.env.VITA_LINK_SECRET;
    else process.env.VITA_LINK_SECRET = previous.secret;
    global.fetch = previous.fetch;
  });

  it('fails clearly when the Vita Eye URL is missing', async () => {
    delete process.env.VITA_EYE_URL;
    delete process.env.VITA_EYE_API_URL;
    process.env.VITA_LINK_SECRET = 'link-secret';
    await expect(client.health()).rejects.toMatchObject({
      statusCode: 503,
      code: 'vita_eye_url_missing',
    });
  });

  it('fails clearly when the shared secret is missing', async () => {
    process.env.VITA_EYE_URL = 'http://vita-eye.test';
    process.env.VITA_LINK_SECRET = '';
    await expect(client.health()).rejects.toMatchObject({
      statusCode: 503,
      code: 'link_not_configured',
    });
  });

  it('retries a transient network error and then succeeds', async () => {
    process.env.VITA_EYE_URL = 'http://vita-eye.test';
    process.env.VITA_LINK_SECRET = 'link-secret';
    global.fetch = jest.fn()
      .mockRejectedValueOnce(Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNRESET' } }))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Map(),
        text: async () => JSON.stringify({ success: true, data: { status: 'ok' } }),
      });
    const result = await client.ping();
    expect(result.status).toBe('ok');
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(global.fetch.mock.calls[0][1].headers['X-Vita-Link-Key']).toBe('link-secret');
  });

  it('maps 401 to a secret mismatch and 422 to a rejected face', async () => {
    process.env.VITA_EYE_URL = 'http://vita-eye.test';
    process.env.VITA_LINK_SECRET = 'link-secret';
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
      headers: new Map(),
      text: async () => JSON.stringify({ message: 'nope' }),
    });
    await expect(client.request('/api/v1/link/health')).rejects.toMatchObject({
      statusCode: 401,
      code: 'link_secret_mismatch',
    });

    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 422,
      headers: new Map(),
      text: async () => JSON.stringify({ message: 'Face not usable' }),
    });
    await expect(client.request('/faces')).rejects.toMatchObject({
      statusCode: 422,
      code: 'vita_eye_rejected',
    });
  });

  it('surfaces Vita Eye 422 quality reasons from the link envelope', async () => {
    process.env.VITA_EYE_URL = 'http://vita-eye.test';
    process.env.VITA_LINK_SECRET = 'link-secret';
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 422,
      headers: new Map(),
      text: async () => JSON.stringify({
        success: false,
        error: {
          code: 'FACE_QUALITY_REJECTED',
          message: 'No face found in the still',
          details: { reasons: ['NO_FACE'] },
        },
      }),
    });
    await expect(client.request('/api/v1/link/embed')).rejects.toMatchObject({
      statusCode: 422,
      code: 'FACE_QUALITY_REJECTED',
      message: 'No face found in the still',
      errors: { reasons: ['NO_FACE'] },
    });
  });
});

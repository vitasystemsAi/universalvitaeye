const request = require('supertest');
const app = require('../app');
const { keyMatches } = require('../controllers/iclockController');

describe('demo login and gate reader defaults', () => {
  const previous = {
    NODE_ENV: process.env.NODE_ENV,
    DEMO_MODE: process.env.DEMO_MODE,
  };

  afterEach(() => {
    process.env.NODE_ENV = previous.NODE_ENV;
    process.env.DEMO_MODE = previous.DEMO_MODE;
  });

  test('POST /api/public/demo/enter is off when demo mode is false', async () => {
    process.env.NODE_ENV = 'development';
    process.env.DEMO_MODE = 'false';
    const res = await request(app).post('/api/public/demo/enter').send({ role: 'owner' });
    expect(res.status).toBe(404);
    expect(res.body.data?.accessToken).toBeUndefined();
  });

  test('POST /api/public/demo/enter is off outside development and test', async () => {
    process.env.DEMO_MODE = 'true';
    process.env.NODE_ENV = 'production';
    const production = await request(app).post('/api/public/demo/enter').send({ role: 'owner' });
    expect(production.status).toBe(404);

    process.env.NODE_ENV = 'staging';
    const staging = await request(app).post('/api/public/demo/enter').send({ role: 'super_admin' });
    expect(staging.status).toBe(404);
    expect(staging.body.data?.accessToken).toBeUndefined();
  });

  test('super_admin is not a demo role', async () => {
    process.env.NODE_ENV = 'development';
    process.env.DEMO_MODE = 'true';
    const res = await request(app).post('/api/public/demo/enter').send({ role: 'super_admin' });
    expect(res.status).toBe(422);
    expect(res.body.data?.accessToken).toBeUndefined();
  });

  test('an unknown serial on the reader paths is not a registered device', async () => {
    const pull = await request(app).get('/iclock/getrequest?SN=ABC12345');
    expect(pull.status).toBe(404);
    expect(pull.text.startsWith('C:')).toBe(false);

    const ack = await request(app).post('/iclock/devicecmd?SN=ABC12345').send('ID=1&Return=0');
    expect(ack.status).toBe(404);

    const punch = await request(app).post('/iclock/cdata?SN=ABC12345&table=ATTLOG').send('1001\t2026-11-09 08:01:00');
    expect(punch.status).toBe(404);
  });

  test('sample listings stay off the public listing API', async () => {
    const { isDemoListing } = require('../services/demoCatalog');
    expect(isDemoListing('VSDEM02', 'Banjara Hills Stay')).toBe(true);
    expect(isDemoListing('NPH001', '')).toBe(true);
    expect(isDemoListing('rds-4', 'Koramangala PG')).toBe(false);

    const hidden = await request(app).get('/api/public/listings/VSDEM02');
    expect(hidden.status).toBe(404);

    const demo = await request(app).get('/api/public/demo/listings/VSDEM02');
    expect(demo.status).toBe(200);
    expect(demo.body.data.hostel.name).toBe('Banjara Hills Stay');
  });

  test('a reader key must match and a missing key does not', () => {
    expect(keyMatches('abc', 'abc')).toBe(true);
    expect(keyMatches('abc', 'abd')).toBe(false);
    expect(keyMatches('', 'abc')).toBe(false);
    expect(keyMatches('abc', '')).toBe(false);
  });
});

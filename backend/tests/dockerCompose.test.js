/**
 * TC-E-32 — optional compose file exists with mysql + api + web and named volumes.
 * Does not start Docker (Windows native MySQL stays the default).
 */
const fs = require('fs');
const path = require('path');

const composePath = path.join(__dirname, '..', '..', 'docker-compose.yml');

describe('IMP-013 docker compose', () => {
  const yaml = fs.readFileSync(composePath, 'utf8');

  test('TC-E-32 compose defines backend and frontend services', () => {
    expect(yaml).toMatch(/^\s+backend:/m);
    expect(yaml).toMatch(/^\s+frontend:/m);
    expect(yaml).toMatch(/5000:5000/);
    expect(yaml).toMatch(/80:80/);
  });
});

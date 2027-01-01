/** The normal frontend, on the test port and pointed at the test API. */
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const frontend = process.cwd();
const require = createRequire(path.join(frontend, 'package.json'));
const vitePath = path.join(path.dirname(require.resolve('vite/package.json')), 'dist/node/index.js');
const { createServer } = await import(pathToFileURL(vitePath));
const { default: base } = await import(pathToFileURL(path.join(frontend, 'vite.config.js')));

const target = `http://127.0.0.1:${process.env.API_PORT}`;
const proxy = Object.fromEntries(Object.entries(base.server.proxy).map(([key, rule]) => [key, { ...rule, target }]));
const server = await createServer({
  ...base,
  configFile: false,
  root: frontend,
  cacheDir: process.env.WEB_CACHE,
  server: { ...base.server, host: '127.0.0.1', port: Number(process.env.WEB_PORT), proxy },
});
await server.listen();

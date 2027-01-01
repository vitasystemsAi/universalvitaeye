#!/usr/bin/env node
/**
 * VitaStay test environment. Everything here is separate from the real app:
 *   MySQL  127.0.0.1:3317  (own server, own data folder: test-env/data/mysql)
 *   API    http://localhost:5101
 *   Site   http://localhost:3101
 * The API runs from a copy of backend/ that has no .env file, so it holds no live
 * passwords and cannot send email or SMS, take payments, or reach Vita Eye or AWS.
 *
 *   node test-env/start.js           start (creates and fills the database the first time)
 *   node test-env/start.js --reset   wipe the test database and fill it again, then start
 * Stop with Ctrl+C.
 */
const { spawn, spawnSync, execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DATA = path.join(__dirname, 'data');
const MYSQL_DIR = path.join(DATA, 'mysql');
const APP = path.join(DATA, 'app');
const API = path.join(APP, 'backend');
const SEEDED = path.join(DATA, 'seeded');
const SECRETS = path.join(DATA, 'secrets.json');
const SOCKET = '/tmp/vitastay-test-mysql.sock';
const PORTS = { db: 3317, api: 5101, web: 3101 };
const DB = { user: 'vita_test', password: 'vita_test', name: 'vitastay_test_master' };
const RESET = process.argv.includes('--reset');

const children = [];
let stopping = false;
const stop = (code = 0) => {
  if (stopping) return;
  stopping = true;
  children.reverse().forEach((child) => child.kill('SIGTERM'));
  setTimeout(() => process.exit(code), 2500);
};
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const portOpen = (port) => new Promise((resolve) => {
  const socket = net.connect(port, '127.0.0.1');
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('error', () => resolve(false));
});
const waitFor = async (port, name, child) => {
  for (let i = 0; i < 240; i += 1) {
    if (await portOpen(port)) return;
    if (child.exitCode !== null) break;
    await sleep(250);
  }
  throw new Error(`${name} did not start. See ${path.join(DATA, `${name}.log`)}`);
};
const run = (name, command, args, options = {}) => {
  const log = fs.openSync(path.join(DATA, `${name}.log`), 'a');
  // Own process group, so Ctrl+C reaches only this script and it can stop them in order.
  const child = spawn(command, args, { stdio: ['ignore', log, log], detached: true, ...options });
  child.on('exit', (code) => { if (!stopping) { console.error(`${name} stopped (code ${code}). See ${path.join(DATA, `${name}.log`)}`); stop(1); } });
  children.push(child);
  return child;
};

const secrets = () => {
  if (!fs.existsSync(SECRETS)) {
    const hex = () => crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SECRETS, JSON.stringify({ JWT_SECRET: hex(), JWT_REFRESH_SECRET: hex(), VITA_LINK_SECRET: hex(), PAYMENT_WEBHOOK_SECRET: hex(), TENANT_KYC_KEY: hex(), OWNER_KYC_KEY: hex(), SEEKER_KYC_KEY: hex(), FACE_EMBEDDING_KEY: hex() }), { mode: 0o600 });
  }
  return JSON.parse(fs.readFileSync(SECRETS, 'utf8'));
};

// Built from nothing on purpose: live settings in the shell must not leak in.
const apiEnv = () => ({
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  NODE_ENV: 'development',
  PORT: String(PORTS.api),
  DB_HOST: '127.0.0.1',
  DB_PORT: String(PORTS.db),
  DB_NAME: DB.name,
  DB_USER: DB.user,
  DB_PASSWORD: DB.password,
  RDS_HOST: '',
  VITA_EYE_URL: '',
  SMTP_HOST: '',
  BREVO_API_KEY: '',
  PAYMENT_GATEWAY: 'mock',
  DEMO_MODE: 'false',
  BCRYPT_ROUNDS: '10',
  APP_URL: `http://localhost:${PORTS.web}`,
  CORS_ORIGINS: `http://localhost:${PORTS.web}`,
  API_URL: `http://localhost:${PORTS.api}`,
  ...secrets(),
});

const copyBackend = () => {
  fs.mkdirSync(API, { recursive: true });
  const skip = ['node_modules', 'uploads', 'logs', 'backups', 'coverage', 'tmp', '.env', '.env.*'];
  execFileSync('rsync', ['-a', '--delete', ...skip.map((name) => `--exclude=/${name}`), `${path.join(ROOT, 'backend')}/`, `${API}/`]);
  const link = (target, at) => { if (!fs.existsSync(at)) fs.symlinkSync(target, at); };
  link(path.join(ROOT, 'backend', 'node_modules'), path.join(API, 'node_modules'));
  link(path.join(ROOT, 'frontend'), path.join(APP, 'frontend'));
  if (fs.readdirSync(API).some((name) => /^\.env/.test(name))) throw new Error('The test copy contains a .env file. Stopping.');
};

const startMysql = async () => {
  const base = ['--no-defaults', `--datadir=${MYSQL_DIR}`];
  const fresh = !fs.existsSync(path.join(MYSQL_DIR, 'mysql'));
  if (fresh) {
    console.log('Creating the test database server (first time only)...');
    fs.mkdirSync(MYSQL_DIR, { recursive: true });
    const made = spawnSync('mysqld', [...base, '--initialize-insecure'], { encoding: 'utf8' });
    if (made.status !== 0) throw new Error(`mysqld could not initialise: ${made.stderr || made.error}`);
  }
  const child = run('mysql', 'mysqld', [...base, `--port=${PORTS.db}`, '--bind-address=127.0.0.1', `--socket=${SOCKET}`, '--mysqlx=OFF', '--skip-log-bin', '--innodb-buffer-pool-size=128M']);
  await waitFor(PORTS.db, 'mysql', child);
};

const rootQuery = async (work) => {
  const mysql = require(path.join(ROOT, 'backend', 'node_modules', 'mysql2', 'promise'));
  const conn = await mysql.createConnection({ socketPath: SOCKET, user: 'root', password: '' });
  try { return await work(conn); } finally { await conn.end(); }
};

const prepareDatabase = async () => rootQuery(async (conn) => {
  if (RESET || !fs.existsSync(SEEDED)) {
    const [rows] = await conn.query("SHOW DATABASES LIKE 'vitastay\\_%'");
    for (const row of rows) await conn.query(`DROP DATABASE \`${Object.values(row)[0]}\``);
    fs.rmSync(path.join(API, 'uploads'), { recursive: true, force: true });
    fs.rmSync(SEEDED, { force: true });
  }
  await conn.query(`CREATE DATABASE IF NOT EXISTS \`${DB.name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await conn.query(`CREATE USER IF NOT EXISTS '${DB.user}'@'localhost' IDENTIFIED BY '${DB.password}'`);
  await conn.query(`GRANT ALL PRIVILEGES ON *.* TO '${DB.user}'@'localhost' WITH GRANT OPTION`);
});

const seed = () => {
  if (fs.existsSync(SEEDED)) return;
  console.log('Filling the test database...');
  for (const script of [path.join(API, 'database', 'seeders', 'index.js'), path.join(__dirname, 'logins.js')]) {
    const done = spawnSync(process.execPath, [script], { cwd: API, env: { ...apiEnv(), TEST_API_DIR: API }, encoding: 'utf8' });
    fs.appendFileSync(path.join(DATA, 'seed.log'), `${done.stdout}\n${done.stderr}\n`);
    if (done.status !== 0) throw new Error(`Seeding failed in ${path.basename(script)}. See ${path.join(DATA, 'seed.log')}`);
  }
  fs.writeFileSync(SEEDED, new Date().toISOString());
};

const startWeb = async () => {
  const child = run('web', process.execPath, [path.join(__dirname, 'web.mjs')], {
    cwd: path.join(ROOT, 'frontend'),
    env: { ...process.env, VITE_API_URL: `http://localhost:${PORTS.api}/api`, WEB_PORT: String(PORTS.web), API_PORT: String(PORTS.api), WEB_CACHE: path.join(DATA, 'vite-cache') },
  });
  await waitFor(PORTS.web, 'web', child);
};

(async () => {
  for (const [name, port] of Object.entries(PORTS)) {
    if (await portOpen(port)) throw new Error(`Port ${port} (${name}) is in use. Is the test environment already running?`);
  }
  fs.mkdirSync(DATA, { recursive: true });
  copyBackend();
  await startMysql();
  await prepareDatabase();
  seed();
  const api = run('api', process.execPath, ['server.js'], { cwd: API, env: apiEnv() });
  await waitFor(PORTS.api, 'api', api);
  await startWeb();
  console.log(`\nTest site ready: http://localhost:${PORTS.web}\nLogins are in test-env/README.md. Press Ctrl+C to stop.\n`);
})().catch((err) => { console.error(err.message); stop(1); });

// Starts local Redis on 6390 when it is not already listening.
// Windows uses the bundled redis-server. macOS and Linux use redis-server on PATH.
import net from 'node:net';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = 6390;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function listening() {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port: PORT });
    socket.once('connect', () => {
      socket.end();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit', ...options });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${command} exited ${code}`))));
  });
}

if (await listening()) process.exit(0);

if (process.platform === 'win32') {
  const script = path.join(root, 'scripts', 'ensure-redis.ps1');
  await run('powershell', ['-ExecutionPolicy', 'Bypass', '-File', script]);
} else {
  await run('redis-server', [
    '--port', String(PORT),
    '--bind', '127.0.0.1',
    '--daemonize', 'yes',
    '--save', '',
    '--appendonly', 'no',
    '--protected-mode', 'yes',
  ]);
}

const deadline = Date.now() + 8000;
while (Date.now() < deadline) {
  if (await listening()) process.exit(0);
  await new Promise((resolve) => setTimeout(resolve, 200));
}
console.error('Redis did not start on 127.0.0.1:6390. Install Redis, then run npm run dev again.');
process.exit(1);

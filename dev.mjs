import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

function getConfiguredPort() {
  const envPath = path.join(rootDir, '.env');
  if (fs.existsSync(envPath)) {
    const match = fs.readFileSync(envPath, 'utf8').match(/^PORT\s*=\s*(\d+)/m);
    if (match) return Number(match[1]);
  }
  return Number(process.env.PORT) || 5000;
}

function isPortInUse(port) {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once('error', (err) => {
      resolve(err.code === 'EADDRINUSE');
    });
    tester.once('listening', () => {
      tester.close(() => resolve(false));
    });
    tester.listen(port);
  });
}

const apiPort = getConfiguredPort();
if (await isPortInUse(apiPort)) {
  console.error(
    `[CAMPUS] Port ${apiPort} is already in use by another running server process.\n` +
      `Stop the older terminal/server process (Ctrl+C, or run "Get-Process node | Stop-Process" in PowerShell) and run "node dev.mjs" again.`
  );
  process.exit(1);
}

const serverProc = spawn(process.execPath, ['--watch-path=src', '--watch-path=../.env', 'src/server.js'], {
  cwd: path.join(rootDir, 'server'),
  stdio: 'inherit',
});

const clientProc = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], {
  cwd: path.join(rootDir, 'client'),
  stdio: 'inherit',
});

function shutdown(signal = 'SIGTERM') {
  if (!serverProc.killed) serverProc.kill(signal);
  if (!clientProc.killed) clientProc.kill(signal);
}

process.on('SIGINT', () => {
  shutdown('SIGINT');
  process.exit(0);
});

process.on('SIGTERM', () => {
  shutdown('SIGTERM');
  process.exit(0);
});

serverProc.on('exit', (code) => {
  if (code && code !== 0) {
    shutdown();
    process.exit(code);
  }
});

clientProc.on('exit', (code) => {
  if (code && code !== 0) {
    shutdown();
    process.exit(code);
  }
});

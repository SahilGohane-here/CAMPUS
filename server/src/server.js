import http from 'http';
import { assertProductionSecrets, env } from './config/env.js';
import { closePool } from './config/db.js';
import { createApp } from './app.js';
import { attachSocketIO } from './realtime/socketServer.js';

assertProductionSecrets();

const app = createApp();
const server = http.createServer(app);
attachSocketIO(server);

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${env.port} is already in use. Stop the existing server process before starting a new one.`);
  } else {
    console.error('Server listen error:', err?.message || err);
  }
  process.exit(1);
});

server.listen(env.port, () => {
  console.log(`CAMPUS API server listening on port ${env.port} (${env.nodeEnv})`);
});

process.on('SIGTERM', async () => {
  server.close(async () => {
    await closePool();
    process.exit(0);
  });
});

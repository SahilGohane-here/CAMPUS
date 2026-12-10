import http from 'http';
import { assertProductionSecrets } from '../server/src/config/env.js';
import { createApp } from '../server/src/app.js';
import { attachSocketIO } from '../server/src/realtime/socketServer.js';

assertProductionSecrets();

const app = createApp();
let ioInstance = null;

function ensureSocketIO(server) {
  if (!ioInstance) {
    ioInstance = attachSocketIO(server || http.createServer(app));
  }
  return ioInstance;
}

export default function handler(req, res) {
  if (req.url && req.url.startsWith('/socket.io')) {
    const httpServer = res?.socket?.server;
    const io = ensureSocketIO(httpServer);
    if (httpServer && !httpServer.__campusSocketAttached) {
      httpServer.__campusSocketAttached = true;
    }
    return io.engine.handleRequest(req, res);
  }

  return app(req, res);
}

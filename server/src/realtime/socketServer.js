import { Server as SocketIOServer } from 'socket.io';
import { env } from '../config/env.js';
import { query } from '../config/db.js';
import { verifyAccessToken } from '../middleware/auth.js';
import { setNotificationSocketIO } from '../services/notificationService.js';
import { setMessagingSocketIO } from '../controllers/messagingController.js';

export function getAllowedOrigins() {
  const origins = new Set(
    [env.clientUrl, env.appUrl]
      .flatMap((v) => String(v || '').split(','))
      .map((o) => o.trim())
      .filter(Boolean)
  );
  if (process.env.VERCEL_URL) {
    origins.add(`https://${process.env.VERCEL_URL}`);
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    origins.add(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  }
  return [...origins];
}

export function attachSocketIO(httpServer) {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: getAllowedOrigins(),
      credentials: true,
    },
    transports: ['polling', 'websocket'],
  });

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token || '';
      if (!token) return next(new Error('Unauthorized'));
      const decoded = verifyAccessToken(token);
      socket.userId = decoded.sub;
      return next();
    } catch {
      return next(new Error('Unauthorized'));
    }
  });

  io.on('connection', async (socket) => {
    const userId = socket.userId;
    socket.join(`user:${userId}`);
    io.emit('presence:update', { userId, online: true });

    const convs = await query('SELECT conversation_id FROM conversation_members WHERE user_id = $1', [
      userId,
    ]).catch(() => ({ rows: [] }));

    for (const row of convs.rows) {
      socket.join(`conv:${row.conversation_id}`);
    }

    socket.on('conversation:join', async (conversationId) => {
      const mem = await query(
        'SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2',
        [conversationId, userId]
      ).catch(() => ({ rowCount: 0 }));
      if (mem.rowCount > 0) {
        socket.join(`conv:${conversationId}`);
      }
    });

    socket.on('typing:start', ({ conversationId }) => {
      socket.to(`conv:${conversationId}`).emit('typing:start', { conversationId, userId });
    });

    socket.on('typing:stop', ({ conversationId }) => {
      socket.to(`conv:${conversationId}`).emit('typing:stop', { conversationId, userId });
    });

    socket.on('disconnect', () => {
      io.emit('presence:update', { userId, online: false });
    });
  });

  setNotificationSocketIO(io);
  setMessagingSocketIO(io);
  return io;
}

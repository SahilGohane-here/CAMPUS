import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import { generalLimiter } from './middleware/rateLimit.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { getAllowedOrigins } from './realtime/socketServer.js';

import authRoutes from './routes/authRoutes.js';
import userRoutes from './routes/userRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import uploadRoutes from './routes/uploadRoutes.js';
import postRoutes from './routes/postRoutes.js';
import aiRoutes from './routes/aiRoutes.js';
import classroomRoutes from './routes/classroomRoutes.js';
import communityRoutes from './routes/communityRoutes.js';
import messagingRoutes from './routes/messagingRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        const allowed = getAllowedOrigins();
        if (allowed.includes(origin)) return callback(null, true);
        return callback(null, false);
      },
      credentials: true,
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  app.use(generalLimiter);

  // CSRF origin protection for cookie-based refresh/logout in production
  app.use('/api/auth', (req, res, next) => {
    if (env.isProd && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const origin = req.headers.origin;
      if (origin && !getAllowedOrigins().includes(origin)) {
        return res.status(403).json({
          error: { code: 'CSRF_ORIGIN_DENIED', message: 'Untrusted request origin' },
        });
      }
    }
    return next();
  });

  app.get('/api/health', (req, res) => {
    res.json({ ok: true, service: 'CAMPUS API', timestamp: new Date().toISOString() });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api', userRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/uploads', uploadRoutes);
  app.use('/api', postRoutes);
  app.use('/api/ai', aiRoutes);
  app.use('/api', classroomRoutes);
  app.use('/api/communities', communityRoutes);
  app.use('/api', messagingRoutes);
  app.use('/api/notifications', notificationRoutes);

  app.use('/api/*', notFoundHandler);
  app.use(errorHandler);

  return app;
}

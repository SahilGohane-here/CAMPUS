import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const isProd = process.env.NODE_ENV === 'production';

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd,
  noAuth: String(process.env.NO_AUTH || '').trim().toLowerCase() === 'true',
  port: Number(process.env.PORT || 5000),
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  appUrl: process.env.APP_URL || process.env.CLIENT_URL || 'http://localhost:5173',
  databaseUrl: process.env.DATABASE_URL || '',
  databaseUrlUnpooled: process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || '',
  dbSsl: process.env.DB_SSL !== 'false',
  jwtAccessSecret:
    process.env.JWT_ACCESS_SECRET ||
    (isProd ? '' : 'dev-only-campus-access-secret-change-in-production-32chars'),
  jwtRefreshSecret:
    process.env.JWT_REFRESH_SECRET ||
    (isProd ? '' : 'dev-only-campus-refresh-secret-change-in-production-32chars'),
  jwtAccessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
  jwtRefreshExpiresDays: Number(process.env.JWT_REFRESH_EXPIRES_DAYS || 30),
  apiKeyEncryptionSecret:
    process.env.API_KEY_ENCRYPTION_SECRET ||
    (isProd ? '' : 'dev-only-campus-aes256-encryption-secret-change-me'),
  storage: {
    maxImageSizeMb: Number(process.env.MAX_IMAGE_SIZE_MB || 50),
    maxFileSizeMb: Number(process.env.MAX_FILE_SIZE_MB || 50),
  },
  ai: {
    platformProvider: 'openai_compatible',
    platformApiKey: process.env.GROQ_API_KEY || process.env.PLATFORM_GROQ_API_KEY || '',
    platformBaseUrl: process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1',
    platformModel: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
    timeoutMs: Number(process.env.AI_REQUEST_TIMEOUT_MS || 45000),
    ocrEnabled: process.env.OCR_ENABLED === 'true',
  },
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.EMAIL_FROM || 'CAMPUS <no-reply@campus.edu>',
  },
};

export function assertProductionSecrets() {
  if (!env.isProd) return;
  const required = [
    ['DATABASE_URL', env.databaseUrl],
    ['JWT_ACCESS_SECRET', process.env.JWT_ACCESS_SECRET],
    ['JWT_REFRESH_SECRET', process.env.JWT_REFRESH_SECRET],
    ['API_KEY_ENCRYPTION_SECRET', process.env.API_KEY_ENCRYPTION_SECRET],
  ];
  const missing = required.filter(([, val]) => !val).map(([key]) => key);
  if (missing.length > 0) {
    throw new Error(`Missing required production environment variables: ${missing.join(', ')}`);
  }
}

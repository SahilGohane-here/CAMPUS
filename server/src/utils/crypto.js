import crypto from 'crypto';
import { env } from '../config/env.js';

function getEncryptionKey() {
  const secret = env.apiKeyEncryptionSecret;
  if (!secret) {
    throw new Error('API_KEY_ENCRYPTION_SECRET is not configured.');
  }
  return crypto.createHash('sha256').update(secret).digest();
}

export function encryptApiKey(plainKey) {
  if (!plainKey || typeof plainKey !== 'string') {
    throw new Error('Invalid API key for encryption');
  }
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainKey, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${authTag.toString('base64')}.${encrypted.toString('base64')}`;
}

export function decryptApiKey(cipherPayload) {
  if (!cipherPayload || typeof cipherPayload !== 'string') {
    throw new Error('Invalid encrypted API key payload');
  }
  const parts = cipherPayload.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted API key payload');
  }
  const [ivB64, tagB64, dataB64] = parts;
  const key = getEncryptionKey();
  const iv = Buffer.from(ivB64, 'base64');
  const authTag = Buffer.from(tagB64, 'base64');
  const encrypted = Buffer.from(dataB64, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString('utf8');
}

export function maskApiKey(plainKey) {
  if (!plainKey || plainKey.length < 8) return '••••••••';
  const prefix = plainKey.slice(0, Math.min(4, plainKey.length - 4));
  const suffix = plainKey.slice(-4);
  return `${prefix}••••••••${suffix}`;
}

export function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function generateRandomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

export function generateJoinCode(length = 8) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return code;
}

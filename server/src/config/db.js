import pg from 'pg';
import { env } from './env.js';

const { Pool } = pg;

let activePool = null;

export function createPool(connectionString = env.databaseUrl) {
  if (!connectionString) {
    throw new Error('DATABASE_URL is not configured. Please provide a Neon PostgreSQL connection string.');
  }
  const defaultMax = process.env.VERCEL ? 3 : 10;
  return new Pool({
    connectionString,
    ssl: env.dbSsl ? { rejectUnauthorized: false } : false,
    max: Number(process.env.DB_POOL_MAX || defaultMax),
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 10000,
  });
}

export function setPool(customPool) {
  activePool = customPool;
  globalThis.__campusPgPool = customPool;
}

export function getPool() {
  if (!activePool) {
    if (!globalThis.__campusPgPool) {
      globalThis.__campusPgPool = createPool();
    }
    activePool = globalThis.__campusPgPool;
  }
  return activePool;
}

export async function query(text, params = []) {
  return getPool().query(text, params);
}

export async function withTransaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function closePool() {
  if (activePool) {
    await activePool.end();
    activePool = null;
    globalThis.__campusPgPool = null;
  }
}

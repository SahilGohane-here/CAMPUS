import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createPool, getPool, closePool } from './db.js';
import { env } from './env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(__dirname, '../../migrations');

export async function runMigrations(pool = getPool()) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename VARCHAR(255) PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  for (const file of files) {
    const existing = await pool.query(
      'SELECT filename FROM schema_migrations WHERE filename = $1',
      [file]
    );
    if (existing.rowCount > 0) continue;

    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    await pool.query(sql);
    await pool.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
    console.log(`Applied migration: ${file}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const migrationPool = createPool(env.databaseUrlUnpooled || env.databaseUrl);
  runMigrations(migrationPool)
    .then(async () => {
      console.log('All migrations applied successfully.');
      await migrationPool.end();
      await closePool();
    })
    .catch(async (err) => {
      console.error('Migration failed:', err);
      await migrationPool.end().catch(() => {});
      await closePool();
      process.exit(1);
    });
}

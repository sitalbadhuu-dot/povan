// Starts the site the way the live server runs it (production mode, built pages), with demo data in the test database.
import crypto from 'node:crypto';
import net from 'node:net';
import path from 'node:path';
import { PORT, ROOT, SITE, databaseUrl, emptyDatabase, envFiles } from './database';

const inUse = () => new Promise<boolean>((done) => {
  const s = net.connect(PORT, '127.0.0.1');
  s.once('connect', () => { s.destroy(); done(true); }).once('error', () => done(false));
});

async function main() {
  if (await inUse()) throw new Error(`Port ${PORT} is used by another program. Close it, or an earlier test run, and try again.`);
  // Nothing from .env reaches the test server: no email service, payment keys or owner account.
  for (const key of Object.keys(envFiles())) process.env[key] = '';
  Object.assign(process.env, {
    NODE_ENV: 'production', API_PORT: String(PORT), APP_URL: SITE, DATA_MODE: 'postgres', AUTH_MODE: 'local', DATABASE_URL: databaseUrl(),
    JWT_SECRET: crypto.randomBytes(32).toString('hex'), JWT_TTL: '2h', MAX_UPLOAD_MB: '10', MEMBERS_ONLY: '1', UPLOAD_DIR: path.join(ROOT, 'data', 'e2e', 'uploads'),
    AUTO_SEED: '1', ALLOW_DEMO_DATA_IN_PRODUCTION: '1',
  });
  await emptyDatabase();
  await import('../server/src/index');
}

main().catch((e) => { console.error(e.message); process.exit(1); });

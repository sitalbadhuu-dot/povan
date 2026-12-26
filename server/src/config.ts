import dotenv from 'dotenv';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// server/.env wins over the .env in the project folder, which Docker Compose reads too. Tests never read either.
if (!process.env.VITEST) dotenv.config({ path: [path.join(root, 'server', '.env'), path.join(root, '.env')], quiet: true } as dotenv.DotenvConfigOptions);

function bool(v: string | undefined, d = false) {
  if (v === undefined || v === '') return d;
  return ['1', 'true', 'yes'].includes(v.toLowerCase());
}

const firebaseConfigured = Boolean(process.env.FIREBASE_PROJECT_ID && (process.env.GOOGLE_APPLICATION_CREDENTIALS || process.env.FIREBASE_SERVICE_ACCOUNT_JSON));
const isProd = process.env.NODE_ENV === 'production';

let jwtSecret = process.env.JWT_SECRET;
if (jwtSecret && isProd && !firebaseConfigured && (jwtSecret.length < 32 || /change-me/i.test(jwtSecret))) {
  throw new Error('JWT_SECRET is too weak for production: use at least 32 random characters (not the .env.example placeholder).');
}
if (!jwtSecret) {
  if (isProd && !firebaseConfigured) throw new Error('JWT_SECRET must be set in production when using local auth');
  // Development only: random per process, so sessions reset when the server restarts.
  jwtSecret = crypto.randomBytes(32).toString('hex');
}

export const config = {
  root,
  isProd,
  isTest: process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST),
  // Production hosts (Cloud Run etc.) inject PORT. In development PORT often belongs to the web
  // dev server (Vite proxies /api to 4000), so only API_PORT is honoured there.
  port: Number(process.env.API_PORT ?? (isProd ? process.env.PORT : undefined) ?? 4000),
  /** PostgreSQL unless told otherwise. 'local' (a JSON file) is for quick trials and unit tests; 'firebase' is optional. */
  dataMode: (process.env.DATA_MODE || (firebaseConfigured && !process.env.DATABASE_URL ? 'firebase' : 'postgres')) as 'postgres' | 'local' | 'firebase',
  databaseUrl: process.env.DATABASE_URL,
  /** Turn on for a managed database reached over the internet, such as Amazon RDS. */
  databaseSsl: bool(process.env.DATABASE_SSL),
  databasePoolSize: Number(process.env.DATABASE_POOL_SIZE) || 10,
  /** The owner's account, created on start when it does not exist (lib/bootstrap.ts). */
  superAdmin: { email: process.env.SUPERADMIN_EMAIL, name: process.env.SUPERADMIN_NAME?.trim() || 'Super Admin', password: process.env.SUPERADMIN_PASSWORD },
  authMode: (process.env.AUTH_MODE ?? (firebaseConfigured ? 'firebase' : 'local')) as 'local' | 'firebase',
  dataFile: process.env.DATA_FILE ?? path.join(root, 'data', 'db.json'),
  uploadDir: process.env.UPLOAD_DIR ?? path.join(root, 'data', 'uploads'),
  jwtSecret,
  jwtTtl: process.env.JWT_TTL ?? '12h',
  /** Web servers between visitors and the app. Too low and all visitors share one login limit; too high and a visitor can fake an address. */
  proxyHops: Number(process.env.TRUST_PROXY_HOPS) || 1,
  appUrl: process.env.APP_URL ?? 'http://localhost:5173',
  firebase: {
    projectId: process.env.FIREBASE_PROJECT_ID,
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET,
    serviceAccountJson: process.env.FIREBASE_SERVICE_ACCOUNT_JSON,
  },
  /** Only approved members see the site; visitors get the sign-in page. Off: visitors may browse, but new accounts still wait for approval. */
  membersOnly: bool(process.env.MEMBERS_ONLY, true),
  maxUploadBytes: Number(process.env.MAX_UPLOAD_MB ?? 10) * 1024 * 1024,
  allowedUploadTypes: ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  /** Load demo data into an empty store on start-up. Off by default in production and whenever Firebase is connected. */
  autoSeed: bool(process.env.AUTO_SEED, !isProd && !firebaseConfigured),
  /** Demo accounts share a published password, so production refuses demo data unless this is explicitly set (public demo sites only). */
  allowDemoInProduction: bool(process.env.ALLOW_DEMO_DATA_IN_PRODUCTION),
};

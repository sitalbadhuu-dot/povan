// `npm run create-admin` — creates the first Super Admin (or promotes an existing account) without loading demo data.
//
// Values are read from environment variables so the password never appears in shell history or process lists:
//   ADMIN_EMAIL     required
//   ADMIN_NAME      optional (default "Platform Admin"; used only when a new account is created)
//   ADMIN_PASSWORD  required in local-auth mode when the account does not exist yet (min 12 chars, letters and numbers)
//
// Firebase-auth mode: the person must sign in once first (that creates their profile); this script then grants SUPER_ADMIN.
import bcrypt from 'bcryptjs';
import { config } from '../config';
import { db, initStore } from '../db';
import { LocalStore } from '../db/localStore';
import { newId, nowIso } from '../lib/core';
import type { User } from '../../../shared/types';

function fail(msg: string): never {
  console.error(`create-admin: ${msg}`);
  process.exit(1);
}

const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const name = process.env.ADMIN_NAME?.trim() || 'Platform Admin';
const password = process.env.ADMIN_PASSWORD;
if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail('set ADMIN_EMAIL to a valid email address.');

const store = await initStore();
const [existing] = await db().list<User>('users', { where: [['email', '==', email]], limit: 1 });

if (existing) {
  const roles = existing.roles.includes('SUPER_ADMIN') ? existing.roles : [...existing.roles, 'SUPER_ADMIN' as const];
  // Bump tokenVersion so any open session picks up the new role on next sign-in.
  await db().update<User>('users', existing.id, { roles, status: 'ACTIVE', tokenVersion: existing.tokenVersion + 1, updatedAt: nowIso() });
  console.log(`create-admin: ${email} now has the Super Admin role.`);
} else {
  if (config.authMode !== 'local') fail(`no account for ${email}. In Firebase mode, sign in once with that account, then run this again.`);
  if (!password || password.length < 12 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) fail('set ADMIN_PASSWORD (at least 12 characters, with letters and numbers).');
  const t = nowIso();
  const user: User = {
    id: newId('u_'), email, name, roles: ['SUPER_ADMIN'], status: 'ACTIVE', emailVerified: true, tokenVersion: 0,
    passwordHash: await bcrypt.hash(password, 12), authProvider: 'local', addresses: [], wishlist: [], createdAt: t, updatedAt: t,
  };
  await db().set('users', user);
  console.log(`create-admin: created Super Admin ${email}.`);
}
if (store instanceof LocalStore) store.flushNow();
process.exit(0);

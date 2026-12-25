// What a new database needs before anyone can use it: the owner's Super Admin account and the standard categories.
// Runs on every start and only adds what is missing.
import bcrypt from 'bcryptjs';
import { config } from '../config';
import { db } from '../db';
import { standardCategories } from '../seed/seed';
import { newId, nowIso } from './core';
import type { Category, User } from '../../../shared/types';

export const strongPassword = (p?: string): p is string => Boolean(p && p.length >= 12 && /[A-Za-z]/.test(p) && /[0-9]/.test(p));

/**
 * Creates the Super Admin named in SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD. If somebody already registered that email as an
 * ordinary user, the account becomes Super Admin with the configured password. Once it is a Super Admin it is never
 * touched again, so a password changed on the website stays changed.
 */
export async function ensureSuperAdmin(input = config.superAdmin): Promise<'created' | 'promoted' | 'exists' | 'skipped'> {
  const email = input.email?.trim().toLowerCase();
  if (!email || config.authMode !== 'local') return 'skipped';
  const [found] = await db().list<User>('users', { where: [['email', '==', email]], limit: 1 });
  if (found?.roles.includes('SUPER_ADMIN')) return 'exists';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('SUPERADMIN_EMAIL is not a valid email address.');
  if (!strongPassword(input.password)) throw new Error('SUPERADMIN_PASSWORD must have at least 12 characters, with letters and numbers.');
  const t = nowIso();
  const access = { status: 'ACTIVE' as const, emailVerified: true, passwordHash: await bcrypt.hash(input.password, 12), updatedAt: t };
  if (found) {
    await db().update<User>('users', found.id, { ...access, name: input.name, roles: [...found.roles, 'SUPER_ADMIN'], tokenVersion: found.tokenVersion + 1, failedLoginCount: 0, lockedUntil: '' });
    return 'promoted';
  }
  await db().set<User>('users', { id: newId('u_'), email, name: input.name, roles: ['SUPER_ADMIN'], tokenVersion: 0, authProvider: 'local', addresses: [], wishlist: [], createdAt: t, ...access });
  return 'created';
}

/**
 * Demo accounts share a published password, so once the owner has an account nobody can sign in with them. They stay in the list
 * (their shops and orders are the demo data) and the owner can reactivate one under Users & roles. Runs only when demo data is loaded.
 */
export async function closeDemoAccounts() {
  const demo = (await db().list<User>('users')).filter((u) => u.email.endsWith('@byapari.test') && (u.status !== 'SUSPENDED' || u.roles.includes('SUPER_ADMIN')));
  for (const u of demo) {
    const roles = u.roles.filter((r) => r !== 'SUPER_ADMIN');
    await db().update<User>('users', u.id, { status: 'SUSPENDED', statusReason: 'Demo account', roles: roles.length ? roles : ['CUSTOMER'], tokenVersion: u.tokenVersion + 1, updatedAt: nowIso() });
  }
  return demo.length;
}

/** Adds the standard categories that do not exist yet (by id). Existing ones are left unchanged. */
export async function addStandardCategories() {
  const t = nowIso();
  const have = new Set((await db().list<Category>('categories')).map((c) => c.id));
  const missing = standardCategories({ createdAt: t, updatedAt: t }).filter((c) => !have.has(c.id));
  for (const c of missing) await db().set('categories', c);
  return missing.length;
}

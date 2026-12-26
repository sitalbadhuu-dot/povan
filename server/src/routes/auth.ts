import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { config } from '../config';
import { db } from '../db';
import { announceSignUp, publicUser, requireAuth, requireSession, signToken } from '../auth/auth';
import { ah, badRequest, conflict, HttpError, newId, now, nowIso, parse, stamp } from '../lib/core';
import { audit, getSettings, sendSystemEmail } from '../lib/services';
import { emailConnected } from '../lib/mailSettings';
import { getTheme } from '../lib/theme';
import { addressSchema, loginSchema, passwordChangeSchema, profileSchema, registerSchema } from '../../../shared/schemas';
import { MAX_SAVED, type Address, type Product, type User } from '../../../shared/types';
import type { Role } from '../../../shared/roles';
import { z } from 'zod';

const r = Router();
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: config.isTest ? 10_000 : 30, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many attempts. Try again in a few minutes.' } });

const hash = (t: string) => crypto.createHash('sha256').update(t).digest('hex');

async function issueToken(userId: string, purpose: 'VERIFY' | 'RESET', ttlMs: number) {
  const token = crypto.randomBytes(24).toString('hex');
  await db().set('authTokens', { id: hash(token), userId, purpose, expiresAt: new Date(Date.now() + ttlMs).toISOString(), used: false });
  return token;
}
async function consumeToken(token: string, purpose: 'VERIFY' | 'RESET') {
  const t = await db().get<{ id: string; userId: string; purpose: string; expiresAt: string; used: boolean }>('authTokens', hash(token));
  if (!t || t.purpose !== purpose || t.used || Date.parse(t.expiresAt) < Date.now()) throw badRequest('This link is invalid or has expired.');
  await db().update('authTokens', t.id, { used: true });
  return t.userId;
}

/** On a developer's computer without an email service, the page shows the link that would have been emailed. */
const showLinks = async () => !config.isProd && !(await emailConnected());
const sendVerification = (user: User, link: string) => sendSystemEmail(user.email, {
  subject: 'Verify your email', minutes: 48 * 60, body: `Hello ${user.name},\n\nThank you for signing up. Please confirm that this is your email address. The link works for 48 hours.`,
  button: { label: 'Verify my email', url: link }, note: 'If you did not create this account, you can ignore this email.',
});

/** Public runtime config for the web app (no secrets). */
r.get('/config', ah(async (_req, res) => {
  const [s, theme] = await Promise.all([getSettings(), getTheme()]);
  res.json({
    theme,
    authMode: config.authMode,
    membersOnly: config.membersOnly,
    dataMode: config.dataMode,
    /** Whether links for passwords and verification can really be emailed. */
    emailReady: config.authMode === 'firebase' || (await emailConnected()),
    platformName: s.platformName,
    tagline: s.tagline,
    currency: s.currency,
    paymentMethods: s.paymentMethods,
    // Public, non-secret settings used by the storefront (fees are shown to users before they confirm).
    shipping: s.shipping, vatPercent: s.vatPercent, fees: s.fees, commissionPercent: s.commissionPercent, returnWindowDays: s.returnWindowDays, onlinePaymentExpiryMinutes: s.onlinePaymentExpiryMinutes,
    support: s.support, policies: s.policies,
    firebaseWeb: config.authMode === 'firebase' ? {
      apiKey: process.env.FIREBASE_WEB_API_KEY, authDomain: process.env.FIREBASE_AUTH_DOMAIN, projectId: config.firebase.projectId, appId: process.env.FIREBASE_WEB_APP_ID,
    } : null,
  });
}));

r.post('/register', authLimiter, ah(async (req, res) => {
  if (config.authMode !== 'local') throw badRequest('Registration is handled by Firebase Authentication in this deployment.');
  const input = parse(registerSchema, req.body);
  const existing = await db().list<User>('users', { where: [['email', '==', input.email]], limit: 1 });
  if (existing.length) throw conflict('An account with this email already exists. Try signing in.');
  // One account for buying and selling: a new seller can also shop and post requirements.
  const roles: Role[] = input.accountType === 'VENDOR' ? ['CUSTOMER', 'VENDOR'] : ['CUSTOMER'];
  const user: User = stamp({
    id: newId('u_'), email: input.email, name: input.name, phone: input.phone, roles, status: 'PENDING' as const, emailVerified: false,
    tokenVersion: 0, passwordHash: await bcrypt.hash(input.password, 10), authProvider: 'local' as const, addresses: [], wishlist: [],
  });
  await db().set('users', user);
  const token = await issueToken(user.id, 'VERIFY', 48 * 3600 * 1000);
  const link = `${config.appUrl}/verify-email?token=${token}`;
  await sendVerification(user, link);
  await audit({ ...req, user } as never, 'user.register', 'users', user.id, { accountType: input.accountType });
  await announceSignUp(user);
  res.status(201).json({ token: signToken(user), user: publicUser(user), ...((await showLinks()) ? { devVerificationLink: link } : {}) });
}));

r.post('/login', authLimiter, ah(async (req, res) => {
  if (config.authMode !== 'local') throw badRequest('Sign-in is handled by Firebase Authentication in this deployment.');
  const { email, password } = parse(loginSchema, req.body);
  const [user] = await db().list<User>('users', { where: [['email', '==', email]], limit: 1 });
  const t = now().getTime();
  if (user?.lockedUntil && Date.parse(user.lockedUntil) > t) throw lockedError(user.lockedUntil, t);
  // Compare against a dummy hash for unknown accounts so response time does not reveal which emails exist.
  const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !user.passwordHash || !ok) {
    if (user) await recordFailedLogin(req, user, t);
    throw new HttpError(401, 'Incorrect email or password.');
  }
  if (user.status === 'SUSPENDED') throw new HttpError(403, 'Your account is suspended. Contact support.');
  if (user.failedLoginCount || user.lockedUntil) await db().update('users', user.id, { failedLoginCount: 0, lockedUntil: '' });
  await audit({ ...req, user } as never, 'user.login', 'users', user.id);
  res.json({ token: signToken(user), user: publicUser(user) });
}));

// ── Account lockout ──
// Per-account protection on top of the per-IP rate limit: after LOCK_AFTER wrong passwords in a row the account
// refuses sign-in (even with the right password) for LOCK_MINUTES, and the owner is emailed. A successful sign-in
// or a password reset clears the counter. The lock message appears only for real accounts after repeated failures.
export const LOCK_AFTER = 5;
export const LOCK_MINUTES = 15;
const DUMMY_HASH = bcrypt.hashSync('byapari-timing-equaliser', 10);

function lockedError(until: string, t: number) {
  const mins = Math.max(1, Math.ceil((Date.parse(until) - t) / 60_000));
  return new HttpError(429, `Too many incorrect passwords. Sign-in for this account is paused for ${mins} more minute${mins === 1 ? '' : 's'}. You can reset your password instead.`);
}

async function recordFailedLogin(req: Parameters<typeof audit>[0], user: User, t: number) {
  const count = (user.failedLoginCount ?? 0) + 1;
  if (count < LOCK_AFTER) {
    await db().update('users', user.id, { failedLoginCount: count });
    return;
  }
  const lockedUntil = new Date(t + LOCK_MINUTES * 60_000).toISOString();
  await db().update('users', user.id, { failedLoginCount: 0, lockedUntil });
  await audit({ ...req, user } as never, 'user.login_locked', 'users', user.id, { minutes: LOCK_MINUTES });
  await sendSystemEmail(user.email, {
    subject: 'Sign-in paused after incorrect passwords', body: `Hello ${user.name},\n\nSomeone entered the wrong password for your Byapari account ${LOCK_AFTER} times. Sign-in is paused for ${LOCK_MINUTES} minutes.`,
    button: { label: 'Reset your password', url: `${config.appUrl}/forgot-password` }, note: 'If this was you, wait and try again. If it was not, choose a new password.',
  });
  throw lockedError(lockedUntil, t);
}

/** Asked again before a password is changed, so an open computer is not enough. Wrong ones count towards the pause above. */
async function confirmOwnPassword(req: Parameters<typeof recordFailedLogin>[0], user: User, password: string) {
  if (!user.passwordHash) throw badRequest('Your account has no password yet. Use "Forgot password?" on the sign-in page to choose one.');
  const t = now().getTime();
  if (user.lockedUntil && Date.parse(user.lockedUntil) > t) throw lockedError(user.lockedUntil, t);
  if (await bcrypt.compare(password, user.passwordHash)) return;
  await recordFailedLogin(req, user, t);
  throw badRequest('Your current password is not correct.');
}

/** Saves a new password and ends every session that used the old one. */
export async function savePassword(user: User, password: string) {
  if (config.authMode !== 'local') throw badRequest('Passwords are handled by Firebase Authentication in this deployment.');
  return db().update<User>('users', user.id, {
    passwordHash: await bcrypt.hash(password, 10), tokenVersion: user.tokenVersion + 1, failedLoginCount: 0, lockedUntil: '', updatedAt: nowIso(),
  });
}

r.post('/change-password', authLimiter, requireAuth, ah(async (req, res) => {
  const { current, password } = parse(passwordChangeSchema, req.body);
  // The owner chose that super admins do not have to enter their current password.
  if (!req.user!.roles.includes('SUPER_ADMIN')) {
    if (!current) throw badRequest('Enter your current password.');
    await confirmOwnPassword(req, req.user!, current);
  }
  if (req.user!.passwordHash && await bcrypt.compare(password, req.user!.passwordHash)) throw badRequest('Choose a password that is different from the current one.');
  const user = await savePassword(req.user!, password);
  await audit(req, 'user.password_change', 'users', user.id);
  await sendSystemEmail(user.email, { subject: 'Your password was changed', body: `Hello ${user.name},\n\nThe password of your account was just changed.`, button: { label: 'This was not me', url: `${config.appUrl}/forgot-password` }, note: 'If you changed it yourself, there is nothing to do.' });
  // The other devices are signed out. This one gets a new session.
  res.json({ token: signToken(user), user: publicUser(user) });
}));

r.post('/verify-email', ah(async (req, res) => {
  const { token } = parse(z.object({ token: z.string().min(10).max(100) }), req.body);
  const userId = await consumeToken(token, 'VERIFY');
  const user = await db().update<User>('users', userId, { emailVerified: true, updatedAt: nowIso() });
  res.json({ user: publicUser(user) });
}));

r.post('/resend-verification', requireSession, authLimiter, ah(async (req, res) => {
  const token = await issueToken(req.user!.id, 'VERIFY', 48 * 3600 * 1000);
  const link = `${config.appUrl}/verify-email?token=${token}`;
  await sendVerification(req.user!, link);
  res.json({ ok: true, ...((await showLinks()) ? { devVerificationLink: link } : {}) });
}));

r.post('/forgot-password', authLimiter, ah(async (req, res) => {
  const { email } = parse(z.object({ email: z.string().trim().toLowerCase().email() }), req.body);
  const [user] = await db().list<User>('users', { where: [['email', '==', email]], limit: 1 });
  let devResetLink: string | undefined;
  if (user && user.authProvider === 'local') {
    const token = await issueToken(user.id, 'RESET', 3600 * 1000);
    devResetLink = `${config.appUrl}/reset-password?token=${token}`;
    await sendSystemEmail(user.email, {
      subject: 'Reset your password', minutes: 60,
      body: `Hello ${user.name},\n\nWe received a request to choose a new password for your account. Use the button below within 1 hour. It works once.`,
      button: { label: 'Choose a new password', url: devResetLink },
      note: 'Did you not ask for this? You can ignore this email. Your password stays the same.',
    });
  }
  // Same response whether or not the account exists (prevents account enumeration).
  res.json({ ok: true, ...(devResetLink && (await showLinks()) ? { devResetLink } : {}) });
}));

r.post('/reset-password', authLimiter, ah(async (req, res) => {
  const { token, password } = parse(z.object({ token: z.string().min(10).max(100), password: registerSchema.shape.password }), req.body);
  const userId = await consumeToken(token, 'RESET');
  const user = await db().get<User>('users', userId);
  if (!user) throw badRequest('Account not found');
  await savePassword(user, password);
  await audit({ ...req, user } as never, 'user.password_reset', 'users', userId);
  res.json({ ok: true });
}));

r.get('/me', requireSession, ah(async (req, res) => res.json({ user: publicUser(req.user!) })));

r.patch('/me', requireSession, ah(async (req, res) => {
  const input = parse(profileSchema, req.body);
  const user = await db().update<User>('users', req.user!.id, { ...input, updatedAt: nowIso() });
  res.json({ user: publicUser(user) });
}));

/** Signs out every device by invalidating all issued tokens. */
r.post('/logout-all', requireSession, ah(async (req, res) => {
  await db().update('users', req.user!.id, { tokenVersion: req.user!.tokenVersion + 1 });
  await audit(req, 'user.logout_all', 'users', req.user!.id);
  res.json({ ok: true });
}));

r.post('/me/addresses', requireAuth, ah(async (req, res) => {
  const input = parse(addressSchema, req.body);
  let addresses: Address[] = [...req.user!.addresses, { ...input, id: newId('a_') }];
  if (input.isDefault || addresses.length === 1) addresses = addresses.map((a, i) => ({ ...a, isDefault: i === addresses.length - 1 }));
  const user = await db().update<User>('users', req.user!.id, { addresses, updatedAt: nowIso() });
  res.status(201).json({ user: publicUser(user) });
}));
r.delete('/me/addresses/:id', requireAuth, ah(async (req, res) => {
  const user = await db().update<User>('users', req.user!.id, { addresses: req.user!.addresses.filter((a) => a.id !== req.params.id) });
  res.json({ user: publicUser(user) });
}));

/** Adds what the person saved in this browser before signing in. Only adds, so sending it twice changes nothing. */
r.post('/me/wishlist', requireAuth, ah(async (req, res) => {
  const { ids } = parse(z.object({ ids: z.array(z.string().max(60)).max(MAX_SAVED) }), req.body);
  const known = (await Promise.all([...new Set(ids)].map((id) => db().get<Product>('products', id)))).filter((p): p is Product => Boolean(p)).map((p) => p.id);
  const user = await db().transaction(async (tx) => {
    const u = (await tx.get<User>('users', req.user!.id))!;
    const next: User = { ...u, wishlist: [...new Set([...u.wishlist, ...known])] };
    tx.set('users', next);
    return next;
  });
  res.json({ user: publicUser(user) });
}));
r.post('/me/wishlist/:productId', requireAuth, ah(async (req, res) => {
  const set = new Set(req.user!.wishlist);
  if (set.has(req.params.productId)) set.delete(req.params.productId);
  else set.add(req.params.productId);
  const user = await db().update<User>('users', req.user!.id, { wishlist: [...set] });
  res.json({ user: publicUser(user) });
}));

export default r;

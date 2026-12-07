import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { config } from '../config';
import { db } from '../db';
import { publicUser, requireAuth, signToken } from '../auth/auth';
import { ah, badRequest, conflict, HttpError, newId, nowIso, parse, stamp } from '../lib/core';
import { audit, getSettings, sendSystemEmail } from '../lib/services';
import { addressSchema, loginSchema, profileSchema, registerSchema } from '../../../shared/schemas';
import type { Address, User } from '../../../shared/types';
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

/** Public runtime config for the web app (no secrets). */
r.get('/config', ah(async (_req, res) => {
  const s = await getSettings();
  res.json({
    authMode: config.authMode,
    dataMode: config.dataMode,
    // One-click demo sign-in is offered only where demo data may exist: development, or an explicitly forced demo site.
    demoLogin: config.authMode === 'local' && (!config.isProd || config.allowDemoInProduction),
    platformName: s.platformName,
    tagline: s.tagline,
    currency: s.currency,
    paymentMethods: s.paymentMethods,
    // Public, non-secret settings used by the storefront (fees are shown to users before they confirm).
    shipping: s.shipping, vatPercent: s.vatPercent, fees: s.fees, commissionPercent: s.commissionPercent, returnWindowDays: s.returnWindowDays,
    support: s.support, banners: s.banners, policies: s.policies,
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
  const roles: Role[] = input.accountType === 'VENDOR' ? ['VENDOR'] : ['CUSTOMER'];
  const user: User = stamp({
    id: newId('u_'), email: input.email, name: input.name, phone: input.phone, roles, status: 'ACTIVE' as const, emailVerified: false,
    tokenVersion: 0, passwordHash: await bcrypt.hash(input.password, 10), authProvider: 'local' as const, addresses: [], wishlist: [],
  });
  await db().set('users', user);
  const token = await issueToken(user.id, 'VERIFY', 48 * 3600 * 1000);
  const link = `${config.appUrl}/verify-email?token=${token}`;
  await sendSystemEmail(user.email, 'Verify your email', `Open this link to verify your account: ${link}`);
  await audit({ ...req, user } as never, 'user.register', 'users', user.id, { accountType: input.accountType });
  res.status(201).json({ token: signToken(user), user: publicUser(user), ...(config.isProd ? {} : { devVerificationLink: link }) });
}));

r.post('/login', authLimiter, ah(async (req, res) => {
  if (config.authMode !== 'local') throw badRequest('Sign-in is handled by Firebase Authentication in this deployment.');
  const { email, password } = parse(loginSchema, req.body);
  const [user] = await db().list<User>('users', { where: [['email', '==', email]], limit: 1 });
  const ok = user?.passwordHash ? await bcrypt.compare(password, user.passwordHash) : false;
  if (!user || !ok) throw new HttpError(401, 'Incorrect email or password.');
  if (user.status === 'SUSPENDED') throw new HttpError(403, 'Your account is suspended. Contact support.');
  await audit({ ...req, user } as never, 'user.login', 'users', user.id);
  res.json({ token: signToken(user), user: publicUser(user) });
}));

r.post('/verify-email', ah(async (req, res) => {
  const { token } = parse(z.object({ token: z.string().min(10).max(100) }), req.body);
  const userId = await consumeToken(token, 'VERIFY');
  const user = await db().update<User>('users', userId, { emailVerified: true, updatedAt: nowIso() });
  res.json({ user: publicUser(user) });
}));

r.post('/resend-verification', requireAuth, authLimiter, ah(async (req, res) => {
  const token = await issueToken(req.user!.id, 'VERIFY', 48 * 3600 * 1000);
  const link = `${config.appUrl}/verify-email?token=${token}`;
  await sendSystemEmail(req.user!.email, 'Verify your email', `Open this link to verify your account: ${link}`);
  res.json({ ok: true, ...(config.isProd ? {} : { devVerificationLink: link }) });
}));

r.post('/forgot-password', authLimiter, ah(async (req, res) => {
  const { email } = parse(z.object({ email: z.string().trim().toLowerCase().email() }), req.body);
  const [user] = await db().list<User>('users', { where: [['email', '==', email]], limit: 1 });
  let devResetLink: string | undefined;
  if (user && user.authProvider === 'local') {
    const token = await issueToken(user.id, 'RESET', 3600 * 1000);
    devResetLink = `${config.appUrl}/reset-password?token=${token}`;
    await sendSystemEmail(user.email, 'Reset your password', `Open this link within 1 hour to choose a new password: ${devResetLink}`);
  }
  // Same response whether or not the account exists (prevents account enumeration).
  res.json({ ok: true, ...(config.isProd || !devResetLink ? {} : { devResetLink }) });
}));

r.post('/reset-password', authLimiter, ah(async (req, res) => {
  const { token, password } = parse(z.object({ token: z.string().min(10).max(100), password: registerSchema.shape.password }), req.body);
  const userId = await consumeToken(token, 'RESET');
  const user = await db().get<User>('users', userId);
  if (!user) throw badRequest('Account not found');
  await db().update('users', userId, { passwordHash: await bcrypt.hash(password, 10), tokenVersion: user.tokenVersion + 1, updatedAt: nowIso() });
  await audit({ ...req, user } as never, 'user.password_reset', 'users', userId);
  res.json({ ok: true });
}));

r.get('/me', requireAuth, ah(async (req, res) => res.json({ user: publicUser(req.user!) })));

r.patch('/me', requireAuth, ah(async (req, res) => {
  const input = parse(profileSchema, req.body);
  const user = await db().update<User>('users', req.user!.id, { ...input, updatedAt: nowIso() });
  res.json({ user: publicUser(user) });
}));

/** Signs out every device by invalidating all issued tokens. */
r.post('/logout-all', requireAuth, ah(async (req, res) => {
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

r.post('/me/wishlist/:productId', requireAuth, ah(async (req, res) => {
  const set = new Set(req.user!.wishlist);
  if (set.has(req.params.productId)) set.delete(req.params.productId);
  else set.add(req.params.productId);
  const user = await db().update<User>('users', req.user!.id, { wishlist: [...set] });
  res.json({ user: publicUser(user) });
}));

export default r;

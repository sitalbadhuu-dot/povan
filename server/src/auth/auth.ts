import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import { config } from '../config';
import { db } from '../db';
import { currentControl, loadControl } from '../lib/accounts';
import { forbidden, HttpError, stamp } from '../lib/core';
import { notify, usersWithRole } from '../lib/services';
import { accessOf, effectivePermissions, withAccess } from '../../../shared/accounts';
import { hasPermission, type Permission, type Role } from '../../../shared/roles';
import type { PublicUser, User } from '../../../shared/types';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: User;
    }
  }
}

export function signToken(user: Pick<User, 'id' | 'tokenVersion'>) {
  return jwt.sign({ sub: user.id, tv: user.tokenVersion }, config.jwtSecret, { algorithm: 'HS256', expiresIn: config.jwtTtl as jwt.SignOptions['expiresIn'], issuer: 'byapari' });
}

export function publicUser(u: User): PublicUser {
  const { passwordHash: _p, tokenVersion: _t, failedLoginCount: _f, lockedUntil: _l, ...rest } = u;
  return rest;
}

/** Finds or creates the profile for a verified Firebase sign-in. */
export async function userForFirebase(decoded: { uid: string; email?: string; email_verified?: boolean; name?: string }): Promise<User> {
  const [existing] = await db().list<User>('users', { where: [['firebaseUid', '==', decoded.uid]], limit: 1 });
  if (existing) {
    if (existing.emailVerified !== Boolean(decoded.email_verified)) {
      return db().update<User>('users', existing.id, { emailVerified: Boolean(decoded.email_verified) });
    }
    return existing;
  }
  // First sign-in: provision a customer profile that waits for approval. Elevated roles are only ever granted by admins.
  const user: User = stamp({
    id: `u_${decoded.uid}`, email: (decoded.email ?? '').toLowerCase(), name: decoded.name ?? decoded.email ?? 'User', roles: ['CUSTOMER'] as Role[],
    status: 'PENDING' as const, emailVerified: Boolean(decoded.email_verified), tokenVersion: 0, authProvider: 'firebase' as const, firebaseUid: decoded.uid, addresses: [], wishlist: [],
  });
  // The browser sends several requests at once on the first sign-in; the fixed id and transaction keep it to one profile.
  let isNew = false;
  const saved = await db().transaction(async (tx) => {
    const made = await tx.get<User>('users', user.id);
    isNew = !made;
    if (!made) tx.set('users', user);
    return made ?? user;
  });
  if (isNew) await announceSignUp(saved);
  return saved;
}

/** Tells every admin that somebody is waiting for approval. */
export async function announceSignUp(user: User) {
  const admins = [...(await usersWithRole('SUPER_ADMIN')), ...(await usersWithRole('ADMIN'))].filter((u) => u.status === 'ACTIVE');
  await notify(admins.map((u) => u.id), { event: 'user.pending', title: `New sign-up: ${user.name}`, body: `${user.email} is waiting for approval.`, link: '/admin/users?status=PENDING' });
}

async function userFromFirebaseToken(token: string): Promise<User | null> {
  const { getAuth } = await import('firebase-admin/auth');
  const { getAdmin } = await import('../lib/firebaseAdmin');
  const decoded = await getAuth(getAdmin()).verifyIdToken(token, true);
  return userForFirebase(decoded as Parameters<typeof userForFirebase>[0]);
}

/** Attaches req.user when a valid bearer token is present. Never rejects by itself. */
export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const h = req.headers.authorization;
  if (!h?.startsWith('Bearer ')) return next();
  const token = h.slice(7);
  try {
    let user: User | null = null;
    if (config.authMode === 'firebase') {
      user = await userFromFirebaseToken(token);
    } else {
      const payload = jwt.verify(token, config.jwtSecret, { issuer: 'byapari', algorithms: ['HS256'] }) as { sub: string; tv: number };
      user = await db().get<User>('users', payload.sub);
      if (user && user.tokenVersion !== payload.tv) user = null; // session revoked
    }
    if (user) {
      await loadControl(); // module access set by admins; `can` reads it
      req.user = user;
    }
  } catch {
    // invalid/expired token → treated as anonymous; protected routes return 401
  }
  next();
}

const signInFirst = () => new HttpError(401, 'Please sign in to continue');
const NOT_ALLOWED: Record<Exclude<User['status'], 'ACTIVE'>, string> = {
  PENDING: 'Verify your email address to start using your account.', REJECTED: 'Your sign-up was not approved. Contact support.', SUSPENDED: 'Your account is suspended. Contact support.',
};

/** What works without approval: the health check, signing in and up, and the person's own sign-in details. */
const OPEN_PATHS = /^\/(health$|auth\/(config|register|login|verify-email|resend-verification|forgot-password|reset-password|me|logout-all)$)/;

/** What the public homepage needs. Everything here is read by people without an account, so it may only send what a shop window shows. */
const VISITOR_PATHS = /^\/(home|home\/(products|suppliers)|categories|promotions\/live|campaigns\/active)$/;

/** Runs before every API route, so a new route is closed to people without access unless it is listed above. */
export function membersGate(req: Request, _res: Response, next: NextFunction) {
  if (OPEN_PATHS.test(req.path)) return next();
  if (accessOf(req.user) !== 'NONE') { req.user = withAccess(req.user!); return next(); } // a waiting account is only a customer from here on
  // Pictures are loaded by the browser without a sign-in. The route serves only public ones to visitors.
  if (req.method === 'GET' && /^\/files\/[^/]+$/.test(req.path)) { req.user = undefined; return next(); }
  if (req.user) return next(forbidden(NOT_ALLOWED[req.user.status as keyof typeof NOT_ALLOWED]));
  // Advertisement views on that page are counted as well; the route is rate limited and stores nothing about the person.
  const visitor = req.method === 'GET' ? VISITOR_PATHS.test(req.path) : req.method === 'POST' && req.path === '/promotions/track';
  next(config.membersOnly && !visitor ? signInFirst() : undefined);
}

/** Signed in, approved or not: only for the person's own sign-in details. */
export function requireSession(req: Request, _res: Response, next: NextFunction) {
  next(!req.user ? signInFirst() : req.user.status === 'SUSPENDED' ? forbidden(NOT_ALLOWED.SUSPENDED) : undefined);
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(signInFirst());
  if (accessOf(req.user) === 'NONE') return next(forbidden(NOT_ALLOWED[req.user.status as keyof typeof NOT_ALLOWED]));
  next();
}

export function requirePerm(...perms: Permission[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    requireAuth(req, res, (err?: unknown) => {
      if (err) return next(err);
      if (perms.some((p) => can(req.user, p))) return next();
      // The role would allow it: tell the person it was switched off rather than "not allowed".
      const heldByRole = perms.some((p) => hasPermission(req.user!.roles, p));
      if (heldByRole && req.user!.status === 'PENDING') return next(forbidden('This opens once an admin has approved your account.'));
      next(heldByRole ? forbidden('This feature is switched off or suspended for your account. Contact support if you think this is a mistake.') : forbidden());
    });
  };
}

/** What the account may do now: its roles, minus modules switched off and capabilities suspended by an admin. */
export const can = (u: User | undefined, p: Permission) => Boolean(u && effectivePermissions(u, currentControl().modules).has(p));
export const isAdmin = (u: User | undefined) => Boolean(u && (u.roles.includes('SUPER_ADMIN') || u.roles.includes('ADMIN')));

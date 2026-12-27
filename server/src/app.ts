import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { config } from './config';
import { authenticate, membersGate } from './auth/auth';
import { ah, errorHandler } from './lib/core';
import { db } from './db';
import { recordFailure, watchFailures } from './lib/errorLog';
import { esewaFormOrigins } from './lib/payments';
import { getTheme, withTheme } from './lib/theme';
import { DEFAULT_THEME } from '../../shared/theme';
import auth from './routes/auth';
import catalog from './routes/catalog';
import shop from './routes/shop';
import vendors from './routes/vendors';
import orgs from './routes/orgs';
import files from './routes/files';
import requirements from './routes/requirements';
import bids from './routes/bids';
import evaluation from './routes/evaluation';
import fulfilment from './routes/fulfilment';
import admin from './routes/admin';
import tickets from './routes/tickets';
import campaigns from './routes/campaigns';
import finance from './routes/finance';
import features from './routes/features';
import construction from './routes/construction';
import coupons from './routes/coupons';
import promotions from './routes/promotions';
import bulk from './routes/bulk';
import account from './routes/account';
import adminAccounts from './routes/adminAccounts';

const APP_VERSION: string = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(config.root, 'package.json'), 'utf8')).version; } catch { return 'unknown'; }
})();

/** The server may serve the website itself, so the policy must allow the services the pages really use. */
function contentSecurityPolicy() {
  const fb = config.authMode === 'firebase';
  return { directives: {
    // Checkout posts a signed form to eSewa.
    formAction: ["'self'", ...esewaFormOrigins()],
    // Without HTTPS (a new server opened by its IP address) this rule would send every script to an https address that does not exist.
    ...(config.appUrl.startsWith('http://') ? { upgradeInsecureRequests: null } : {}),
    ...(fb ? {
      scriptSrc: ["'self'", 'https://apis.google.com'],
      connectSrc: ["'self'", 'https://identitytoolkit.googleapis.com', 'https://securetoken.googleapis.com'],
      frameSrc: ["'self'", ...(process.env.FIREBASE_AUTH_DOMAIN ? [`https://${process.env.FIREBASE_AUTH_DOMAIN}`] : [])],
    } : {}),
  } };
}

export function createApp() {
  const app = express();
  app.set('trust proxy', config.proxyHops);
  app.disable('x-powered-by');
  app.use(helmet({
    contentSecurityPolicy: config.isProd ? contentSecurityPolicy() : false, crossOriginEmbedderPolicy: false,
    // Google sign-in opens a popup that has to report back to this page.
    crossOriginOpenerPolicy: { policy: config.authMode === 'firebase' ? 'same-origin-allow-popups' : 'same-origin' },
  }));
  app.use(cors({ origin: config.isProd ? config.appUrl : true, credentials: false }));
  app.use('/api', watchFailures);
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', rateLimit({ windowMs: 60_000, limit: config.isTest ? 100_000 : 600, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests. Slow down a little.' } }));
  app.use('/api', authenticate, membersGate);

  app.get('/api/health', ah(async (_req, res) => {
    let ok = true;
    try { await db().ping?.(); } catch (e) { ok = false; res.locals.failure = { message: `Database unreachable: ${(e as Error).message}` }; console.error('health check: database unreachable:', (e as Error).message); }
    res.status(ok ? 200 : 503).json({ ok, version: APP_VERSION, dataMode: config.dataMode, authMode: config.authMode });
  }));
  app.use('/api/auth', auth);
  for (const router of [catalog, shop, coupons, vendors, orgs, files, requirements, bids, evaluation, fulfilment, tickets, campaigns, promotions, finance, features, construction, bulk, account, adminAccounts, admin]) app.use('/api', router);
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

  // Serve the built web app in production.
  const dist = path.join(config.root, 'web', 'dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    const page = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
    app.get('*', ah(async (_req, res) => {
      // The page still opens in the default colours when the database cannot be reached.
      const theme = await getTheme().catch(() => DEFAULT_THEME);
      res.set('Cache-Control', 'no-cache').type('html').send(withTheme(page, theme));
    }));
    // People get a page, not JSON. The API keeps answering in JSON below.
    app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api')) return next(err);
      if (err instanceof URIError) return res.redirect('/page-not-found');
      console.error(`[${new Date().toISOString()}] ${req.method} page failed:`, err);
      recordFailure({ method: req.method, route: '(website page)', path: req.path, status: 500, message: (err as Error)?.message ?? '', stack: (err as Error)?.stack });
      res.status(500).set('Cache-Control', 'no-store').sendFile(path.join(dist, 'down.html'));
    });
  }
  app.use(errorHandler);
  return app;
}

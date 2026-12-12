// Settings that only matter once the site runs on a public host or uses Firebase.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { config } from '../src/config';
import { createApp } from '../src/app';
import { userForFirebase } from '../src/auth/auth';
import type { User } from '../../shared/types';
import { freshDb, store } from './helpers';

const saved = { isProd: config.isProd, authMode: config.authMode };
beforeEach(freshDb);
afterEach(() => { Object.assign(config, saved); delete process.env.FIREBASE_AUTH_DOMAIN; });
const headers = async () => (await request(createApp()).get('/api/health')).headers;

describe('production security headers', () => {
  it('allow the eSewa form but no outside scripts with local accounts', async () => {
    config.isProd = true;
    const h = await headers();
    const csp = h['content-security-policy'];
    expect(csp).toContain("form-action 'self' https://*.esewa.com.np");
    expect(csp).toContain("script-src 'self';");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toContain('googleapis');
    expect(h['cross-origin-opener-policy']).toBe('same-origin');
  });
  it('allow exactly the Firebase sign-in services in Firebase mode', async () => {
    Object.assign(config, { isProd: true, authMode: 'firebase' });
    process.env.FIREBASE_AUTH_DOMAIN = 'demo.firebaseapp.com';
    const h = await headers();
    const csp = h['content-security-policy'];
    expect(csp).toContain("connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com");
    expect(csp).toContain("script-src 'self' https://apis.google.com");
    expect(csp).toContain("frame-src 'self' https://demo.firebaseapp.com");
    expect(h['cross-origin-opener-policy']).toBe('same-origin-allow-popups');
  });
});

describe('first Firebase sign-in', () => {
  const token = { uid: 'abc123', email: 'New.Person@Example.com', email_verified: false, name: 'New Person' };
  it('creates one customer profile even when requests arrive together', async () => {
    const made = await Promise.all([1, 2, 3, 4].map(() => userForFirebase(token)));
    expect(new Set(made.map((u) => u.id)).size).toBe(1);
    const all = (await store.list<User>('users')).filter((u) => u.firebaseUid === 'abc123');
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ email: 'new.person@example.com', roles: ['CUSTOMER'], emailVerified: false });
  });
  it('picks up a verified email later', async () => {
    await userForFirebase(token);
    expect((await userForFirebase({ ...token, email_verified: true })).emailVerified).toBe(true);
  });
});

// Changing passwords: your own, and a super admin choosing one for somebody else.
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { api, app, freshDb, loginAll, store } from './helpers';
import { DEMO_PASSWORD } from '../src/seed/seed';
import type { User } from '../../shared/types';

const NEW = 'a-new-secret-77';
const signIn = (key: string, password: string) => request(app).post('/api/auth/login').send({ email: `${key}@byapari.test`, password });
const find = async (key: string) => (await store.list<User>('users', { where: [['email', '==', `${key}@byapari.test`]] }))[0];
const me = (token: string) => request(app).get('/api/cart').set('Authorization', `Bearer ${token}`);
beforeEach(async () => { await freshDb(); await loginAll('superadmin', 'admin', 'customer'); });

describe('your own password', () => {
  it('needs the current one, keeps this device signed in and signs out the others', async () => {
    const other = (await signIn('customer', DEMO_PASSWORD)).body.token;
    expect((await api('customer').post('/api/auth/change-password', { current: 'not-it-123', password: NEW })).status).toBe(400);
    expect((await signIn('customer', NEW)).status).toBe(401);
    const res = await api('customer').post('/api/auth/change-password', { current: DEMO_PASSWORD, password: NEW });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.user.passwordHash).toBeUndefined();
    expect((await me(res.body.token)).status).toBe(200);
    expect((await me(other)).status).toBe(401);
    expect((await signIn('customer', DEMO_PASSWORD)).status).toBe(401);
    expect((await signIn('customer', NEW)).status).toBe(200);
  });

  it('does not ask a super admin for the current one, but asks everybody else', async () => {
    for (const who of ['customer', 'admin']) expect((await api(who).post('/api/auth/change-password', { password: NEW })).status).toBe(400);
    expect((await api('superadmin').post('/api/auth/change-password', { password: DEMO_PASSWORD })).status).toBe(400);
    const res = await api('superadmin').post('/api/auth/change-password', { password: NEW });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await me(res.body.token)).status).toBe(200);
    expect((await signIn('superadmin', NEW)).status).toBe(200);
  });

  it('refuses a weak or unchanged password, and people who are not signed in', async () => {
    expect((await api('customer').post('/api/auth/change-password', { current: DEMO_PASSWORD, password: 'short1' })).status).toBe(422);
    expect((await api('customer').post('/api/auth/change-password', { current: DEMO_PASSWORD, password: DEMO_PASSWORD })).status).toBe(400);
    expect((await request(app).post('/api/auth/change-password').send({ current: DEMO_PASSWORD, password: NEW })).status).toBe(401);
  });

  it('cannot be used to guess the current password', async () => {
    for (let i = 0; i < 4; i++) expect((await api('customer').post('/api/auth/change-password', { current: `guess-${i}-xyz`, password: NEW })).status).toBe(400);
    expect((await api('customer').post('/api/auth/change-password', { current: 'guess-5-xyz', password: NEW })).status).toBe(429);
    expect((await api('customer').post('/api/auth/change-password', { current: DEMO_PASSWORD, password: NEW })).status).toBe(429);
  });
});

describe('a super admin setting a password', () => {
  it('works for super admins only, without asking for their own password', async () => {
    const { id } = await find('customer');
    const path = `/api/admin/users/${id}/password`;
    for (const who of ['admin', 'customer']) expect((await api(who).post(path, { current: DEMO_PASSWORD, password: NEW })).status).toBe(403);
    expect((await signIn('customer', DEMO_PASSWORD)).status).toBe(200);
    expect((await api('superadmin').post(path, { password: 'short1' })).status).toBe(422);
    expect((await api('superadmin').post(path, { password: NEW })).status).toBe(200);
    expect((await api('customer').get('/api/cart')).status).toBe(401);
    expect((await signIn('customer', NEW)).status).toBe(200);
  });

  it('never writes the password down, and tells the person', async () => {
    const target = await find('customer');
    await api('superadmin').post(`/api/admin/users/${target.id}/password`, { password: NEW });
    const mail = (await store.list<{ to: string; subject: string }>('outbox')).filter((m) => m.to === target.email);
    expect(mail.map((m) => m.subject)).toContain('Your password was changed');
    const logs = await store.list<{ action: string; entityId: string }>('auditLogs');
    expect(logs.some((l) => l.action === 'user.password_set' && l.entityId === target.id)).toBe(true);
    expect(JSON.stringify([mail, logs, await store.list('users')])).not.toContain(NEW);
  });

  it('is not the way to change their own', async () => {
    const own = await find('superadmin');
    expect((await api('superadmin').post(`/api/admin/users/${own.id}/password`, { password: NEW })).status).toBe(400);
    expect((await api('superadmin').post('/api/admin/users/nobody/password', { password: NEW })).status).toBe(404);
  });
});

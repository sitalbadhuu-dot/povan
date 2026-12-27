// Account emails, sent for real to a small mail server that runs inside the test.
import net from 'node:net';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { api, app, freshDb, loginAll, store } from './helpers';
import { closeDemoAccounts, ensureSuperAdmin } from '../src/lib/bootstrap';
import { drainOutbox } from '../src/lib/mailer';
import { mailConfig } from '../src/lib/mailSettings';
import { config } from '../src/config';
import type { User } from '../../shared/types';

const inbox: { to: string; raw: string }[] = [];
const server = net.createServer((socket) => {
  let to = '', data: string | null = null, buffer = '';
  socket.write('220 test\r\n');
  socket.on('error', () => undefined);
  socket.on('data', (chunk) => {
    buffer += chunk;
    for (let i; (i = buffer.indexOf('\r\n')) >= 0;) {
      const line = buffer.slice(0, i);
      buffer = buffer.slice(i + 2);
      if (data !== null) {
        if (line === '.') { inbox.push({ to, raw: data }); data = null; socket.write('250 ok\r\n'); } else data += `${line}\n`;
      } else if (/^DATA/i.test(line)) { data = ''; socket.write('354 go\r\n'); } else if (/^QUIT/i.test(line)) socket.end('221 bye\r\n');
      else if (/^STARTTLS/i.test(line)) socket.write('502 no\r\n');
      else { to = /^RCPT TO:<(.*?)>/i.exec(line)?.[1] ?? to; socket.write('250 ok\r\n'); }
    }
  });
});
beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  Object.assign(process.env, { SMTP_HOST: '127.0.0.1', SMTP_PORT: String((server.address() as net.AddressInfo).port), MAIL_FROM: 'Byapari <no-reply@shop.com.np>' });
});
afterAll(() => { for (const k of ['SMTP_HOST', 'SMTP_PORT', 'MAIL_FROM']) delete process.env[k]; server.close(); });
beforeEach(async () => { await freshDb(); inbox.length = 0; });

/** Undoes the line wrapping of quoted-printable. */
const readable = (raw: string) => raw.replace(/=\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
const EMAIL = 'gita@shop.com.np';
const signUp = (name = 'Gita Rai') => request(app).post('/api/auth/register').send({ name, email: EMAIL, phone: '9800001111', password: 'secret123', accountType: 'CUSTOMER' }).expect(201);

describe('account emails', () => {
  it('emails a reset link that works once, and shows it nowhere else', async () => {
    const reg = await signUp('Gita <b>Rai</b>');
    expect(reg.body.devVerificationLink).toBeUndefined();
    const asked = await request(app).post('/api/auth/forgot-password').send({ email: EMAIL });
    expect(asked.body).toEqual({ ok: true });
    expect((await request(app).post('/api/auth/forgot-password').send({ email: 'nobody@shop.com.np' })).body).toEqual({ ok: true });
    await drainOutbox();

    expect(inbox.map((m) => m.to)).toEqual([EMAIL, EMAIL]);
    const mail = readable(inbox.find((m) => /Reset your password/.test(m.raw))!.raw);
    expect(mail).toContain('Choose a new password');
    expect(mail.slice(mail.indexOf('<!doctype html>'))).not.toContain('<b>Rai');
    const token = /reset-password\?token=([\w-]+)/.exec(mail)![1];
    expect(JSON.stringify(await store.list('outbox'))).not.toContain(token);

    const reset = () => request(app).post('/api/auth/reset-password').send({ token, password: 'Fresh@5678' });
    expect((await reset()).status).toBe(200);
    expect((await reset()).status).toBe(400);
    expect((await request(app).post('/api/auth/login').send({ email: EMAIL, password: 'Fresh@5678' })).status).toBe(200);
  });

  it('sends nothing twice, nothing old and nothing to addresses that cannot exist', async () => {
    const old = new Date(Date.now() - 25 * 3600_000).toISOString();
    const base = { channel: 'EMAIL', subject: 'S', body: 'B', status: 'QUEUED', createdAt: new Date().toISOString(), updatedAt: old };
    await store.set('outbox', { id: 'new', to: EMAIL, ...base });
    await store.set('outbox', { id: 'old', to: EMAIL, ...base, createdAt: old });
    await store.set('outbox', { id: 'demo', to: 'customer@byapari.test', ...base });
    await Promise.all([drainOutbox(), drainOutbox(), drainOutbox()]);
    expect(inbox).toHaveLength(1);
    const status = async (id: string) => (await store.get<{ id: string; status: string }>('outbox', id))?.status;
    expect([await status('new'), await status('old'), await status('demo')]).toEqual(['SENT', 'SKIPPED', 'SKIPPED']);
  });
});

describe('demo accounts', () => {
  it('cannot sign in once the owner has an account, who is then the only super admin', async () => {
    await loginAll('superadmin', 'customer');
    expect((await request(app).get('/api/auth/config')).body).not.toHaveProperty('demoLogin');
    await ensureSuperAdmin({ email: 'owner@shop.com.np', name: 'Owner', password: 'long-enough-1234' });
    await closeDemoAccounts();
    expect((await api('customer').get('/api/cart')).status).toBe(401);
    expect((await request(app).post('/api/auth/login').send({ email: 'superadmin@byapari.test', password: 'Demo@1234' })).status).toBe(403);
    const users = await store.list<User>('users');
    expect(users.filter((u) => u.roles.includes('SUPER_ADMIN')).map((u) => u.email)).toEqual(['owner@shop.com.np']);
    expect(await closeDemoAccounts()).toBe(0);
  });
});

describe('email service in System settings', () => {
  const KEY = 'SG.abcdefghijklmnop.qrstuvwxyz-1234';
  const PATH = '/api/admin/email';
  const local = () => ({ service: 'SMTP', host: '127.0.0.1', port: Number(process.env.SMTP_PORT), user: '', fromEmail: 'hello@shop.com.np', fromName: 'Shop' });
  const saved = async () => JSON.stringify(await store.get('emailSettings', 'email'));
  beforeEach(async () => { await loginAll('superadmin', 'admin', 'customer'); });

  it('is for super admins only', async () => {
    for (const who of ['admin', 'customer']) {
      expect((await api(who).get(PATH)).status).toBe(403);
      expect((await api(who).put(PATH, local())).status).toBe(403);
      expect((await api(who).post(`${PATH}/test`)).status).toBe(403);
      expect((await api(who).delete(PATH)).status).toBe(403);
    }
    expect(await store.get('emailSettings', 'email')).toBeFalsy();
  });

  it('is used instead of the server settings, can be changed, and can be removed', async () => {
    expect((await api('superadmin').get(PATH)).body).toMatchObject({ source: 'SERVER', keySaved: false });
    const res = await api('superadmin').put(PATH, local());
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({ source: 'SAVED', problem: null });
    await store.set('outbox', { id: 'one', to: EMAIL, channel: 'EMAIL', subject: 'S', body: 'B', status: 'QUEUED', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    await drainOutbox();
    expect(inbox.at(-1)!.raw).toContain('From: Shop <hello@shop.com.np>');
    await api('superadmin').put(PATH, { ...local(), fromName: 'New name' });
    expect((await mailConfig())!.from).toEqual({ name: 'New name', address: 'hello@shop.com.np' });
    expect((await api('superadmin').delete(PATH)).body.source).toBe('SERVER');
    expect((await mailConfig())!.from).toBe(process.env.MAIL_FROM);
  });

  it('keeps the key encrypted, out of every answer and out of the audit log', async () => {
    // The key is stored for a server that refuses it, so nothing here reaches SendGrid.
    const smtp = { ...local(), user: 'apikey', key: KEY };
    const res = await api('superadmin').put(PATH, smtp);
    expect(res.body).toMatchObject({ keySaved: true, keyHint: '1234' });
    expect(res.body.problem).toBeTruthy();
    const everything = [await saved(), JSON.stringify(res.body), JSON.stringify((await api('superadmin').get(PATH)).body), JSON.stringify(await store.list('auditLogs')), JSON.stringify((await api('superadmin').get('/api/admin/settings')).body)].join();
    expect(everything).not.toContain(KEY);
    expect((await mailConfig())!.pass).toBe(KEY);
    // Left empty, the saved key stays. It is never sent to a different server.
    expect((await api('superadmin').put(PATH, { ...smtp, key: '', fromName: 'Other' })).status).toBe(200);
    expect((await mailConfig())!.pass).toBe(KEY);
    const moved = await api('superadmin').put(PATH, { ...smtp, key: '', host: 'mail.elsewhere.com.np' });
    expect(moved.status).toBe(400);
    expect((await mailConfig())!.host).toBe('127.0.0.1');
  });

  it('asks for the key again when the server secret has changed', async () => {
    await api('superadmin').put(PATH, { ...local(), user: 'apikey', key: KEY });
    const before = config.jwtSecret;
    config.jwtSecret = 'another-secret';
    try {
      expect(await mailConfig()).toBeNull();
      const { emailView } = await import('../src/lib/mailSettings');
      expect(await emailView()).toMatchObject({ keySaved: true, keyUnreadable: true });
    } finally { config.jwtSecret = before; }
  });

  it('reaches SendGrid on a port that hosting companies leave open, also with settings saved for the old one', async () => {
    await api('superadmin').put(PATH, { ...local(), user: 'apikey', key: KEY });
    await store.update('emailSettings', 'email', { service: 'SENDGRID', host: 'smtp.sendgrid.net', port: 587 });
    expect(await mailConfig()).toMatchObject({ host: 'smtp.sendgrid.net', port: 2525, user: 'apikey', pass: KEY });
  });

  it('refuses a wrong key format and a missing key', async () => {
    const sg = { service: 'SENDGRID', fromEmail: 'hello@shop.com.np', fromName: 'Shop' };
    expect((await api('superadmin').put(PATH, { ...sg, key: 'my password' })).status).toBe(422);
    expect((await api('superadmin').put(PATH, sg)).status).toBe(400);
    expect((await api('superadmin').put(PATH, { ...sg, key: KEY, fromEmail: 'nobody' })).status).toBe(422);
    expect(await store.get('emailSettings', 'email')).toBeFalsy();
  });
});

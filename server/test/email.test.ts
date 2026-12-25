// Account emails, sent for real to a small mail server that runs inside the test.
import net from 'node:net';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { api, app, freshDb, loginAll, store } from './helpers';
import { closeDemoAccounts, ensureSuperAdmin } from '../src/lib/bootstrap';
import { drainOutbox } from '../src/lib/mailer';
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

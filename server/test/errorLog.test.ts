// The error log: what is kept when a request fails, and what must never be in it.
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, app, freshDb, loginAll, store } from './helpers';
import { clock } from '../src/lib/core';
import { jobFailed, purgeFailures, saveFailures } from '../src/lib/errorLog';
import type { ErrorLog } from '../../shared/types';

beforeEach(async () => { await saveFailures(); await freshDb(); await loginAll('customer', 'admin', 'superadmin'); });
const log = async (query = '') => (await api('superadmin').get(`/api/admin/error-logs?pageSize=100${query}`)).body.items as (ErrorLog & { userEmail?: string })[];

describe('error log', () => {
  it('counts the same refused request once a day and names who had it last', async () => {
    for (const id of ['nothing', 'neither']) expect((await api('customer').get(`/api/orders/${id}?from=mail`)).status).toBe(404);
    const [e, ...rest] = (await log('&kind=refused')).filter((x) => x.route === '/api/orders/:id');
    expect(rest).toEqual([]);
    expect(e).toMatchObject({ method: 'GET', status: 404, count: 2, path: '/api/orders/neither', userEmail: 'customer@byapari.test' });
    await api('customer').get('/api/orders/nothing'); // counted on top of what is already saved
    expect((await log()).find((x) => x.id === e.id)?.count).toBe(3);
    expect(await log('&kind=server')).toEqual([]);
  });

  it('keeps the technical details of a server error, but nothing the person sent', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const broken = vi.spyOn(store, 'list').mockRejectedValueOnce(new Error('disk full'));
    const res = await request(app).post('/api/auth/login?hint=topsecret').send({ email: 'someone@example.com', password: 'hunter2hunter2' });
    broken.mockRestore();
    expect([res.status, res.body.error]).toEqual([500, 'Something went wrong on our side. Please try again.']);
    await request(app).post('/api/auth/register').send({ email: 'not-an-email', password: 'hunter2hunter2' }).expect(422);
    const items = await log();
    const e = items.find((x) => x.status === 500)!;
    expect(e).toMatchObject({ route: '/api/auth/login', message: 'disk full' });
    expect(e.stack).toContain('errorLog.test');
    expect(items.find((x) => x.status === 422)?.message).toMatch(/^Invalid input: .*email/);
    expect(JSON.stringify(items)).not.toMatch(/hunter2|topsecret|someone@example|not-an-email/);
    quiet.mockRestore();
  });

  it('waits when the database is away, and records failed background jobs', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    jobFailed('payment sweep', new Error('no answer'));
    const away = vi.spyOn(store, 'transaction').mockRejectedValueOnce(new Error('connection lost'));
    await expect(saveFailures()).rejects.toThrow('connection lost');
    away.mockRestore();
    expect((await log('&kind=server')).map((e) => [e.method, e.route, e.message, e.count])).toEqual([['JOB', 'payment sweep', 'no answer', 1]]);
    quiet.mockRestore();
  });

  it('is for super admins only and forgets after 30 days', async () => {
    for (const who of ['customer', 'admin']) expect((await api(who).get('/api/admin/error-logs')).status).toBe(403);
    expect((await log()).length).toBeGreaterThan(0);
    expect(await purgeFailures()).toBe(0);
    clock.advance(32 * 86_400_000);
    expect(await purgeFailures()).toBeGreaterThan(0);
    expect(await store.list('errorLogs')).toEqual([]);
  });
});

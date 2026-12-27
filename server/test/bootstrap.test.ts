// First start of a new installation: owner account, categories, health check, and behaviour over plain http.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { config } from '../src/config';
import { createApp } from '../src/app';
import { sameData } from '../src/lib/core';
import { addStandardCategories, ensureSuperAdmin } from '../src/lib/bootstrap';
import type { User } from '../../shared/types';
import { app, freshDb, store } from './helpers';

const owner = { email: 'Owner@Example.com', name: 'Owner', password: 'long-enough-pass-1' };
const signIn = (password: string) => request(app).post('/api/auth/login').send({ email: 'owner@example.com', password });
const saved = { isProd: config.isProd, appUrl: config.appUrl };
beforeEach(freshDb);
afterEach(() => { Object.assign(config, saved); });

describe('Super Admin from the environment', () => {
  it('is created once, can sign in, and a changed password is kept on later starts', async () => {
    expect(await ensureSuperAdmin(owner)).toBe('created');
    const res = await signIn(owner.password);
    expect(res.status).toBe(200);
    expect(res.body.user.roles).toContain('SUPER_ADMIN');
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
    expect(await ensureSuperAdmin({ ...owner, password: 'another-password-2' })).toBe('exists');
    expect((await signIn(owner.password)).status).toBe(200);
    expect((await signIn('another-password-2')).status).toBe(401);
  });
  it('takes over an ordinary account that already used the email', async () => {
    await request(app).post('/api/auth/register').send({ name: 'Early Bird', email: 'owner@example.com', phone: '9800000001', password: 'theirs1234', accountType: 'CUSTOMER' }).expect(201);
    expect(await ensureSuperAdmin(owner)).toBe('promoted');
    expect((await signIn('theirs1234')).status).toBe(401);
    expect((await signIn(owner.password)).body.user.roles).toEqual(['CUSTOMER', 'SUPER_ADMIN']);
    expect((await store.list<User>('users')).filter((u) => u.email === 'owner@example.com')).toHaveLength(1);
  });
  it('refuses a weak password and does nothing when not configured', async () => {
    await expect(ensureSuperAdmin({ ...owner, password: 'short1' })).rejects.toThrow('at least 12');
    expect(await ensureSuperAdmin({ email: undefined, name: 'x', password: undefined })).toBe('skipped');
  });
});

describe('new installation', () => {
  it('adds only the categories that are missing', async () => {
    const before = await store.count('categories');
    await store.delete('categories', 'c_books_textbooks');
    expect(await addStandardCategories()).toBe(1);
    expect(await store.count('categories')).toBe(before);
  });
  it('works over plain http, and still upgrades to https when the site has it', async () => {
    const csp = async (appUrl: string) => { Object.assign(config, { isProd: true, appUrl }); return (await request(createApp()).get('/api/health')).headers['content-security-policy']; };
    expect(await csp('http://203.0.113.5')).not.toContain('upgrade-insecure-requests');
    expect(await csp('https://shop.example')).toContain('upgrade-insecure-requests');
  });
  it('compares data without caring about key order', () => {
    expect(sameData({ a: 1, b: { c: 2, d: undefined } }, { b: { c: 2 }, a: 1 })).toBe(true);
    expect(sameData([1, 2], [2, 1])).toBe(false);
  });
});

import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { api, app, freshDb, loginAll, store } from './helpers';
import { pageTexts } from './pageTexts';
import type { Product } from '../../shared/types';
import ne from '../../web/src/i18n/ne.json';

const parts = (s: string) => (s.match(/\{\d\}/g) ?? []).sort().join();

describe('Nepali texts', () => {
  it('has a Nepali text for everything the pages show', () => {
    expect([...pageTexts()].filter(([text]) => !(text in ne)).map(([text, file]) => `${file}: ${text}`)).toEqual([]);
  });
  it('keeps every changing part of a text', () => {
    expect(Object.entries(ne).filter(([en, to]) => !to.trim() || parts(en) !== parts(to))).toEqual([]);
  });
});

describe('Nepali product name and description', () => {
  const S = 'vendor_himalayan', id = 'p_hpm404dn';
  const get = async () => (await store.get<Product>('products', id))!;
  beforeEach(async () => { await freshDb(); await loginAll('admin', S, 'customer'); });

  it('are saved by the seller, reviewed like other changes, and found in search', async () => {
    const res = await api(S).put(`/api/products/${id}`, { ...(await get()), nameNe: 'एचपी छाप्ने मेसिन', descriptionNe: 'कार्यालयका लागि' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await get()).toMatchObject({ name: 'HP LaserJet Pro M404dn', nameNe: 'एचपी छाप्ने मेसिन', descriptionNe: 'कार्यालयका लागि', status: 'PENDING_REVIEW' });
    await store.update('products', id, { status: 'ACTIVE' });
    const found = await api('customer').get(`/api/products?q=${encodeURIComponent('छाप्ने मेसिन')}`);
    expect(found.body.items.map((p: Product) => p.id)).toEqual([id]);
  });
  it('do not send a product back to review when they stay empty', async () => {
    await store.update('products', id, { nameNe: undefined, descriptionNe: undefined, status: 'ACTIVE' });
    const res = await api(S).put(`/api/products/${id}`, { ...(await get()), nameNe: '', descriptionNe: '' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await get()).status).toBe('ACTIVE');
  });
  it('reach the public homepage', async () => {
    const names = JSON.stringify((await request(app).get('/api/home')).body);
    expect(names).toContain('एचपी लेजरजेट');
  });
});

// Advertisement / campaign popups: admin-only management, server-side validation, scheduling,
// and the visitor rules (duration, frequency, device, priority) shared with the storefront.
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { api, app, freshDb, loginAll, store } from './helpers';
import { clock, newId, nowIso } from '../src/lib/core';
import { autoCloseMs, campaignStatus, frequencyAllows, isSafeCampaignLink, pickCampaign, recordShown, type KeyStore } from '../../shared/campaigns';
import type { AuditLog, Campaign, PublicCampaign, StoredFile } from '../../shared/types';

beforeEach(async () => {
  await freshDb();
  await loginAll('superadmin', 'admin', 'customer', 'vendor_technova');
});

/** A stored file record as the upload route would create it (the upload route itself is covered elsewhere). */
async function file(patch: Partial<StoredFile> = {}) {
  const id = newId('f_');
  await store.set('files', { id, ownerUserId: 'u_admin', fileName: 'banner.png', mimeType: 'image/png', size: 200_000, storagePath: `x/${id}`, scope: { kind: 'PUBLIC' }, createdAt: nowIso(), updatedAt: nowIso(), ...patch });
  return id;
}
const hour = 3600_000;
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();
const base = async (extra: Record<string, unknown> = {}) => ({
  name: 'Dashain sale', description: 'Up to 30% off', imageFileId: await file(), linkUrl: '/shop?onSale=1', openInNewTab: false, clickTarget: 'IMAGE_AND_BUTTON',
  ctaText: 'Shop Now', enabled: true, durationSeconds: 10, frequency: 'ONCE_PER_SESSION', delaySeconds: 0, devices: 'ALL', priority: 10, ...extra,
});

describe('campaign management is admin-only', () => {
  it('refuses visitors, customers and vendors on every admin endpoint', async () => {
    const body = await base();
    const created = (await api('admin').post('/api/admin/campaigns', body)).body as Campaign;
    expect(created.id).toBeTruthy();
    const anon = request(app);
    expect((await anon.get('/api/admin/campaigns')).status).toBe(401);
    expect((await anon.post('/api/admin/campaigns').send(body)).status).toBe(401);
    for (const who of ['customer', 'vendor_technova']) {
      expect((await api(who).get('/api/admin/campaigns')).status).toBe(403);
      expect((await api(who).post('/api/admin/campaigns', body)).status).toBe(403);
      expect((await api(who).put(`/api/admin/campaigns/${created.id}`, body)).status).toBe(403);
      expect((await api(who).post(`/api/admin/campaigns/${created.id}/enabled`, { enabled: false })).status).toBe(403);
      expect((await api(who).post(`/api/admin/campaigns/${created.id}/activate-only`)).status).toBe(403);
      expect((await api(who).delete(`/api/admin/campaigns/${created.id}`)).status).toBe(403);
    }
    expect((await store.get<Campaign>('campaigns', created.id))!.enabled).toBe(true);
    // Admin and Super Admin both manage campaigns.
    expect((await api('superadmin').get('/api/admin/campaigns')).body).toHaveLength(1);
  });
});

describe('campaign validation', () => {
  it('rejects unsafe links, bad images and impossible settings', async () => {
    const post = async (extra: Record<string, unknown>) => api('admin').post('/api/admin/campaigns', await base(extra));
    for (const linkUrl of ['javascript:alert(1)', 'data:text/html,hi', '//evil.example', 'ftp://x.example/a', 'shop', ' ', 'https://user:pw@x.example']) expect((await post({ linkUrl })).status).toBe(422);
    expect((await post({ linkUrl: 'https://byapari.example/offer?x=1' })).status).toBe(201);
    expect((await post({ durationSeconds: 2 })).status).toBe(422);
    expect((await post({ durationSeconds: 301 })).status).toBe(422);
    expect((await post({ delaySeconds: 121 })).status).toBe(422);
    expect((await post({ priority: 0 })).status).toBe(422);
    expect((await post({ frequency: 'HOURLY' })).status).toBe(422);
    expect((await post({ clickTarget: 'BUTTON', ctaText: '' })).status).toBe(422);
    expect((await post({ startAt: iso(5 * hour), endAt: iso(hour) })).status).toBe(422);
    expect((await post({ name: '' })).status).toBe(422);

    expect((await post({ imageFileId: 'f_missing' })).status).toBe(400);
    expect((await post({ imageFileId: await file({ scope: { kind: 'PRIVATE' } }) })).status).toBe(400);
    expect((await post({ imageFileId: await file({ mimeType: 'application/pdf' }) })).status).toBe(400);
    expect((await post({ imageFileId: await file({ size: 6 * 1024 * 1024 }) })).status).toBe(400);
    expect((await post({ imageFileId: await file({ mimeType: 'image/webp' }) })).status).toBe(201);
  });

  it('shares the link rule with the browser form', () => {
    expect(isSafeCampaignLink('/categories')).toBe(true);
    expect(isSafeCampaignLink('https://esewa.com.np')).toBe(true);
    expect(isSafeCampaignLink('/\\evil.example')).toBe(false);
    expect(isSafeCampaignLink('JAVASCRIPT:alert(1)')).toBe(false);
  });
});

describe('campaign lifecycle', () => {
  it('creates, edits, schedules, expires, toggles and deletes, and only live campaigns reach the storefront', async () => {
    const live = (await api('admin').post('/api/admin/campaigns', await base({ name: 'Live', priority: 20 }))).body as Campaign & { status: string };
    expect(live.status).toBe('ACTIVE');
    const off = (await api('admin').post('/api/admin/campaigns', await base({ name: 'Off', enabled: false }))).body;
    expect(off.status).toBe('INACTIVE');
    const later = (await api('admin').post('/api/admin/campaigns', await base({ name: 'Later', priority: 50, startAt: iso(2 * hour), endAt: iso(5 * hour), durationSeconds: null }))).body;
    expect(later.status).toBe('SCHEDULED');

    let active = (await request(app).get('/api/campaigns/active')).body as PublicCampaign[];
    expect(active.map((c) => c.name)).toEqual(['Live']);
    expect(active[0].imageUrl).toBe(`/api/files/${live.imageFileId}`);
    expect(JSON.stringify(active[0])).not.toMatch(/createdBy|imageFileId/);

    clock.advance(3 * hour); // "Later" has started and outranks "Live"
    active = (await request(app).get('/api/campaigns/active')).body;
    expect(active.map((c) => c.name)).toEqual(['Later', 'Live']);
    expect(active[0].durationSeconds).toBeNull();

    clock.advance(3 * hour); // "Later" has ended
    const rows = (await api('admin').get('/api/admin/campaigns')).body as { name: string; status: string }[];
    expect(rows.find((r) => r.name === 'Later')!.status).toBe('EXPIRED');
    expect((await request(app).get('/api/campaigns/active')).body.map((c: PublicCampaign) => c.name)).toEqual(['Live']);

    // Edit: clearing optional fields really clears them.
    const edited = (await api('admin').put(`/api/admin/campaigns/${live.id}`, await base({ name: 'Live (edited)', imageFileId: live.imageFileId, description: '', ctaText: '', clickTarget: 'IMAGE', durationSeconds: 45 }))).body;
    expect(edited.name).toBe('Live (edited)');
    expect(edited.description).toBe('');
    expect(edited.durationSeconds).toBe(45);

    // Toggle and "run only this".
    await api('admin').post(`/api/admin/campaigns/${off.id}/enabled`, { enabled: true });
    expect((await request(app).get('/api/campaigns/active')).body).toHaveLength(2);
    await api('admin').post(`/api/admin/campaigns/${off.id}/activate-only`);
    active = (await request(app).get('/api/campaigns/active')).body;
    expect(active.map((c) => c.id)).toEqual([off.id]);
    expect((await store.get<Campaign>('campaigns', live.id))!.enabled).toBe(false);

    expect((await api('admin').delete(`/api/admin/campaigns/${off.id}`)).status).toBe(200);
    expect((await api('admin').get(`/api/admin/campaigns/${off.id}`)).status).toBe(404);
    expect((await request(app).get('/api/campaigns/active')).body).toHaveLength(0);

    const audit = await store.list<AuditLog>('auditLogs', {});
    for (const action of ['campaign.create', 'campaign.update', 'campaign.enable', 'campaign.activate_only', 'campaign.delete']) expect(audit.some((a) => a.action === action)).toBe(true);
  });
});

describe('visitor rules (shared with the storefront)', () => {
  const mem = (): KeyStore => { const m = new Map<string, string>(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }; };
  const pc = (p: Partial<PublicCampaign>): PublicCampaign => ({ id: 'c1', name: 'x', linkUrl: '/', openInNewTab: false, clickTarget: 'IMAGE_AND_BUTTON', durationSeconds: 10, frequency: 'EVERY_VISIT', delaySeconds: 0, devices: 'ALL', priority: 10, updatedAt: '2026-01-01T00:00:00.000Z', imageUrl: '/api/files/f', ...p });

  it('closes after 5, 10, 15, 20 or a custom number of seconds, or never in manual mode', () => {
    for (const s of [5, 10, 15, 20, 37]) expect(autoCloseMs({ durationSeconds: s })).toBe(s * 1000);
    expect(autoCloseMs({ durationSeconds: null })).toBeNull();
  });

  it('applies every display frequency', () => {
    const t = new Date(2026, 11, 10, 9, 0).getTime();
    const later = (h: number) => t + h * hour;
    for (const [frequency, sameSession, newSessionSameDay, nextDay] of [
      ['EVERY_VISIT', true, true, true],
      ['ONCE_PER_SESSION', false, true, true],
      ['ONCE_PER_DAY', false, false, true],
      ['ONCE_PER_VISITOR', false, false, false],
    ] as const) {
      const local = mem();
      const c = pc({ id: `c_${frequency}`, frequency });
      const tab1 = { local, session: mem() };
      expect(frequencyAllows(c, tab1, t)).toBe(true);
      recordShown(c, tab1, t);
      expect(frequencyAllows(c, tab1, later(1))).toBe(sameSession);
      const tab2 = { local, session: mem() }; // new browser session, same device
      expect(frequencyAllows(c, tab2, later(2))).toBe(newSessionSameDay);
      expect(frequencyAllows(c, tab2, later(24))).toBe(nextDay);
    }
  });

  it('shows one campaign: highest priority that fits the device and has not been used up', () => {
    const store2 = { local: mem(), session: mem() };
    const t = Date.now();
    const list = [
      pc({ id: 'mobile', priority: 90, devices: 'MOBILE' }),
      pc({ id: 'top', priority: 50, frequency: 'ONCE_PER_VISITOR' }),
      pc({ id: 'fallback', priority: 10 }),
    ];
    expect(pickCampaign(list, 'MOBILE', store2, t)?.id).toBe('mobile');
    expect(pickCampaign(list, 'DESKTOP', store2, t)?.id).toBe('top');
    recordShown(list[1], store2, t);
    expect(pickCampaign(list, 'DESKTOP', store2, t)?.id).toBe('fallback');
    expect(pickCampaign([pc({ devices: 'DESKTOP' })], 'MOBILE', store2, t)).toBeNull();
  });

  it('works out the status shown in the admin table', () => {
    const t = Date.now();
    expect(campaignStatus({ enabled: true }, t)).toBe('ACTIVE');
    expect(campaignStatus({ enabled: false }, t)).toBe('INACTIVE');
    expect(campaignStatus({ enabled: true, startAt: iso(hour) }, t)).toBe('SCHEDULED');
    expect(campaignStatus({ enabled: false, endAt: iso(-hour) }, t)).toBe('EXPIRED');
  });
});

// Construction Marketplace feature management (Phase 3): defaults, dependency rules, schedule,
// visibility and roles, admin permissions, confirmation warnings, emergency stop, the route guard,
// and proof that switching features never deletes records or touches the ordinary shop.
import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { api, app, freshDb, loginAll, store } from './helpers';
import { authenticate } from '../src/auth/auth';
import { ah, clock, errorHandler, nowIso } from '../src/lib/core';
import { requireFeature } from '../src/lib/features';
import {
  ANONYMOUS_VIEWER, EMERGENCY_FEATURE, FEATURES, FEATURE_KEYS, ROOT_FEATURE, accessFor, computeStatuses, defaultFlag, dependentsOf,
  requirementsOf, type FeatureFlag, type FlagMap,
} from '../../shared/features';
import type { AuditLog } from '../../shared/types';

beforeEach(async () => {
  await freshDb();
  await loginAll('superadmin', 'admin', 'customer', 'vendor_technova');
});

const on = (id: string, extra: Partial<FeatureFlag> = {}): FeatureFlag => ({ ...defaultFlag(id), enabled: true, ...extra });
const flagsOn = (...keys: string[]): FlagMap => Object.fromEntries(keys.map((k) => [k, on(k)]));
const body = (extra: Record<string, unknown> = {}) => ({ enabled: true, visibility: 'EVERYONE', roles: [], activateAt: null, deactivateAt: null, config: {}, ...extra });
const enable = (key: string, extra: Record<string, unknown> = {}) => api('superadmin').put(`/api/admin/features/${key}`, body(extra));

describe('feature catalogue and pure rules', () => {
  it('has unique keys, known dependencies, no cycles, and every feature is off by default', () => {
    expect(new Set(FEATURE_KEYS).size).toBe(FEATURE_KEYS.length);
    for (const f of FEATURES) for (const d of f.requires) expect(FEATURE_KEYS).toContain(d);
    const statuses = computeStatuses({}, new Date());
    for (const k of FEATURE_KEYS) expect(statuses[k].active).toBe(false);
    // Every construction feature implies the root.
    expect(requirementsOf('construction.vendorBidding')).toEqual(expect.arrayContaining([ROOT_FEATURE, 'construction.requirementPosting', 'construction.anonymousBidding']));
    expect(dependentsOf(ROOT_FEATURE).length).toBe(FEATURE_KEYS.length - 2); // all but the root and the emergency control
  });

  it('keeps a feature inactive while a dependency is off, and names the dependency', () => {
    const s = computeStatuses(flagsOn(ROOT_FEATURE, 'construction.vendorBidding', 'construction.requirementPosting'), new Date());
    expect(s['construction.requirementPosting'].active).toBe(true);
    expect(s['construction.vendorBidding']).toMatchObject({ active: false, block: 'DEPENDENCY', blockedBy: 'construction.anonymousBidding' });
    // Contact reveal needs vendor bidding (which needs posting and anonymous bidding).
    const all = computeStatuses(flagsOn(ROOT_FEATURE, 'construction.requirementPosting', 'construction.vendorBidding', 'construction.contactReveal'), new Date());
    expect(all['construction.contactReveal']).toMatchObject({ active: false, blockedBy: 'construction.vendorBidding' });
  });

  it('applies activation and deactivation dates and the emergency stop', () => {
    const t = new Date();
    const later = new Date(t.getTime() + 3600_000).toISOString();
    const earlier = new Date(t.getTime() - 3600_000).toISOString();
    expect(computeStatuses({ [ROOT_FEATURE]: on(ROOT_FEATURE, { activateAt: later }) }, t)[ROOT_FEATURE].block).toBe('SCHEDULED');
    expect(computeStatuses({ [ROOT_FEATURE]: on(ROOT_FEATURE, { deactivateAt: earlier }) }, t)[ROOT_FEATURE].block).toBe('EXPIRED');
    expect(computeStatuses({ [ROOT_FEATURE]: on(ROOT_FEATURE, { visibility: 'UNAVAILABLE' }) }, t)[ROOT_FEATURE].block).toBe('UNAVAILABLE');
    const stopped = computeStatuses({ ...flagsOn(ROOT_FEATURE, 'construction.materials'), [EMERGENCY_FEATURE]: on(EMERGENCY_FEATURE) }, t);
    expect(stopped[ROOT_FEATURE].block).toBe('EMERGENCY');
    expect(stopped['construction.materials'].block).toBe('EMERGENCY');
  });

  it('checks visibility and roles for each viewer, including the parent feature', () => {
    const flags: FlagMap = { [ROOT_FEATURE]: on(ROOT_FEATURE, { visibility: 'SIGNED_IN' }), 'construction.contractors': on('construction.contractors', { visibility: 'SELECTED_ROLES', roles: ['GENERAL_CONTRACTOR'] }) };
    const s = computeStatuses(flags, new Date());
    expect(accessFor(flags, s, ROOT_FEATURE, ANONYMOUS_VIEWER)).toMatchObject({ available: false, reason: 'SIGN_IN' });
    const customer = { signedIn: true, audiences: ['CUSTOMER' as const], approvedVendor: false };
    expect(accessFor(flags, s, ROOT_FEATURE, customer)).toMatchObject({ available: true, nav: true });
    expect(accessFor(flags, s, 'construction.contractors', customer)).toMatchObject({ available: false, reason: 'NOT_ALLOWED' });
    expect(accessFor(flags, s, 'construction.contractors', { signedIn: true, audiences: ['GENERAL_CONTRACTOR'], approvedVendor: true }).available).toBe(true);
    expect(accessFor(flags, s, 'construction.contractors', { signedIn: true, audiences: ['ADMIN'], approvedVendor: false }).available).toBe(true);
    const hidden: FlagMap = { [ROOT_FEATURE]: on(ROOT_FEATURE, { visibility: 'HIDDEN_FROM_NAV' }) };
    expect(accessFor(hidden, computeStatuses(hidden, new Date()), ROOT_FEATURE, ANONYMOUS_VIEWER)).toMatchObject({ available: true, nav: false });
    const vendorsOnly: FlagMap = { [ROOT_FEATURE]: on(ROOT_FEATURE, { visibility: 'APPROVED_VENDORS' }) };
    expect(accessFor(vendorsOnly, computeStatuses(vendorsOnly, new Date()), ROOT_FEATURE, customer)).toMatchObject({ available: false, reason: 'NOT_ALLOWED' });
  });
});

describe('who can see and change feature settings', () => {
  it('lets only Super Admins (and chosen feature managers) change switches; other users cannot even read them', async () => {
    expect((await request(app).get('/api/admin/features')).status).toBe(401);
    expect((await api('customer').get('/api/admin/features')).status).toBe(403);
    expect((await api('vendor_technova').put(`/api/admin/features/${ROOT_FEATURE}`, body())).status).toBe(403);
    const adminView = await api('admin').get('/api/admin/features');
    expect(adminView.status).toBe(200);
    expect(adminView.body.canManage).toBe(false);
    expect((await api('admin').put(`/api/admin/features/${ROOT_FEATURE}`, body())).status).toBe(403);
    expect((await api('admin').post('/api/admin/features/emergency', { active: true, confirm: true, reason: 'Testing access' })).status).toBe(403);
    // Only a Super Admin chooses managers, and only Admin users qualify.
    expect((await api('admin').put('/api/admin/features/managers', { userIds: ['u_admin'] })).status).toBe(403);
    expect((await api('superadmin').put('/api/admin/features/managers', { userIds: ['u_customer'] })).status).toBe(400);
    expect((await api('superadmin').put('/api/admin/features/managers', { userIds: ['u_admin'] })).status).toBe(200);
    expect((await api('admin').get('/api/admin/features')).body.canManage).toBe(true);
    expect((await api('admin').put(`/api/admin/features/${ROOT_FEATURE}`, body())).status).toBe(200);
    expect((await store.list<AuditLog>('auditLogs')).some((l) => l.action === 'feature.managers_update')).toBe(true);
  });

  it('validates input and refuses unknown or protected keys', async () => {
    expect((await enable('construction.nope')).status).toBe(404);
    expect((await enable(EMERGENCY_FEATURE)).status).toBe(400);
    expect((await enable(ROOT_FEATURE, { visibility: 'SELECTED_ROLES', roles: [] })).status).toBe(422);
    expect((await enable(ROOT_FEATURE, { roles: ['WIZARD'] })).status).toBe(422);
    expect((await enable(ROOT_FEATURE, { activateAt: 'soon' })).status).toBe(422);
    const t = Date.now();
    expect((await enable(ROOT_FEATURE, { activateAt: new Date(t + 7200_000).toISOString(), deactivateAt: new Date(t + 3600_000).toISOString() })).status).toBe(422);
    expect((await enable(ROOT_FEATURE, { config: { 'bad key': 1 } })).status).toBe(422);
    expect((await enable(ROOT_FEATURE, { config: { minimumBudget: 50000, showMap: true } })).status).toBe(200);
  });
});

describe('switching features on and off', () => {
  it('stores settings in the database, exposes them to visitors, and audits every change', async () => {
    let pub = await request(app).get('/api/features');
    expect(pub.body.features[ROOT_FEATURE]).toMatchObject({ available: false, nav: false, reason: 'DISABLED' });
    const res = await enable(ROOT_FEATURE);
    expect(res.status).toBe(200);
    expect((await store.get<FeatureFlag>('featureFlags', ROOT_FEATURE))!.enabled).toBe(true);
    pub = await request(app).get('/api/features');
    expect(pub.body.features[ROOT_FEATURE]).toMatchObject({ available: true, nav: true });
    const log = (await store.list<AuditLog>('auditLogs')).find((l) => l.action === 'feature.enable' && l.entityId === ROOT_FEATURE)!;
    expect(log.actorId).toBe('u_superadmin');
    expect(log.details).toMatchObject({ before: { enabled: false }, after: { enabled: true } });
    expect((await api('admin').get(`/api/admin/features/history?key=${ROOT_FEATURE}`)).body).toHaveLength(1);
  });

  it('tells the admin when a feature will wait for a dependency instead of switching the dependency on', async () => {
    await enable(ROOT_FEATURE);
    const res = await enable('construction.vendorBidding');
    expect(res.status).toBe(200);
    expect(res.body.preview.waitingFor.map((w: { key: string }) => w.key)).toEqual(['construction.requirementPosting', 'construction.anonymousBidding']);
    expect((await store.get<FeatureFlag>('featureFlags', 'construction.requirementPosting'))).toBeNull();
  });

  it('warns about dependents and needs a confirmation and reason for critical switch-offs, without silently disabling anything', async () => {
    for (const k of [ROOT_FEATURE, 'construction.requirementPosting', 'construction.anonymousBidding', 'construction.vendorBidding', 'construction.bidRevisions']) expect((await enable(k)).status).toBe(200);
    const off = body({ enabled: false });
    const pv = await api('admin').post('/api/admin/features/construction.anonymousBidding/preview', off);
    expect(pv.body).toMatchObject({ turningOff: true, critical: true, needsConfirmation: true, needsReason: true });
    expect(pv.body.dependentsAffected.map((d: { key: string }) => d.key)).toEqual(expect.arrayContaining(['construction.vendorBidding', 'construction.bidRevisions']));
    const noConfirm = await api('superadmin').put('/api/admin/features/construction.anonymousBidding', off);
    expect(noConfirm.status).toBe(409);
    expect(noConfirm.body.details.preview.dependentsAffected.length).toBeGreaterThanOrEqual(2);
    expect((await api('superadmin').put('/api/admin/features/construction.anonymousBidding', { ...off, confirm: true })).status).toBe(422);
    const done = await api('superadmin').put('/api/admin/features/construction.anonymousBidding', { ...off, confirm: true, reason: 'Privacy review in progress' });
    expect(done.status).toBe(200);
    // Dependents keep their own switch; they are inactive only because of the dependency.
    expect((await store.get<FeatureFlag>('featureFlags', 'construction.vendorBidding'))!.enabled).toBe(true);
    const admin = (await api('admin').get('/api/admin/features')).body.features.find((f: { key: string }) => f.key === 'construction.vendorBidding');
    expect(admin.status).toMatchObject({ active: false, block: 'DEPENDENCY', blockedBy: 'construction.anonymousBidding' });
    const log = (await store.list<AuditLog>('auditLogs')).find((l) => l.action === 'feature.disable')!;
    expect(log.details).toMatchObject({ reason: 'Privacy review in progress' });
  });

  it('counts live records before switching off and keeps every record', async () => {
    await enable(ROOT_FEATURE);
    await enable('construction.projects');
    await store.set('constructionProjects', { id: 'cp_1', reference: 'CPR-2026-00001', engagementId: 'e1', requirementId: 'r1', customerUserId: 'u_customer', vendorId: 'v_technova', title: 'House', contractValue: 1_000_000, stage: 'FOUNDATION', status: 'ACTIVE', startedAt: nowIso(), createdAt: nowIso(), updatedAt: nowIso() });
    const off = body({ enabled: false });
    const res = await api('superadmin').put('/api/admin/features/construction.projects', off);
    expect(res.status).toBe(409);
    expect(res.body.details.preview.impact).toEqual([{ label: 'Active construction projects', count: 1 }]);
    expect((await api('superadmin').put('/api/admin/features/construction.projects', { ...off, confirm: true })).status).toBe(200);
    expect(await store.get('constructionProjects', 'cp_1')).toBeTruthy();
  });

  it('respects activation dates on the server clock', async () => {
    await enable(ROOT_FEATURE, { activateAt: new Date(Date.now() + 2 * 3600_000).toISOString() });
    expect((await request(app).get('/api/features')).body.features[ROOT_FEATURE].reason).toBe('SCHEDULED');
    clock.advance(3 * 3600_000);
    expect((await request(app).get('/api/features')).body.features[ROOT_FEATURE].available).toBe(true);
  });
});

describe('switching everything at once', () => {
  const all = (who: string, b: object) => api(who).post('/api/admin/features/all', b);
  const features = async () => (await api('superadmin').get('/api/admin/features')).body.features as { key: string; flag: FeatureFlag; status: { active: boolean } }[];
  const OFF = { enabled: false, confirm: true, reason: 'Closing for maintenance' };

  it('switches all on and off, keeps each feature\'s own settings, and writes one audit entry each time', async () => {
    expect((await enable(ROOT_FEATURE, { visibility: 'SIGNED_IN', config: { limit: 3 } })).status).toBe(200);
    const up = await all('superadmin', { enabled: true });
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    expect(up.body.active).toBe(up.body.total);
    expect((await all('superadmin', OFF)).body.active).toBe(0);
    const now = await features();
    expect(now.every((f) => !f.flag.enabled && !f.status.active)).toBe(true);
    expect(now.find((f) => f.key === ROOT_FEATURE)!.flag).toMatchObject({ visibility: 'SIGNED_IN', config: { limit: 3 } });
    expect((await all('superadmin', OFF)).body.changed).toBe(0);
    const logs = (await store.list<AuditLog>('auditLogs')).filter((l) => l.entityId === 'all');
    expect(logs.map((l) => l.action).sort()).toEqual(['feature.disable_all', 'feature.enable_all']);
  });

  it('needs a manager, a confirmation and a reason, and respects the emergency stop', async () => {
    expect((await all('admin', { enabled: true })).status).toBe(403);
    expect((await all('customer', { enabled: true })).status).toBe(403);
    expect((await all('superadmin', { enabled: false })).status).toBe(422);
    expect((await all('superadmin', { enabled: false, confirm: true, reason: 'x' })).status).toBe(422);
    expect((await api('superadmin').post('/api/admin/features/emergency', { active: true, confirm: true, reason: 'Something is wrong' })).status).toBe(200);
    expect((await all('superadmin', { enabled: true })).status).toBe(409);
  });
});

describe('emergency stop', () => {
  it('needs a confirmation and reason, switches off every construction feature, and leaves the shop working', async () => {
    await enable(ROOT_FEATURE);
    await enable('construction.materials');
    expect((await api('superadmin').post('/api/admin/features/emergency', { active: true })).status).toBe(422);
    expect((await api('superadmin').post('/api/admin/features/emergency', { active: true, confirm: true, reason: 'Security incident' })).status).toBe(200);
    expect((await api('superadmin').post('/api/admin/features/emergency', { active: true, confirm: true, reason: 'Again please' })).status).toBe(409);
    const pub = (await request(app).get('/api/features')).body;
    expect(pub.emergency).toBe(true);
    expect(pub.features[ROOT_FEATURE].reason).toBe('EMERGENCY');
    expect(pub.features['construction.materials'].reason).toBe('EMERGENCY');
    // Ordinary shop and procurement are untouched.
    expect((await request(app).get('/api/products')).status).toBe(200);
    expect((await api('customer').get('/api/cart')).status).toBe(200);
    // Stored switches are kept, so resuming restores the previous state.
    expect((await store.get<FeatureFlag>('featureFlags', 'construction.materials'))!.enabled).toBe(true);
    expect((await api('superadmin').post('/api/admin/features/emergency', { active: false })).status).toBe(200);
    expect((await request(app).get('/api/features')).body.features['construction.materials'].available).toBe(true);
    const actions = (await store.list<AuditLog>('auditLogs')).map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining(['feature.emergency_stop', 'feature.emergency_resume']));
  });
});

describe('requireFeature route guard', () => {
  // A small app with guarded routes, the way every construction endpoint will use the guard.
  const guarded = express();
  guarded.use(express.json());
  guarded.use(authenticate);
  guarded.post('/write', requireFeature('construction.materials'), ah(async (_req, res) => res.json({ ok: true })));
  guarded.get('/history', requireFeature('construction.materials', 'read'), ah(async (_req, res) => res.json({ ok: true })));
  guarded.use(errorHandler);
  const tok = async (key: string) => (await request(app).post('/api/auth/login').send({ email: `${key}@byapari.test`, password: (await import('../src/seed/seed')).DEMO_PASSWORD })).body.token as string;

  it('blocks writes on the server while a feature is off, lets admins read history, and enforces visibility and roles', async () => {
    const customer = await tok('customer');
    const admin = await tok('admin');
    const off = await request(guarded).post('/write').set('Authorization', `Bearer ${customer}`);
    expect(off.status).toBe(409);
    expect(off.body).toMatchObject({ error: 'This feature is currently switched off.', details: { code: 'FEATURE_UNAVAILABLE', reason: 'DISABLED' } });
    expect((await request(guarded).post('/write').set('Authorization', `Bearer ${admin}`)).status).toBe(409);
    expect((await request(guarded).get('/history').set('Authorization', `Bearer ${admin}`)).status).toBe(200);
    expect((await request(guarded).get('/history').set('Authorization', `Bearer ${customer}`)).status).toBe(409);

    await enable(ROOT_FEATURE);
    await enable('construction.materials', { visibility: 'SIGNED_IN' });
    expect((await request(guarded).post('/write')).status).toBe(401);
    expect((await request(guarded).post('/write').set('Authorization', `Bearer ${customer}`)).status).toBe(200);

    await enable('construction.materials', { visibility: 'SELECTED_ROLES', roles: ['MATERIAL_SUPPLIER'] });
    const denied = await request(guarded).post('/write').set('Authorization', `Bearer ${customer}`);
    expect(denied.status).toBe(403);
    expect(denied.body.details.reason).toBe('NOT_ALLOWED');
  });
});

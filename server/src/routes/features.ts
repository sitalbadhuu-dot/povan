// Marketplace Feature Management: the public feature state (for navigation) and the admin control
// centre. Every change is checked on the server, warns about dependent features and live records,
// needs a confirmation and reason for critical switch-offs, and is written to the audit log.
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { requireAuth, requirePerm } from '../auth/auth';
import { ah, badRequest, conflict, forbidden, HttpError, notFound, now, nowIso, parse } from '../lib/core';
import { audit } from '../lib/services';
import { canManageFeatures, FEATURE_MANAGERS_DOC, featureManagerIds, impactOf, loadFlags, publicFeatureState } from '../lib/features';
import {
  EMERGENCY_FEATURE, FEATURES, computeStatuses, defaultFlag, dependentsOf, emergencySchema, featureDef, featureSwitchAllSchema, featureUpdateSchema,
  flagOf, isFeatureKey, newlyBlocked, requirementsOf, type FeatureFlag, type FeatureUpdate, type FlagMap,
} from '../../../shared/features';
import type { AuditLog, User } from '../../../shared/types';

const r = Router();

/** What the current visitor may see. Used by the web app for navigation only. */
r.get('/features', ah(async (req, res) => res.json(await publicFeatureState(req.user))));

const adminOnly = requirePerm('user:manage');

async function requireManager(user: User | undefined) {
  if (!(await canManageFeatures(user))) throw forbidden('Only a Super Admin, or an admin a Super Admin has made a feature manager, can change feature settings.');
}

r.get('/admin/features', adminOnly, ah(async (req, res) => {
  const flags = await loadFlags();
  const statuses = computeStatuses(flags, now());
  res.json({
    canManage: await canManageFeatures(req.user),
    emergency: { active: statuses[EMERGENCY_FEATURE].active, flag: flagOf(flags, EMERGENCY_FEATURE) },
    features: FEATURES.filter((f) => f.key !== EMERGENCY_FEATURE).map((f) => ({
      ...f,
      requires: requirementsOf(f.key),
      dependents: dependentsOf(f.key),
      flag: flagOf(flags, f.key),
      stored: Boolean(flags[f.key]),
      status: statuses[f.key],
    })),
  });
}));

// ── Feature managers (Super Admin only) ─────────────────

r.get('/admin/features/managers', requireAuth, ah(async (req, res) => {
  if (!req.user!.roles.includes('SUPER_ADMIN')) throw forbidden();
  const ids = await featureManagerIds();
  const admins = (await db().list<User>('users')).filter((u) => u.roles.includes('ADMIN') && !u.roles.includes('SUPER_ADMIN'));
  res.json({ managerIds: ids, admins: admins.map((u) => ({ id: u.id, name: u.name, email: u.email })) });
}));

r.put('/admin/features/managers', requireAuth, ah(async (req, res) => {
  if (!req.user!.roles.includes('SUPER_ADMIN')) throw forbidden('Only a Super Admin can choose feature managers.');
  const { userIds } = parse(z.object({ userIds: z.array(z.string().max(60)).max(50) }), req.body);
  const unique = [...new Set(userIds)];
  for (const id of unique) {
    const u = await db().get<User>('users', id);
    if (!u || !u.roles.includes('ADMIN')) throw badRequest('Feature managers must be existing Admin users.');
  }
  const before = await featureManagerIds();
  await db().set('featureManagers', { id: FEATURE_MANAGERS_DOC, userIds: unique, updatedAt: nowIso(), updatedBy: req.user!.id });
  await audit(req, 'feature.managers_update', 'feature', FEATURE_MANAGERS_DOC, { before, after: unique });
  res.json({ managerIds: unique });
}));

interface Preview {
  key: string;
  critical: boolean;
  turningOff: boolean;
  /** Features that are active now and would stop working. */
  dependentsAffected: { key: string; label: string }[];
  /** Dependencies that are off, so the feature would stay inactive even when switched on. */
  waitingFor: { key: string; label: string }[];
  impact: { label: string; count: number }[];
  needsConfirmation: boolean;
  needsReason: boolean;
}

function applyUpdate(cur: FeatureFlag, input: FeatureUpdate, by: string): FeatureFlag {
  return {
    ...cur, enabled: input.enabled, visibility: input.visibility, roles: input.roles, activateAt: input.activateAt ?? null, deactivateAt: input.deactivateAt ?? null,
    config: input.config, updatedBy: by, updatedAt: nowIso(), createdAt: cur.createdAt ?? nowIso(), reason: input.reason || undefined,
  };
}

async function preview(flags: FlagMap, key: string, next: FeatureFlag): Promise<Preview> {
  const t = now();
  const before = computeStatuses(flags, t);
  const after = computeStatuses({ ...flags, [key]: next }, t);
  const turningOff = Boolean(before[key]?.active && !after[key]?.active);
  const affected = newlyBlocked(before, after, key);
  const waitingFor = next.enabled && !after[key].active && after[key].block === 'DEPENDENCY'
    ? requirementsOf(key).filter((d) => !after[d].active).map((d) => ({ key: d, label: featureDef(d)!.label }))
    : [];
  const impact = turningOff || affected.length ? await impactOf([key, ...affected]) : [];
  const critical = Boolean(featureDef(key)?.critical) || affected.some((k) => featureDef(k)?.critical);
  return {
    key, critical, turningOff,
    dependentsAffected: affected.map((k) => ({ key: k, label: featureDef(k)!.label })),
    waitingFor, impact,
    needsConfirmation: (turningOff || affected.length > 0) && (critical || affected.length > 0 || impact.length > 0),
    needsReason: (turningOff || affected.length > 0) && critical,
  };
}

function editableKey(key: string) {
  if (!isFeatureKey(key)) throw notFound('Unknown feature');
  if (key === EMERGENCY_FEATURE) throw badRequest('Use the emergency stop control for this switch.');
}

const SWITCHABLE = FEATURES.map((f) => f.key).filter((k) => k !== EMERGENCY_FEATURE);

/** Live records that switching everything off would touch, for the warning. */
r.get('/admin/features/all/impact', adminOnly, ah(async (_req, res) => res.json(await impactOf(SWITCHABLE))));

/** Switches every feature on or off together. Visibility, roles, dates and settings of each one stay as they are. */
r.post('/admin/features/all', adminOnly, ah(async (req, res) => {
  await requireManager(req.user);
  const input = parse(featureSwitchAllSchema, req.body);
  if (!input.enabled && (!input.confirm || (input.reason ?? '').length < 5)) throw new HttpError(422, 'Confirm switching everything off and give a reason (at least 5 characters).', { fieldErrors: { reason: ['Required'] } });
  const result = await db().transaction(async (tx) => {
    const flags: FlagMap = {};
    for (const f of await tx.list<FeatureFlag>('featureFlags')) flags[f.id] = f;
    if (input.enabled && flagOf(flags, EMERGENCY_FEATURE).enabled) throw conflict('The emergency stop is active. Resume first, then switch the features on.');
    const changed = SWITCHABLE.filter((k) => flagOf(flags, k).enabled !== input.enabled);
    const t = nowIso();
    for (const k of changed) {
      const cur = flagOf(flags, k);
      flags[k] = { ...cur, enabled: input.enabled, updatedBy: req.user!.id, updatedAt: t, createdAt: cur.createdAt ?? t, reason: input.reason || undefined };
      tx.set('featureFlags', flags[k]);
    }
    const statuses = computeStatuses(flags, now());
    return { changed, active: SWITCHABLE.filter((k) => statuses[k].active).length };
  });
  if (result.changed.length) await audit(req, input.enabled ? 'feature.enable_all' : 'feature.disable_all', 'feature', 'all', { changed: result.changed, reason: input.reason });
  res.json({ changed: result.changed.length, active: result.active, total: SWITCHABLE.length });
}));

/** Shows what a change would do, without saving it. */
r.post('/admin/features/:key/preview', adminOnly, ah(async (req, res) => {
  editableKey(req.params.key);
  const input = parse(featureUpdateSchema, req.body);
  const flags = await loadFlags();
  res.json(await preview(flags, req.params.key, applyUpdate(flagOf(flags, req.params.key), input, req.user!.id)));
}));

r.put('/admin/features/:key', adminOnly, ah(async (req, res) => {
  const key = req.params.key;
  editableKey(key);
  await requireManager(req.user);
  const input = parse(featureUpdateSchema, req.body);
  const result = await db().transaction(async (tx) => {
    const flags: FlagMap = {};
    for (const f of await tx.list<FeatureFlag>('featureFlags')) flags[f.id] = f;
    const cur = flagOf(flags, key);
    const next = applyUpdate(cur, input, req.user!.id);
    const p = await preview(flags, key, next);
    if (p.needsConfirmation && !input.confirm) throw new HttpError(409, 'This change affects other features or live records. Review the warning and confirm.', { code: 'CONFIRMATION_REQUIRED', preview: p });
    if (p.needsReason && (input.reason ?? '').length < 5) throw new HttpError(422, 'Give a reason (at least 5 characters) for switching off a financial or contractual feature.', { fieldErrors: { reason: ['Required for this change'] } });
    tx.set('featureFlags', next);
    return { before: cur, after: next, preview: p };
  });
  await audit(req, result.after.enabled === result.before.enabled ? 'feature.update' : result.after.enabled ? 'feature.enable' : 'feature.disable', 'feature', key, {
    before: { enabled: result.before.enabled, visibility: result.before.visibility, roles: result.before.roles, activateAt: result.before.activateAt, deactivateAt: result.before.deactivateAt, config: result.before.config },
    after: { enabled: result.after.enabled, visibility: result.after.visibility, roles: result.after.roles, activateAt: result.after.activateAt, deactivateAt: result.after.deactivateAt, config: result.after.config },
    dependentsAffected: result.preview.dependentsAffected.map((d) => d.key), impact: result.preview.impact, reason: input.reason,
  });
  res.json({ flag: result.after, preview: result.preview });
}));

/** Global emergency stop: switches off every construction feature at once, deletes nothing, leaves the shop alone. */
r.post('/admin/features/emergency', adminOnly, ah(async (req, res) => {
  await requireManager(req.user);
  const input = parse(emergencySchema, req.body);
  if (input.active && (!input.confirm || (input.reason ?? '').length < 5)) throw new HttpError(422, 'Confirm the emergency stop and give a reason (at least 5 characters).', { fieldErrors: { reason: ['Required'] } });
  const flag = await db().transaction(async (tx) => {
    const cur = (await tx.get<FeatureFlag>('featureFlags', EMERGENCY_FEATURE)) ?? defaultFlag(EMERGENCY_FEATURE);
    if (cur.enabled === input.active) throw conflict(input.active ? 'The emergency stop is already active.' : 'The emergency stop is not active.');
    const next: FeatureFlag = { ...cur, enabled: input.active, updatedBy: req.user!.id, updatedAt: nowIso(), createdAt: cur.createdAt ?? nowIso(), reason: input.reason || undefined };
    tx.set('featureFlags', next);
    return next;
  });
  await audit(req, input.active ? 'feature.emergency_stop' : 'feature.emergency_resume', 'feature', EMERGENCY_FEATURE, { reason: input.reason });
  res.json({ active: flag.enabled, flag });
}));

/** Change history of feature settings (from the audit log). */
r.get('/admin/features/history', adminOnly, ah(async (req, res) => {
  const key = typeof req.query.key === 'string' ? req.query.key : undefined;
  const logs = (await db().list<AuditLog>('auditLogs', { where: [['entity', '==', 'feature']] }))
    .filter((l) => !key || l.entityId === key)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 200);
  res.json(logs);
}));

export default r;

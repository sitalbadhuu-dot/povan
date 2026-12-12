// Coupon management (permission catalog:manage: Admin and Super Admin).
// A coupon that was never used can be deleted. A used one can only be disabled or archived, so order history stays explainable.
import { Router } from 'express';
import { z } from 'zod';
import { db, type Tx } from '../db';
import { requirePerm } from '../auth/auth';
import { ah, conflict, HttpError, newId, notFound, now, nowIso, parse, stamp } from '../lib/core';
import { audit } from '../lib/services';
import { couponOrders, usageOf } from '../lib/coupons';
import { round2 } from '../../../shared/calc';
import { couponSchema, couponStatus, type CouponInput, type CouponUsage, type CouponView } from '../../../shared/coupons';
import type { Coupon } from '../../../shared/types';

const r = Router();
const manage = requirePerm('catalog:manage');

const view = (c: Coupon, usage: CouponUsage): CouponView => ({ ...c, usage, status: couponStatus(c, now().getTime(), usage.uses) });
const viewOf = async (c: Coupon) => view(c, usageOf(await couponOrders(c)));

const fields = (i: CouponInput) => ({
  ...i, value: round2(i.value), minSubtotal: round2(i.minSubtotal),
  maxDiscount: i.type === 'PERCENT' && i.maxDiscount ? round2(i.maxDiscount) : null,
});

async function load(tx: Tx, id: string) {
  const c = await tx.get<Coupon>('coupons', id);
  if (!c) throw notFound('This coupon no longer exists. It may already have been deleted.');
  return c;
}

async function assertCodeFree(tx: Tx, code: string, exceptId?: string) {
  const clash = (await tx.list<Coupon>('coupons', { where: [['code', '==', code]] })).find((c) => c.id !== exceptId);
  if (!clash) return;
  const message = clash.archivedAt ? `An archived coupon already uses the code ${code}. Restore it or choose another code.` : `A coupon with the code ${code} already exists.`;
  throw new HttpError(409, message, { fieldErrors: { code: [message] } });
}

r.get('/coupons', manage, ah(async (_req, res) => {
  const list = await db().list<Coupon>('coupons', { orderBy: ['createdAt', 'desc'] });
  res.json(await Promise.all(list.map(viewOf)));
}));

r.post('/coupons', manage, ah(async (req, res) => {
  const input = fields(parse(couponSchema, req.body));
  const doc = await db().transaction(async (tx) => {
    await assertCodeFree(tx, input.code);
    const c: Coupon = stamp({ id: newId('cp_'), ...input }, req.user!.id);
    tx.set('coupons', c);
    return c;
  });
  await audit(req, 'coupon.create', 'coupons', doc.id, { code: doc.code });
  res.status(201).json(await viewOf(doc));
}));

r.put('/coupons/:id', manage, ah(async (req, res) => {
  const { before, after, input } = await db().transaction(async (tx) => {
    const cur = await load(tx, req.params.id);
    if (cur.archivedAt) throw conflict('This coupon is archived. Restore it before editing.');
    // Anything the request leaves out keeps its saved value.
    const input = fields(parse(couponSchema, { ...cur, ...req.body }));
    const renamed = cur.code !== input.code;
    if (renamed) await assertCodeFree(tx, input.code, cur.id);
    const next: Coupon = { ...cur, ...input, ...(renamed ? { previousCodes: [...new Set([...(cur.previousCodes ?? []), cur.code])] } : {}), updatedAt: nowIso() };
    tx.set('coupons', next);
    return { before: cur, after: next, input };
  });
  const keys = Object.keys(input) as (keyof typeof input)[];
  const changes = Object.fromEntries(keys.filter((k) => (before[k] ?? null) !== (after[k] ?? null)).map((k) => [k, { from: before[k] ?? null, to: after[k] ?? null }]));
  await audit(req, 'coupon.update', 'coupons', after.id, { code: after.code, changes });
  res.json(await viewOf(after));
}));

r.patch('/coupons/:id/status', manage, ah(async (req, res) => {
  const { active } = parse(z.object({ active: z.boolean() }), req.body);
  const doc = await db().transaction(async (tx) => {
    const cur = await load(tx, req.params.id);
    if (cur.archivedAt) throw conflict('This coupon is archived. Restore it first.');
    tx.update('coupons', cur.id, { active, updatedAt: nowIso() });
    return { ...cur, active, updatedAt: nowIso() };
  });
  await audit(req, active ? 'coupon.enable' : 'coupon.disable', 'coupons', doc.id, { code: doc.code });
  res.json(await viewOf(doc));
}));

/** Archive: never usable again unless restored. Restoring leaves the coupon disabled so nothing goes live by accident. */
for (const action of ['archive', 'restore'] as const) {
  r.post(`/coupons/:id/${action}`, manage, ah(async (req, res) => {
    const doc = await db().transaction(async (tx) => {
      const cur = await load(tx, req.params.id);
      const patch = { active: false, archivedAt: action === 'archive' ? nowIso() : null, updatedAt: nowIso() };
      tx.update('coupons', cur.id, patch);
      return { ...cur, ...patch };
    });
    await audit(req, `coupon.${action}`, 'coupons', doc.id, { code: doc.code });
    res.json(await viewOf(doc));
  }));
}

r.delete('/coupons/:id', manage, ah(async (req, res) => {
  const doc = await db().transaction(async (tx) => {
    const cur = await load(tx, req.params.id);
    const { orders } = usageOf(await couponOrders(cur, tx));
    if (orders) throw conflict(`${cur.code} was used in ${orders} order${orders === 1 ? '' : 's'}, so it cannot be deleted. Archive or disable it instead; the order history is kept.`);
    tx.delete('coupons', cur.id);
    return cur;
  });
  await audit(req, 'coupon.delete', 'coupons', doc.id, { code: doc.code, type: doc.type, value: doc.value });
  res.json({ ok: true, id: doc.id });
}));

export default r;

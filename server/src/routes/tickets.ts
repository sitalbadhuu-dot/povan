// Support tickets, complaints and disputes. Parties to the subject (buyer and vendor) can read and reply;
// support staff and admins handle them. Support cannot change orders, bids or awards from here.
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { can, requireAuth, requirePerm } from '../auth/auth';
import { ah, badRequest, conflict, forbidden, newId, nextRef, notFound, nowIso, parse, stamp } from '../lib/core';
import { audit, notify, usersWithRole } from '../lib/services';
import { ticketSchema } from '../../../shared/schemas';
import type { Order, Product, PurchaseOrder, Requirement, Ticket, User, Vendor } from '../../../shared/types';

const r = Router();

async function vendorOwner(vendorId: string) {
  return (await db().get<Vendor>('vendors', vendorId))?.ownerUserId;
}

/** Resolves the subject, checks the requester may raise a ticket on it, and returns the other parties. */
async function resolveSubject(u: User, ref: NonNullable<z.infer<typeof ticketSchema>['ref']>) {
  const parties = new Set<string>();
  let label = ref.id;
  switch (ref.kind) {
    case 'ORDER': {
      const o = await db().get<Order>('orders', ref.id);
      const owners = o ? await Promise.all(o.vendorIds.map(vendorOwner)) : [];
      if (!o || (o.userId !== u.id && !(u.vendorId && o.vendorIds.includes(u.vendorId)))) throw notFound('Order not found');
      parties.add(o.userId); owners.forEach((x) => x && parties.add(x)); label = o.orderNumber;
      break;
    }
    case 'PURCHASE_ORDER': {
      const po = await db().get<PurchaseOrder>('purchaseOrders', ref.id);
      if (!po || (po.ownerUserId !== u.id && po.vendorId !== u.vendorId && !(po.organizationId && po.organizationId === u.organizationId))) throw notFound('Purchase order not found');
      parties.add(po.ownerUserId); const vo = await vendorOwner(po.vendorId); if (vo) parties.add(vo); label = po.poNumber;
      break;
    }
    case 'PRODUCT': {
      const p = await db().get<Product>('products', ref.id);
      if (!p) throw notFound('Product not found');
      label = p.name;
      break;
    }
    case 'VENDOR': {
      const v = await db().get<Vendor>('vendors', ref.id);
      if (!v) throw notFound('Vendor not found');
      label = v.businessName;
      break;
    }
    case 'REQUIREMENT': {
      const q = await db().get<Requirement>('requirements', ref.id);
      if (!q) throw notFound('Requirement not found');
      label = q.reference;
      if (q.ownerUserId === u.id) parties.add(q.ownerUserId);
      break;
    }
  }
  parties.add(u.id);
  return { parties: [...parties], label };
}

const isSupport = (u?: User) => can(u, 'ticket:handle');

async function loadTicket(req: Request) {
  const t = await db().get<Ticket>('tickets', req.params.id);
  if (!t || (!isSupport(req.user) && !t.partyUserIds.includes(req.user!.id))) throw notFound('Ticket not found');
  return t;
}

async function supportUsers() {
  const lists = await Promise.all((['SUPPORT_STAFF', 'ADMIN', 'SUPER_ADMIN'] as const).map((role) => usersWithRole(role)));
  return [...new Set(lists.flat().map((x) => x.id))];
}

r.post('/tickets', requireAuth, ah(async (req, res) => {
  const input = parse(ticketSchema, req.body);
  if (input.type === 'DISPUTE' && !input.ref) throw badRequest('A dispute must name the order or purchase order it is about.');
  if (input.type === 'DISPUTE' && !['ORDER', 'PURCHASE_ORDER'].includes(input.ref!.kind)) throw badRequest('Disputes can only be raised on an order or a purchase order.');
  const { parties, label } = input.ref ? await resolveSubject(req.user!, input.ref) : { parties: [req.user!.id], label: undefined };
  const t = await db().transaction(async (tx) => {
    const ref = await nextRef(tx, 'ticket', 'TKT');
    const doc: Ticket = stamp({
      id: newId('tk_'), ref, type: input.type, status: 'OPEN' as const, subject: input.subject, raisedBy: req.user!.id, raisedByName: req.user!.name,
      subject_ref: input.ref ? { ...input.ref, label } : undefined, partyUserIds: parties, priority: input.type === 'DISPUTE' && input.priority === 'NORMAL' ? 'HIGH' as const : input.priority,
      messages: [{ id: newId('tm_'), by: req.user!.id, byName: req.user!.name, role: 'REQUESTER' as const, body: input.body, at: nowIso() }],
    }, req.user!.id);
    tx.set('tickets', doc);
    return doc;
  });
  await notify(await supportUsers(), { event: 'ticket.created', title: `${t.ref}: ${t.subject}`, body: `${t.type.toLowerCase()} raised by ${t.raisedByName}`, link: `/support/${t.id}` });
  const others = parties.filter((p) => p !== req.user!.id);
  if (others.length) await notify(others, { event: 'ticket.party', title: `A ${t.type.toLowerCase()} was raised about ${label}`, body: t.subject, link: `/support/${t.id}`, email: true });
  await audit(req, 'ticket.create', 'tickets', t.id, { type: t.type, ref: t.subject_ref });
  res.status(201).json(t);
}));

r.get('/tickets', requireAuth, ah(async (req, res) => {
  const all = req.query.scope === 'all' && isSupport(req.user);
  let items = all ? await db().list<Ticket>('tickets') : await db().list<Ticket>('tickets', { where: [['partyUserIds', 'array-contains', req.user!.id]] });
  if (req.query.status) items = items.filter((t) => t.status === req.query.status);
  if (req.query.type) items = items.filter((t) => t.type === req.query.type);
  if (req.query.assigned === 'me') items = items.filter((t) => t.assignedTo === req.user!.id);
  items.sort((a, b) => (a.status === 'CLOSED' ? 1 : 0) - (b.status === 'CLOSED' ? 1 : 0) || b.updatedAt.localeCompare(a.updatedAt));
  res.json(items.map(({ messages, ...t }) => ({ ...t, messageCount: messages.length, lastMessageAt: messages[messages.length - 1]?.at })));
}));

r.get('/tickets/:id', requireAuth, ah(async (req, res) => res.json(await loadTicket(req))));

r.post('/tickets/:id/messages', requireAuth, ah(async (req, res) => {
  const t = await loadTicket(req);
  if (t.status === 'CLOSED') throw conflict('This ticket is closed. Open a new one if you still need help.');
  const { body } = parse(z.object({ body: z.string().trim().min(2).max(5000) }), req.body);
  const support = isSupport(req.user) && !t.partyUserIds.includes(req.user!.id);
  const msg = { id: newId('tm_'), by: req.user!.id, byName: req.user!.name, role: support ? 'SUPPORT' as const : t.raisedBy === req.user!.id ? 'REQUESTER' as const : 'PARTY' as const, body, at: nowIso() };
  const status = support && t.status === 'OPEN' ? 'IN_PROGRESS' : !support && t.status === 'RESOLVED' ? 'OPEN' : t.status;
  const doc = await db().update<Ticket>('tickets', t.id, { messages: [...t.messages, msg], status, updatedAt: nowIso() });
  const recipients = support ? t.partyUserIds : [...t.partyUserIds.filter((p) => p !== req.user!.id), ...(t.assignedTo ? [t.assignedTo] : await supportUsers())];
  await notify([...new Set(recipients)], { event: 'ticket.reply', title: `New reply on ${t.ref}`, body: body.slice(0, 160), link: `/support/${t.id}`, email: support });
  res.json(doc);
}));

r.patch('/tickets/:id', requirePerm('ticket:handle'), ah(async (req, res) => {
  const t = await loadTicket(req);
  const input = parse(z.object({
    status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']).optional(), priority: z.enum(['LOW', 'NORMAL', 'HIGH']).optional(),
    assignTo: z.string().max(60).nullable().optional(), resolution: z.string().trim().max(2000).optional(),
  }), req.body);
  if (input.status === 'RESOLVED' && !(input.resolution ?? t.resolution)) throw badRequest('Add a resolution note before resolving.');
  if (input.assignTo) {
    const a = await db().get<User>('users', input.assignTo);
    if (!a || !can(a, 'ticket:handle')) throw badRequest('Tickets can only be assigned to support staff or admins.');
  }
  if (t.raisedBy === req.user!.id || (t.partyUserIds.includes(req.user!.id) && t.type === 'DISPUTE')) throw forbidden('You cannot handle a ticket you are a party to.');
  const patch: Partial<Ticket> = { updatedAt: nowIso() };
  if (input.status) patch.status = input.status;
  if (input.priority) patch.priority = input.priority;
  if (input.assignTo !== undefined) patch.assignedTo = input.assignTo ?? undefined;
  if (input.resolution !== undefined) patch.resolution = input.resolution;
  const doc = await db().update<Ticket>('tickets', t.id, patch);
  if (input.status && input.status !== t.status) await notify(t.partyUserIds, { event: 'ticket.status', title: `${t.ref} is now ${input.status.replace('_', ' ').toLowerCase()}`, body: input.resolution ?? t.subject, link: `/support/${t.id}`, email: input.status === 'RESOLVED' });
  await audit(req, 'ticket.update', 'tickets', t.id, input);
  res.json(doc);
}));

r.get('/support/staff', requirePerm('ticket:handle'), ah(async (_req, res) => {
  const ids = await supportUsers();
  const users = await Promise.all(ids.map((id) => db().get<User>('users', id)));
  res.json(users.filter(Boolean).map((u) => ({ id: u!.id, name: u!.name })));
}));

export default r;

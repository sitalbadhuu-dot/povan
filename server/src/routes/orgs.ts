import { Router, type Request } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { isAdmin, requireAuth, requirePerm } from '../auth/auth';
import { ah, badRequest, conflict, forbidden, newId, notFound, nowIso, parse, stamp } from '../lib/core';
import { audit, notify, usersWithRole } from '../lib/services';
import { organizationSchema } from '../../../shared/schemas';
import { ORG_ASSIGNABLE_ROLES, type Role } from '../../../shared/roles';
import type { Organization, OrganizationMember, StoredFile, User } from '../../../shared/types';

const r = Router();

async function myOrg(req: Request, manage = false) {
  const orgId = req.user!.organizationId;
  if (!orgId) throw notFound('You are not a member of an organization.');
  const org = await db().get<Organization>('organizations', orgId);
  if (!org) throw notFound('Organization not found');
  if (manage && !req.user!.roles.includes('ORGANIZATION_ADMIN') && !isAdmin(req.user)) throw forbidden('Only organization admins can do this.');
  return org;
}

r.post('/orgs', requirePerm('org:create'), ah(async (req, res) => {
  if (req.user!.organizationId) throw conflict('You already belong to an organization.');
  const input = parse(organizationSchema, req.body);
  const org: Organization = stamp({ id: newId('org_'), ...input, verificationStatus: 'UNVERIFIED' as const, departments: [] }, req.user!.id);
  const member: OrganizationMember = stamp({ id: newId('om_'), organizationId: org.id, userId: req.user!.id, roles: ['ORGANIZATION_ADMIN'] as Role[] }, req.user!.id);
  await db().transaction(async (tx) => {
    tx.set('organizations', org);
    tx.set('organizationMembers', member);
    tx.update('users', req.user!.id, { organizationId: org.id, roles: [...new Set([...req.user!.roles, 'ORGANIZATION_ADMIN' as Role])] });
  });
  await audit(req, 'org.create', 'organizations', org.id);
  res.status(201).json(org);
}));

r.get('/orgs/me', requireAuth, ah(async (req, res) => {
  if (!req.user!.organizationId) return res.json({ organization: null, members: [] });
  const org = await myOrg(req);
  const members = await db().list<OrganizationMember>('organizationMembers', { where: [['organizationId', '==', org.id]] });
  const users = await Promise.all(members.map((m) => db().get<User>('users', m.userId)));
  res.json({ organization: org, members: members.map((m, i) => ({ ...m, name: users[i]?.name, email: users[i]?.email })) });
}));

r.put('/orgs/me', requireAuth, ah(async (req, res) => {
  const org = await myOrg(req, true);
  const input = parse(organizationSchema, req.body);
  const updated = await db().update<Organization>('organizations', org.id, { ...input, updatedAt: nowIso() });
  await audit(req, 'org.update', 'organizations', org.id);
  res.json(updated);
}));

r.post('/orgs/me/departments', requireAuth, ah(async (req, res) => {
  const org = await myOrg(req, true);
  const { name, budget } = parse(z.object({ name: z.string().trim().min(2).max(80), budget: z.coerce.number().min(0).max(1e12).default(0) }), req.body);
  if (org.departments.some((d) => d.name.toLowerCase() === name.toLowerCase())) throw conflict('A department with this name exists.');
  const departments = [...org.departments, { id: newId('d_'), name, budget, spent: 0 }];
  const updated = await db().update<Organization>('organizations', org.id, { departments, updatedAt: nowIso() });
  await audit(req, 'org.department_add', 'organizations', org.id, { name, budget });
  res.status(201).json(updated);
}));

r.patch('/orgs/me/departments/:id', requireAuth, ah(async (req, res) => {
  const org = await myOrg(req, true);
  const { budget } = parse(z.object({ budget: z.coerce.number().min(0).max(1e12) }), req.body);
  if (!org.departments.some((d) => d.id === req.params.id)) throw notFound('Department not found');
  const departments = org.departments.map((d) => (d.id === req.params.id ? { ...d, budget } : d));
  const updated = await db().update<Organization>('organizations', org.id, { departments, updatedAt: nowIso() });
  await audit(req, 'org.budget_update', 'organizations', org.id, { departmentId: req.params.id, budget });
  res.json(updated);
}));

const memberInput = z.object({ email: z.string().trim().toLowerCase().email(), roles: z.array(z.enum(ORG_ASSIGNABLE_ROLES as [Role, ...Role[]])).min(1), departmentId: z.string().max(60).optional() });

r.post('/orgs/me/members', requireAuth, ah(async (req, res) => {
  const org = await myOrg(req, true);
  const input = parse(memberInput, req.body);
  const [user] = await db().list<User>('users', { where: [['email', '==', input.email]], limit: 1 });
  if (!user) throw badRequest('No account uses this email. Ask them to register first, then add them.');
  if (user.organizationId && user.organizationId !== org.id) throw conflict('This user belongs to another organization.');
  if (user.vendorId) throw conflict('Vendor accounts cannot be organization staff (conflict of interest).');
  const existing = await db().list<OrganizationMember>('organizationMembers', { where: [['organizationId', '==', org.id], ['userId', '==', user.id]], limit: 1 });
  if (existing.length) throw conflict('Already a member. Edit their roles instead.');
  const member: OrganizationMember = stamp({ id: newId('om_'), organizationId: org.id, userId: user.id, roles: input.roles, departmentId: input.departmentId }, req.user!.id);
  await db().transaction(async (tx) => {
    tx.set('organizationMembers', member);
    tx.update('users', user.id, { organizationId: org.id, roles: [...new Set([...user.roles.filter((r) => !ORG_ASSIGNABLE_ROLES.includes(r)), ...input.roles])] });
  });
  await notify([user.id], { event: 'org.member_added', title: `You joined ${org.name}`, body: `Roles: ${input.roles.join(', ')}`, link: '/org' });
  await audit(req, 'org.member_add', 'organizations', org.id, { userId: user.id, roles: input.roles });
  res.status(201).json(member);
}));

r.patch('/orgs/me/members/:userId', requireAuth, ah(async (req, res) => {
  const org = await myOrg(req, true);
  const { roles, departmentId } = parse(memberInput.omit({ email: true }), req.body);
  const [m] = await db().list<OrganizationMember>('organizationMembers', { where: [['organizationId', '==', org.id], ['userId', '==', req.params.userId]], limit: 1 });
  if (!m) throw notFound('Member not found');
  if (m.userId === req.user!.id && !roles.includes('ORGANIZATION_ADMIN')) throw badRequest('You cannot remove your own admin role.');
  const user = (await db().get<User>('users', m.userId))!;
  await db().transaction(async (tx) => {
    tx.update('organizationMembers', m.id, { roles, departmentId, updatedAt: nowIso() });
    tx.update('users', user.id, { roles: [...new Set([...user.roles.filter((r) => !ORG_ASSIGNABLE_ROLES.includes(r)), ...roles])] });
  });
  await audit(req, 'org.member_roles', 'organizations', org.id, { userId: user.id, from: m.roles, to: roles });
  res.json({ ...m, roles, departmentId });
}));

r.delete('/orgs/me/members/:userId', requireAuth, ah(async (req, res) => {
  const org = await myOrg(req, true);
  if (req.params.userId === req.user!.id) throw badRequest('You cannot remove yourself.');
  const [m] = await db().list<OrganizationMember>('organizationMembers', { where: [['organizationId', '==', org.id], ['userId', '==', req.params.userId]], limit: 1 });
  if (!m) throw notFound('Member not found');
  const user = (await db().get<User>('users', m.userId))!;
  await db().transaction(async (tx) => {
    tx.delete('organizationMembers', m.id);
    tx.update('users', user.id, { organizationId: null, roles: user.roles.filter((r) => !ORG_ASSIGNABLE_ROLES.includes(r)).concat(user.roles.includes('CUSTOMER') ? [] : ['CUSTOMER']) });
  });
  await audit(req, 'org.member_remove', 'organizations', org.id, { userId: user.id });
  res.json({ ok: true });
}));

// ── Organization verification ────────────────────────────
// Organizations upload registration/PAN documents; an administrator reviews them. Nothing is auto-verified.
r.post('/orgs/me/verification', requireAuth, ah(async (req, res) => {
  const org = await myOrg(req, true);
  if (org.verificationStatus === 'VERIFIED') throw conflict('This organization is already verified.');
  if (org.verificationStatus === 'SUBMITTED') throw conflict('Verification is already under review.');
  const { documents } = parse(z.object({ documents: z.array(z.object({ fileId: z.string().min(1).max(80), type: z.enum(['REGISTRATION', 'PAN_VAT', 'AUTHORIZATION_LETTER', 'OTHER']) })).min(1).max(10) }), req.body);
  const docs: NonNullable<Organization['documents']> = [];
  for (const d of documents) {
    const file = await db().get<StoredFile>('files', d.fileId);
    if (!file || file.ownerUserId !== req.user!.id) throw badRequest('Upload each document yourself before submitting.');
    docs.push({ fileId: file.id, fileName: file.fileName, type: d.type });
  }
  if (!docs.some((d) => d.type === 'REGISTRATION')) throw badRequest('A registration certificate is required.');
  const updated = await db().update<Organization>('organizations', org.id, { documents: docs, verificationStatus: 'SUBMITTED', verificationNote: undefined, updatedAt: nowIso() });
  const admins = [...(await usersWithRole('ADMIN')), ...(await usersWithRole('SUPER_ADMIN'))];
  await notify(admins.map((a) => a.id), { event: 'org.verification_submitted', title: `Organization verification: ${org.name}`, body: `${docs.length} document(s) submitted for review.`, link: '/admin/organizations' });
  await audit(req, 'org.verification_submit', 'organizations', org.id, { documents: docs.length });
  res.json(updated);
}));

r.post('/orgs/:id/verification/decision', requirePerm('vendor:verify'), ah(async (req, res) => {
  const { decision, note } = parse(z.object({ decision: z.enum(['VERIFIED', 'REJECTED']), note: z.string().trim().max(1000).optional() }), req.body);
  const org = await db().get<Organization>('organizations', req.params.id);
  if (!org) throw notFound('Organization not found');
  if (org.verificationStatus !== 'SUBMITTED') throw conflict('There is no pending verification request.');
  if (decision === 'REJECTED' && (!note || note.length < 5)) throw badRequest('Explain why (min 5 characters) so the organization can fix it.');
  const updated = await db().update<Organization>('organizations', org.id, { verificationStatus: decision, verificationNote: note, updatedAt: nowIso() });
  const admins = await db().list<OrganizationMember>('organizationMembers', { where: [['organizationId', '==', org.id]] });
  await notify(admins.filter((m) => m.roles.includes('ORGANIZATION_ADMIN')).map((m) => m.userId), { event: `org.${decision.toLowerCase()}`, title: decision === 'VERIFIED' ? 'Your organization is verified' : 'Organization verification needs changes', body: note ?? 'Buyers and vendors now see a verified badge on your requirements.', link: '/org', email: true });
  await audit(req, `org.verification_${decision.toLowerCase()}`, 'organizations', org.id, { note });
  res.json(updated);
}));

r.get('/orgs', requirePerm('user:manage', 'vendor:verify'), ah(async (req, res) => {
  let items = await db().list<Organization>('organizations', { orderBy: ['createdAt', 'desc'] });
  if (req.query.verification) items = items.filter((o) => (o.verificationStatus ?? 'UNVERIFIED') === req.query.verification);
  res.json(items);
}));

export default r;

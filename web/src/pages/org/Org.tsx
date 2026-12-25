import { useState } from 'react';
import { Plus, Trash2, Upload } from 'lucide-react';
import { api, uploadFile } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { label, money } from '../../lib/format';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, KeyValue, Modal, Notice, PageHeader, Select, StatusBadge, useConfirm, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import { LocationFields, type LocationValue } from '../../components/nepal';
import { ORG_ASSIGNABLE_ROLES, ROLE_LABELS, type Role } from '@shared/roles';
import { ORG_TYPES, type Organization, type OrganizationMember } from '@shared/types';

type Member = OrganizationMember & { name?: string; email?: string };

function CreateOrg({ onDone }: { onDone: () => void }) {
  const { refresh } = useAuth();
  const [f, setF] = useState({ name: '', type: 'COMPANY', registrationNumber: '', panVat: '', contactPerson: '', address: '', country: 'Nepal', email: '', phone: '' });
  const [loc, setLoc] = useState<LocationValue>({ province: '', district: '', municipality: '', ward: '' });
  const act = useAction();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Card title="Register your organization">
      <p className="mb-4 text-sm text-slate-600">Create an institutional account to manage departments, budgets, approvals and procurement staff. You will become its organization admin. After registering, upload your registration documents to get a verified badge.</p>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Organization name" error={act.fieldErrors.name}><Input value={f.name} onChange={set('name')} /></Field>
        <Field label="Type"><Select value={f.type} onChange={set('type')}>{ORG_TYPES.map((t) => <option key={t} value={t}>{label(t)}</option>)}</Select></Field>
        <Field label="Registration number"><Input value={f.registrationNumber} onChange={set('registrationNumber')} /></Field>
        <Field label="PAN / VAT" error={act.fieldErrors.panVat}><Input value={f.panVat} onChange={set('panVat')} /></Field>
        <Field label="Contact person"><Input value={f.contactPerson} onChange={set('contactPerson')} /></Field>
        <Field label="Official email" error={act.fieldErrors.email}><Input type="email" value={f.email} onChange={set('email')} /></Field>
        <Field label="Phone" hint="e.g. 9851234567 or 01-5551234" error={act.fieldErrors.phone}><Input value={f.phone} onChange={set('phone')} /></Field>
        <Field label="Street / tole" error={act.fieldErrors.address}><Input value={f.address} onChange={set('address')} /></Field>
      </div>
      <div className="mt-4"><LocationFields value={loc} onChange={setLoc} errors={act.fieldErrors} required={false} /></div>
      <ErrorBox message={act.error} />
      <Button className="mt-4" busy={act.busy} onClick={async () => {
        const ok = await act.run(() => api.post('/orgs', { ...f, registrationNumber: f.registrationNumber || undefined, panVat: f.panVat || undefined, contactPerson: f.contactPerson || undefined, phone: f.phone || undefined, province: loc.province || undefined, district: loc.district || undefined, municipality: loc.municipality || undefined, ward: loc.ward || undefined }));
        if (ok) { await refresh(); onDone(); }
      }}>Create organization</Button>
    </Card>
  );
}

const DOC_TYPES = [['REGISTRATION', 'Registration certificate'], ['PAN_VAT', 'PAN / VAT certificate'], ['AUTHORIZATION_LETTER', 'Authorization letter'], ['OTHER', 'Other']] as const;

function Verification({ org, isAdmin, onDone }: { org: Organization; isAdmin: boolean; onDone: () => void }) {
  const [docs, setDocs] = useState<{ fileId: string; fileName: string; type: string }[]>([]);
  const [type, setType] = useState<string>('REGISTRATION');
  const [uploading, setUploading] = useState(false);
  const act = useAction();
  const toast = useToast();
  const status = org.verificationStatus ?? 'UNVERIFIED';
  const canSubmit = isAdmin && (status === 'UNVERIFIED' || status === 'REJECTED');
  return (
    <Card title="Verification">
      <div className="mb-3 flex items-center gap-2"><StatusBadge status={status} />{status === 'VERIFIED' && <span className="text-xs text-slate-500">Shown to suppliers as a verified buyer.</span>}</div>
      {status === 'SUBMITTED' && <p className="text-sm text-slate-600">Your documents are with the Byapari team for review. You will be notified of the decision.</p>}
      {status === 'REJECTED' && org.verificationNote && <Notice tone="amber">Reviewer note: {org.verificationNote}</Notice>}
      {status === 'UNVERIFIED' && <p className="text-sm text-slate-600">Upload your registration certificate (required) and PAN/VAT certificate. A reviewer checks them manually.</p>}
      {!isAdmin && status !== 'VERIFIED' && status !== 'SUBMITTED' && <p className="mt-2 text-xs text-slate-500">Only the organization admin can submit documents.</p>}
      {canSubmit && <div className="mt-3 space-y-2">
        <div className="flex gap-2">
          <Select value={type} onChange={(e) => setType(e.target.value)} aria-label="Document type">{DOC_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
          <label className="btn-secondary inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-300 px-3 py-2 text-sm whitespace-nowrap hover:bg-slate-50">
            <Upload className="h-4 w-4" />{uploading ? 'Uploading…' : 'Upload'}
            <input type="file" className="sr-only" accept=".pdf,.jpg,.jpeg,.png" disabled={uploading} onChange={async (e) => {
              const file = e.target.files?.[0]; e.target.value = '';
              if (!file) return;
              setUploading(true);
              const r = await act.run(() => uploadFile(file, 'PRIVATE'));
              setUploading(false);
              if (r) setDocs((d) => [...d, { fileId: r.id, fileName: file.name, type }]);
            }} />
          </label>
        </div>
        {docs.length > 0 && <ul className="space-y-1 text-sm">{docs.map((d, i) => <li key={d.fileId} className="flex justify-between gap-2"><span className="truncate">{label(d.type)} — {d.fileName}</span><button className="text-xs text-rose-600" onClick={() => setDocs(docs.filter((_, k) => k !== i))}>remove</button></li>)}</ul>}
        <ErrorBox message={act.error} />
        <Button size="sm" busy={act.busy} disabled={!docs.some((d) => d.type === 'REGISTRATION')} onClick={async () => { const ok = await act.run(() => api.post('/orgs/me/verification', { documents: docs.map(({ fileId, type: t }) => ({ fileId, type: t })) })); if (ok) { toast('Submitted for verification'); setDocs([]); onDone(); } }}>Submit for verification</Button>
      </div>}
    </Card>
  );
}

export default function OrgPage() {
  const { user, can } = useAuth();
  const { data, loading, error, reload } = useApi<{ organization: Organization | null; members: Member[] }>('/orgs/me');
  const [dept, setDept] = useState({ name: '', budget: 0 });
  const [member, setMember] = useState<{ email: string; roles: Role[]; departmentId: string; editing?: string } | null>(null);
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  if (loading) return <Skeleton as="detail" />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  const org = data?.organization;
  if (!org) return <div className="max-w-3xl"><PageHeader title="Organization" />{can('org:create') ? <CreateOrg onDone={reload} /> : <Empty title="You are not part of an organization" />}</div>;
  const isAdmin = user?.roles.includes('ORGANIZATION_ADMIN');

  return (
    <div>
      <PageHeader title={org.name} subtitle={`${label(org.type)} · ${org.address}`} />
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <Card title="Departments & budgets">
            <div className="overflow-x-auto"><table className="table-base"><thead><tr><th>Department</th><th className="text-right">Budget</th><th className="text-right">Spent</th><th className="text-right">Remaining</th><th>Utilization</th></tr></thead>
              <tbody>{org.departments.map((d) => { const u = d.budget ? Math.round((d.spent / d.budget) * 100) : 0; return (
                <tr key={d.id}><td className="font-medium">{d.name}</td>
                  <td className="text-right">{isAdmin ? <Input type="number" defaultValue={d.budget} className="ml-auto w-32 text-right" aria-label={`Budget for ${d.name}`} onBlur={async (e) => { const budget = Number(e.target.value); if (budget !== d.budget) { const ok = await act.run(() => api.patch(`/orgs/me/departments/${d.id}`, { budget })); if (ok) { toast('Budget updated'); reload(); } } }} /> : money(d.budget)}</td>
                  <td className="text-right">{money(d.spent)}</td><td className="text-right">{money(d.budget - d.spent)}</td>
                  <td><div className="h-2 w-24 rounded-full bg-slate-100"><div className={`h-2 rounded-full ${u > 90 ? 'bg-rose-500' : 'bg-brand-600'}`} style={{ width: `${Math.min(100, u)}%` }} /></div><span className="text-xs text-slate-500">{u}%</span></td></tr>
              ); })}</tbody>
            </table></div>
            {isAdmin && <div className="mt-4 flex flex-wrap items-end gap-2"><Field label="New department"><Input value={dept.name} onChange={(e) => setDept({ ...dept, name: e.target.value })} /></Field><Field label="Annual budget"><Input type="number" value={dept.budget} onChange={(e) => setDept({ ...dept, budget: Number(e.target.value) })} /></Field><Button busy={act.busy} onClick={async () => { const ok = await act.run(() => api.post('/orgs/me/departments', dept)); if (ok) { setDept({ name: '', budget: 0 }); reload(); } }}><Plus className="h-4 w-4" />Add</Button></div>}
          </Card>
          <Card title={`Staff (${data!.members.length})`} actions={isAdmin && <Button size="sm" onClick={() => setMember({ email: '', roles: ['PROCUREMENT_OFFICER'], departmentId: '' })}><Plus className="h-3 w-3" />Add staff</Button>}>
            <div className="overflow-x-auto"><table className="table-base"><thead><tr><th>Name</th><th>Roles</th><th>Department</th><th /></tr></thead>
              <tbody>{data!.members.map((m) => (
                <tr key={m.id}><td><p className="font-medium">{m.name}</p><p className="text-xs text-slate-500">{m.email}</p></td><td><div className="flex flex-wrap gap-1">{m.roles.map((r) => <Badge key={r} color="teal">{ROLE_LABELS[r]}</Badge>)}</div></td><td className="text-sm">{org.departments.find((d) => d.id === m.departmentId)?.name ?? '—'}</td>
                  <td className="whitespace-nowrap">{isAdmin && <><Button size="sm" variant="ghost" onClick={() => setMember({ email: m.email ?? '', roles: m.roles, departmentId: m.departmentId ?? '', editing: m.userId })}>Edit</Button>{m.userId !== user?.id && <Button size="sm" variant="ghost" aria-label="Remove member" onClick={async () => { if (await confirm({ title: `Remove ${m.name}?`, body: 'They lose access to this organization\'s procurement records.', danger: true, confirmLabel: 'Remove' })) { const ok = await act.run(() => api.delete(`/orgs/me/members/${m.userId}`)); if (ok) reload(); } }}><Trash2 className="h-4 w-4" /></Button>}</>}</td></tr>
              ))}</tbody>
            </table></div>
          </Card>
          <ErrorBox message={act.error} />
        </div>
        <div className="space-y-6">
          <Verification org={org} isAdmin={Boolean(isAdmin)} onDone={reload} />
          <Card title="Organization profile"><KeyValue items={[['Contact person', org.contactPerson], ['Email', org.email], ['Phone', org.phone], ['Registration', org.registrationNumber], ['PAN/VAT', org.panVat], ['Location', [org.ward ? `Ward ${org.ward}` : '', org.municipality, org.district, org.province].filter(Boolean).join(', ') || org.country]]} /></Card>
        </div>
      </div>
      <Modal open={Boolean(member)} onClose={() => setMember(null)} title={member?.editing ? 'Edit staff roles' : 'Add staff member'} footer={<Button busy={act.busy} onClick={async () => {
        const body = { roles: member!.roles, departmentId: member!.departmentId || undefined };
        const ok = await act.run(() => (member!.editing ? api.patch(`/orgs/me/members/${member!.editing}`, body) : api.post('/orgs/me/members', { ...body, email: member!.email })));
        if (ok) { toast('Saved'); setMember(null); reload(); }
      }}>Save</Button>}>
        {member && <div className="space-y-3">
          <Field label="User email" hint="The person must already have an account."><Input type="email" value={member.email} disabled={Boolean(member.editing)} onChange={(e) => setMember({ ...member, email: e.target.value })} /></Field>
          <Field label="Roles"><div className="space-y-1">{ORG_ASSIGNABLE_ROLES.map((r) => <label key={r} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={member.roles.includes(r)} onChange={(e) => setMember({ ...member, roles: e.target.checked ? [...member.roles, r] : member.roles.filter((x) => x !== r) })} />{ROLE_LABELS[r]}</label>)}</div></Field>
          <Field label="Department"><Select value={member.departmentId} onChange={(e) => setMember({ ...member, departmentId: e.target.value })}><option value="">—</option>{org.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</Select></Field>
          <ErrorBox message={act.error} />
        </div>}
      </Modal>
      {dialog}
    </div>
  );
}

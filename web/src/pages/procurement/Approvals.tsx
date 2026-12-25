import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { dateTime, label, money } from '../../lib/format';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, PageHeader, Select, StatusBadge, Textarea, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import type { Approval } from '@shared/types';

type Row = Approval & { canDecide: boolean; requirementRef?: string; requirementTitle?: string };

export default function Approvals() {
  const { data, loading, error, reload } = useApi<Row[]>('/approvals');
  const [open, setOpen] = useState<Row | null>(null);
  const [decision, setDecision] = useState<'APPROVE' | 'REJECT' | 'RETURN'>('APPROVE');
  const [comment, setComment] = useState('');
  const [delegate, setDelegate] = useState('');
  const act = useAction();
  const toast = useToast();
  const pending = data?.filter((a) => a.canDecide) ?? [];
  const others = data?.filter((a) => !a.canDecide) ?? [];

  const table = (rows: Row[], actions: boolean) => (
    <div className="overflow-x-auto">
      <table className="table-base">
        <thead><tr><th>Requirement</th><th>Type</th><th>Level</th><th className="text-right">Amount</th><th>Requested</th><th>Status</th>{actions && <th />}</tr></thead>
        <tbody>{rows.map((a) => (
          <tr key={a.id}>
            <td><Link to={`/procurement/requirements/${a.requirementId}`} className="font-semibold text-navy-900 hover:text-brand-700">{a.requirementRef}</Link><p className="text-xs text-slate-500">{a.requirementTitle}</p></td>
            <td><Badge color={a.subject === 'AWARD' ? 'teal' : 'blue'}>{label(a.subject)}</Badge></td>
            <td>{a.level}</td>
            <td className="text-right">{money(a.amount)}</td>
            <td className="text-xs">{dateTime(a.createdAt)}</td>
            <td><StatusBadge status={a.status} />{a.comment && <p className="mt-1 max-w-xs text-xs text-slate-500">{a.comment}</p>}</td>
            {actions && <td><Button size="sm" onClick={() => { setOpen(a); setDecision('APPROVE'); setComment(''); setDelegate(''); }}>Review</Button></td>}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );

  return (
    <div>
      <PageHeader title="Approvals" subtitle="Publication and award approvals that need your decision. Every decision is recorded electronically with your name and time." />
      <ErrorBox message={error} onRetry={reload} />
      {loading ? <Skeleton as="tableCard" /> : (
        <div className="space-y-6">
          <Card title={`Awaiting your decision (${pending.length})`}>{pending.length ? table(pending, true) : <Empty title="Nothing waiting for you" />}</Card>
          <Card title="History & requests you raised">{others.length ? table(others, false) : <Empty title="No approval history" />}</Card>
        </div>
      )}
      <Modal open={Boolean(open)} onClose={() => setOpen(null)} title={`${open ? label(open.subject) : ''} — ${open?.requirementRef}`} footer={<>
        <Button variant="secondary" onClick={() => setOpen(null)}>Close</Button>
        <Button variant={decision === 'APPROVE' ? 'accent' : 'danger'} busy={act.busy} onClick={async () => { const ok = await act.run(() => api.post(`/approvals/${open!.id}/decide`, { decision, comment })); if (ok) { toast(`Decision recorded: ${label(decision)}`); setOpen(null); reload(); } }}>Record decision</Button>
      </>}>
        {open && <div className="space-y-4">
          <p className="text-sm text-slate-600">{open.requirementTitle} · amount {money(open.amount)} · level {open.level}</p>
          <Link to={`/procurement/requirements/${open.requirementId}`} className="mb-3 inline-block text-sm font-semibold text-brand-700">Open requirement & comparative statement →</Link>
          <Field label="Decision"><Select value={decision} onChange={(e) => setDecision(e.target.value as typeof decision)}><option value="APPROVE">Approve</option><option value="RETURN">Return for revision</option><option value="REJECT">Reject</option></Select></Field>
          <Field label={decision === 'APPROVE' ? 'Comment (optional)' : 'Reason (required)'}><Textarea value={comment} onChange={(e) => setComment(e.target.value)} /></Field>
          <ErrorBox message={act.error} />
          {open.organizationId && (
            <div className="border-t pt-3">
              <Field label="Or delegate to another approving authority (email)"><div className="flex gap-2"><Input type="email" value={delegate} onChange={(e) => setDelegate(e.target.value)} /><Button variant="secondary" busy={act.busy} onClick={async () => { const ok = await act.run(() => api.post(`/approvals/${open.id}/delegate`, { email: delegate })); if (ok) { toast('Approval delegated'); setOpen(null); reload(); } }}>Delegate</Button></div></Field>
            </div>
          )}
        </div>}
      </Modal>
    </div>
  );
}

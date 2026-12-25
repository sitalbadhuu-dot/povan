// Support requests, complaints and disputes. Customers and vendors see tickets they are party to;
// support staff and admins see the queue (scope=all).
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { LifeBuoy } from 'lucide-react';
import { api, qs } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { dateTime, label } from '../../lib/format';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, KeyValue, PageHeader, Select, StatusBadge, Textarea, useToast, cx } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import { TICKET_STATUSES, TICKET_TYPES, type Ticket } from '@shared/types';

type Row = Omit<Ticket, 'messages'> & { messageCount: number; lastMessageAt?: string };

export function TicketList({ queue }: { queue?: boolean }) {
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const { data, loading, error, reload } = useApi<Row[]>(`/tickets${qs({ scope: queue ? 'all' : undefined, status, type })}`);
  const base = queue ? '/admin/support' : '/support';
  return (
    <div>
      <PageHeader title={queue ? 'Tickets & disputes' : 'Support requests'} subtitle={queue ? 'Every support request, complaint and dispute on the platform.' : 'Questions, complaints and order disputes you raised or are part of.'} actions={!queue && <Link to="/support/new"><Button><LifeBuoy className="h-4 w-4" />New request</Button></Link>} />
      <div className="mb-4 flex flex-wrap gap-2">
        <Select value={status} onChange={(e) => setStatus(e.target.value)} className="max-w-[180px]" aria-label="Status"><option value="">All statuses</option>{TICKET_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select>
        <Select value={type} onChange={(e) => setType(e.target.value)} className="max-w-[180px]" aria-label="Type"><option value="">All types</option>{TICKET_TYPES.map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select>
      </div>
      <ErrorBox message={error} onRetry={reload} />
      {loading ? <Skeleton as="tableCard" /> : !data?.length ? <Empty title="No tickets">{!queue && 'Need help with an order? Open a request and we will get back to you.'}</Empty> : (
        <Card>
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead><tr><th>Ticket</th><th>Subject</th><th>About</th><th>Type</th><th>Priority</th><th>Status</th><th>Updated</th></tr></thead>
              <tbody>{data.map((t) => (
                <tr key={t.id}>
                  <td className="font-semibold"><Link to={`${base}/${t.id}`} className="text-navy-900 hover:text-brand-700">{t.ref}</Link></td>
                  <td className="max-w-xs truncate">{t.subject}<div className="text-xs text-slate-500">{t.raisedByName} · {t.messageCount} message(s)</div></td>
                  <td className="text-xs">{t.subject_ref ? `${label(t.subject_ref.kind)} ${t.subject_ref.label ?? ''}` : '—'}</td>
                  <td><Badge color={t.type === 'DISPUTE' ? 'red' : t.type === 'COMPLAINT' ? 'amber' : 'blue'}>{label(t.type)}</Badge></td>
                  <td>{label(t.priority)}</td>
                  <td><StatusBadge status={t.status} /></td>
                  <td className="text-xs whitespace-nowrap">{dateTime(t.updatedAt)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

export function NewTicket() {
  const [params] = useSearchParams();
  const kind = params.get('kind') as 'ORDER' | 'PURCHASE_ORDER' | null;
  const id = params.get('id');
  const [f, setF] = useState({ type: kind ? 'COMPLAINT' : 'SUPPORT', subject: '', body: '', priority: 'NORMAL' });
  const act = useAction();
  const nav = useNavigate();
  return (
    <div className="max-w-2xl">
      <PageHeader title="New support request" back="/support" />
      <Card>
        <form className="space-y-3" onSubmit={async (e) => {
          e.preventDefault();
          const r = await act.run(() => api.post<Ticket>('/tickets', { ...f, ref: kind && id ? { kind, id } : undefined }));
          if (r) nav(`/support/${r.id}`);
        }}>
          {kind && id && <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">About {label(kind).toLowerCase()} <b>{id}</b>. The seller will see this request and can reply.</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Type"><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
              <option value="SUPPORT">Question / help</option><option value="COMPLAINT">Complaint</option>{kind && <option value="DISPUTE">Dispute (order problem the seller has not fixed)</option>}
            </Select></Field>
            <Field label="Priority"><Select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}><option value="LOW">Low</option><option value="NORMAL">Normal</option><option value="HIGH">High</option></Select></Field>
          </div>
          <Field label="Subject" error={act.fieldErrors.subject}><Input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} maxLength={200} /></Field>
          <Field label="Describe the issue" error={act.fieldErrors.body}><Textarea rows={6} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} maxLength={5000} /></Field>
          <ErrorBox message={act.error} />
          <Button busy={act.busy}>Submit request</Button>
        </form>
      </Card>
    </div>
  );
}

export function TicketDetail({ queue }: { queue?: boolean }) {
  const { id } = useParams();
  const { user, can } = useAuth();
  const { data: t, loading, error, reload } = useApi<Ticket>(`/tickets/${id}`);
  const staff = useApi<{ id: string; name: string }[]>(queue && can('ticket:handle') ? '/support/staff' : null);
  const [reply, setReply] = useState('');
  const [resolution, setResolution] = useState('');
  const act = useAction();
  const toast = useToast();
  if (loading) return <Skeleton as="detail" />;
  if (error || !t) return <ErrorBox message={error} onRetry={reload} />;
  const handler = queue && can('ticket:handle') && t.raisedBy !== user?.id;
  const update = async (patch: Record<string, unknown>, msg: string) => { const ok = await act.run(() => api.patch(`/tickets/${t.id}`, patch)); if (ok) { toast(msg); reload(); } };
  const link = t.subject_ref?.kind === 'ORDER' ? (queue ? null : `/account/orders/${t.subject_ref.id}`) : t.subject_ref?.kind === 'PURCHASE_ORDER' ? `/purchase-orders/${t.subject_ref.id}` : null;
  return (
    <div>
      <PageHeader title={`${t.ref}: ${t.subject}`} back={queue ? '/admin/support' : '/support'} actions={<StatusBadge status={t.status} />} />
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          {t.messages.map((m) => (
            <div key={m.id} className={cx('card p-4', m.role === 'SUPPORT' && 'border-brand-200 bg-brand-50/50')}>
              <div className="flex items-center justify-between text-xs text-slate-500"><span><b className="text-navy-900">{m.byName}</b> · {m.role === 'SUPPORT' ? 'Byapari support' : m.role === 'REQUESTER' ? 'Requester' : 'Other party'}</span><span>{dateTime(m.at)}</span></div>
              <p className="mt-2 text-sm whitespace-pre-wrap text-slate-700">{m.body}</p>
            </div>
          ))}
          {t.status !== 'CLOSED' ? (
            <Card title="Reply">
              <Textarea value={reply} onChange={(e) => setReply(e.target.value)} maxLength={5000} />
              <ErrorBox message={act.error} />
              <Button className="mt-3" busy={act.busy} disabled={reply.trim().length < 2} onClick={async () => { const ok = await act.run(() => api.post(`/tickets/${t.id}/messages`, { body: reply })); if (ok) { setReply(''); reload(); } }}>Send reply</Button>
            </Card>
          ) : <p className="text-sm text-slate-500">This ticket is closed. <Link to="/support/new" className="text-brand-700">Open a new request</Link> if you still need help.</p>}
        </div>
        <div className="space-y-6">
          <Card title="Details">
            <KeyValue items={[
              ['Type', label(t.type)], ['Priority', label(t.priority)], ['Raised by', t.raisedByName], ['Opened', dateTime(t.createdAt)],
              ['About', t.subject_ref ? (link ? <Link key="l" to={link} className="text-brand-700">{label(t.subject_ref.kind)} {t.subject_ref.label}</Link> : `${label(t.subject_ref.kind)} ${t.subject_ref.label ?? ''}`) : '—'],
              ...(t.resolution ? [['Resolution', t.resolution] as [string, string]] : []),
            ]} />
          </Card>
          {handler && (
            <Card title="Handle ticket">
              <div className="space-y-3">
                <Field label="Assigned to"><Select value={t.assignedTo ?? ''} onChange={(e) => update({ assignTo: e.target.value || null }, 'Assignment updated')}><option value="">Unassigned</option>{staff.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
                <Field label="Priority"><Select value={t.priority} onChange={(e) => update({ priority: e.target.value }, 'Priority updated')}>{['LOW', 'NORMAL', 'HIGH'].map((p) => <option key={p} value={p}>{label(p)}</option>)}</Select></Field>
                <Field label="Resolution note"><Textarea rows={3} value={resolution} onChange={(e) => setResolution(e.target.value)} placeholder={t.resolution ?? 'What was agreed or done'} /></Field>
                <div className="flex flex-wrap gap-2">
                  {t.status !== 'RESOLVED' && <Button size="sm" busy={act.busy} onClick={() => update({ status: 'RESOLVED', resolution: resolution || undefined }, 'Ticket resolved')}>Mark resolved</Button>}
                  {t.status !== 'CLOSED' && <Button size="sm" variant="secondary" busy={act.busy} onClick={() => update({ status: 'CLOSED', resolution: resolution || undefined }, 'Ticket closed')}>Close</Button>}
                  {['RESOLVED', 'CLOSED'].includes(t.status) && <Button size="sm" variant="secondary" onClick={() => update({ status: 'OPEN' }, 'Ticket reopened')}>Reopen</Button>}
                </div>
                <p className="text-xs text-slate-500">Support can mediate and record outcomes. Refunds are issued from Finance → Refunds; orders, bids and awards are never edited from a ticket.</p>
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

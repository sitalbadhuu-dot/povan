import { Link } from 'react-router-dom';
import { api } from '../../lib/api';
import { useApi } from '../../lib/hooks';
import { dateTime, label } from '../../lib/format';
import { Badge, Button, Card, Empty, ErrorBox, PageHeader } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import type { Notification } from '@shared/types';

export default function Notifications() {
  const { data, loading, error, reload } = useApi<{ unread: number; items: Notification[] }>('/notifications?limit=200');
  return (
    <div className="max-w-3xl">
      <PageHeader title="Notifications" subtitle={`${data?.unread ?? 0} unread`} actions={<Button variant="secondary" onClick={async () => { await api.post('/notifications/read-all'); reload(); }}>Mark all read</Button>} />
      <ErrorBox message={error} onRetry={reload} />
      {loading ? <Skeleton as="listCard" /> : !data?.items.length ? <Card><Empty title="No notifications yet" /></Card> : (
        <div className="card divide-y">
          {data.items.map((n) => (
            <Link key={n.id} to={n.link ?? '#'} onClick={() => !n.read && api.post(`/notifications/${n.id}/read`)} className={`block px-5 py-3 hover:bg-slate-50 ${n.read ? '' : 'bg-brand-50/50'}`}>
              <div className="flex items-start justify-between gap-3"><p className="font-medium text-navy-900">{n.title}</p><span className="shrink-0 text-xs text-slate-500">{dateTime(n.createdAt)}</span></div>
              <p className="text-sm text-slate-600">{n.body}</p>
              <div className="mt-1 flex gap-1"><Badge>{label(n.event.replace('.', '_'))}</Badge>{n.channels.includes('EMAIL') && <Badge color="blue">Email queued</Badge>}</div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

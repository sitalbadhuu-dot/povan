// Admin → Error log: what the server refused or failed to do, for super admins.
import { useState } from 'react';
import { useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { qs } from '../../lib/api';
import { dateTime } from '../../lib/format';
import { Badge, Card, Empty, ErrorBox, Input, PageHeader, Pagination, Tabs } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import type { ErrorLog, Paginated } from '@shared/types';

type Kind = 'server' | 'refused' | 'all';

export default function ErrorLogPage() {
  const { user } = useAuth();
  const [kind, setKind] = useState<Kind>('server');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const allowed = Boolean(user?.roles.includes('SUPER_ADMIN'));
  const { data, loading, error, reload } = useApi<Paginated<ErrorLog & { userEmail?: string }>>(allowed ? `/admin/error-logs${qs({ kind, q, page, pageSize: 25 })}` : null);
  if (!allowed) return <Empty title="Only a super admin can see the error log" />;
  return (
    <div>
      <PageHeader title="Error log" subtitle="Requests and background jobs that failed in the last 30 days. The same problem on the same day is one line." />
      <Tabs<Kind> value={kind} onChange={(k) => { setKind(k); setPage(1); }} tabs={[{ id: 'server', label: 'Server errors (5xx)' }, { id: 'refused', label: 'Refused requests (4xx)' }, { id: 'all', label: 'All' }]} />
      <Card>
        <p className="mb-4 text-sm text-slate-600">{kind === 'refused' ? 'Mostly normal: wrong passwords, expired sign-ins and forms with mistakes. Look here when somebody reports that something does not work.' : 'Something broke on our side. Open a line for the technical details.'}</p>
        <Input placeholder="Search address, message or status" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="mb-4 max-w-sm" aria-label="Search the error log" />
        <ErrorBox message={error} onRetry={reload} />
        {loading && !data ? <Skeleton as="table" /> : !data?.items.length ? <Empty title="Nothing went wrong" /> : <>
          <ul className="divide-y">{data.items.map((e) => (
            <li key={e.id}><details className="group py-3">
              <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1">
                <Badge color={e.status >= 500 ? 'red' : 'amber'}>{e.method === 'JOB' ? 'Job' : e.status}</Badge>
                <span translate="no" className="font-mono text-sm break-all">{e.method === 'JOB' ? e.route : `${e.method} ${e.route}`}</span>
                <span className="min-w-48 flex-1 text-sm text-navy-900">{e.message}</span>
                <span className="text-xs whitespace-nowrap text-slate-600">{e.count > 1 && <b>{e.count} times · </b>}{dateTime(e.lastAt)}</span>
              </summary>
              <dl className="mt-3 grid gap-x-6 gap-y-2 rounded-lg bg-slate-50 p-3 text-sm sm:grid-cols-3">
                <div><dt className="text-xs text-slate-500">First seen</dt><dd>{dateTime(e.firstAt)}</dd></div>
                <div><dt className="text-xs text-slate-500">Last address</dt><dd translate="no" className="break-all">{e.path ?? '—'}</dd></div>
                <div><dt className="text-xs text-slate-500">Last person</dt><dd translate="no" className="break-all">{e.userEmail ?? e.userId ?? '—'}</dd></div>
                {e.stack && <div className="sm:col-span-3"><dt className="text-xs text-slate-500">Technical details</dt><dd><pre translate="no" className="mt-1 max-h-72 overflow-auto text-xs whitespace-pre-wrap">{e.stack}</pre></dd></div>}
              </dl>
            </details></li>
          ))}</ul>
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </>}
      </Card>
    </div>
  );
}

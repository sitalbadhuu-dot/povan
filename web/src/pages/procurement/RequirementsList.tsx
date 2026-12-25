import { useState } from 'react';
import { Link } from 'react-router-dom';
import { qs } from '../../lib/api';
import { useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { date, dateTime, label, money } from '../../lib/format';
import { Badge, Button, Card, Empty, ErrorBox, Input, PageHeader, Pagination, Select, StatusBadge } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import { REQUIREMENT_STATUSES, type Paginated, type Requirement } from '@shared/types';

export default function RequirementsList() {
  const { can } = useAuth();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const { data, loading, error, reload } = useApi<Paginated<Requirement & { bidCount: number }>>(`/requirements${qs({ page, status, q, pageSize: 15 })}`);
  return (
    <div>
      <PageHeader title="Purchase requirements" subtitle="Track every requirement from draft to purchase order." actions={can('requirement:create') && <Link to="/procurement/new"><Button variant="accent">Post a purchase requirement</Button></Link>} />
      <Card>
        <div className="mb-4 flex flex-wrap gap-2">
          <Input placeholder="Search title or reference" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="max-w-xs" aria-label="Search requirements" />
          <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="max-w-xs" aria-label="Filter by status"><option value="">All statuses</option>{REQUIREMENT_STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}</Select>
        </div>
        <ErrorBox message={error} onRetry={reload} />
        {loading ? <Skeleton as="table" /> : !data?.items.length ? <Empty title="No requirements yet">Post your first requirement and verified vendors will compete for it.</Empty> : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead><tr><th>Reference</th><th>Title</th><th>Method</th><th>Qty</th><th>Budget</th><th>Bid deadline</th><th>Bids</th><th>Status</th></tr></thead>
              <tbody>
                {data.items.map((r) => (
                  <tr key={r.id}>
                    <td className="font-semibold whitespace-nowrap text-navy-900"><Link to={`/procurement/requirements/${r.id}`} className="hover:text-brand-700">{r.reference}</Link></td>
                    <td><Link to={`/procurement/requirements/${r.id}`} className="hover:text-brand-700">{r.title}</Link><div className="text-xs text-slate-500">{r.requestingDepartment ?? (r.organizationId ? '' : 'Personal')} · created {date(r.createdAt)}</div></td>
                    <td><Badge color="navy">{label(r.method)}</Badge></td>
                    <td>{r.quantity} {r.unit}</td>
                    <td>{money(r.estimatedBudget)}</td>
                    <td className="text-xs whitespace-nowrap">{dateTime(r.bidDeadline)}</td>
                    <td>{r.bidCount}</td>
                    <td><StatusBadge status={r.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          </div>
        )}
      </Card>
    </div>
  );
}

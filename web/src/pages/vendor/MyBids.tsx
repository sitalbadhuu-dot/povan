import { useState } from 'react';
import { Link } from 'react-router-dom';
import { qs } from '../../lib/api';
import { useApi } from '../../lib/hooks';
import { dateTime, money } from '../../lib/format';
import { Card, Empty, ErrorBox, PageHeader, Pagination, StatusBadge } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import type { Bid, Paginated } from '@shared/types';

type Row = Bid & { requirementRef?: string; requirementTitle?: string; requirementStatus?: string; bidDeadline?: string };

export default function MyBids() {
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useApi<Paginated<Row>>(`/my-bids${qs({ page })}`);
  return (
    <div>
      <PageHeader title="My bids & quotations" subtitle="Every submission is timestamped and versioned." />
      <Card>
        <ErrorBox message={error} onRetry={reload} />
        {loading ? <Skeleton as="table" /> : !data?.items.length ? <Empty title="You haven't submitted any bids yet"><Link to="/vendor/opportunities" className="text-brand-700">Browse opportunities</Link></Empty> : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead><tr><th>Quotation</th><th>Requirement</th><th>Offered</th><th className="text-right">Total</th><th>Version</th><th>Submitted</th><th>Deadline</th><th>Bid status</th><th>Requirement</th></tr></thead>
              <tbody>{data.items.map((b) => (
                <tr key={b.id}>
                  <td className="font-semibold"><Link to={`/vendor/opportunities/${b.requirementId}`} className="text-navy-900 hover:text-brand-700">{b.quotationRef}</Link></td>
                  <td>{b.requirementRef}<p className="max-w-xs truncate text-xs text-slate-500">{b.requirementTitle}</p></td>
                  <td className="text-xs">{b.line.brand} {b.line.model}</td>
                  <td className="text-right">{money(b.pricing.total)}</td>
                  <td>v{b.version}</td>
                  <td className="text-xs">{dateTime(b.submittedAt)}</td>
                  <td className="text-xs">{dateTime(b.bidDeadline)}</td>
                  <td><StatusBadge status={b.status} /></td>
                  <td>{b.requirementStatus && <StatusBadge status={b.requirementStatus} />}</td>
                </tr>
              ))}</tbody>
            </table>
            <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          </div>
        )}
      </Card>
    </div>
  );
}

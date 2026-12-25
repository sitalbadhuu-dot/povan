import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock, MapPin } from 'lucide-react';
import { qs } from '../../lib/api';
import { useApi, useNow } from '../../lib/hooks';
import { countdown, label, money } from '../../lib/format';
import { Badge, Card, Empty, ErrorBox, Input, PageHeader, Pagination, StatusBadge, Tabs } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import type { Paginated } from '@shared/types';

export interface Opp { id: string; reference: string; title: string; categoryName?: string; quantity: number; unit: string; estimatedBudget: number | null; deliveryLocation: string; bidDeadline: string; method: string; status: string; eligible: boolean; ineligibleReason?: string; invitation: { status: string } | null; myBidStatus: string | null; sample?: boolean }

export default function Opportunities() {
  const [tab, setTab] = useState<'all' | 'invited'>('all');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const { data, loading, error, reload } = useApi<Paginated<Opp>>(`/opportunities${qs({ tab, q, page, pageSize: 12 })}`);
  const now = useNow(1000);
  return (
    <div>
      <PageHeader title="Opportunity marketplace" subtitle="Requirements you are eligible to quote on. Your bids are confidential — other vendors never see your prices or identity." />
      <Tabs value={tab} onChange={(t) => { setTab(t); setPage(1); }} tabs={[{ id: 'all', label: 'All eligible' }, { id: 'invited', label: 'My invitations' }]} />
      <Input placeholder="Search by title or reference" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="mb-4 max-w-sm" aria-label="Search opportunities" />
      <ErrorBox message={error} onRetry={reload} />
      {loading ? <Skeleton as="cards" /> : !data?.items.length ? <Card><Empty title="No opportunities right now">You'll be notified when a requirement matches your categories and service areas.</Empty></Card> : (
        <>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {data.items.map((o) => (
              <Link key={o.id} to={`/vendor/opportunities/${o.id}`} className="card flex flex-col p-5 transition hover:border-brand-500 hover:shadow-md">
                <div className="flex flex-wrap items-center gap-2"><Badge color="navy">{label(o.method)}</Badge><StatusBadge status={o.status} />{o.invitation && <Badge color="teal">Invited</Badge>}</div>
                <p className="mt-2 text-xs text-slate-500">{o.reference} · {o.categoryName}</p>
                <h3 className="mt-1 font-semibold text-navy-900">{o.title}</h3>
                <div className="mt-3 space-y-1 text-sm text-slate-600">
                  <p>{o.quantity} {o.unit}{o.estimatedBudget ? ` · est. ${money(o.estimatedBudget)}` : ' · budget not disclosed'}</p>
                  <p className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{o.deliveryLocation}</p>
                  <p className="flex items-center gap-1 font-medium text-navy-900"><Clock className="h-3.5 w-3.5" />{countdown(o.bidDeadline, now)}</p>
                </div>
                <div className="mt-auto pt-3">{o.myBidStatus ? <span className="text-xs">Your bid: <StatusBadge status={o.myBidStatus} /></span> : o.eligible ? <span className="text-sm font-semibold text-brand-700">Submit a quotation →</span> : <span className="text-xs text-rose-600">{o.ineligibleReason}</span>}</div>
              </Link>
            ))}
          </div>
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </>
      )}
    </div>
  );
}

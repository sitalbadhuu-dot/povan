import { Link } from 'react-router-dom';
import { ClipboardCheck, ClipboardList, Gavel, PiggyBank, Timer, Wallet } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { label, money } from '../../lib/format';
import { Button, Card, Empty, PageHeader, Stat, StatusBadge } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import type { Paginated, Requirement } from '@shared/types';

interface Summary { procurement?: { requirements: number; open: number; underEvaluation: number; awarded: number; bidsReceived: number; avgBids: number; spend: number; savings: number; avgCycleDays: number | null; byStatus: Record<string, number> }; organization?: { name: string; departments: { id: string; name: string; budget: number; spent: number; utilization: number }[] } }

export default function ProcurementOverview() {
  const { can } = useAuth();
  const s = useApi<Summary>('/reports/summary');
  const recent = useApi<Paginated<Requirement & { bidCount: number }>>('/requirements?pageSize=6');
  const approvals = useApi<{ canDecide: boolean }[]>('/approvals');
  const p = s.data?.procurement;
  const pendingApprovals = approvals.data?.filter((a) => a.canDecide).length ?? 0;
  return (
    <div>
      <PageHeader title="Procurement dashboard" subtitle={s.data?.organization?.name} actions={can('requirement:create') && <Link to="/procurement/new"><Button variant="red">Post a purchase requirement</Button></Link>} />
      {s.loading ? <Skeleton as="stats" /> : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Open for bidding" value={p?.open ?? 0} hint={`${p?.requirements ?? 0} requirements in total`} icon={<ClipboardList className="h-5 w-5" />} />
            <Stat label="Under evaluation" value={p?.underEvaluation ?? 0} icon={<Gavel className="h-5 w-5" />} />
            <Stat label="Awaiting your approval" value={pendingApprovals} icon={<ClipboardCheck className="h-5 w-5" />} hint={<Link to="/procurement/approvals" className="text-brand-700">Review</Link>} />
            <Stat label="Avg bids / requirement" value={p?.avgBids ?? 0} hint={`${p?.bidsReceived ?? 0} bids received`} icon={<Timer className="h-5 w-5" />} />
            <Stat label="Awarded spend" value={money(p?.spend ?? 0)} icon={<Wallet className="h-5 w-5" />} />
            <Stat label="Savings vs estimate" value={money(p?.savings ?? 0)} icon={<PiggyBank className="h-5 w-5" />} />
            <Stat label="Awarded" value={p?.awarded ?? 0} />
            <Stat label="Avg cycle time" value={p?.avgCycleDays !== null && p?.avgCycleDays !== undefined ? `${p.avgCycleDays} days` : '—'} hint="Publication → award" />
          </div>
          <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_380px]">
            <Card title="Recent requirements" actions={<Link to="/procurement/requirements" className="text-xs font-semibold text-brand-700">View all</Link>}>
              {recent.data?.items.length ? <ul className="divide-y text-sm">{recent.data.items.map((r) => <li key={r.id}><Link to={`/procurement/requirements/${r.id}`} className="flex items-center justify-between gap-2 py-2.5 hover:text-brand-700"><span className="min-w-0 truncate"><b>{r.reference}</b> · {r.title}</span><span className="flex shrink-0 items-center gap-2 text-xs">{r.bidCount} bids<StatusBadge status={r.status} /></span></Link></li>)}</ul> : <Empty title="No requirements yet" />}
            </Card>
            <div className="space-y-6">
              {s.data?.organization && (
                <Card title="Budget utilization">
                  <ul className="space-y-3 text-sm">{s.data.organization.departments.map((d) => (
                    <li key={d.id}><div className="flex justify-between"><span>{d.name}</span><span className="text-xs text-slate-500">{money(d.spent)} / {money(d.budget)}</span></div>
                      <div className="mt-1 h-2 rounded-full bg-slate-100"><div className={`h-2 rounded-full ${d.utilization > 90 ? 'bg-rose-500' : 'bg-brand-600'}`} style={{ width: `${Math.min(100, d.utilization)}%` }} /></div></li>
                  ))}</ul>
                </Card>
              )}
              <Card title="By status">
                <ul className="space-y-1 text-sm">{Object.entries(p?.byStatus ?? {}).map(([k, v]) => <li key={k} className="flex justify-between"><span>{label(k)}</span><b>{v}</b></li>)}</ul>
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

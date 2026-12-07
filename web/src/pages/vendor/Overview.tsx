import { Link } from 'react-router-dom';
import { Briefcase, FileText, Gavel, Package, ShoppingBag, Trophy } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { money } from '../../lib/format';
import { Button, Card, Empty, Notice, PageHeader, Spinner, Stat, StatusBadge } from '../../components/ui';
import { VerifyBanner } from '../account/Account';
import type { Paginated, Vendor } from '@shared/types';

interface Summary { vendor?: { bids: number; drafts: number; won: number; lost?: number; shortlisted?: number; pendingReview?: number; unansweredQuestions?: number; winRate: number | null; orders: number; openOrders: number; sales: number; purchaseOrders: number; poValue: number; products: number; lowStock: number } }
interface Opp { id: string; reference: string; title: string; bidDeadline: string; eligible: boolean; myBidStatus: string | null; status: string }

export default function VendorOverview() {
  const me = useApi<{ vendor: Vendor | null }>('/vendors/me');
  const s = useApi<Summary>('/reports/summary');
  const opps = useApi<Paginated<Opp>>('/opportunities?pageSize=5');
  if (me.loading) return <Spinner />;
  const v = me.data?.vendor;
  const d = s.data?.vendor;
  return (
    <div>
      <PageHeader title={v?.businessName ?? 'Vendor dashboard'} subtitle={v && <span className="flex items-center gap-2">Status <StatusBadge status={v.status} /></span>} actions={<Link to="/vendor/opportunities"><Button variant="accent">Browse opportunities</Button></Link>} />
      <VerifyBanner />
      {!v && <Notice tone="amber">Complete your <Link to="/vendor/profile" className="font-semibold underline">business profile</Link> and submit documents to start selling and bidding.</Notice>}
      {v && v.status !== 'VERIFIED' && <Notice tone="amber">Your vendor account is <b>{v.status.replace('_', ' ').toLowerCase()}</b>. {v.statusReason ? `Reason: ${v.statusReason}. ` : ''}Only verified vendors can list products and bid on most requirements. <Link to="/vendor/profile" className="font-semibold underline">View profile</Link></Notice>}
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Stat label="Bids submitted" value={d?.bids ?? 0} hint={`${d?.drafts ?? 0} drafts`} icon={<Gavel className="h-5 w-5" />} />
        <Stat label="Won / lost" value={`${d?.won ?? 0} / ${d?.lost ?? 0}`} hint={`${d?.shortlisted ?? 0} shortlisted${d?.winRate !== null && d?.winRate !== undefined ? ` · ${d.winRate}% win rate` : ''}`} icon={<Trophy className="h-5 w-5" />} />
        <Stat label="PO value" value={money(d?.poValue ?? 0)} hint={`${d?.purchaseOrders ?? 0} purchase orders`} icon={<FileText className="h-5 w-5" />} />
        <Stat label="Marketplace sales" value={money(d?.sales ?? 0)} icon={<ShoppingBag className="h-5 w-5" />} />
        <Stat label="Open orders" value={d?.openOrders ?? 0} hint={<Link to="/vendor/orders" className="text-brand-700">Fulfil</Link>} icon={<Briefcase className="h-5 w-5" />} />
        <Stat label="Products" value={d?.products ?? 0} hint={`${d?.lowStock ?? 0} low stock · ${d?.pendingReview ?? 0} awaiting approval`} icon={<Package className="h-5 w-5" />} />
      </div>
      {Boolean(d?.unansweredQuestions) && <Notice tone="amber">{d!.unansweredQuestions} customer question(s) are waiting for an answer. <Link to="/vendor/questions" className="font-semibold underline">Answer now</Link></Notice>}
      <Card title="Open opportunities for you" className="mt-6" actions={<Link to="/vendor/opportunities" className="text-xs font-semibold text-brand-700">View all</Link>}>
        {opps.data?.items.length ? <ul className="divide-y text-sm">{opps.data.items.map((o) => <li key={o.id}><Link to={`/vendor/opportunities/${o.id}`} className="flex items-center justify-between gap-2 py-2.5 hover:text-brand-700"><span className="truncate"><b>{o.reference}</b> · {o.title}</span><span className="flex shrink-0 items-center gap-2">{o.myBidStatus ? <StatusBadge status={o.myBidStatus} /> : o.eligible ? <span className="text-xs text-brand-700">Quote now</span> : null}<StatusBadge status={o.status} /></span></Link></li>)}</ul> : <Empty title="No open opportunities right now" />}
      </Card>
    </div>
  );
}

// What an account can do, shown to its owner and to administrators.
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { sellLabel } from './layout';
import { Badge, Card } from './ui';
import type { CapabilityState } from '@shared/accounts';

const CAP: Record<CapabilityState, { text: string; color: 'green' | 'amber' | 'red' | 'gray' }> = {
  ACTIVE: { text: 'Active', color: 'green' }, UNAVAILABLE: { text: 'Not available', color: 'gray' }, NOT_APPLIED: { text: 'Not applied', color: 'gray' }, SUBMITTED: { text: 'Submitted', color: 'amber' },
  UNDER_REVIEW: { text: 'Under review', color: 'amber' }, ADDITIONAL_DOCUMENTS_REQUIRED: { text: 'Documents required', color: 'amber' }, REJECTED: { text: 'Rejected', color: 'red' }, SUSPENDED: { text: 'Suspended', color: 'red' },
};
export const CapabilityBadge = ({ status }: { status: CapabilityState }) => <Badge color={CAP[status].color}>{CAP[status].text}</Badge>;

export function CapabilityList() {
  const { account } = useAuth();
  if (!account) return null;
  return (
    <Card title="What this account can do">
      <ul className="divide-y text-sm">{account.capabilities.map((c) => (
        <li key={c.key} className="flex items-start justify-between gap-3 py-2"><span><b className="text-navy-900">{c.label}</b><span className="block text-xs text-slate-500">{c.hint}</span>{c.reason && <span className="block text-xs text-amber-700">{c.reason}</span>}</span><CapabilityBadge status={c.status} /></li>))}</ul>
      {!account.seller.open && <Link to="/account/sell" className="mt-3 inline-block text-sm font-semibold text-brand-700">{sellLabel(account)}</Link>}
    </Card>
  );
}

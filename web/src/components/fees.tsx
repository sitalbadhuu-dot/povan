// Shows the platform fees that apply to an action, read from the public settings, before the user confirms it.
import { useAuth } from '../lib/auth';
import { money } from '../lib/format';

type Kind = 'listing' | 'requirement' | 'bid';

export function FeeNotice({ kind, amount }: { kind: Kind; amount?: number }) {
  const { config } = useAuth();
  const f = config?.fees;
  if (!f) return null;
  const lines: string[] = [];
  if (kind === 'listing') {
    if (f.listingFee > 0) lines.push(`Listing fee: ${money(f.listingFee)} per product.`);
    if ((config?.commissionPercent ?? 0) > 0) lines.push(`Marketplace commission: ${config!.commissionPercent}% of each delivered order.`);
    if (f.sellerSubscriptionMonthly > 0) lines.push(`Seller subscription: ${money(f.sellerSubscriptionMonthly)} per month.`);
  }
  if (kind === 'requirement' && f.procurementServiceFeePercent > 0) {
    lines.push(`Procurement service fee: ${f.procurementServiceFeePercent}% of the awarded value${amount ? ` (about ${money((amount * f.procurementServiceFeePercent) / 100)} on your estimate)` : ''}.`);
  }
  if (kind === 'bid') {
    if (f.awardFeePercent > 0) lines.push(`Award fee: ${f.awardFeePercent}% of the purchase-order value if you win${amount ? ` (${money((amount * f.awardFeePercent) / 100)} on this quotation)` : ''}.`);
    if (f.vendorSubscriptionMonthly > 0) lines.push(`Vendor subscription: ${money(f.vendorSubscriptionMonthly)} per month.`);
  }
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
      <p className="font-semibold text-navy-900">Platform fees</p>
      {lines.length ? <ul className="mt-1 list-disc pl-4">{lines.map((l) => <li key={l}>{l}</li>)}</ul> : <p className="mt-1">No platform fee applies to this.</p>}
    </div>
  );
}

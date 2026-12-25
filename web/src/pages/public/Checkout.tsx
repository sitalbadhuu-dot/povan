import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, Info } from 'lucide-react';
import { api } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { money, newKey } from '../../lib/format';
import { Button, Card, ErrorBox, Field, Input, Notice, PageHeader } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import { AddressForm } from '../account/Account';
import { Summary, type CartView } from './Cart';
import { formatAddress } from '@shared/nepal';
import type { Order, PaymentMethodCode } from '@shared/types';

interface PaymentInit { instructions: string; form?: { action: string; fields: Record<string, string> }; redirectUrl?: string }

/** Hands off to the gateway. The order is only marked paid after the server verifies the payment with the gateway. */
function submitGatewayForm(form: NonNullable<PaymentInit['form']>) {
  const el = document.createElement('form');
  el.method = 'POST';
  el.action = form.action;
  for (const [k, v] of Object.entries(form.fields)) {
    const input = document.createElement('input');
    input.type = 'hidden'; input.name = k; input.value = v;
    el.appendChild(input);
  }
  document.body.appendChild(el);
  el.submit();
}

export default function Checkout() {
  const { user, config } = useAuth();
  const [delivery, setDelivery] = useState<'STANDARD' | 'EXPRESS' | 'PICKUP'>('STANDARD');
  const { data: cart, loading, reload } = useApi<CartView>(`/cart?delivery=${delivery}`);
  const [addressId, setAddressId] = useState(user?.addresses.find((a) => a.isDefault)?.id ?? user?.addresses[0]?.id ?? '');
  const [payment, setPayment] = useState<PaymentMethodCode>('COD');
  const [instructions, setInstructions] = useState('');
  const [done, setDone] = useState<{ orders: Order[]; payment: PaymentInit } | null>(null);
  const idem = useMemo(() => newKey(), []);
  const act = useAction();
  const nav = useNavigate();

  if (done) return (
    <div className="mx-auto max-w-2xl px-4 py-16 text-center">
      <CheckCircle2 className="mx-auto h-14 w-14 text-success" />
      <h1 className="mt-4 text-[clamp(30px,3.4vw,44px)] font-bold text-navy-900">Order placed</h1>
      <p className="mt-2 text-slate-600">{done.orders.length > 1 ? `Your purchase was split into ${done.orders.length} orders, one per seller.` : 'Thank you for your order.'}</p>
      <div className="card mt-6 divide-y text-left">{done.orders.map((o) => <Link key={o.id} to={`/account/orders/${o.id}`} className="flex justify-between p-4 hover:bg-slate-50"><span className="font-semibold text-navy-900">{o.orderNumber}</span><span>{money(o.total)}</span></Link>)}</div>
      <div className="mt-4 text-left"><Notice><span className="whitespace-pre-line">{done.payment.instructions}</span></Notice></div>
      <Button className="mt-6" onClick={() => nav('/account/orders')}>View my orders</Button>
    </div>
  );
  if (loading && !cart) return <div className="wrap py-8"><Skeleton as="detail" /></div>;
  if (!cart?.items.length) return <div className="mx-auto max-w-2xl p-8"><Notice>Your cart is empty. <Link to="/shop" className="underline">Continue shopping</Link></Notice></div>;
  const methods = Object.entries(config?.paymentMethods ?? {}) as [PaymentMethodCode, { enabled: boolean; configured: boolean; label: string }][];
  const online = payment === 'ESEWA' || payment === 'KHALTI';

  return (
    <div className="wrap py-8">
      <PageHeader title="Checkout" back="/cart" />
      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <Card title="1. Delivery address">
            {user?.addresses.length ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {user.addresses.map((a) => (
                  <label key={a.id} className={`cursor-pointer rounded-lg border p-3 text-sm ${addressId === a.id ? 'border-brand-600 ring-2 ring-brand-100' : 'border-slate-200'}`}>
                    <input type="radio" name="address" className="sr-only" checked={addressId === a.id} onChange={() => setAddressId(a.id)} />
                    <p className="font-semibold text-navy-900">{a.label} · {a.fullName}</p><p className="text-slate-600">{formatAddress(a)}</p><p className="text-slate-500">{a.phone}</p>
                  </label>
                ))}
              </div>
            ) : <p className="mb-3 text-sm text-slate-500">Add a delivery address to continue.</p>}
            <details className="mt-3" open={!user?.addresses.length}><summary className="cursor-pointer text-sm font-semibold text-brand-700">Add a new address</summary><div className="mt-3"><AddressForm onSaved={(u) => setAddressId(u.addresses[u.addresses.length - 1].id)} /></div></details>
            <Field label="Delivery instructions for this order (optional)" className="mt-4"><Input value={instructions} maxLength={300} onChange={(e) => setInstructions(e.target.value)} placeholder="e.g. Call 30 minutes before arrival" /></Field>
          </Card>
          <Card title="2. Delivery method">
            <div className="grid gap-3 sm:grid-cols-3">
              {([['STANDARD', 'Standard', '2–4 business days', config?.shipping?.standard], ['EXPRESS', 'Express', 'Next business day where available', config?.shipping?.express], ['PICKUP', 'Pickup', 'Collect from the seller', 0]] as const).map(([id, t, d, fee]) => (
                <label key={id} className={`cursor-pointer rounded-lg border p-3 text-sm ${delivery === id ? 'border-brand-600 ring-2 ring-brand-100' : 'border-slate-200'}`}>
                  <input type="radio" name="delivery" className="sr-only" checked={delivery === id} onChange={() => setDelivery(id)} />
                  <p className="font-semibold text-navy-900">{t}</p><p className="text-slate-500">{d}</p>
                  {fee !== undefined && <p className="mt-1 text-xs font-medium text-slate-600">{fee ? `${money(fee)} per seller` : 'Free'}</p>}
                </label>
              ))}
            </div>
            {Boolean(config?.shipping?.freeOver) && delivery === 'STANDARD' && <p className="mt-2 text-xs text-slate-500">Standard delivery is free on seller orders over {money(config!.shipping!.freeOver)}.</p>}
          </Card>
          <Card title="3. Payment">
            <div className="space-y-2">
              {methods.map(([id, m]) => (
                <label key={id} className={`flex items-center gap-3 rounded-lg border p-3 text-sm ${!m.enabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'} ${payment === id ? 'border-brand-600 ring-2 ring-brand-100' : 'border-slate-200'}`}>
                  <input type="radio" name="payment" disabled={!m.enabled} checked={payment === id} onChange={() => setPayment(id)} />
                  <span className="font-medium text-navy-900">{m.label}</span>
                  {!m.configured && <span className="ml-auto text-xs text-slate-500">Not available yet</span>}
                </label>
              ))}
            </div>
            {online && <p className="mt-3 flex items-start gap-2 text-xs text-slate-500"><Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />You will be sent to {payment === 'ESEWA' ? 'eSewa' : 'Khalti'} to pay. Your order is marked paid only after we confirm the payment with {payment === 'ESEWA' ? 'eSewa' : 'Khalti'}. If the payment is not completed within {config?.onlinePaymentExpiryMinutes ?? 30} minutes, the order is cancelled and the items are released.</p>}
          </Card>
        </div>
        <div>
          <Summary cart={cart}>
            {payment === 'COD' && Boolean(cart.codCharge) && <div className="mt-2 flex justify-between text-sm"><span className="text-slate-500">Cash on delivery charge{cart.vendorCount > 1 ? ` (${cart.vendorCount} × ${money(cart.codCharge!)})` : ''}</span><span>{money(cart.codCharge! * cart.vendorCount)}</span></div>}
            <p className="mt-3 text-xs text-slate-500">Listed prices exclude VAT. VAT (normally {config?.vatPercent ?? 13}%) is added per item at the rate the seller set, as shown above. No other platform fee is charged to shoppers.</p>
            <ErrorBox message={act.error} />
            <Button className="mt-4 w-full" size="lg" variant="red" busy={act.busy} disabled={!addressId} onClick={async () => {
              const r = await act.run(() => api.post<{ orders: Order[]; payment: PaymentInit }>('/orders/checkout', { addressId, deliveryMethod: delivery, paymentMethod: payment, deliveryInstructions: instructions || undefined, idempotencyKey: idem }));
              if (!r) { reload(); return; } // the coupon, stock or prices may have changed: show the current total
              if (r.payment.form) return submitGatewayForm(r.payment.form);
              if (r.payment.redirectUrl) { window.location.assign(r.payment.redirectUrl); return; }
              setDone(r);
            }}>{online ? 'Continue to payment' : 'Place order'} · {money(cart.total + (payment === 'COD' ? (cart.codCharge ?? 0) * cart.vendorCount : 0))}</Button>
          </Summary>
        </div>
      </div>
    </div>
  );
}

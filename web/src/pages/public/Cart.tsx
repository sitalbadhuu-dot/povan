import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { money } from '../../lib/format';
import { ProductImage } from '../../components/product';
import { Button, Card, Empty, ErrorBox, Input, PageHeader } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import { nameOf } from '../../i18n/lang';

export interface CartView {
  couponCode: string | null; couponApplied: boolean; couponMessage?: string | null; vendorCount: number;
  items: { productId: string; variantId?: string; bulkOfferId?: string; name: string; nameNe?: string; slug: string; image?: string; vendorId: string; unitPrice: number; quantity: number; discountPercent: number; stock: number; minOrderQty?: number; retailPrice?: number; problem?: string }[];
  subtotal: number; discount: number; tax: number; shipping: number; total: number;
  /** Added to each seller order when paying cash on delivery. */
  codCharge?: number;
}

export function Summary({ cart, children }: { cart: CartView; children?: React.ReactNode }) {
  return (
    <Card title="Order summary">
      <dl className="space-y-2 text-sm">
        <div className="flex justify-between"><dt className="text-slate-500">Subtotal</dt><dd>{money(cart.subtotal)}</dd></div>
        <div className="flex justify-between"><dt className="text-slate-500">Discounts{cart.couponApplied ? ` (incl. ${cart.couponCode})` : ''}</dt><dd className="text-emerald-700">−{money(cart.discount)}</dd></div>
        <div className="flex justify-between"><dt className="text-slate-500">VAT</dt><dd>{money(cart.tax)}</dd></div>
        <div className="flex justify-between"><dt className="text-slate-500">Shipping{cart.vendorCount > 1 ? ` (${cart.vendorCount} shipments)` : ''}</dt><dd>{cart.shipping ? money(cart.shipping) : 'Free'}</dd></div>
        <div className="flex justify-between border-t pt-2 text-base font-bold text-navy-900"><dt>Total</dt><dd>{money(cart.total)}</dd></div>
      </dl>
      <p className="mt-2 text-xs text-slate-500">Totals are calculated by the server from current prices.</p>
      {children}
    </Card>
  );
}

export default function Cart() {
  const { data: cart, loading, error, reload } = useApi<CartView>('/cart');
  const [code, setCode] = useState('');
  const act = useAction();
  const nav = useNavigate();
  const setQty = (i: CartView['items'][number], quantity: number) => act.run(async () => { await api.put('/cart/items', { productId: i.productId, variantId: i.variantId, bulkOfferId: i.bulkOfferId, quantity }); await reload(); });

  if (loading && !cart) return <div className="wrap py-8"><Skeleton as="detail" /></div>;
  return (
    <div className="wrap py-8">
      <PageHeader title="Your cart" />
      <ErrorBox message={error} onRetry={reload} /><ErrorBox message={act.error} />
      {!cart?.items.length ? <Empty title="Your cart is empty"><Link to="/shop" className="font-semibold text-brand-700">Continue shopping</Link></Empty> : (
        <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
          <div className="card divide-y">
            {cart.items.map((i) => (
              <div key={i.productId + (i.variantId ?? '') + (i.bulkOfferId ?? '')} className="flex flex-wrap gap-4 p-4 sm:flex-nowrap">
                <ProductImage product={{ id: i.productId, images: i.image ? [i.image] : [], categoryId: '', name: i.name }} className="h-20 w-24 shrink-0 rounded-lg" />
                <div className="min-w-0 flex-1 basis-40">
                  <Link to={`/product/${i.slug}`} className="font-semibold text-navy-900 hover:text-brand-700">{nameOf(i)}</Link>
                  <p className="text-sm text-slate-500">{money(i.unitPrice)} each{i.discountPercent ? ` · ${i.discountPercent}% off` : ''}</p>
                  {i.bulkOfferId && !i.problem && <p className="text-xs font-medium text-success">Agreed bulk price for {i.quantity}. The quantity is fixed by the offer.</p>}
                  {!i.bulkOfferId && (i.minOrderQty ?? 1) > 1 && <p className="text-xs text-slate-500">Minimum order: {i.minOrderQty}</p>}
                  {!i.bulkOfferId && i.retailPrice !== undefined && i.unitPrice < i.retailPrice * (1 - i.discountPercent / 100) - 0.01 && <p className="text-xs font-medium text-success">Bulk price applied</p>}
                  {i.problem && <p className="text-sm font-medium text-rose-600">{i.problem}</p>}
                </div>
                <div className="ml-auto flex items-center gap-2">
                  {i.bulkOfferId ? <span className="w-20 text-center text-sm font-semibold">{i.quantity}</span> : <Input type="number" min={i.minOrderQty ?? 1} max={i.stock} value={i.quantity} onChange={(e) => setQty(i, Math.max(i.minOrderQty ?? 1, Number(e.target.value)))} className="w-20" aria-label={`Quantity of ${i.name}`} />}
                  <Button variant="ghost" aria-label="Remove" onClick={() => setQty(i, 0)}><Trash2 className="h-4 w-4" /></Button>
                </div>
              </div>
            ))}
          </div>
          <div className="space-y-4">
            <Card title="Coupon">
              <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (await act.run(() => api.post('/cart/coupon', { code }))) setCode(''); reload(); }}>
                <Input placeholder={cart.couponCode ?? 'e.g. WELCOME10'} value={code} onChange={(e) => setCode(e.target.value)} aria-label="Coupon code" />
                <Button variant="secondary" busy={act.busy}>Apply</Button>
              </form>
              {cart.couponCode && <p className="mt-2 text-xs text-slate-500">{cart.couponApplied ? `${cart.couponCode} applied.` : cart.couponMessage ?? `${cart.couponCode} is not applied.`} <button className="underline" onClick={async () => { await act.run(() => api.post('/cart/coupon', { code: '' })); reload(); }}>Remove</button></p>}
            </Card>
            <Summary cart={cart}><Button className="mt-4 w-full" size="lg" variant="red" disabled={cart.items.some((i) => i.problem)} onClick={() => nav('/checkout')}>Proceed to checkout</Button></Summary>
          </div>
        </div>
      )}
    </div>
  );
}

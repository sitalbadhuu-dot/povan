import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardList, Heart, MapPin, ShoppingBag, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { date, money } from '../../lib/format';
import { ProductCard, recentlyViewedIds } from '../../components/product';
import { Button, Card, Empty, ErrorBox, Field, Input, Notice, PageHeader, Spinner, Stat, StatusBadge, useConfirm, useToast } from '../../components/ui';
import type { Order, Paginated, Product, PublicUser, Requirement, Review } from '@shared/types';
import { ROLE_LABELS } from '@shared/roles';
import { formatAddress } from '@shared/nepal';
import { LocationFields } from '../../components/nepal';

export function VerifyBanner() {
  const { user } = useAuth();
  const [link, setLink] = useState<string | null>(null);
  const act = useAction();
  if (!user || user.emailVerified) return null;
  return (
    <Notice tone="amber">
      Verify your email to submit requirements, bids or vendor applications.{' '}
      <button className="font-semibold underline" disabled={act.busy} onClick={async () => { const r = await act.run(() => api.post<{ devVerificationLink?: string }>('/auth/resend-verification')); if (r) setLink(r.devVerificationLink ?? ''); }}>Resend link</button>
      {link && <> · <a className="font-semibold underline" href={link}>Open dev verification link</a></>}
      {link === '' && ' · Sent.'}
    </Notice>
  );
}

export function AccountOverview() {
  const { user } = useAuth();
  const orders = useApi<Paginated<Order>>('/orders?pageSize=5');
  const reqs = useApi<Paginated<Requirement & { bidCount: number }>>('/requirements?pageSize=5');
  return (
    <div>
      <PageHeader title={`Welcome, ${user?.name.split(' ')[0]}`} subtitle={user?.roles.map((r) => ROLE_LABELS[r]).join(' · ')} actions={<Link to="/procurement/new"><Button variant="accent">Post a purchase requirement</Button></Link>} />
      <VerifyBanner />
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Orders" value={orders.data?.total ?? '—'} icon={<ShoppingBag className="h-5 w-5" />} />
        <Stat label="Requirements" value={reqs.data?.total ?? '—'} icon={<ClipboardList className="h-5 w-5" />} />
        <Stat label="Wishlist" value={user?.wishlist.length ?? 0} icon={<Heart className="h-5 w-5" />} />
        <Stat label="Addresses" value={user?.addresses.length ?? 0} icon={<MapPin className="h-5 w-5" />} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card title="Recent orders" actions={<Link to="/account/orders" className="text-xs font-semibold text-brand-700">View all</Link>}>
          {orders.loading ? <Spinner /> : orders.data?.items.length ? (
            <ul className="divide-y text-sm">{orders.data.items.map((o) => <li key={o.id}><Link to={`/account/orders/${o.id}`} className="flex items-center justify-between py-2 hover:text-brand-700"><span><b>{o.orderNumber}</b> · {date(o.createdAt)}</span><span className="flex items-center gap-2">{money(o.total)}<StatusBadge status={o.status} /></span></Link></li>)}</ul>
          ) : <Empty title="No orders yet"><Link to="/shop" className="text-brand-700">Start shopping</Link></Empty>}
        </Card>
        <Card title="My purchase requirements" actions={<Link to="/procurement/requirements" className="text-xs font-semibold text-brand-700">View all</Link>}>
          {reqs.loading ? <Spinner /> : reqs.data?.items.length ? (
            <ul className="divide-y text-sm">{reqs.data.items.map((r) => <li key={r.id}><Link to={`/procurement/requirements/${r.id}`} className="flex items-center justify-between gap-2 py-2 hover:text-brand-700"><span className="truncate"><b>{r.reference}</b> · {r.title}</span><span className="flex shrink-0 items-center gap-2 text-xs">{r.bidCount} bids<StatusBadge status={r.status} /></span></Link></li>)}</ul>
          ) : <Empty title="No requirements yet">Post what you need and let verified vendors quote.</Empty>}
        </Card>
      </div>
    </div>
  );
}

export function Wishlist() {
  const { user, setUser } = useAuth();
  const ids = user?.wishlist ?? [];
  const { data, loading } = useApi<Paginated<Product>>(ids.length ? `/products?ids=${ids.join(',')}&pageSize=50` : null);
  return (
    <div>
      <PageHeader title="Wishlist" />
      {!ids.length ? <Empty title="Your wishlist is empty"><Link to="/shop" className="text-brand-700">Browse products</Link></Empty> : loading ? <Spinner /> : (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">{data?.items.map((p) => <ProductCard key={p.id} p={p} wished onWish={async () => { const r = await api.post<{ user: PublicUser }>(`/auth/me/wishlist/${p.id}`); setUser(r.user); }} />)}</div>
      )}
    </div>
  );
}

export function AddressForm({ onSaved }: { onSaved?: (u: PublicUser) => void }) {
  const { setUser, user } = useAuth();
  const blank = { label: 'Home', fullName: user?.name ?? '', phone: user?.phone ?? '', province: '', district: '', municipality: '', ward: '' as number | '', street: '', landmark: '', instructions: '', country: 'Nepal', isDefault: false };
  const [f, setF] = useState(blank);
  const act = useAction();
  const toast = useToast();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: k === 'isDefault' ? e.target.checked : e.target.value });
  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={async (e) => {
      e.preventDefault();
      const body = { ...f, ward: f.ward === '' ? undefined : f.ward, landmark: f.landmark || undefined, instructions: f.instructions || undefined };
      const r = await act.run(() => api.post<{ user: PublicUser }>('/auth/me/addresses', body));
      if (r) { setUser(r.user); setF(blank); toast('Address saved'); onSaved?.(r.user); }
    }}>
      <Field label="Label" error={act.fieldErrors.label}><Input value={f.label} onChange={set('label')} placeholder="Home, Office…" /></Field>
      <Field label="Full name" error={act.fieldErrors.fullName}><Input value={f.fullName} onChange={set('fullName')} /></Field>
      <Field label="Mobile number" error={act.fieldErrors.phone} hint="e.g. 98XXXXXXXX"><Input value={f.phone} onChange={set('phone')} inputMode="tel" /></Field>
      <LocationFields value={f} onChange={(v) => setF({ ...f, ...v })} errors={act.fieldErrors} />
      <Field label="Street / tole" error={act.fieldErrors.street}><Input value={f.street} onChange={set('street')} /></Field>
      <Field label="Landmark (optional)"><Input value={f.landmark} onChange={set('landmark')} /></Field>
      <Field label="Delivery instructions (optional)" className="sm:col-span-2"><Input value={f.instructions} onChange={set('instructions')} placeholder="Gate code, best time to call…" /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.isDefault} onChange={set('isDefault')} />Make default</label>
      <div className="sm:col-span-2"><ErrorBox message={act.error} /><Button busy={act.busy} className="mt-2">Save address</Button></div>
    </form>
  );
}
export function Addresses() {
  const { user, setUser } = useAuth();
  const { confirm, dialog } = useConfirm();
  return (
    <div>
      <PageHeader title="Delivery addresses" />
      <div className="grid gap-4 md:grid-cols-2">
        {user?.addresses.map((a) => (
          <div key={a.id} className="card flex justify-between p-4 text-sm">
            <div><p className="font-semibold text-navy-900">{a.label}{a.isDefault && <span className="ml-2 text-xs text-brand-700">Default</span>}</p><p>{a.fullName} · {a.phone}</p><p className="text-slate-500">{formatAddress(a)}</p>{a.instructions && <p className="text-xs text-slate-400">Note: {a.instructions}</p>}</div>
            <Button variant="ghost" aria-label="Delete address" onClick={async () => { if (await confirm({ title: 'Delete address?', body: `${a.label}: ${formatAddress(a)}`, danger: true, confirmLabel: 'Delete' })) { const r = await api.delete<{ user: PublicUser }>(`/auth/me/addresses/${a.id}`); setUser(r.user); } }}><Trash2 className="h-4 w-4" /></Button>
          </div>
        ))}
      </div>
      <Card title="Add address" className="mt-6"><AddressForm /></Card>
      {dialog}
    </div>
  );
}

export function Profile() {
  const { user, setUser, logout } = useAuth();
  const [f, setF] = useState({ name: user?.name ?? '', phone: user?.phone ?? '' });
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader title="Profile & security" />
      <VerifyBanner />
      <Card title="Profile">
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); const r = await act.run(() => api.patch<{ user: PublicUser }>('/auth/me', f)); if (r) { setUser(r.user); toast('Profile updated'); } }}>
          <Field label="Email"><Input value={user?.email} disabled /></Field>
          <Field label="Name" error={act.fieldErrors.name}><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Mobile number"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <ErrorBox message={act.error} />
          <Button busy={act.busy}>Save</Button>
        </form>
      </Card>
      <Card title="Sessions">
        <p className="mb-3 text-sm text-slate-600">Signed in on a shared computer? Sign out everywhere to revoke every active session.</p>
        <Button variant="secondary" onClick={async () => { if (await confirm({ title: 'Sign out of all devices?', body: 'You will need to sign in again on every device.' })) { await api.post('/auth/logout-all'); await logout(); } }}>Sign out of all devices</Button>
        <p className="mt-3 text-sm"><Link to="/forgot-password" className="text-brand-700">Change password</Link></p>
      </Card>
      {dialog}
    </div>
  );
}

export function MyReviews() {
  const { data, loading, error } = useApi<(Review & { productName?: string; productSlug?: string })[]>('/my/reviews');
  return (
    <div>
      <PageHeader title="My reviews" subtitle="Reviews can only be written for products you bought and received." />
      <ErrorBox message={error} />
      {loading ? <Spinner /> : !data?.length ? <Empty title="No reviews yet">After an order is delivered, open the product page to rate it.</Empty> : (
        <div className="space-y-3">{data.map((r) => (
          <div key={r.id} className="card p-4 text-sm">
            <div className="flex items-center justify-between gap-2"><Link to={`/product/${r.productSlug}`} className="font-semibold text-navy-900 hover:text-brand-700">{r.productName ?? 'Product'}</Link><span className="text-xs text-slate-500">{date(r.createdAt)}</span></div>
            <p className="mt-1 text-amber-500" aria-label={`${r.rating} out of 5`}>{'★'.repeat(r.rating)}<span className="text-slate-300">{'★'.repeat(5 - r.rating)}</span></p>
            <p className="mt-1 text-slate-700">{r.comment}</p>
          </div>
        ))}</div>
      )}
    </div>
  );
}
export function RecentlyViewed() {
  const ids = recentlyViewedIds();
  const { data, loading } = useApi<Paginated<Product>>(ids.length ? `/products?ids=${ids.join(',')}&pageSize=12` : null);
  return (
    <div>
      <PageHeader title="Recently viewed" subtitle="Stored in this browser only." actions={ids.length > 0 && <Button variant="secondary" onClick={() => { localStorage.removeItem('by_recent'); window.location.reload(); }}>Clear</Button>} />
      {!ids.length ? <Empty title="Nothing viewed yet"><Link to="/shop" className="text-brand-700">Browse products</Link></Empty> : loading ? <Spinner /> : (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">{ids.map((id) => data?.items.find((p) => p.id === id)).filter(Boolean).map((p) => <ProductCard key={p!.id} p={p!} />)}</div>
      )}
    </div>
  );
}
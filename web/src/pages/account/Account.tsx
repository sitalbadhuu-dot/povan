import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Heart, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { date } from '../../lib/format';
import { ProductCard, useWishlist } from '../../components/product';
import { Button, Card, cx, Empty, ErrorBox, Field, Input, Notice, PageHeader, useConfirm, useToast } from '../../components/ui';
import { Skeleton } from '../../components/skeleton';
import type { CardProduct, Paginated, Product, PublicUser, Review } from '@shared/types';
import { formatAddress } from '@shared/nepal';
import { LocationFields } from '../../components/nepal';
import { ChangePasswordCard } from '../../components/password';
import { CapabilityList } from '../../components/capabilities';

/** Tells people what is still open on their account: approval by an admin, or a verified email. Neither stops them from shopping. */
export function AccountBanner() {
  const { user, resendVerification } = useAuth();
  const [link, setLink] = useState<string | null>(null);
  const act = useAction();
  if (user?.status === 'PENDING') return <Notice>An admin is still checking your account. You can already shop and post requirements. Selling and organizations open once you are approved.</Notice>;
  if (!user || user.emailVerified) return null;
  return (
    <Notice tone="amber">
      Please verify your email address, so order updates and password links reach you.{' '}
      <button className="font-semibold underline" disabled={act.busy} onClick={async () => { const r = await act.run(resendVerification); if (r) setLink(r.devVerificationLink ?? ''); }}>Resend link</button>
      {link && <> · <a className="font-semibold underline" href={link}>Open dev verification link</a></>}
      {link === '' && ' · Sent.'}
    </Notice>
  );
}

const wishGrid = 'md:grid-cols-3 xl:grid-cols-4';
const WishGrid = ({ items }: { items: CardProduct[] }) => <div className={cx('grid grid-cols-2 gap-x-[22px] gap-y-[34px]', wishGrid)}>{items.map((p) => <ProductCard key={p.id} p={p} />)}</div>;

export function Wishlist() {
  const { ids } = useWishlist();
  const { data, loading, error, reload } = useApi<Paginated<Product>>(ids.length ? `/products?ids=${ids.join(',')}&pageSize=50` : null);
  return (
    <div>
      <PageHeader title="Wishlist" />
      <ErrorBox message={error} onRetry={reload} />
      {!ids.length ? <Empty title="Your wishlist is empty"><Link to="/shop" className="text-brand-700">Browse products</Link></Empty> : loading ? <Skeleton as="products" n={8} className={wishGrid} /> : <WishGrid items={data?.items.filter((p) => ids.includes(p.id)) ?? []} />}
    </div>
  );
}

/** The wishlist of someone who is not signed in: kept in this browser, shown from the public product cards. */
export function VisitorWishlist() {
  const { user } = useAuth();
  const { ids } = useWishlist();
  const { data, loading, error, reload } = useApi<CardProduct[]>(!user && ids.length ? `/home/products?ids=${ids.join(',')}` : null);
  if (user) return <Navigate to="/account/wishlist" replace />;
  return (
    <div className="wrap py-8">
      <PageHeader title="Wishlist" subtitle="Saved in this browser only. Log in to keep it and to order." actions={<><Link to="/login?next=/wishlist" className="btn">Log in</Link><Link to="/register" className="btn btn-line">Create an account</Link></>} />
      <ErrorBox message={error} onRetry={reload} />
      {!ids.length ? <Empty title="Your wishlist is empty" icon={<Heart className="h-6 w-6" />}>Tap the heart on a product to save it here. <Link to="/" className="font-semibold text-brand-700">Go to the homepage</Link></Empty> : loading ? <Skeleton as="products" n={4} className={wishGrid} /> : <WishGrid items={data?.filter((p) => ids.includes(p.id)) ?? []} />}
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
  const { user, config, setUser, logout } = useAuth();
  const [f, setF] = useState({ name: user?.name ?? '', phone: user?.phone ?? '' });
  const act = useAction();
  const toast = useToast();
  const { confirm, dialog } = useConfirm();
  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader title="Profile & settings" />
      <AccountBanner />
      <Card title="Profile">
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); const r = await act.run(() => api.patch<{ user: PublicUser }>('/auth/me', f)); if (r) { setUser(r.user); toast('Profile updated'); } }}>
          <Field label="Email"><Input value={user?.email} disabled /></Field>
          <Field label="Name" error={act.fieldErrors.name}><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Mobile number"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <ErrorBox message={act.error} />
          <Button busy={act.busy}>Save</Button>
        </form>
      </Card>
      {config?.authMode === 'local' && <ChangePasswordCard />}
      <CapabilityList />
      <Card title="Sessions">
        <p className="mb-3 text-sm text-slate-600">Signed in on a shared computer? Sign out everywhere to revoke every active session.</p>
        <Button variant="secondary" onClick={async () => { if (await confirm({ title: 'Sign out of all devices?', body: 'You will need to sign in again on every device.' })) { await api.post('/auth/logout-all'); await logout(); } }}>Sign out of all devices</Button>
        <p className="mt-3 text-sm"><Link to="/forgot-password" className="text-brand-700">Forgot password?</Link></p>
      </Card>
      {dialog}
    </div>
  );
}

export function MyReviews() {
  const { data, loading, error, reload } = useApi<(Review & { productName?: string; productSlug?: string })[]>('/my/reviews');
  return (
    <div>
      <PageHeader title="My reviews" subtitle="Reviews can only be written for products you bought and received." />
      <ErrorBox message={error} onRetry={reload} />
      {loading ? <Skeleton as="rows" /> : !data?.length ? <Empty title="No reviews yet">After an order is delivered, open the product page to rate it.</Empty> : (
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

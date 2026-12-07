import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BadgeCheck, ChevronLeft, ChevronRight, Clock, FileCheck2, Gavel, Lock, MapPin, Scale, ShieldCheck, Star, Truck } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { ProductCard, recentlyViewedIds } from '../../components/product';
import { Badge, Spinner, cx } from '../../components/ui';
import type { Brand, Category, Paginated, Product, Vendor } from '@shared/types';

type P = Product & { vendorName?: string };
const TONES = { navy: 'from-navy-950 via-navy-900 to-navy-700', blue: 'from-brand-700 via-brand-600 to-brand-500', red: 'from-accent-700 via-accent-600 to-accent-500' };

function Banners() {
  const { config } = useAuth();
  const banners = config?.banners ?? [];
  const [i, setI] = useState(0);
  useEffect(() => { if (banners.length < 2) return; const t = setInterval(() => setI((x) => (x + 1) % banners.length), 7000); return () => clearInterval(t); }, [banners.length]);
  const b = banners[i];
  return (
    <section className={cx('relative overflow-hidden bg-gradient-to-br text-white', TONES[b?.tone ?? 'navy'])}>
      <div className="relative mx-auto grid max-w-[1400px] items-center gap-10 px-4 py-14 lg:grid-cols-[1.3fr_1fr] lg:py-20">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-medium"><ShieldCheck className="h-3.5 w-3.5" />Verified sellers · Sealed bidding · Nepal-wide delivery</span>
          <h1 className="mt-5 text-3xl leading-tight font-extrabold tracking-tight sm:text-5xl">{b?.title ?? 'Shop online, or let suppliers compete for your bulk order.'}</h1>
          <p className="mt-4 max-w-xl text-lg text-white/80">{b?.subtitle ?? config?.tagline}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to={b?.ctaLink ?? '/shop'} className="inline-flex items-center gap-2 rounded-lg bg-white px-6 py-3 text-sm font-bold text-navy-900 shadow-lg hover:bg-brand-50">{b?.ctaLabel ?? 'Shop now'}<ArrowRight className="h-4 w-4" /></Link>
            <Link to="/procurement/new" className="inline-flex items-center gap-2 rounded-lg bg-accent-600 px-6 py-3 text-sm font-bold tracking-wide uppercase shadow-lg hover:bg-accent-700"><Gavel className="h-4 w-4" />Post a requirement</Link>
          </div>
          {banners.length > 1 && (
            <div className="mt-8 flex items-center gap-2">
              <button aria-label="Previous banner" onClick={() => setI((i - 1 + banners.length) % banners.length)} className="rounded-full bg-white/10 p-1.5 hover:bg-white/20"><ChevronLeft className="h-4 w-4" /></button>
              {banners.map((x, k) => <button key={x.id} aria-label={`Banner ${k + 1}`} onClick={() => setI(k)} className={cx('h-2 rounded-full transition-all', k === i ? 'w-6 bg-white' : 'w-2 bg-white/40')} />)}
              <button aria-label="Next banner" onClick={() => setI((i + 1) % banners.length)} className="rounded-full bg-white/10 p-1.5 hover:bg-white/20"><ChevronRight className="h-4 w-4" /></button>
            </div>
          )}
        </div>
        <div className="hidden rounded-2xl border border-white/10 bg-white/5 p-6 shadow-2xl backdrop-blur lg:block">
          <p className="text-xs font-semibold tracking-wider text-white/70 uppercase">Bulk procurement in 4 steps</p>
          <ol className="mt-4 space-y-4">
            {([[FileCheck2, 'Post your requirement', 'Items, quantity, specifications, delivery and deadline.'], [BadgeCheck, 'Matched suppliers quote', 'Verified suppliers in your category and area are invited.'], [Lock, 'Sealed quotations', 'Suppliers never see each other’s prices.'], [Scale, 'Compare and award', 'Shortlist, negotiate, award and issue a purchase order.']] as const).map(([I, t, d]) => (
              <li key={t} className="flex gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/10"><I className="h-5 w-5" /></span><div><p className="font-semibold">{t}</p><p className="text-sm text-white/70">{d}</p></div></li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

function Row({ title, link, data, loading }: { title: string; link: string; data?: P[]; loading: boolean }) {
  if (!loading && !data?.length) return null;
  return (
    <section>
      <div className="mb-4 flex items-end justify-between"><h2 className="text-xl font-bold text-navy-900">{title}</h2><Link to={link} className="text-sm font-semibold text-brand-700">View all →</Link></div>
      {loading ? <Spinner /> : <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">{data!.map((p) => <ProductCard key={p.id} p={p} />)}</div>}
    </section>
  );
}

type PublicVendor = Pick<Vendor, 'id' | 'businessName' | 'slug' | 'district' | 'province' | 'rating' | 'ratingCount' | 'vendorType'>;

export default function Home() {
  const best = useApi<Paginated<P>>('/products?sort=popular&pageSize=8');
  const fresh = useApi<Paginated<P>>('/products?sort=newest&pageSize=4');
  const offers = useApi<Paginated<P>>('/products?onSale=1&sort=discount&pageSize=4');
  const featured = useApi<Paginated<P>>('/products?featured=1&pageSize=4');
  const cats = useApi<Category[]>('/categories');
  const brands = useApi<Brand[]>('/brands');
  const sellers = useApi<PublicVendor[]>('/vendors/directory');
  const recentIds = recentlyViewedIds();
  const recent = useApi<Paginated<P>>(recentIds.length ? `/products?ids=${recentIds.slice(0, 8).join(',')}&pageSize=8` : null);
  const tops = (cats.data ?? []).filter((c) => !c.parentId).sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));
  return (
    <div>
      <Banners />
      <section className="border-b border-slate-200 bg-white">
        <div className="mx-auto grid max-w-[1400px] grid-cols-2 gap-4 px-4 py-5 text-sm md:grid-cols-4">
          {([[ShieldCheck, 'Verified sellers and suppliers'], [Truck, 'Delivery across Nepal'], [Clock, 'Deadlines enforced by the server'], [FileCheck2, 'Every action audited']] as const).map(([I, t]) => <div key={t} className="flex items-center gap-2 text-slate-600"><I className="h-5 w-5 text-brand-600" />{t}</div>)}
        </div>
      </section>

      <div className="mx-auto max-w-[1400px] space-y-14 px-4 py-12">
        <section>
          <div className="mb-4 flex items-end justify-between"><h2 className="text-xl font-bold text-navy-900">Shop by category</h2><Link to="/categories" className="text-sm font-semibold text-brand-700">All categories →</Link></div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {tops.slice(0, 12).map((c) => (
              <Link key={c.id} to={`/shop?category=${c.id}`} className="card flex flex-col items-center gap-2 p-4 text-center text-sm font-semibold text-navy-900 transition hover:border-brand-500 hover:shadow-md">
                <span className="grid h-10 w-10 place-items-center rounded-full bg-brand-50 text-brand-700">{c.name.slice(0, 1)}</span>{c.name}
              </Link>
            ))}
          </div>
        </section>

        <Row title="Best sellers" link="/shop?sort=popular" data={best.data?.items} loading={best.loading} />

        <section className="overflow-hidden rounded-2xl bg-navy-900 p-8 text-white md:p-12">
          <div className="grid items-center gap-6 md:grid-cols-[1fr_auto]">
            <div>
              <p className="text-xs font-semibold tracking-wider text-accent-500 uppercase">Bulk procurement</p>
              <h2 className="mt-1 text-2xl font-bold">Need 10 laptops, 50 chairs or a full office fit-out?</h2>
              <p className="mt-2 max-w-2xl text-slate-300">Post one requirement. Verified suppliers send sealed quotations. Compare price, warranty and delivery side by side, then award with a purchase order.</p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row md:flex-col">
              <Link to="/procurement/new" className="rounded-lg bg-accent-600 px-6 py-3 text-center text-sm font-bold uppercase shadow hover:bg-accent-700">Post a requirement</Link>
              <Link to="/bulk-procurement" className="rounded-lg border border-white/30 px-6 py-3 text-center text-sm font-semibold hover:bg-white/10">See open requirements</Link>
            </div>
          </div>
        </section>

        <div className="grid gap-10 lg:grid-cols-2">
          <Row title="New arrivals" link="/shop?sort=newest" data={fresh.data?.items} loading={fresh.loading} />
          <Row title="Offers & discounts" link="/shop?onSale=1&sort=discount" data={offers.data?.items} loading={offers.loading} />
        </div>

        <Row title="Featured" link="/shop?featured=1" data={featured.data?.items} loading={featured.loading} />

        {Boolean(sellers.data?.length) && (
          <section>
            <div className="mb-4 flex items-end justify-between"><h2 className="text-xl font-bold text-navy-900">Verified sellers</h2><Link to="/suppliers" className="text-sm font-semibold text-brand-700">Find suppliers →</Link></div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {sellers.data!.slice(0, 4).map((v) => (
                <Link key={v.id} to={`/store/${v.slug}`} className="card flex items-center gap-3 p-4 hover:shadow-md">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-navy-900 font-bold text-white">{v.businessName.slice(0, 1)}</span>
                  <div className="min-w-0"><p className="truncate font-semibold text-navy-900">{v.businessName}</p><p className="flex items-center gap-2 text-xs text-slate-500"><span className="flex items-center gap-0.5"><MapPin className="h-3 w-3" />{v.district ?? 'Nepal'}</span>{v.rating > 0 && <span className="flex items-center gap-0.5"><Star className="h-3 w-3 fill-amber-400 text-amber-400" />{v.rating.toFixed(1)}</span>}</p></div>
                  <Badge color="green" className="ml-auto"><BadgeCheck className="h-3 w-3" /></Badge>
                </Link>
              ))}
            </div>
          </section>
        )}

        {Boolean(brands.data?.length) && (
          <section>
            <h2 className="mb-4 text-xl font-bold text-navy-900">Popular brands</h2>
            <div className="flex flex-wrap gap-2">{brands.data!.map((b) => <Link key={b.id} to={`/shop?brand=${b.id}`} className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-navy-900 hover:border-brand-500">{b.name}</Link>)}</div>
          </section>
        )}

        <Row title="Recently viewed" link="/account/recent" data={recent.data?.items} loading={recent.loading && Boolean(recentIds.length)} />
      </div>
    </div>
  );
}

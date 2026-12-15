// Public information pages: How it works, About, Help & Support, policies, categories,
// Bulk Procurement (open requirements) and Find Suppliers (verified vendor directory).
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Building2, ChevronRight, ClipboardList, FileCheck2, Gavel, Lock, Mail, MapPin, Phone, Scale, ShieldCheck, ShoppingBag, Star, Truck } from 'lucide-react';
import { useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { qs } from '../../lib/api';
import { countdown, date, label, money } from '../../lib/format';
import { PromoSlot } from '../../components/promo';
import { Badge, Button, Card, Empty, ErrorBox, Input, Pagination, Select, Spinner, StatusBadge } from '../../components/ui';
import { DISTRICTS, PROVINCES } from '@shared/nepal';
import { VENDOR_TYPES, type Category, type Paginated, type Requirement, type Vendor } from '@shared/types';

function Page({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <section className="bg-navy-900 text-white">
        <div className="mx-auto max-w-[1200px] px-4 py-10">
          <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
          {subtitle && <p className="mt-2 max-w-2xl text-slate-300">{subtitle}</p>}
        </div>
      </section>
      <div className="mx-auto max-w-[1200px] px-4 py-10">{children}</div>
    </div>
  );
}

function Steps({ items }: { items: [typeof Lock, string, string][] }) {
  return (
    <ol className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
      {items.map(([Icon, t, d], i) => (
        <li key={t} className="card p-5">
          <span className="grid h-10 w-10 place-items-center rounded-lg bg-brand-50 text-brand-700"><Icon className="h-5 w-5" /></span>
          <p className="mt-3 text-xs font-semibold tracking-wider text-slate-400 uppercase">Step {i + 1}</p>
          <p className="font-semibold text-navy-900">{t}</p>
          <p className="mt-1 text-sm text-slate-600">{d}</p>
        </li>
      ))}
    </ol>
  );
}

export function HowItWorks() {
  return (
    <Page title="How Byapari works" subtitle="Two ways to buy: shop ready-to-ship products, or post a requirement and let verified suppliers compete with quotations.">
      <h2 className="mb-4 flex items-center gap-2 text-xl font-bold text-navy-900"><ShoppingBag className="h-5 w-5 text-brand-600" />Shopping</h2>
      <Steps items={[
        [ShoppingBag, 'Find a product', 'Search or browse 18 categories. Compare prices, ratings and seller details.'],
        [BadgeCheck, 'Add to cart', 'Bulk prices apply automatically when you buy more. Orders are split per seller.'],
        [Lock, 'Pay your way', 'Cash on delivery, bank transfer, or a digital wallet where it is enabled.'],
        [Truck, 'Track delivery', 'Follow each order from confirmation to delivery and confirm when it arrives.'],
      ]} />
      <h2 className="mt-12 mb-4 flex items-center gap-2 text-xl font-bold text-navy-900"><Gavel className="h-5 w-5 text-accent-600" />Bulk procurement (reverse bidding)</h2>
      <Steps items={[
        [FileCheck2, 'Post a requirement', 'Describe items, quantity, specifications, delivery location and deadline.'],
        [BadgeCheck, 'Suppliers are matched', 'Verified suppliers in the right category and area are invited to quote.'],
        [Scale, 'Compare quotations', 'See prices, delivery time, warranty and compliance side by side. Shortlist, ask questions, negotiate.'],
        [ClipboardList, 'Award and order', 'Award the best-value quotation and issue a purchase order, then track delivery.'],
      ]} />
      <div className="mt-10 grid gap-4 md:grid-cols-2">
        <Card title="Rules that keep it fair"><ul className="list-disc space-y-1 pl-5 text-sm text-slate-600"><li>Sealed bids stay sealed until the deadline. Suppliers never see each other’s prices.</li><li>Administrators cannot edit a supplier’s quotation or the evaluation result.</li><li>Every award, rejection and negotiation round is recorded in the audit trail.</li></ul></Card>
        <Card title="Get started"><div className="flex flex-wrap gap-2"><Link to="/shop"><Button variant="secondary">Shop products</Button></Link><Link to="/procurement/new"><Button variant="red">Post a requirement</Button></Link><Link to="/account/sell"><Button>Become a seller</Button></Link></div></Card>
      </div>
    </Page>
  );
}

export function About() {
  const { config } = useAuth();
  return (
    <Page title={`About ${config?.platformName ?? 'Byapari'}`} subtitle={config?.tagline}>
      <div className="grid gap-6 md:grid-cols-3">
        <Card title="What we do"><p className="text-sm text-slate-600">Byapari connects buyers across Nepal with sellers and suppliers. Households and individuals shop online. Businesses, schools, hospitals, NGOs and offices post purchase requirements and receive competing quotations.</p></Card>
        <Card title="Who it is for"><p className="text-sm text-slate-600">Customers, individual buyers, organizations of every size, retailers, wholesalers, distributors, manufacturers and service providers in all seven provinces.</p></Card>
        <Card title="How we build trust"><p className="text-sm text-slate-600">Suppliers and organizations are verified by our team from submitted documents. Reviews come only from real purchases. Payments are confirmed with the payment provider before an order is marked paid.</p></Card>
      </div>
    </Page>
  );
}

const FAQ: [string, string][] = [
  ['How do I track my order?', 'Open My orders in your account. Each order shows its status, the courier and tracking number once the seller ships it.'],
  ['Which payment methods can I use?', 'Cash on delivery and bank transfer are available. eSewa, Khalti and other wallets appear at checkout only once they are connected.'],
  ['How do returns work?', 'Request a return from the order page within the return window shown there. The seller reviews it and our support team can help if you disagree.'],
  ['What is a purchase requirement?', 'A request for quotations. You describe what you need; verified suppliers send sealed quotations; you compare and award one.'],
  ['How do suppliers get verified?', 'Suppliers submit registration and PAN/VAT documents. Our team reviews them and may ask for more documents before approving.'],
];

export function Help() {
  const { config, user } = useAuth();
  const s = config?.support;
  return (
    <Page title="Help & Support" subtitle="Answers to common questions, and how to reach our team.">
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card title="Frequently asked questions">
          <div className="divide-y">{FAQ.map(([q, a]) => <details key={q} className="py-3"><summary className="cursor-pointer font-medium text-navy-900">{q}</summary><p className="mt-2 text-sm text-slate-600">{a}</p></details>)}</div>
        </Card>
        <div className="space-y-6">
          <Card title="Contact us">
            <ul className="space-y-2 text-sm text-slate-700">
              {s?.email && <li className="flex items-center gap-2"><Mail className="h-4 w-4 text-brand-600" /><a href={`mailto:${s.email}`} className="hover:underline">{s.email}</a></li>}
              {s?.phone && <li className="flex items-center gap-2"><Phone className="h-4 w-4 text-brand-600" />{s.phone}</li>}
              {s?.hours && <li className="text-slate-500">{s.hours}</li>}
              {!s?.email && !s?.phone && <li className="text-slate-500">Support contact details have not been published yet.</li>}
            </ul>
          </Card>
          <Card title="Open a support request">
            <p className="mb-3 text-sm text-slate-600">For order problems, complaints or disputes, open a ticket so the seller and our team can see the full history.</p>
            <Link to={user ? '/support/new' : '/login?next=/support/new'}><Button className="w-full">{user ? 'New support request' : 'Sign in to open a request'}</Button></Link>
            {user && <Link to="/support" className="mt-2 block text-center text-sm text-brand-700">View my requests</Link>}
          </Card>
        </div>
      </div>
    </Page>
  );
}

/** Policies are written by administrators in Settings. Lines starting with "## " become headings. */
export function Policy({ kind }: { kind: 'terms' | 'privacy' | 'returns' }) {
  const { config } = useAuth();
  const title = { terms: 'Terms & Conditions', privacy: 'Privacy Policy', returns: 'Return & Refund Policy' }[kind];
  const text = config?.policies?.[kind] ?? '';
  return (
    <Page title={title}>
      <article className="prose-policy card max-w-3xl p-6">
        {text.trim() ? text.split(/\n{2,}/).map((block, i) => block.startsWith('## ') ? <h2 key={i}>{block.slice(3)}</h2> : <p key={i}>{block}</p>) : <p>This policy has not been published yet.</p>}
      </article>
    </Page>
  );
}

export function Categories() {
  const { data, loading, error } = useApi<Category[]>('/categories');
  const shown = (data ?? []).filter((c) => c.active !== false);
  const tops = shown.filter((c) => !c.parentId).sort((a, b) => Number(b.featured ?? false) - Number(a.featured ?? false) || (a.sortOrder ?? 99) - (b.sortOrder ?? 99));
  return (
    <Page title="All categories" subtitle="Browse products by category, or post a bulk requirement in any of them.">
      <ErrorBox message={error} />
      {loading ? <Spinner /> : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {tops.map((c) => {
            const subs = shown.filter((s) => s.parentId === c.id).sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));
            return (
              <div key={c.id} className="card p-5">
                {c.imageFileId && <img src={`/api/files/${c.imageFileId}`} alt="" loading="lazy" className="mb-3 h-28 w-full rounded-lg object-cover" />}
                <Link to={`/shop?category=${c.id}`} className="flex items-center justify-between font-semibold text-navy-900 hover:text-brand-700">{c.name}<ChevronRight className="h-4 w-4" /></Link>
                {subs.length > 0 && <ul className="mt-2 space-y-1 text-sm">{subs.map((s) => <li key={s.id}><Link to={`/shop?category=${s.id}`} className="text-slate-600 hover:text-brand-700">{s.name}</Link></li>)}</ul>}
                <Link to={`/procurement/new?category=${c.id}`} className="mt-3 inline-block text-xs font-semibold text-accent-600">Request bulk quotation →</Link>
              </div>
            );
          })}
        </div>
      )}
    </Page>
  );
}

type PublicReq = Requirement & { categoryName?: string; buyerType: string; buyerVerified: boolean; bidCount: number | null };

export function BulkProcurement() {
  const cats = useApi<Category[]>('/categories');
  const [f, setF] = useState({ q: '', category: '', location: '', sort: 'newest' });
  const [page, setPage] = useState(1);
  const { data, loading, error } = useApi<Paginated<PublicReq>>(`/public/requirements${qs({ ...f, page, pageSize: 12 })}`);
  const { user, can, account } = useAuth();
  return (
    <Page title="Bulk Procurement" subtitle="Open purchase requirements from buyers across Nepal. Verified suppliers can submit sealed quotations.">
      <PromoSlot placement="PROCUREMENT" className="mb-6" />
      <div className="mb-6 grid gap-4 md:grid-cols-2">
        <div className="card flex items-center justify-between gap-3 p-5"><div><p className="font-semibold text-navy-900">Need to buy in bulk?</p><p className="text-sm text-slate-600">Post one requirement and receive competing quotations.</p></div><Link to="/procurement/new"><Button variant="red">Post a requirement</Button></Link></div>
        <div className="card flex items-center justify-between gap-3 p-5"><div><p className="font-semibold text-navy-900">Are you a supplier?</p><p className="text-sm text-slate-600">Get verified to quote on these opportunities.</p></div><Link to={account?.seller.open ? '/vendor/opportunities' : '/account/sell'}><Button>{account?.seller.open ? 'My opportunities' : 'Become a seller'}</Button></Link></div>
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        <Input placeholder="Search requirements" value={f.q} onChange={(e) => { setF({ ...f, q: e.target.value }); setPage(1); }} className="max-w-xs" aria-label="Search requirements" />
        <Select value={f.category} onChange={(e) => { setF({ ...f, category: e.target.value }); setPage(1); }} className="max-w-[220px]" aria-label="Category"><option value="">All categories</option>{cats.data?.filter((c) => !c.parentId && c.active !== false).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
        <Input placeholder="Location / district" value={f.location} onChange={(e) => { setF({ ...f, location: e.target.value }); setPage(1); }} className="max-w-[200px]" aria-label="Location" />
        <Select value={f.sort} onChange={(e) => setF({ ...f, sort: e.target.value })} className="max-w-[180px]" aria-label="Sort"><option value="newest">Newest</option><option value="deadline">Closing soon</option><option value="budget">Largest budget</option></Select>
      </div>
      <ErrorBox message={error} />
      {loading ? <Spinner /> : !data?.items.length ? <Empty title="No open requirements match">Try other filters, or post your own requirement.</Empty> : (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            {data.items.map((r) => (
              <div key={r.id} className="card flex flex-col p-5">
                <div className="flex items-start justify-between gap-2">
                  <div><p className="text-xs text-slate-500">{r.reference} · {r.categoryName}</p><p className="font-semibold text-navy-900">{r.title}</p></div>
                  <StatusBadge status={r.status} />
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                  <Badge color="blue">{label(r.method)}</Badge>
                  <Badge color="gray">{r.buyerType === 'INDIVIDUAL' ? 'Individual buyer' : label(r.buyerType)}</Badge>
                  {r.buyerVerified && <Badge color="green"><ShieldCheck className="h-3 w-3" />Verified organization</Badge>}
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                  <div><dt className="text-xs text-slate-500">Quantity</dt><dd>{r.items?.length ? `${r.items.length} line items` : `${r.quantity} ${r.unit}`}</dd></div>
                  <div><dt className="text-xs text-slate-500">Delivery</dt><dd className="flex items-center gap-1"><MapPin className="h-3 w-3" />{r.deliveryLocation}</dd></div>
                  <div><dt className="text-xs text-slate-500">Closes</dt><dd>{date(r.bidDeadline)} <span className="text-xs text-slate-500">({countdown(r.bidDeadline)})</span></dd></div>
                  <div><dt className="text-xs text-slate-500">Budget</dt><dd>{r.estimatedBudget ? money(r.estimatedBudget) : 'Not disclosed'}</dd></div>
                </dl>
                {r.bidCount !== null && <p className="mt-2 text-xs text-slate-500">{r.bidCount} quotation(s) received</p>}
                <div className="mt-auto pt-4"><Link to={user && can('vendor:bid') ? `/vendor/opportunities/${r.id}` : `/login?next=/vendor/opportunities/${r.id}`} className="text-sm font-semibold text-brand-700">View & quote →</Link></div>
              </div>
            ))}
          </div>
          <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </>
      )}
    </Page>
  );
}

type PublicVendor = Pick<Vendor, 'id' | 'businessName' | 'slug' | 'province' | 'district' | 'vendorType' | 'categories' | 'brands' | 'serviceAreas' | 'rating' | 'ratingCount' | 'yearsInBusiness' | 'completedContracts' | 'description' | 'sample'>;

export function FindSuppliers() {
  const cats = useApi<Category[]>('/categories');
  const [f, setF] = useState({ q: '', category: '', type: '', location: '' });
  const { data, loading, error } = useApi<PublicVendor[]>(`/vendors/directory${qs(f)}`);
  const catName = new Map((cats.data ?? []).map((c) => [c.id, c.name]));
  return (
    <Page title="Find Suppliers" subtitle="Browse suppliers verified by the Byapari team. Invite them to quote when you post a requirement.">
      <div className="mb-4 flex flex-wrap gap-2">
        <Input placeholder="Search name or brand" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} className="max-w-xs" aria-label="Search suppliers" />
        <Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} className="max-w-[220px]" aria-label="Category"><option value="">All categories</option>{cats.data?.map((c) => <option key={c.id} value={c.id}>{c.parentId ? `— ${c.name}` : c.name}</option>)}</Select>
        <Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} className="max-w-[200px]" aria-label="Supplier type"><option value="">All supplier types</option>{VENDOR_TYPES.map((t) => <option key={t} value={t}>{label(t)}</option>)}</Select>
        <Select value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} className="max-w-[200px]" aria-label="District"><option value="">Anywhere in Nepal</option>{PROVINCES.map((p) => <optgroup key={p} label={p}>{DISTRICTS[p].map((d) => <option key={d} value={d}>{d}</option>)}</optgroup>)}</Select>
      </div>
      <ErrorBox message={error} />
      {loading ? <Spinner /> : !data?.length ? <Empty title="No verified suppliers match these filters" /> : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {data.map((v) => (
            <div key={v.id} className="card flex flex-col p-5">
              <div className="flex items-start gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-navy-900 font-bold text-white">{v.businessName.slice(0, 1)}</span>
                <div className="min-w-0">
                  <Link to={`/store/${v.slug}`} className="font-semibold text-navy-900 hover:text-brand-700">{v.businessName}</Link>
                  <p className="flex items-center gap-1 text-xs text-slate-500"><MapPin className="h-3 w-3" />{[v.district, v.province].filter(Boolean).join(', ') || 'Nepal'}</p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <Badge color="green"><BadgeCheck className="h-3 w-3" />Verified</Badge>
                {v.vendorType && <Badge color="blue">{label(v.vendorType)}</Badge>}
                {v.rating > 0 && <Badge color="amber"><Star className="h-3 w-3" />{v.rating.toFixed(1)} ({v.ratingCount})</Badge>}
              </div>
              <p className="mt-3 line-clamp-2 text-sm text-slate-600">{v.description}</p>
              <p className="mt-2 text-xs text-slate-500">{v.categories.slice(0, 3).map((c) => catName.get(c) ?? c).join(' · ')}</p>
              <div className="mt-auto flex items-center justify-between pt-4 text-xs text-slate-500">
                <span>{v.yearsInBusiness} yrs · {v.completedContracts} contracts</span>
                <Link to={`/store/${v.slug}`} className="font-semibold text-brand-700">View store →</Link>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="card mt-8 flex flex-wrap items-center justify-between gap-3 p-5"><div className="flex items-center gap-3"><Building2 className="h-6 w-6 text-brand-600" /><p className="text-sm text-slate-700">Want several suppliers to compete for your order?</p></div><Link to="/procurement/new"><Button variant="red">Post a requirement</Button></Link></div>
    </Page>
  );
}

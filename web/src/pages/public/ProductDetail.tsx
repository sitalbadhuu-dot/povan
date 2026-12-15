import { useEffect, useState, type MouseEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BadgeCheck, GitCompare, Heart, MessageCircleQuestion, RotateCcw, ShieldCheck, Truck } from 'lucide-react';
import { api } from '../../lib/api';
import { useAction, useApi } from '../../lib/hooks';
import { useAuth } from '../../lib/auth';
import { date, money } from '../../lib/format';
import { addToCompare, finalPrice, ProductCard, ProductImage, Stars, trackRecentlyViewed } from '../../components/product';
import { PromoSlot } from '../../components/promo';
import { BulkDealBox } from '../../components/bulk';
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, SampleTag, Select, Spinner, Tabs, Textarea, useToast } from '../../components/ui';
import type { Brand, Category, Product, ProductQuestion, PublicUser, Review } from '@shared/types';
import { tierUnitPrice } from '@shared/calc';

interface Detail { product: Product; vendor: { id: string; businessName: string; slug: string; rating: number; yearsInBusiness: number; status: string } | null; reviews: Review[]; related: Product[]; brand: Brand | null; category: Category | null; questions?: ProductQuestion[] }

/** Image gallery with hover zoom (desktop) and thumbnails. Falls back to the category illustration. */
function Gallery({ p }: { p: Product }) {
  const [i, setI] = useState(0);
  const [zoom, setZoom] = useState<{ x: number; y: number } | null>(null);
  const img = p.images[i];
  const move = (e: MouseEvent<HTMLDivElement>) => { const r = e.currentTarget.getBoundingClientRect(); setZoom({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 }); };
  return (
    <div>
      <div className="card relative overflow-hidden" onMouseMove={img ? move : undefined} onMouseLeave={() => setZoom(null)}>
        {img ? <img src={img} alt={p.name} className="aspect-square w-full object-contain" style={zoom ? { transform: 'scale(2)', transformOrigin: `${zoom.x}% ${zoom.y}%` } : undefined} /> : <ProductImage product={p} className="aspect-square w-full" large />}
      </div>
      {p.images.length > 1 && <div className="mt-3 flex gap-2 overflow-x-auto">{p.images.map((src, k) => <button key={src} onClick={() => setI(k)} aria-label={`Image ${k + 1}`} className={`h-16 w-16 shrink-0 overflow-hidden rounded-lg border-2 ${k === i ? 'border-brand-600' : 'border-transparent'}`}><img src={src} alt="" className="h-full w-full object-cover" /></button>)}</div>}
    </div>
  );
}

export default function ProductDetail() {
  const { slug } = useParams();
  const { data, loading, error, reload } = useApi<Detail>(`/products/${slug}`);
  const { user, setUser, ready } = useAuth();
  const nav = useNavigate();
  const toast = useToast();
  const [qty, setQty] = useState(1);
  const [variant, setVariant] = useState('');
  const [tab, setTab] = useState<'specs' | 'reviews' | 'questions' | 'shipping'>('specs');
  const [question, setQuestion] = useState('');
  const qAct = useAction();
  useEffect(() => { if (ready && data?.product.id) trackRecentlyViewed(data.product.id, Boolean(user)); }, [data?.product.id, ready, user?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [review, setReview] = useState({ rating: 5, comment: '' });
  const act = useAction();
  const revAct = useAction();

  if (loading) return <Spinner />;
  if (error || !data) return <div className="mx-auto max-w-3xl p-8"><ErrorBox message={error ?? 'Not found'} /></div>;
  const { product: p, vendor, reviews, related, brand, category } = data;
  const v = p.variants.find((x) => x.id === variant);
  const moq = p.minOrderQty ?? 1;
  const qtyEff = Math.max(qty, moq);
  const base = finalPrice({ price: p.price + (v?.priceDelta ?? 0), discountPercent: p.discountPercent });
  const price = tierUnitPrice(base, p.priceTiers, qtyEff);
  const questions = data.questions ?? [];
  const stock = v ? v.stock : p.stock;

  const addToCart = async (buyNow = false) => {
    if (!user) return nav(`/login?next=/product/${p.slug}`);
    const ok = await act.run(() => api.put('/cart/items', { productId: p.id, variantId: variant || undefined, quantity: qtyEff }));
    if (ok) { toast('Added to cart'); if (buyNow) nav('/cart'); }
  };

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-8">
      <nav className="mb-4 text-xs text-slate-500"><Link to="/shop" className="hover:text-navy-900">Shop</Link> / {category && <Link to={`/shop?category=${category.id}`} className="hover:text-navy-900">{category.name}</Link>} / <span className="text-slate-700">{p.name}</span></nav>
      <div className="grid gap-8 lg:grid-cols-2">
        <Gallery p={p} />
        <div>
          <div className="flex flex-wrap items-center gap-2">{brand && <Badge color="navy">{brand.name}</Badge>}<SampleTag show={p.sample} /><span className="text-xs text-slate-500">SKU {p.sku}</span></div>
          <h1 className="mt-2 text-3xl font-bold text-navy-900">{p.name}</h1>
          <div className="mt-2"><Stars value={p.rating} count={p.ratingCount} /></div>
          <div className="mt-4 flex items-baseline gap-3">
            <span className="text-3xl font-extrabold text-navy-900">{money(price)}</span>
            {p.discountPercent > 0 && <><span className="text-slate-400 line-through">{money(p.price + (v?.priceDelta ?? 0))}</span><Badge color="red">Save {p.discountPercent}%</Badge></>}
            {price < base && <Badge color="blue">Bulk price for {qtyEff}+</Badge>}
          </div>
          {Boolean(p.priceTiers?.length) && (
            <div className="mt-3 max-w-sm overflow-hidden rounded-lg border border-slate-200 bg-white text-sm">
              <p className="bg-slate-50 px-3 py-1.5 text-xs font-semibold tracking-wide text-slate-500 uppercase">Bulk pricing</p>
              <table className="w-full"><tbody>
                <tr className="border-t"><td className="px-3 py-1.5">{moq}+ {p.unit}</td><td className="px-3 py-1.5 text-right font-medium">{money(base)} each</td></tr>
                {p.priceTiers!.map((t) => <tr key={t.minQty} className="border-t"><td className="px-3 py-1.5">{t.minQty}+ {p.unit}</td><td className="px-3 py-1.5 text-right font-medium text-brand-700">{money(t.unitPrice)} each</td></tr>)}
              </tbody></table>
            </div>
          )}
          <BulkDealBox product={p} />
          {moq > 1 && <p className="mt-2 text-sm font-medium text-warning">Minimum order: {moq} {p.unit}</p>}
          <p className="mt-1 text-xs text-slate-500">Price excludes {p.taxPercent}% VAT. VAT and delivery are calculated at checkout.</p>
          <p className="mt-4 text-sm leading-relaxed text-slate-600">{p.description}</p>

          {p.variants.length > 0 && <Field label="Variant" className="mt-4 max-w-xs"><Select value={variant} onChange={(e) => setVariant(e.target.value)}><option value="">Standard</option>{p.variants.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>}
          <div className="mt-5 flex flex-wrap items-end gap-3">
            <Field label="Quantity"><Input type="number" min={moq} max={stock} value={qtyEff} onChange={(e) => setQty(Math.max(moq, Number(e.target.value)))} className="w-24" /></Field>
            <Button size="lg" variant="accent" disabled={stock === 0} busy={act.busy} onClick={() => addToCart()}>Add to cart</Button>
            <Button size="lg" disabled={stock === 0} onClick={() => addToCart(true)}>Buy now</Button>
            <Button size="lg" variant="secondary" aria-label="Wishlist" onClick={async () => { if (!user) return nav('/login'); const r = await api.post<{ user: PublicUser }>(`/auth/me/wishlist/${p.id}`); setUser(r.user); }}><Heart className={user?.wishlist.includes(p.id) ? 'h-5 w-5 fill-rose-500 text-rose-500' : 'h-5 w-5'} /></Button>
            <Button size="lg" variant="secondary" aria-label="Compare" onClick={() => { addToCompare(p.id); toast('Added to comparison'); }}><GitCompare className="h-5 w-5" /></Button>
          </div>
          <ErrorBox message={act.error} />
          <p className={`mt-3 text-sm font-medium ${stock > 0 ? 'text-emerald-700' : 'text-rose-600'}`}>{stock > 0 ? `${stock} in stock` : 'Currently out of stock'}</p>

          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            {[[ShieldCheck, 'Warranty', p.warranty ?? '—'], [RotateCcw, 'Returns', p.returnPolicy ?? '—'], [Truck, 'Shipping', p.shippingInfo ?? '—']].map(([I, t, d], i) => {
              const Icon = I as typeof Truck;
              return <div key={i} className="rounded-lg border border-slate-200 bg-white p-3 text-xs"><Icon className="mb-1 h-4 w-4 text-brand-600" /><p className="font-semibold text-navy-900">{t as string}</p><p className="text-slate-500">{d as string}</p></div>;
            })}
          </div>
          {vendor && (
            <Link to={`/store/${vendor.slug}`} className="card mt-6 flex items-center justify-between p-4 hover:border-brand-500">
              <div><p className="text-xs text-slate-500">Sold by</p><p className="font-semibold text-navy-900">{vendor.businessName}</p><p className="text-xs text-slate-500">{vendor.yearsInBusiness} years in business</p></div>
              <div className="text-right"><Badge color="green"><BadgeCheck className="h-3 w-3" />Verified</Badge><div className="mt-1"><Stars value={vendor.rating} /></div></div>
            </Link>
          )}
        </div>
      </div>

      <div className="mt-10">
        <Tabs value={tab} onChange={setTab} tabs={[{ id: 'specs', label: 'Specifications' }, { id: 'reviews', label: `Reviews (${reviews.length})` }, { id: 'questions', label: `Questions (${questions.length})` }, { id: 'shipping', label: 'Shipping & returns' }]} />
        {tab === 'specs' && (
          <Card><table className="table-base"><tbody>{p.specifications.map((s) => <tr key={s.key}><th className="w-1/3 !bg-white !normal-case !text-slate-500">{s.key}</th><td>{s.value}</td></tr>)}<tr><th className="!bg-white !normal-case !text-slate-500">Unit</th><td>{p.unit}</td></tr>{p.manufacturer && <tr><th className="!bg-white !normal-case !text-slate-500">Manufacturer</th><td>{p.manufacturer}</td></tr>}</tbody></table></Card>
        )}
        {tab === 'reviews' && (
          <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
            <div className="space-y-3">
              {reviews.length ? reviews.map((r) => <div key={r.id} className="card p-4"><div className="flex items-center justify-between"><p className="font-semibold text-navy-900">{r.userName}</p><Stars value={r.rating} /></div><p className="mt-2 text-sm text-slate-600">{r.comment}</p><p className="mt-1 text-xs text-slate-400">{date(r.createdAt)}</p></div>) : <Empty title="No reviews yet" />}
            </div>
            {user && (
              <Card title="Write a review">
                <p className="mb-3 text-xs text-slate-500">Reviews are accepted from customers whose order for this product has been delivered.</p>
                <Field label="Rating"><Select value={review.rating} onChange={(e) => setReview({ ...review, rating: Number(e.target.value) })}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} stars</option>)}</Select></Field>
                <Field label="Comment" className="mt-3"><Textarea value={review.comment} onChange={(e) => setReview({ ...review, comment: e.target.value })} /></Field>
                <ErrorBox message={revAct.error} />
                <Button className="mt-3" busy={revAct.busy} onClick={async () => { const ok = await revAct.run(() => api.post(`/products/${p.id}/reviews`, review)); if (ok) { toast('Thanks for your review'); setReview({ rating: 5, comment: '' }); reload(); } }}>Submit review</Button>
              </Card>
            )}
          </div>
        )}
        {tab === 'questions' && (
          <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
            <div className="space-y-3">
              {questions.length ? questions.map((q) => (
                <div key={q.id} className="card p-4 text-sm">
                  <p className="font-semibold text-navy-900">Q: {q.question}</p>
                  <p className="text-xs text-slate-400">{q.userName} · {date(q.createdAt)}</p>
                  {q.answer ? <p className="mt-2 text-slate-700"><span className="font-semibold text-brand-700">Seller:</span> {q.answer}</p> : <p className="mt-2 text-xs text-slate-500">Waiting for the seller to answer.</p>}
                </div>
              )) : <Empty title="No questions yet" icon={<MessageCircleQuestion className="h-6 w-6" />}>Ask the seller about size, compatibility, warranty or bulk supply.</Empty>}
            </div>
            <Card title="Ask the seller">
              {user ? (
                <>
                  <Textarea value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Your question (visible to other shoppers)" maxLength={1000} />
                  <ErrorBox message={qAct.error} />
                  <Button className="mt-3" busy={qAct.busy} disabled={question.trim().length < 5} onClick={async () => { const ok = await qAct.run(() => api.post(`/products/${p.id}/questions`, { question })); if (ok) { toast('Question sent to the seller'); setQuestion(''); reload(); } }}>Ask seller</Button>
                </>
              ) : <Link to={`/login?next=/product/${p.slug}`} className="text-sm font-semibold text-brand-700">Sign in to ask a question</Link>}
            </Card>
          </div>
        )}
        {tab === 'shipping' && <Card><p className="text-sm text-slate-600">{p.shippingInfo}</p><p className="mt-2 text-sm text-slate-600">{p.returnPolicy}</p></Card>}
      </div>

      <PromoSlot key={p.id} placement="PRODUCT_DETAIL" product={p.id} title="Sponsored" className="mt-12" />

      {related.length > 0 && (
        <section className="mt-12"><h2 className="mb-4 text-xl font-bold text-navy-900">Related products</h2><div className="grid grid-cols-2 gap-4 md:grid-cols-4">{related.slice(0, 4).map((r) => <ProductCard key={r.id} p={r} />)}</div></section>
      )}
    </div>
  );
}

import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { can, isAdmin, requireAuth, requirePerm } from '../auth/auth';
import { ah, badRequest, conflict, forbidden, newId, notFound, now, nowIso, paginate, parse, sameData, stamp } from '../lib/core';
import { audit, getSettings, notify, usersWithRole } from '../lib/services';
import { productSchema } from '../../../shared/schemas';
import { dealLive } from '../../../shared/bulk';
import type { Brand, Category, Order, Product, ProductQuestion, Review, StoredFile, Vendor } from '../../../shared/types';

const r = Router();
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 80);

export function publicVendor(v: Vendor) {
  return {
    id: v.id, businessName: v.businessName, slug: v.slug, country: v.country, address: v.address, province: v.province, district: v.district, vendorType: v.vendorType, categories: v.categories, brands: v.brands, serviceAreas: v.serviceAreas,
    status: v.status, rating: v.rating, ratingCount: v.ratingCount, yearsInBusiness: v.yearsInBusiness, completedContracts: v.completedContracts, description: v.description, sample: v.sample,
  };
}

/** Visible to shoppers: approved and published (out-of-stock items stay visible but cannot be bought). */
export function isPublic(p: Product) {
  return p.status === 'ACTIVE' || p.status === 'OUT_OF_STOCK';
}

async function notifyReviewers(title: string, p: Product) {
  const admins = [...(await usersWithRole('ADMIN')), ...(await usersWithRole('SUPER_ADMIN'))];
  await notify(admins.map((a) => a.id), { event: 'product.review_requested', title, body: `${p.name} (${p.sku}) needs review before it appears in the shop.`, link: '/admin/products' });
}

// ── Categories & brands ──────────────────────────────────
r.get('/categories', ah(async (_req, res) => {
  const cats = await db().list<Category>('categories');
  cats.sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || a.name.localeCompare(b.name));
  res.json(cats);
}));
const categoryInput = z.object({ name: z.string().trim().min(2).max(80), parentId: z.string().max(60).optional(), icon: z.string().max(40).optional(), description: z.string().trim().max(300).optional(), sortOrder: z.coerce.number().int().min(0).max(9999).optional(),
  active: z.boolean().optional(), featured: z.boolean().optional(), recommendToBuyers: z.boolean().optional(), recommendToSellers: z.boolean().optional(), imageFileId: z.string().max(60).optional() });
/** Category images are shown to everyone, so only files uploaded as public images are accepted. */
async function assertCategoryImage(fileId?: string) {
  if (!fileId) return;
  const f = await db().get<StoredFile>('files', fileId);
  if (!f || f.scope.kind !== 'PUBLIC' || !f.mimeType.startsWith('image/')) throw badRequest('Upload the category picture as a public image.');
}
r.put('/categories/:id', requirePerm('catalog:manage'), ah(async (req, res) => {
  const input = parse(categoryInput, req.body);
  const cur = await db().get<Category>('categories', req.params.id);
  if (!cur) throw notFound('Category not found');
  if (input.parentId === cur.id) throw badRequest('A category cannot be its own parent.');
  await assertCategoryImage(input.imageFileId);
  const doc = await db().update<Category>('categories', cur.id, { ...input, slug: slugify(input.name), updatedAt: nowIso() });
  await audit(req, 'category.update', 'categories', cur.id);
  res.json(doc);
}));
r.post('/categories', requirePerm('catalog:manage'), ah(async (req, res) => {
  const input = parse(categoryInput, req.body);
  await assertCategoryImage(input.imageFileId);
  const doc: Category = stamp({ id: newId('c_'), ...input, slug: slugify(input.name) }, req.user!.id);
  await db().set('categories', doc);
  await audit(req, 'category.create', 'categories', doc.id);
  res.status(201).json(doc);
}));
r.delete('/categories/:id', requirePerm('catalog:manage'), ah(async (req, res) => {
  const inUse = await db().list<Product>('products', { where: [['categoryId', '==', req.params.id]], limit: 1 });
  if (inUse.length) throw conflict('This category still has products. Move them first.');
  const children = await db().list<Category>('categories', { where: [['parentId', '==', req.params.id]], limit: 1 });
  if (children.length) throw conflict('Delete or move its subcategories first.');
  await db().delete('categories', req.params.id);
  await audit(req, 'category.delete', 'categories', req.params.id);
  res.json({ ok: true });
}));
r.get('/brands', ah(async (_req, res) => res.json(await db().list<Brand>('brands', { orderBy: ['name', 'asc'] }))));
r.post('/brands', requirePerm('catalog:manage'), ah(async (req, res) => {
  const { name } = parse(z.object({ name: z.string().trim().min(1).max(80) }), req.body);
  const doc: Brand = stamp({ id: newId('b_'), name, slug: slugify(name) }, req.user!.id);
  await db().set('brands', doc);
  res.status(201).json(doc);
}));

// ── Products ─────────────────────────────────────────────
r.get('/products', ah(async (req, res) => {
  const q = req.query as Record<string, string | undefined>;
  let items = await db().list<Product>('products');
  const vendors = new Map((await db().list<Vendor>('vendors')).map((v) => [v.id, v]));
  const mine = q.mine === '1' && req.user?.vendorId;
  if (mine) items = items.filter((p) => p.vendorId === req.user!.vendorId);
  else if (q.review && can(req.user, 'product:approve')) items = q.review === 'ALL' ? items : items.filter((p) => p.status === q.review);
  else items = items.filter((p) => isPublic(p) && vendors.get(p.vendorId)?.status === 'VERIFIED');
  if (q.ids) {
    const ids = new Set(q.ids.split(',').slice(0, 50));
    items = items.filter((p) => ids.has(p.id));
  }
  if (q.q) {
    const terms = q.q.toLowerCase().split(/\s+/).filter(Boolean);
    items = items.filter((p) => {
      const hay = `${p.name} ${p.nameNe ?? ''} ${p.sku} ${p.description} ${p.descriptionNe ?? ''} ${p.manufacturer ?? ''} ${p.specifications.map((s) => s.value).join(' ')}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }
  if (q.category) {
    const cats = await db().list<Category>('categories');
    const ids = new Set([q.category, ...cats.filter((c) => c.parentId === q.category).map((c) => c.id)]);
    items = items.filter((p) => ids.has(p.categoryId));
  }
  if (q.brand) items = items.filter((p) => p.brandId === q.brand);
  if (q.vendor) items = items.filter((p) => p.vendorId === q.vendor);
  if (q.minPrice) items = items.filter((p) => p.price >= Number(q.minPrice));
  if (q.maxPrice) items = items.filter((p) => p.price <= Number(q.maxPrice));
  if (q.inStock === '1') items = items.filter((p) => p.stock > 0);
  if (q.minRating) items = items.filter((p) => p.rating >= Number(q.minRating));
  if (q.minDiscount) items = items.filter((p) => p.discountPercent >= Number(q.minDiscount));
  if (q.onSale === '1') items = items.filter((p) => p.discountPercent > 0);
  if (q.bulk === '1') items = items.filter((p) => (p.priceTiers?.length ?? 0) > 0 || dealLive(p.bulkDeal, now().getTime()));
  if (mine && (q.stock === 'low' || q.stock === 'out')) {
    const lowAt = vendors.get(req.user!.vendorId!)?.lowStockAt ?? 5;
    items = items.filter((p) => (p.status === 'ACTIVE' || p.status === 'OUT_OF_STOCK') && (q.stock === 'out' ? p.stock <= 0 : p.stock <= lowAt));
  }
  if (q.featured === '1') items = items.filter((p) => p.featured);
  const sorters: Record<string, (a: Product, b: Product) => number> = {
    price_asc: (a, b) => a.price - b.price,
    price_desc: (a, b) => b.price - a.price,
    rating: (a, b) => b.rating - a.rating,
    newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
    trending: (a, b) => b.soldCount - a.soldCount,
    popular: (a, b) => b.soldCount + b.ratingCount * 3 - (a.soldCount + a.ratingCount * 3),
    discount: (a, b) => b.discountPercent - a.discountPercent,
    name: (a, b) => a.name.localeCompare(b.name),
    stock: (a, b) => a.stock - b.stock,
  };
  items.sort(sorters[q.sort ?? 'trending'] ?? sorters.trending);
  const page = paginate(items, q);
  res.json({ ...page, items: page.items.map((p) => ({ ...p, vendorName: vendors.get(p.vendorId)?.businessName })) });
}));

r.get('/products/:idOrSlug', ah(async (req, res) => {
  const id = req.params.idOrSlug;
  const p = (await db().get<Product>('products', id)) ?? (await db().list<Product>('products', { where: [['slug', '==', id]], limit: 1 }))[0];
  if (!p) throw notFound('Product not found');
  const vendor = await db().get<Vendor>('vendors', p.vendorId);
  const isOwner = req.user?.vendorId === p.vendorId;
  if ((!isPublic(p) || vendor?.status !== 'VERIFIED') && !isOwner && !isAdmin(req.user)) throw notFound('Product not found');
  const reviews = await db().list<Review>('reviews', { where: [['productId', '==', p.id]], orderBy: ['createdAt', 'desc'], limit: 50 });
  const related = (await db().list<Product>('products', { where: [['categoryId', '==', p.categoryId]] })).filter((x) => x.id !== p.id && isPublic(x)).slice(0, 8);
  const questions = (await db().list<ProductQuestion>('productQuestions', { where: [['productId', '==', p.id]] }))
    .filter((x) => x.answer || x.userId === req.user?.id || isOwner).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const brand = p.brandId ? await db().get<Brand>('brands', p.brandId) : null;
  const category = await db().get<Category>('categories', p.categoryId);
  res.json({ product: p, vendor: vendor ? publicVendor(vendor) : null, reviews, related, brand, category, questions });
}));

async function assertProductOwner(req: Parameters<Parameters<typeof ah>[0]>[0], productId?: string) {
  const anyOk = can(req.user, 'product:manage_any');
  if (!anyOk) {
    const vendorId = req.user!.vendorId;
    if (!vendorId) throw forbidden('Register your vendor business first.');
    const vendor = await db().get<Vendor>('vendors', vendorId);
    if (!vendor || vendor.status !== 'VERIFIED') throw forbidden('Your vendor account must be verified before listing products.');
  }
  if (productId) {
    const p = await db().get<Product>('products', productId);
    if (!p) throw notFound('Product not found');
    if (!anyOk && p.vendorId !== req.user!.vendorId) throw forbidden();
    return p;
  }
  return null;
}

r.post('/products', requirePerm('product:manage_own', 'product:manage_any'), ah(async (req, res) => {
  await assertProductOwner(req);
  const input = parse(productSchema, req.body);
  const vendorId = can(req.user, 'product:manage_any') && req.body.vendorId ? String(req.body.vendorId) : req.user!.vendorId!;
  const dup = await db().list<Product>('products', { where: [['vendorId', '==', vendorId], ['sku', '==', input.sku]], limit: 1 });
  if (dup.length) throw conflict('You already have a product with this SKU.');
  const settings = await getSettings();
  const needsReview = settings.productApprovalRequired && !can(req.user, 'product:approve');
  const status = needsReview ? 'PENDING_REVIEW' as const : input.status === 'INACTIVE' ? 'INACTIVE' as const : input.stock === 0 ? 'OUT_OF_STOCK' as const : 'ACTIVE' as const;
  const doc: Product = stamp({ id: newId('p_'), ...input, vendorId, slug: `${slugify(input.name)}-${newId().slice(0, 5)}`, rating: 0, ratingCount: 0, soldCount: 0, status, reviewNote: needsReview && input.status === 'INACTIVE' ? 'Vendor asked to keep unpublished after approval' : undefined }, req.user!.id);
  await db().set('products', doc);
  await audit(req, 'product.create', 'products', doc.id, { sku: doc.sku, status });
  if (needsReview) await notifyReviewers(`New listing awaiting approval`, doc);
  res.status(201).json(doc);
}));

r.put('/products/:id', requirePerm('product:manage_own', 'product:manage_any'), ah(async (req, res) => {
  await assertProductOwner(req, req.params.id);
  const cur = (await db().get<Product>('products', req.params.id))!;
  const input = parse(productSchema, req.body);
  const settings = await getSettings();
  // Material edits (name, description, specifications, images, category) by a vendor send an approved listing back for review.
  // An empty optional text is the same as a missing one.
  const material = ['name', 'description', 'nameNe', 'descriptionNe', 'categoryId', 'images', 'specifications', 'brandId', 'model'].some((k) => !sameData(cur[k as keyof Product] || null, (input as Record<string, unknown>)[k] || null));
  const needsReview = settings.productApprovalRequired && !can(req.user, 'product:approve') && (cur.status === 'PENDING_REVIEW' || cur.status === 'REJECTED' || material);
  const status = needsReview ? 'PENDING_REVIEW' : input.status === 'INACTIVE' ? 'INACTIVE' : input.stock === 0 ? 'OUT_OF_STOCK' : 'ACTIVE';
  const doc = await db().update<Product>('products', req.params.id, { ...input, status, reviewNote: needsReview ? undefined : cur.reviewNote, updatedAt: nowIso() });
  await audit(req, 'product.update', 'products', doc.id, { status });
  if (needsReview && cur.status !== 'PENDING_REVIEW') await notifyReviewers('Edited listing awaiting approval', doc);
  res.json(doc);
}));

r.patch('/products/:id/stock', requirePerm('product:manage_own', 'product:manage_any'), ah(async (req, res) => {
  const p = (await assertProductOwner(req, req.params.id))!;
  const { stock } = parse(z.object({ stock: z.coerce.number().int().min(0).max(1e7) }), req.body);
  const status = ['PENDING_REVIEW', 'REJECTED', 'INACTIVE'].includes(p.status) ? p.status : stock === 0 ? 'OUT_OF_STOCK' : 'ACTIVE';
  const doc = await db().update<Product>('products', p.id, { stock, status, updatedAt: nowIso() });
  await audit(req, 'inventory.adjust', 'products', p.id, { from: p.stock, to: stock });
  res.json(doc);
}));

/** Quick discount change from the Discounts page; the price itself is edited on the product. */
r.patch('/products/:id/discount', requirePerm('product:manage_own', 'product:manage_any'), ah(async (req, res) => {
  const p = (await assertProductOwner(req, req.params.id))!;
  const { discountPercent } = parse(z.object({ discountPercent: productSchema.shape.discountPercent }), req.body);
  const doc = await db().update<Product>('products', p.id, { discountPercent, updatedAt: nowIso() });
  await audit(req, 'product.discount', 'products', p.id, { from: p.discountPercent, to: discountPercent });
  res.json(doc);
}));

r.delete('/products/:id', requirePerm('product:manage_own', 'product:manage_any'), ah(async (req, res) => {
  await assertProductOwner(req, req.params.id);
  // Soft-delete keeps order history intact.
  await db().update('products', req.params.id, { status: 'INACTIVE', updatedAt: nowIso() });
  await audit(req, 'product.deactivate', 'products', req.params.id);
  res.json({ ok: true });
}));

r.post('/products/:id/reviews', requireAuth, ah(async (req, res) => {
  const { rating, comment } = parse(z.object({ rating: z.coerce.number().int().min(1).max(5), comment: z.string().trim().min(3).max(2000) }), req.body);
  const product = await db().get<Product>('products', req.params.id);
  if (!product) throw notFound('Product not found');
  const orders = await db().list<Order>('orders', { where: [['userId', '==', req.user!.id]] });
  const purchased = orders.some((o) => o.status === 'DELIVERED' && o.items.some((i) => i.productId === product.id));
  if (!purchased) throw badRequest('You can review products after they are delivered to you.');
  const existing = await db().list<Review>('reviews', { where: [['productId', '==', product.id], ['userId', '==', req.user!.id]], limit: 1 });
  if (existing.length) throw conflict('You have already reviewed this product.');
  const review: Review = stamp({ id: newId('rv_'), productId: product.id, userId: req.user!.id, userName: req.user!.name, rating, comment });
  await db().transaction(async (tx) => {
    const p = (await tx.get<Product>('products', product.id))!;
    const count = p.ratingCount + 1;
    tx.update('products', p.id, { ratingCount: count, rating: Math.round(((p.rating * p.ratingCount + rating) / count) * 10) / 10 });
    tx.set('reviews', review);
  });
  res.status(201).json(review);
}));

// ── Listing approval (admin) ─────────────────────────────
r.post('/products/:id/review', requirePerm('product:approve'), ah(async (req, res) => {
  const { decision, note } = parse(z.object({ decision: z.enum(['APPROVE', 'REJECT']), note: z.string().trim().max(1000).optional() }), req.body);
  const p = await db().get<Product>('products', req.params.id);
  if (!p) throw notFound('Product not found');
  if (p.status !== 'PENDING_REVIEW') throw conflict('This listing is not awaiting review.');
  if (decision === 'REJECT' && (!note || note.length < 5)) throw badRequest('Tell the seller what to fix (min 5 characters).');
  const keepUnpublished = p.reviewNote === 'Vendor asked to keep unpublished after approval';
  const status = decision === 'REJECT' ? 'REJECTED' : keepUnpublished ? 'INACTIVE' : p.stock === 0 ? 'OUT_OF_STOCK' : 'ACTIVE';
  const doc = await db().update<Product>('products', p.id, { status, reviewNote: decision === 'REJECT' ? note : undefined, updatedAt: nowIso() });
  const vendor = await db().get<Vendor>('vendors', p.vendorId);
  if (vendor) await notify([vendor.ownerUserId], { event: decision === 'APPROVE' ? 'product.approved' : 'product.rejected', title: `Listing ${decision === 'APPROVE' ? 'approved' : 'needs changes'}: ${p.name}`, body: decision === 'APPROVE' ? 'Your product is now visible in the shop.' : `Reason: ${note}`, link: '/vendor/products', email: true });
  await audit(req, `product.${decision.toLowerCase()}`, 'products', p.id, { note });
  res.json(doc);
}));

// ── Search suggestions ───────────────────────────────────
r.get('/search/suggest', ah(async (req, res) => {
  const q = String(req.query.q ?? '').trim().toLowerCase();
  if (q.length < 2) return res.json({ products: [], categories: [], brands: [] });
  const vendors = new Map((await db().list<Vendor>('vendors')).map((v) => [v.id, v]));
  const products = (await db().list<Product>('products')).filter((p) => isPublic(p) && vendors.get(p.vendorId)?.status === 'VERIFIED' && `${p.name} ${p.nameNe ?? ''} ${p.sku} ${p.model ?? ''}`.toLowerCase().includes(q))
    .sort((a, b) => b.soldCount - a.soldCount).slice(0, 6).map((p) => ({ id: p.id, name: p.name, nameNe: p.nameNe, slug: p.slug, price: p.price, discountPercent: p.discountPercent, categoryId: p.categoryId, image: p.images[0] }));
  const categories = (await db().list<Category>('categories')).filter((c) => c.active !== false && c.name.toLowerCase().includes(q)).slice(0, 4).map((c) => ({ id: c.id, name: c.name }));
  const brands = (await db().list<Brand>('brands')).filter((b) => b.name.toLowerCase().includes(q)).slice(0, 4).map((b) => ({ id: b.id, name: b.name }));
  res.json({ products, categories, brands });
}));

// ── Product questions ("Ask Seller") ─────────────────────
r.post('/products/:id/questions', requireAuth, ah(async (req, res) => {
  const { question } = parse(z.object({ question: z.string().trim().min(5, 'Ask a complete question (min 5 characters)').max(1000) }), req.body);
  const p = await db().get<Product>('products', req.params.id);
  if (!p || !isPublic(p)) throw notFound('Product not found');
  if (p.vendorId === req.user!.vendorId) throw badRequest('You cannot ask a question on your own product.');
  const recent = (await db().list<ProductQuestion>('productQuestions', { where: [['userId', '==', req.user!.id]] })).filter((x) => Date.now() - Date.parse(x.createdAt) < 3600_000);
  if (recent.length >= 10) throw badRequest('You have asked many questions recently. Please try again later.');
  const doc: ProductQuestion = stamp({ id: newId('pq_'), productId: p.id, vendorId: p.vendorId, userId: req.user!.id, userName: req.user!.name, question }, req.user!.id);
  await db().set('productQuestions', doc);
  const vendor = await db().get<Vendor>('vendors', p.vendorId);
  if (vendor) await notify([vendor.ownerUserId], { event: 'product.question', title: `New question on ${p.name}`, body: question.slice(0, 160), link: '/vendor/questions' });
  res.status(201).json(doc);
}));

r.get('/vendor/questions', requireAuth, ah(async (req, res) => {
  if (!req.user!.vendorId) throw forbidden();
  const items = (await db().list<ProductQuestion>('productQuestions', { where: [['vendorId', '==', req.user!.vendorId]] })).sort((a, b) => Number(Boolean(a.answer)) - Number(Boolean(b.answer)) || b.createdAt.localeCompare(a.createdAt));
  const products = new Map((await db().list<Product>('products', { where: [['vendorId', '==', req.user!.vendorId]] })).map((p) => [p.id, p]));
  res.json(items.map((q) => ({ ...q, productName: products.get(q.productId)?.name, productSlug: products.get(q.productId)?.slug })));
}));

r.post('/products/questions/:qid/answer', requireAuth, ah(async (req, res) => {
  const { answer } = parse(z.object({ answer: z.string().trim().min(2).max(2000) }), req.body);
  const q = await db().get<ProductQuestion>('productQuestions', req.params.qid);
  if (!q || (q.vendorId !== req.user!.vendorId && !can(req.user, 'product:manage_any'))) throw notFound('Question not found');
  const doc = await db().update<ProductQuestion>('productQuestions', q.id, { answer, answeredAt: nowIso(), answeredBy: req.user!.id, updatedAt: nowIso() });
  await notify([q.userId], { event: 'product.answer', title: 'The seller answered your question', body: answer.slice(0, 160), link: '/shop' });
  res.json(doc);
}));

r.get('/my/reviews', requireAuth, ah(async (req, res) => {
  const reviews = (await db().list<Review>('reviews', { where: [['userId', '==', req.user!.id]] })).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const products = await Promise.all(reviews.map((r2) => db().get<Product>('products', r2.productId)));
  res.json(reviews.map((r2, i) => ({ ...r2, productName: products[i]?.name, productSlug: products[i]?.slug })));
}));

// ── Public vendor storefront ─────────────────────────────
r.get('/stores/:slug', ah(async (req, res) => {
  const [v] = await db().list<Vendor>('vendors', { where: [['slug', '==', req.params.slug]], limit: 1 });
  if (!v || v.status !== 'VERIFIED') throw notFound('Store not found');
  const products = (await db().list<Product>('products', { where: [['vendorId', '==', v.id]] })).filter(isPublic);
  res.json({ vendor: publicVendor(v), products });
}));

export default r;

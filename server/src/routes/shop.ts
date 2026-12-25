// Cart, checkout and marketplace orders. All money is computed here from stored prices.
import { Router, type Request } from 'express';
import { z } from 'zod';
import { db, type Tx } from '../db';
import { can, isAdmin, requireAuth, requirePerm } from '../auth/auth';
import { ah, badRequest, conflict, forbidden, HttpError, newId, notFound, now, nowIso, paginate, parse, stamp, nextRef } from '../lib/core';
import { audit, getSettings, notify } from '../lib/services';
import { initiatePayment, verifyEsewa, verifyKhalti } from '../lib/payments';
import { markGatewayPayment, restoreStock } from '../lib/orderPayments';
import { couponProblem, findCoupon } from '../lib/coupons';
import { calcOrderTotals, round2, tierUnitPrice } from '../../../shared/calc';
import { bookOrderCreated, commissionRules, deliveryFor, issueCustomerInvoice, lineFinance, newDelivery, onOrderStatus } from '../lib/finance';
import { resolveCommissionRule } from '../../../shared/finance';
import { offerStatus, type BulkOffer } from '../../../shared/bulk';
import { cartItemSchema, checkoutSchema } from '../../../shared/schemas';
import type { Cart, Coupon, Order, OrderStatus, Payment, PlatformSettings, Product, PurchaseOrder, Refund, User, Vendor } from '../../../shared/types';

const r = Router();

/** The coupon in the cart stopped being valid before checkout. */
class CouponRejected extends HttpError {
  constructor(message: string) { super(409, message); }
}

async function getCart(userId: string, tx?: Tx): Promise<Cart> {
  const c = tx ? await tx.get<Cart>('carts', userId) : await db().get<Cart>('carts', userId);
  return c ?? stamp({ id: userId, userId, items: [] });
}

function shippingFor(method: Order['deliveryMethod'], net: number, s: PlatformSettings) {
  if (method === 'PICKUP') return 0;
  if (method === 'EXPRESS') return s.shipping.express;
  return net >= s.shipping.freeOver ? 0 : s.shipping.standard;
}

/** Prices the cart, split into one group per vendor (each becomes its own order). */
async function quote(cart: Cart, method: Order['deliveryMethod'], read: (id: string) => Promise<Product | null>, tx?: Tx) {
  const settings = await getSettings();
  const get = <T extends { id: string }>(col: 'vendors' | 'bulkOffers', id: string) => (tx ? tx.get<T>(col, id) : db().get<T>(col, id));
  const lines: { product: Product; variantId?: string; bulkOfferId?: string; quantity: number; unitPrice: number; discountPercent: number; problem?: string }[] = [];
  // A product can be in the cart twice (normal price and an agreed bulk price): both lines share its stock.
  const taken = new Map<string, number>();
  const sellers = new Map<string, boolean>();
  for (const it of cart.items) {
    const p = await read(it.productId);
    if (!p || !purchasable(p)) { lines.push({ product: p ?? ({ id: it.productId, name: 'Unavailable product' } as Product), bulkOfferId: it.bulkOfferId, quantity: it.quantity, unitPrice: 0, discountPercent: 0, problem: 'No longer available' }); continue; }
    if (!sellers.has(p.vendorId)) sellers.set(p.vendorId, (await get<Vendor>('vendors', p.vendorId))?.status === 'VERIFIED');
    if (!sellers.get(p.vendorId)) { lines.push({ product: p, variantId: it.variantId, bulkOfferId: it.bulkOfferId, quantity: it.quantity, unitPrice: 0, discountPercent: 0, problem: 'This seller is not taking orders right now' }); continue; }
    const variant = it.variantId ? p.variants.find((v) => v.id === it.variantId) : undefined;
    // A variant that no longer exists cannot be sold: there is no stock to deduct it from.
    if (it.variantId && !variant) { lines.push({ product: p, variantId: it.variantId, quantity: it.quantity, unitPrice: 0, discountPercent: 0, problem: 'The selected option is no longer available' }); continue; }
    const key = `${p.id}:${variant?.id ?? ''}`;
    const stock = Math.max(0, (variant ? variant.stock : p.stock) - (taken.get(key) ?? 0));
    const short = stock < it.quantity ? `Only ${stock} in stock` : undefined;
    if (!short) taken.set(key, (taken.get(key) ?? 0) + it.quantity);
    if (it.bulkOfferId) {
      // The negotiated price replaces price tiers and product discounts, for exactly the agreed quantity.
      const o = await get<BulkOffer>('bulkOffers', it.bulkOfferId);
      const valid = o && o.buyerUserId === cart.userId && o.productId === p.id && o.quantity === it.quantity && offerStatus(o, now().getTime()) === 'ACCEPTED';
      lines.push({ product: p, bulkOfferId: it.bulkOfferId, quantity: it.quantity, unitPrice: valid ? o.unitPrice : 0, discountPercent: 0, problem: !valid || p.variants.length ? 'This bulk offer is no longer valid' : short });
      continue;
    }
    const moq = p.minOrderQty ?? 1;
    const problem = short ?? (it.quantity < moq ? `Minimum order quantity is ${moq}` : undefined);
    // Bulk price tiers apply to the base price; variant price differences are added on top.
    lines.push({ product: p, variantId: it.variantId, quantity: it.quantity, unitPrice: round2(tierUnitPrice(p.price, p.priceTiers, it.quantity) + (variant?.priceDelta ?? 0)), discountPercent: p.discountPercent, problem });
  }
  const valid = lines.filter((l) => !l.problem);
  // Re-checked on every quote: a coupon can be edited, disabled, deleted, used up or expire while it sits in a cart.
  let coupon: Coupon | null = cart.couponCode ? await findCoupon(cart.couponCode, tx) : null;
  const couponIssue = cart.couponCode ? await couponProblem(coupon, cart.userId, tx) : null;
  if (couponIssue) coupon = null;
  const totals = calcOrderTotals(valid.map((l) => ({ unitPrice: l.unitPrice, quantity: l.quantity, discountPercent: l.discountPercent, taxPercent: l.product.taxPercent })), { coupon, shippingFee: 0 });
  const groups = new Map<string, { vendorId: string; lines: typeof valid; calc: typeof totals.lines; shipping: number }>();
  valid.forEach((l, i) => {
    const g = groups.get(l.product.vendorId) ?? { vendorId: l.product.vendorId, lines: [], calc: [], shipping: 0 };
    g.lines.push(l);
    g.calc.push(totals.lines[i]);
    groups.set(l.product.vendorId, g);
  });
  for (const g of groups.values()) g.shipping = shippingFor(method, g.calc.reduce((s, c) => s + c.gross - c.discount, 0), settings);
  const shipping = round2([...groups.values()].reduce((s, g) => s + g.shipping, 0));
  return {
    lines, groups: [...groups.values()], couponApplied: Boolean(coupon && totals.couponDiscount > 0), couponDiscount: totals.couponDiscount, coupon, couponIssue, codCharge: settings.finance.codCharge,
    subtotal: totals.subtotal, discount: totals.discount, tax: totals.tax, shipping, total: round2(totals.total + shipping),
  };
}

/** Approved, published listings only. Pending-review, rejected and unpublished items cannot be bought. */
export function purchasable(p: Product) {
  return p.status === 'ACTIVE' || p.status === 'OUT_OF_STOCK';
}

function cartView(q: Awaited<ReturnType<typeof quote>>, cart: Cart) {
  return {
    couponCode: cart.couponCode ?? null, couponApplied: q.couponApplied, couponDiscount: q.couponDiscount,
    /** Why the coupon in the cart is not applied, in words for the customer. */
    couponMessage: !cart.couponCode || q.couponApplied ? null : q.couponIssue ?? (q.coupon ? `${cart.couponCode} needs an order of at least NPR ${q.coupon.minSubtotal.toLocaleString('en-IN')} after product discounts.` : null),
    items: q.lines.map((l) => ({ productId: l.product.id, variantId: l.variantId, bulkOfferId: l.bulkOfferId, name: l.product.name, nameNe: l.product.nameNe, slug: l.product.slug, image: l.product.images?.[0], vendorId: l.product.vendorId, unitPrice: l.unitPrice, quantity: l.quantity, discountPercent: l.discountPercent, stock: l.product.stock, minOrderQty: l.product.minOrderQty ?? 1, retailPrice: l.product.price, problem: l.problem })),
    subtotal: q.subtotal, discount: q.discount, tax: q.tax, shipping: q.shipping, total: q.total, vendorCount: q.groups.length,
    /** Added to each seller order when paying cash on delivery. */
    codCharge: q.codCharge,
  };
}

r.get('/cart', requireAuth, ah(async (req, res) => {
  const cart = await getCart(req.user!.id);
  const method = (['STANDARD', 'EXPRESS', 'PICKUP'].includes(String(req.query.delivery)) ? req.query.delivery : 'STANDARD') as Order['deliveryMethod'];
  res.json(cartView(await quote(cart, method, (id) => db().get<Product>('products', id)), cart));
}));

r.put('/cart/items', requireAuth, ah(async (req, res) => {
  const input = parse(cartItemSchema, req.body);
  // Removing a line always works, even when the product or the offer behind it is gone.
  if (input.quantity === 0 || input.bulkOfferId) {
    if (input.quantity > 0) throw badRequest('The quantity of an agreed bulk offer cannot be changed. Remove it and make a new offer.');
    const c = await getCart(req.user!.id);
    const left = c.items.filter((i) => !(i.productId === input.productId && i.variantId === input.variantId && i.bulkOfferId === input.bulkOfferId));
    await db().set('carts', { ...c, items: left, updatedAt: nowIso() });
    return res.json({ ok: true, count: left.reduce((s, i) => s + i.quantity, 0) });
  }
  if (!can(req.user, 'shop:buy')) throw forbidden('Shopping is not available for your account.');
  const p = await db().get<Product>('products', input.productId);
  if (!p || !purchasable(p)) throw notFound('Product not available');
  if (p.vendorId === req.user!.vendorId) throw badRequest('You cannot buy your own product.');
  if (input.variantId && !p.variants.some((v) => v.id === input.variantId)) throw badRequest('Choose one of the available options for this product.');
  if (input.quantity < (p.minOrderQty ?? 1)) throw badRequest(`The minimum order quantity for this product is ${p.minOrderQty}.`);
  const cart = await getCart(req.user!.id);
  const items = cart.items.filter((i) => i.bulkOfferId || !(i.productId === input.productId && i.variantId === input.variantId));
  items.push({ productId: input.productId, variantId: input.variantId, quantity: input.quantity });
  if (items.length > 50) throw badRequest('Your cart is full.');
  await db().set('carts', { ...cart, items, updatedAt: nowIso() });
  res.json({ ok: true, count: items.reduce((s, i) => s + i.quantity, 0) });
}));

r.post('/cart/coupon', requireAuth, ah(async (req, res) => {
  const { code } = parse(z.object({ code: z.string().trim().toUpperCase().max(30) }), req.body);
  const cart = await getCart(req.user!.id);
  if (code) {
    const issue = await couponProblem(await findCoupon(code), req.user!.id);
    if (issue) throw badRequest(issue);
  }
  await db().set('carts', { ...cart, couponCode: code || undefined, updatedAt: nowIso() });
  res.json({ ok: true });
}));

r.post('/orders/checkout', requireAuth, requirePerm('shop:buy'), ah(async (req, res) => {
  const input = parse(checkoutSchema, req.body);
  const user = req.user!;
  const address = user.addresses.find((a) => a.id === input.addressId);
  if (!address) throw badRequest('Choose a delivery address.');
  const settings = await getSettings();
  const pm = settings.paymentMethods[input.paymentMethod];
  if (!pm?.enabled || !pm.configured) throw badRequest(`${pm?.label ?? input.paymentMethod} is not available right now.`);
  const online = input.paymentMethod === 'ESEWA' || input.paymentMethod === 'KHALTI';

  const result = await db().transaction(async (tx) => {
    // Idempotency: a retried submit returns the orders already created.
    const prior = await tx.get<{ id: string; orderIds: string[] }>('idempotency', `checkout:${user.id}:${input.idempotencyKey}`);
    if (prior) return { orderIds: prior.orderIds, paymentId: (prior as { paymentId?: string }).paymentId, replay: true };
    const cart = await getCart(user.id, tx);
    if (!cart.items.length) throw badRequest('Your cart is empty.');
    const products = new Map<string, Product>();
    const read = async (id: string) => {
      if (!products.has(id)) { const p = await tx.get<Product>('products', id); if (p) products.set(id, p); }
      return products.get(id) ?? null;
    };
    const q = await quote({ ...cart, couponCode: input.couponCode ?? cart.couponCode }, input.deliveryMethod, read, tx);
    // Never place the order at a different price without telling the customer.
    if (q.couponIssue) throw new CouponRejected(`${q.couponIssue} It was removed from your cart; please check the new total and place the order again.`);
    const problem = q.lines.find((l) => l.problem);
    if (problem) throw conflict(`${problem.product.name}: ${problem.problem}. Update your cart and try again.`);

    const orderIds: string[] = [];
    let grandTotal = 0;
    // Commission is frozen on every line now: later rate changes never alter this order.
    const rules = await commissionRules(tx);
    const placedAt = nowIso();
    const checkoutId = newId('chk_');
    const codCharge = input.paymentMethod === 'COD' ? round2(settings.finance.codCharge) : 0;
    for (const g of q.groups) {
      const items = g.lines.map((l, i) => ({
        productId: l.product.id, variantId: l.variantId, ...(l.bulkOfferId ? { bulkOfferId: l.bulkOfferId } : {}), vendorId: g.vendorId, name: l.product.name, sku: l.product.sku, unitPrice: l.unitPrice, quantity: l.quantity,
        discount: g.calc[i].discount, tax: g.calc[i].tax, lineTotal: g.calc[i].lineTotal,
        ...lineFinance({ productId: l.product.id, vendorId: g.vendorId, quantity: l.quantity, weightKg: l.product.weightKg }, g.calc[i], resolveCommissionRule(rules, { vendorId: g.vendorId, productId: l.product.id, at: placedAt }), settings),
      }));
      for (const it of items) if (it.weightKg === undefined) delete it.weightKg;
      const subtotal = round2(g.calc.reduce((s, c) => s + c.gross, 0));
      const discount = round2(g.calc.reduce((s, c) => s + c.discount, 0));
      const tax = round2(g.calc.reduce((s, c) => s + c.tax, 0));
      const total = round2(subtotal - discount + tax + g.shipping + codCharge);
      const commission = round2(items.reduce((s, it) => s + it.commission!.amount, 0));
      const vendorEarning = round2(items.reduce((s, it) => s + it.commission!.vendorEarning, 0));
      const orderNumber = await nextRef(tx, 'order', 'ORD');
      const order: Order = stamp({
        id: newId('o_'), orderNumber, userId: user.id, items, vendorIds: [g.vendorId], deliveryMethod: input.deliveryMethod, paymentMethod: input.paymentMethod,
        ...(q.couponApplied ? { couponCode: q.coupon!.code, couponId: q.coupon!.id } : {}), subtotal, discount, tax, shipping: g.shipping, total,
        status: 'PENDING' as OrderStatus, paymentStatus: 'PENDING' as const, history: [{ status: 'PENDING', at: nowIso(), by: user.id }], idempotencyKey: input.idempotencyKey,
        address: { ...address, instructions: input.deliveryInstructions ?? address.instructions }, contactEmail: user.email,
        shipment: { managedBy: 'SELLER' as const }, commission, vendorEarning, checkoutId, codCharge, financeVersion: 1,
      }, user.id);
      tx.set('orders', order);
      // Writing the offer here makes a second checkout of the same agreement conflict.
      for (const l of g.lines) if (l.bulkOfferId) tx.update('bulkOffers', l.bulkOfferId, { status: 'ORDERED', orderId: order.id, updatedAt: nowIso() });
      tx.set('deliveries', newDelivery(order));
      await bookOrderCreated(tx, order, user.id);
      // Offline methods: one payment record per vendor order. Online gateways: one payment for the whole checkout (created below).
      if (!online) {
        const payRef = await nextRef(tx, 'payment', 'PAY');
        tx.set('payments', stamp({ id: newId('pay_'), ref: payRef, kind: 'ORDER' as const, targetId: order.id, method: input.paymentMethod, amount: total, status: 'PENDING' as const }) as Payment);
      }
      orderIds.push(order.id);
      grandTotal = round2(grandTotal + total);
    }
    let paymentId: string | undefined;
    if (online) {
      const payRef = await nextRef(tx, 'payment', 'PAY');
      const payment: Payment = stamp({ id: newId('pay_'), ref: payRef, kind: 'ORDER' as const, targetId: orderIds[0], targetIds: orderIds, method: input.paymentMethod, amount: grandTotal, status: 'PENDING' as const });
      tx.set('payments', payment);
      paymentId = payment.id;
    }
    // Reserve stock.
    for (const l of q.lines) {
      const p = products.get(l.product.id)!;
      const variants = p.variants.map((v) => (v.id === l.variantId ? { ...v, stock: v.stock - l.quantity } : v));
      const stock = l.variantId ? p.stock : p.stock - l.quantity;
      tx.update('products', p.id, { stock, variants, soldCount: p.soldCount + l.quantity, status: stock <= 0 ? 'OUT_OF_STOCK' : p.status });
      p.stock = stock; p.variants = variants;
    }
    tx.set('carts', { ...cart, items: [], couponCode: undefined, updatedAt: nowIso() });
    tx.set('idempotency', { id: `checkout:${user.id}:${input.idempotencyKey}`, orderIds, paymentId, createdAt: nowIso() });
    // Writing the coupon makes simultaneous checkouts (and a simultaneous delete) conflict, so usage limits hold.
    if (q.couponApplied) tx.update('coupons', q.coupon!.id, { lastUsedAt: nowIso() });
    return { orderIds, paymentId, replay: false };
  }).catch(async (e) => {
    if (e instanceof CouponRejected) await db().set('carts', { ...(await getCart(user.id)), couponCode: undefined, updatedAt: nowIso() });
    throw e;
  });

  const orders = (await Promise.all(result.orderIds.map((id) => db().get<Order>('orders', id)))).filter(Boolean) as Order[];
  if (!result.replay) {
    for (const o of orders) {
      const vendor = await db().get<Vendor>('vendors', o.vendorIds[0]);
      await notify([user.id], { event: 'order.placed', title: `Order ${o.orderNumber} placed`, body: `Thank you! We've received your order.`, link: `/account/orders/${o.id}`, email: true });
      if (vendor) await notify([vendor.ownerUserId], { event: 'order.new', title: `New order ${o.orderNumber}`, body: `You have a new order with ${o.items.length} item(s).`, link: `/vendor/orders` });
      await audit(req, 'order.place', 'orders', o.id, { total: o.total });
    }
  }
  let payment;
  if (result.paymentId) {
    const pay = (await db().get<Payment>('payments', result.paymentId))!;
    payment = await initiatePayment(input.paymentMethod, { paymentRef: pay.ref, amount: pay.amount, description: `Byapari order ${orders.map((o) => o.orderNumber).join(', ')}`, customer: { name: user.name, email: user.email, phone: user.phone } });
    if (payment.gatewayRef) await db().update('payments', pay.id, { gatewayRef: payment.gatewayRef, updatedAt: nowIso() });
  } else payment = await initiatePayment(input.paymentMethod);
  if (input.paymentMethod === 'BANK_TRANSFER') payment = { ...payment, instructions: bankTransferInstructions(settings, orders.map((o) => o.orderNumber)) };
  res.status(result.replay ? 200 : 201).json({ orders, payment });
}));

/** What a bank-transfer customer is told: the platform's account details from Settings, or where to ask for them. */
function bankTransferInstructions(s: PlatformSettings, orderNumbers: string[]) {
  const refs = orderNumbers.join(', ');
  if (s.bankTransferDetails.trim()) return `Transfer the total to:\n${s.bankTransferDetails.trim()}\nUse ${refs} as the payment reference. Our finance team will confirm receipt.`;
  const contact = [s.support.phone, s.support.email].filter(Boolean).join(', ');
  return `Bank details have not been published yet. Contact support${contact ? ` (${contact})` : ''} for the account details and quote ${refs}.`;
}

async function loadOrderFor(req: Request, id: string) {
  const o = await db().get<Order>('orders', id);
  if (!o) throw notFound('Order not found');
  const u = req.user!;
  const allowed = o.userId === u.id || (u.vendorId && o.vendorIds.includes(u.vendorId)) || can(u, 'order:view_any') || can(u, 'finance:manage');
  if (!allowed) throw notFound('Order not found');
  return o;
}

r.get('/orders', requireAuth, ah(async (req, res) => {
  const scope = String(req.query.scope ?? 'mine');
  let items: Order[];
  if (scope === 'vendor') {
    if (!req.user!.vendorId) throw forbidden();
    items = await db().list<Order>('orders', { where: [['vendorIds', 'array-contains', req.user!.vendorId]] });
  } else if (scope === 'all') {
    if (!can(req.user, 'order:view_any') && !can(req.user, 'finance:manage')) throw forbidden();
    items = await db().list<Order>('orders');
  } else items = await db().list<Order>('orders', { where: [['userId', '==', req.user!.id]] });
  // One status, or several separated by commas (order tracking and fulfilment lists).
  if (req.query.status) { const wanted = String(req.query.status).split(','); items = items.filter((o) => wanted.includes(o.status)); }
  if (req.query.paymentStatus) items = items.filter((o) => o.paymentStatus === req.query.paymentStatus);
  if (req.query.from) items = items.filter((o) => o.createdAt >= String(req.query.from));
  if (req.query.to) items = items.filter((o) => o.createdAt <= `${String(req.query.to)}T23:59:59.999Z`);
  if (req.query.q) items = items.filter((o) => o.orderNumber.toLowerCase().includes(String(req.query.q).toLowerCase()));
  items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json(paginate(items, req.query));
}));

r.get('/orders/:id', requireAuth, ah(async (req, res) => {
  const o = await loadOrderFor(req, req.params.id);
  const payments = await paymentsForOrder(o.id);
  const settings = await getSettings();
  const deliveredAt = [...o.history].reverse().find((h) => h.status === 'DELIVERED')?.at;
  const returnOpen = o.status === 'DELIVERED' && Boolean(deliveredAt) && now().getTime() - Date.parse(deliveredAt!) <= settings.returnWindowDays * 86400000;
  const awaitingTransfer = o.userId === req.user!.id && o.paymentMethod === 'BANK_TRANSFER' && o.paymentStatus === 'PENDING' && o.status !== 'CANCELLED';
  res.json({ order: o, payments, returnWindowDays: settings.returnWindowDays, canReturn: o.userId === req.user!.id && returnOpen, paymentInstructions: awaitingTransfer ? bankTransferInstructions(settings, [o.orderNumber]) : null });
}));

async function paymentsForOrder(orderId: string) {
  const [direct, grouped] = await Promise.all([
    db().list<Payment>('payments', { where: [['targetId', '==', orderId]] }),
    db().list<Payment>('payments', { where: [['targetIds', 'array-contains', orderId]] }),
  ]);
  return [...new Map([...direct, ...grouped].map((p) => [p.id, p])).values()];
}

// ── Online payment verification (eSewa / Khalti) ─────────
// The result is applied by markGatewayPayment (lib/orderPayments), shared with the abandoned-payment sweep.

r.post('/payments/esewa/verify', requireAuth, ah(async (req, res) => {
  const { data } = parse(z.object({ data: z.string().min(10).max(4000) }), req.body);
  let ref = '';
  try { ref = JSON.parse(Buffer.from(data, 'base64').toString('utf8')).transaction_uuid; } catch { throw badRequest('Malformed eSewa response.'); }
  const [payment] = await db().list<Payment>('payments', { where: [['ref', '==', String(ref)]], limit: 1 });
  if (!payment || payment.method !== 'ESEWA') throw notFound('Payment not found');
  const order = await db().get<Order>('orders', payment.targetId);
  if (order?.userId !== req.user!.id) throw notFound('Payment not found');
  if (payment.status === 'PAID') return res.json({ ok: true, orderIds: payment.targetIds ?? [payment.targetId] });
  res.json(await markGatewayPayment(req, payment, await verifyEsewa(data, { paymentRef: payment.ref, amount: payment.amount })));
}));

r.post('/payments/khalti/verify', requireAuth, ah(async (req, res) => {
  const { pidx } = parse(z.object({ pidx: z.string().min(5).max(100) }), req.body);
  const [payment] = await db().list<Payment>('payments', { where: [['gatewayRef', '==', pidx]], limit: 1 });
  if (!payment || payment.method !== 'KHALTI') throw notFound('Payment not found');
  const order = await db().get<Order>('orders', payment.targetId);
  if (order?.userId !== req.user!.id) throw notFound('Payment not found');
  if (payment.status === 'PAID') return res.json({ ok: true, orderIds: payment.targetIds ?? [payment.targetId] });
  res.json(await markGatewayPayment(req, payment, await verifyKhalti(pidx, { amount: payment.amount })));
}));

// ── Unified order history (shopping orders + procurement purchase orders) ──
r.get('/my/transactions', requireAuth, ah(async (req, res) => {
  const type = String(req.query.type ?? 'ALL');
  const u = req.user!;
  const rows: { type: 'SHOPPING' | 'PROCUREMENT'; id: string; number: string; date: string; counterparty: string; total: number; status: string; paymentStatus?: string; link: string }[] = [];
  if (type !== 'PROCUREMENT') {
    const orders = await db().list<Order>('orders', { where: [['userId', '==', u.id]] });
    const vendors = new Map((await db().list<Vendor>('vendors')).map((v) => [v.id, v.businessName]));
    for (const o of orders) rows.push({ type: 'SHOPPING', id: o.id, number: o.orderNumber, date: o.createdAt, counterparty: vendors.get(o.vendorIds[0]) ?? 'Seller', total: o.total, status: o.status, paymentStatus: o.paymentStatus, link: `/account/orders/${o.id}` });
  }
  if (type !== 'SHOPPING') {
    const pos = (await db().list<PurchaseOrder>('purchaseOrders')).filter((p) => p.ownerUserId === u.id || (u.organizationId && p.organizationId === u.organizationId));
    for (const p of pos) rows.push({ type: 'PROCUREMENT', id: p.id, number: p.poNumber, date: p.createdAt, counterparty: p.vendorName, total: p.total, status: p.status, link: `/purchase-orders/${p.id}` });
  }
  rows.sort((a, b) => b.date.localeCompare(a.date));
  res.json(paginate(rows, req.query));
}));

/** Seller / delivery-side transitions. Customers may only cancel early, request returns and confirm delivery. */
const VENDOR_FLOW: Partial<Record<OrderStatus, OrderStatus[]>> = {
  PENDING: ['CONFIRMED', 'CANCELLED'], CONFIRMED: ['PROCESSING', 'CANCELLED'], PROCESSING: ['PACKED', 'CANCELLED'], PACKED: ['SHIPPED'],
  SHIPPED: ['OUT_FOR_DELIVERY', 'DELIVERED'], OUT_FOR_DELIVERY: ['DELIVERED'], RETURN_REQUESTED: ['RETURNED'],
};
const STATUS_TEXT: Partial<Record<OrderStatus, string>> = {
  CONFIRMED: 'confirmed by the seller', PROCESSING: 'being prepared', PACKED: 'packed and ready to ship', SHIPPED: 'shipped', OUT_FOR_DELIVERY: 'out for delivery',
  DELIVERED: 'delivered', CANCELLED: 'cancelled', RETURNED: 'returned', REFUNDED: 'refunded', RETURN_REQUESTED: 'marked for return',
};

r.patch('/orders/:id/status', requireAuth, ah(async (req, res) => {
  const { status, note, shipment } = parse(z.object({
    status: z.enum(['CONFIRMED', 'PROCESSING', 'PACKED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'RETURN_REQUESTED', 'RETURNED']),
    note: z.string().max(500).optional(),
    shipment: z.object({ managedBy: z.enum(['SELLER', 'PLATFORM']).optional(), courier: z.string().trim().max(80).optional(), trackingNumber: z.string().trim().max(80).optional(), trackingUrl: z.string().trim().url().max(300).optional().or(z.literal('')), estimatedDelivery: z.string().max(40).optional() }).optional(),
  }), req.body);
  const o = await loadOrderFor(req, req.params.id);
  const u = req.user!;
  const isVendor = Boolean(u.vendorId && o.vendorIds.includes(u.vendorId) && can(u, 'order:fulfil_own'));
  const isBuyer = o.userId === u.id;
  const settings = await getSettings();
  let ok = false;
  if (isBuyer && status === 'CANCELLED' && ['PENDING', 'CONFIRMED'].includes(o.status)) ok = true;
  if (isBuyer && status === 'RETURN_REQUESTED' && o.status === 'DELIVERED') {
    const deliveredAt = [...o.history].reverse().find((h) => h.status === 'DELIVERED')?.at;
    if (deliveredAt && now().getTime() - Date.parse(deliveredAt) > settings.returnWindowDays * 86400000) throw badRequest(`The ${settings.returnWindowDays}-day return window for this order has closed.`);
    if (!note || note.trim().length < 5) throw badRequest('Tell the seller why you are returning the order.');
    ok = true;
  }
  if ((isVendor || isAdmin(u) || can(u, 'delivery:update')) && VENDOR_FLOW[o.status]?.includes(status)) ok = true;
  if (!ok) throw badRequest(`Cannot change this order from ${o.status.replace(/_/g, ' ').toLowerCase()} to ${status.replace(/_/g, ' ').toLowerCase()}.`);
  if (status === 'SHIPPED' && !isBuyer && !shipment?.courier && !o.shipment?.courier) throw badRequest('Add the courier or delivery method when marking the order as shipped.');

  const updated = await db().transaction(async (tx) => {
    const cur = (await tx.get<Order>('orders', o.id))!;
    if (cur.status !== o.status) throw conflict('This order was just updated by someone else. Refresh and try again.');
    const patch: Partial<Order> = { status, updatedAt: nowIso(), history: [...cur.history, { status, at: nowIso(), by: u.id, note }] };
    if (shipment && !isBuyer) {
      // Once finance has handed the order to a platform delivery partner, the seller cannot switch it back.
      const assigned = await tx.get<{ managedBy: string; partnerId?: string }>('deliveries', cur.id);
      const managedBy = assigned?.managedBy === 'PLATFORM' && assigned.partnerId ? 'PLATFORM' as const : shipment.managedBy ?? cur.shipment?.managedBy ?? 'SELLER';
      patch.shipment = { ...(cur.shipment ?? {}), ...shipment, managedBy, trackingUrl: shipment.trackingUrl || undefined };
    }
    if (status === 'RETURN_REQUESTED') patch.returnReason = note;
    if (status === 'CANCELLED') {
      await restoreStock(tx, cur.items);
      if (cur.paymentStatus === 'PAID') patch.paymentStatus = 'REFUND_PENDING';
    }
    // Cash on delivery is collected by the courier when delivered.
    if (status === 'DELIVERED' && cur.paymentMethod === 'COD') {
      patch.paymentStatus = 'PAID';
      const [pay] = await tx.list<Payment>('payments', { where: [['targetId', '==', cur.id]], limit: 1 });
      if (pay) tx.update('payments', pay.id, { status: 'PAID', recordedBy: u.id, updatedAt: nowIso(), note: 'Collected on delivery' });
    }
    if (status === 'RETURN_REQUESTED') {
      const refund: Refund = stamp({ id: newId('rf_'), orderId: cur.id, userId: cur.userId, amount: cur.total, reason: note ?? 'Return requested', status: 'REQUESTED' as const, lines: cur.items.map((i, index) => ({ index, quantity: i.quantity })), shipping: cur.shipping, codCharge: cur.codCharge ?? 0, stage: 'AFTER_DELIVERY' as const });
      tx.set('refunds', refund);
    }
    tx.update('orders', cur.id, patch);
    // Ledger, delivery record and refunds for this change, in the same transaction.
    await onOrderStatus(tx, cur, { ...cur, ...patch } as Order, u.id);
    return { ...cur, ...patch } as Order;
  });
  await issueCustomerInvoice(updated);
  const tracking = updated.shipment?.trackingNumber ? ` Tracking: ${updated.shipment.courier ?? ''} ${updated.shipment.trackingNumber}.` : '';
  if (!isBuyer) await notify([o.userId], { event: `order.${status.toLowerCase()}`, title: `Order ${o.orderNumber} is ${STATUS_TEXT[status] ?? status.toLowerCase()}`, body: `${note ?? 'Your order status changed.'}${tracking}`, link: `/account/orders/${o.id}`, email: ['CONFIRMED', 'SHIPPED', 'DELIVERED', 'CANCELLED'].includes(status), sms: ['SHIPPED', 'OUT_FOR_DELIVERY'].includes(status) });
  else {
    const vendor = await db().get<Vendor>('vendors', o.vendorIds[0]);
    if (vendor) await notify([vendor.ownerUserId], { event: 'order.updated', title: `Order ${o.orderNumber} ${STATUS_TEXT[status] ?? status.toLowerCase()} by the customer`, body: note ?? '', link: '/vendor/orders' });
  }
  await audit(req, `order.${status.toLowerCase()}`, 'orders', o.id, { from: o.status });
  res.json(updated);
}));

/** Seller or delivery staff update courier / tracking details without changing the status. */
r.patch('/orders/:id/shipment', requireAuth, ah(async (req, res) => {
  const input = parse(z.object({ managedBy: z.enum(['SELLER', 'PLATFORM']), courier: z.string().trim().max(80).optional(), trackingNumber: z.string().trim().max(80).optional(), trackingUrl: z.string().trim().url().max(300).optional().or(z.literal('')), estimatedDelivery: z.string().max(40).optional() }), req.body);
  const o = await loadOrderFor(req, req.params.id);
  const u = req.user!;
  if (!(u.vendorId && o.vendorIds.includes(u.vendorId)) && !isAdmin(u) && !can(u, 'delivery:update')) throw forbidden();
  if (['DELIVERED', 'CANCELLED', 'RETURNED', 'REFUNDED'].includes(o.status)) throw conflict('Tracking can no longer be changed for this order.');
  const doc = await db().transaction(async (tx) => {
    const cur = (await tx.get<Order>('orders', o.id))!;
    const d = await deliveryFor(tx, cur);
    if (d.managedBy === 'PLATFORM' && d.partnerId && input.managedBy !== 'PLATFORM') throw conflict('Finance has assigned this order to a platform delivery partner.');
    const shipment = { ...input, trackingUrl: input.trackingUrl || undefined };
    tx.update('orders', cur.id, { shipment, updatedAt: nowIso() });
    tx.set('deliveries', { ...d, managedBy: input.managedBy, ...(input.trackingNumber ? { trackingNumber: input.trackingNumber } : {}), ...(!d.partnerId && input.courier ? { partnerName: input.courier } : {}), updatedAt: nowIso() });
    return { ...cur, shipment } as Order;
  });
  if (input.trackingNumber) await notify([o.userId], { event: 'order.tracking', title: `Tracking added for ${o.orderNumber}`, body: `${input.courier ?? 'Courier'}: ${input.trackingNumber}`, link: `/account/orders/${o.id}` });
  await audit(req, 'order.shipment', 'orders', o.id, input);
  res.json(doc);
}));

/** The customer confirms they received the order (e.g. after the seller marked it delivered). */
r.post('/orders/:id/confirm-delivery', requireAuth, ah(async (req, res) => {
  const o = await loadOrderFor(req, req.params.id);
  if (o.userId !== req.user!.id) throw forbidden();
  if (!['SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(o.status)) throw badRequest('You can confirm delivery once the order has been shipped.');
  const doc = await db().transaction(async (tx) => {
    const cur = (await tx.get<Order>('orders', o.id))!;
    const patch: Partial<Order> = { deliveryConfirmedAt: nowIso(), updatedAt: nowIso() };
    if (cur.status !== 'DELIVERED') {
      patch.status = 'DELIVERED';
      patch.history = [...cur.history, { status: 'DELIVERED', at: nowIso(), by: req.user!.id, note: 'Receipt confirmed by customer' }];
      // Same rule as the seller-side DELIVERED transition: cash on delivery is collected on handover.
      if (cur.paymentMethod === 'COD' && cur.paymentStatus !== 'PAID') {
        patch.paymentStatus = 'PAID';
        const [pay] = await tx.list<Payment>('payments', { where: [['targetId', '==', cur.id]], limit: 1 });
        if (pay) tx.update('payments', pay.id, { status: 'PAID', recordedBy: req.user!.id, updatedAt: nowIso(), note: 'Collected on delivery (confirmed by customer)' });
      }
    }
    tx.update('orders', cur.id, patch);
    await onOrderStatus(tx, cur, { ...cur, ...patch } as Order, req.user!.id);
    return { ...cur, ...patch } as Order;
  });
  await issueCustomerInvoice(doc);
  const vendor = await db().get<Vendor>('vendors', o.vendorIds[0]);
  if (vendor) await notify([vendor.ownerUserId], { event: 'order.delivery_confirmed', title: `${o.orderNumber}: delivery confirmed by customer`, body: 'The customer confirmed receipt.', link: '/vendor/orders' });
  await audit(req, 'order.confirm_delivery', 'orders', o.id);
  res.json(doc);
}));

export type { User };
export default r;

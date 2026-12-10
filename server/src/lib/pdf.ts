// Server-generated PDFs (comparative statement, purchase order, invoice) using PDFKit.
import PDFDocument from 'pdfkit';
import type { Writable } from 'node:stream';
import { formatMoney } from '../../../shared/calc';
import { formatAddress } from '../../../shared/nepal';
import type { CustomerInvoice, Settlement } from '../../../shared/finance';
import type { Bid, GoodsReceipt, Order, PlatformSettings, PurchaseOrder, Requirement, ScoredBid, Vendor } from '../../../shared/types';

const NAVY = '#173B65';
const TEAL = '#2878B5';

function header(doc: PDFKit.PDFDocument, settings: PlatformSettings, title: string, sub: string) {
  doc.rect(0, 0, doc.page.width, 70).fill(NAVY);
  doc.fillColor('#ffffff').fontSize(18).text(settings.platformName, 40, 22);
  doc.fontSize(9).fillColor('#cfe2f3').text(settings.tagline, 40, 44);
  doc.fillColor(NAVY).fontSize(16).text(title, 40, 90);
  doc.fontSize(9).fillColor('#555').text(sub, 40, 112);
  doc.moveDown(2);
}

function table(doc: PDFKit.PDFDocument, cols: { label: string; width: number; align?: 'left' | 'right' }[], rows: string[][], startY?: number) {
  let y = startY ?? doc.y;
  const x0 = 40;
  const drawRow = (cells: string[], bold: boolean, fill?: string) => {
    const h = Math.max(...cells.map((c, i) => doc.heightOfString(c, { width: cols[i].width - 8 }))) + 8;
    if (y + h > doc.page.height - 50) { doc.addPage(); y = 40; }
    if (fill) doc.rect(x0, y, cols.reduce((s, c) => s + c.width, 0), h).fill(fill);
    let x = x0;
    doc.fillColor(bold ? '#ffffff' : '#222').font(bold ? 'Helvetica-Bold' : 'Helvetica');
    cells.forEach((c, i) => { doc.text(c, x + 4, y + 4, { width: cols[i].width - 8, align: cols[i].align ?? 'left' }); x += cols[i].width; });
    y += h;
  };
  doc.fontSize(8);
  drawRow(cols.map((c) => c.label), true, TEAL);
  rows.forEach((r, i) => drawRow(r, false, i % 2 ? '#f3f6f9' : undefined));
  doc.font('Helvetica').fillColor('#222');
  doc.y = y + 10;
  doc.x = x0;
}

export function comparativePdf(out: Writable, d: { settings: PlatformSettings; requirement: Requirement; bids: Bid[]; vendors: Map<string, Vendor>; results: ScoredBid[]; recommendedBidId?: string; note?: string }) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 40 });
  doc.pipe(out);
  const r = d.requirement;
  header(doc, d.settings, 'Comparative Statement of Quotations', `${r.reference} · ${r.title} · Qty ${r.quantity} ${r.unit} · Method ${r.method} · Generated ${new Date().toLocaleString()}`);
  const w = r.weights;
  doc.fontSize(9).text(`Evaluation weights: Price ${w.price}% · Technical ${w.technical}% · Warranty ${w.warranty}% · Delivery ${w.delivery}% · Experience ${w.experience}%`);
  doc.moveDown();
  const cur = d.settings.currency;
  const rows = d.results.map((s) => {
    const b = d.bids.find((x) => x.id === s.bidId)!;
    const v = d.vendors.get(b.vendorId);
    return [String(s.rank), v?.businessName ?? '', `${b.line.brand} ${b.line.model}`, b.line.compliance, formatMoney(b.line.unitPrice, cur), formatMoney(b.pricing.discount, cur), formatMoney(b.pricing.tax, cur), formatMoney(b.pricing.shipping + b.pricing.additionalCosts, cur), formatMoney(b.pricing.total, cur), `${b.warrantyMonths} m`, `${b.deliveryDays} d`, v?.status ?? '', s.technicalPass ? s.weightedTotal.toFixed(2) : `Fail${b.disqualificationReason ? `: ${b.disqualificationReason}` : ''}`, b.id === d.recommendedBidId ? 'Recommended' : ''];
  });
  table(doc, [
    { label: '#', width: 22 }, { label: 'Vendor', width: 90 }, { label: 'Offered', width: 85 }, { label: 'Compliance', width: 55 }, { label: 'Unit price', width: 62, align: 'right' }, { label: 'Discount', width: 55, align: 'right' },
    { label: 'Tax', width: 55, align: 'right' }, { label: 'Delivery+other', width: 60, align: 'right' }, { label: 'Landed total', width: 70, align: 'right' }, { label: 'Warranty', width: 40 }, { label: 'Lead', width: 32 },
    { label: 'Verification', width: 50 }, { label: 'Score', width: 45 }, { label: 'Status', width: 40 },
  ], rows);
  if (d.note) { doc.moveDown().fontSize(10).fillColor(NAVY).text('Recommendation'); doc.fontSize(9).fillColor('#222').text(d.note); }
  doc.moveDown(2).fontSize(9).text('Prepared by: ____________________      Evaluation Committee: ____________________      Approved by: ____________________');
  doc.end();
}

export function purchaseOrderPdf(out: Writable, settings: PlatformSettings, po: PurchaseOrder, vendor: Vendor | null, receipts: GoodsReceipt[]) {
  const doc = new PDFDocument({ size: 'A4', margin: 40 });
  doc.pipe(out);
  const cur = settings.currency;
  header(doc, settings, `Purchase Order ${po.poNumber}`, `Status: ${po.status} · Requirement ${po.requirementRef} · Issued ${new Date(po.createdAt).toLocaleDateString()}`);
  const top = doc.y;
  doc.fontSize(10).fillColor(NAVY).text('Buyer', 40, top).fillColor('#222').fontSize(9).text(po.buyerName).text(`Deliver to: ${po.deliveryLocation}`).text(`Deliver by: ${new Date(po.deliveryDeadline).toLocaleDateString()}`);
  doc.fontSize(10).fillColor(NAVY).text('Vendor', 320, top).fillColor('#222').fontSize(9).text(po.vendorName, 320).text(vendor?.address ?? '', 320).text(`Reg. no: ${vendor?.registrationNumber ?? '-'}  PAN/VAT: ${vendor?.panVat ?? '-'}`, 320);
  doc.x = 40; doc.moveDown(2);
  table(doc, [{ label: 'Description', width: 190 }, { label: 'Brand / Model', width: 110 }, { label: 'Qty', width: 50, align: 'right' }, { label: 'Unit price', width: 80, align: 'right' }, { label: 'Amount', width: 85, align: 'right' }],
    po.items.map((i) => [i.description, `${i.brand} ${i.model}`, `${i.quantity} ${i.unit}`, formatMoney(i.unitPrice, cur), formatMoney(i.unitPrice * i.quantity, cur)]));
  const line = (l: string, v: number, bold = false) => { doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).text(`${l}: ${formatMoney(v, cur)}`, 300, doc.y, { width: 255, align: 'right' }); };
  line('Subtotal', po.subtotal); line('Discount', -po.discount); line('Tax', po.tax); line('Delivery', po.shipping); line('Other charges', po.additionalCosts); line('Total', po.total, true);
  doc.font('Helvetica').x = 40; doc.moveDown();
  doc.fontSize(10).fillColor(NAVY).text('Terms', 40).fillColor('#222').fontSize(9).text(`Payment terms: ${po.paymentTerms}`).text(`Warranty: ${po.warranty}`).text(po.terms);
  if (receipts.length) { doc.moveDown().fontSize(10).fillColor(NAVY).text('Goods receipts').fillColor('#222').fontSize(9); receipts.forEach((g) => doc.text(`${g.grnNumber} · ${new Date(g.createdAt).toLocaleDateString()} · accepted ${g.lines.reduce((s, l) => s + l.acceptedQty, 0)} · rejected ${g.lines.reduce((s, l) => s + l.rejectedQty, 0)}`)); }
  doc.moveDown(2).fontSize(10).fillColor(NAVY).text('Authorized signatures').fillColor('#222').fontSize(9);
  po.signatures.forEach((s) => doc.text(`${s.role}: ${s.name} — electronically approved ${new Date(s.at).toLocaleString()}`));
  doc.end();
}

export function orderInvoicePdf(out: Writable, settings: PlatformSettings, o: Order, vendorName: string) {
  const doc = new PDFDocument({ size: 'A4', margin: 40 });
  doc.pipe(out);
  const cur = settings.currency;
  header(doc, settings, `Order summary — ${o.orderNumber}`, `Sold by ${vendorName} · ${new Date(o.createdAt).toLocaleDateString()} · Payment ${o.paymentMethod} (${o.paymentStatus})`);
  doc.fontSize(9).text(`Ship to: ${o.address.fullName}, ${formatAddress(o.address)} · ${o.address.phone}`);
  doc.moveDown();
  table(doc, [{ label: 'Item', width: 200 }, { label: 'SKU', width: 70 }, { label: 'Qty', width: 40, align: 'right' }, { label: 'Price', width: 70, align: 'right' }, { label: 'Discount', width: 60, align: 'right' }, { label: 'Tax', width: 55, align: 'right' }],
    o.items.map((i) => [i.name, i.sku, String(i.quantity), formatMoney(i.unitPrice, cur), formatMoney(i.discount, cur), formatMoney(i.tax, cur)]));
  [['Subtotal', o.subtotal], ['Discount', -o.discount], ['Tax', o.tax], ['Shipping', o.shipping], ...(o.codCharge ? [['COD charge', o.codCharge]] : []), ['Total', o.total]].forEach(([l, v]) => doc.fontSize(9).text(`${l}: ${formatMoney(v as number, cur)}`, 300, doc.y, { width: 255, align: 'right' }));
  doc.end();
}

/** Generic tabular report (landscape A4). Long cell text is truncated so wide reports stay readable. */
export function reportPdf(out: Writable, d: { settings: PlatformSettings; title: string; rows: Record<string, string | number | null | undefined>[] }) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 40 });
  doc.pipe(out);
  header(doc, d.settings, d.title, `Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC · ${d.rows.length} rows`);
  const keys = Object.keys(d.rows[0] ?? { 'No data': '' }).slice(0, 12);
  const width = (doc.page.width - 80) / keys.length;
  const cell = (v: unknown) => { const s = v === null || v === undefined ? '' : typeof v === 'number' ? v.toLocaleString('en-IN') : String(v); return s.length > 60 ? `${s.slice(0, 57)}…` : s; };
  table(doc, keys.map((k) => ({ label: k, width, align: typeof d.rows[0]?.[k] === 'number' ? 'right' as const : 'left' as const })), d.rows.map((r) => keys.map((k) => cell(r[k]))), 135);
  doc.end();
}
const label = (v: string) => v.replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

/**
 * Customer invoice (A4). One per checkout, a section per seller. Shows prices, discounts, VAT, delivery and COD charges only:
 * never commission or platform margin. Payment and order status are printed as of the download time.
 */
export function customerInvoicePdf(out: Writable, inv: CustomerInvoice, live: { currency: string; paymentStatus: string; orderStatus: Record<string, string>; logo?: Buffer | null }) {
  const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `${inv.title} ${inv.invoiceNumber}`, Author: inv.company.name } });
  doc.pipe(out);
  const cur = live.currency;
  const m = (n: number) => formatMoney(n === 0 ? 0 : n, cur);
  /** Amount without the currency prefix, for narrow table columns (the currency is in the header). */
  const num = (n: number) => `${n < 0 ? '-' : ''}${formatMoney(Math.abs(n), cur).replace(/^\D+/, '')}`;
  const W = doc.page.width - 80;
  // Company block
  let logoW = 0;
  if (live.logo) { try { doc.image(live.logo, 40, 36, { fit: [90, 50] }); logoW = 100; } catch { /* unsupported image: skip the logo */ } }
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(14).text(inv.company.name, 40 + logoW, 38, { width: 280 - logoW });
  doc.font('Helvetica').fontSize(8).fillColor('#444');
  [inv.company.address, inv.company.panVat ? `PAN/VAT: ${inv.company.panVat}` : '', [inv.company.phone, inv.company.email].filter(Boolean).join(' · ')].filter(Boolean).forEach((t) => doc.text(t, 40 + logoW, doc.y, { width: 280 - logoW }));
  doc.font('Helvetica-Bold').fontSize(18).fillColor(NAVY).text(inv.title.toUpperCase(), 330, 38, { width: W - 290, align: 'right' });
  doc.font('Helvetica').fontSize(9).fillColor('#222');
  const meta: [string, string][] = [['Invoice no.', inv.invoiceNumber], ['Invoice date', new Date(inv.issuedAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })], ['Order(s)', inv.sellers.map((x) => x.orderNumber).join(', ')], ['Payment method', label(inv.paymentMethod)], ['Payment status', label(live.paymentStatus)]];
  let y = 64;
  for (const [k, v] of meta) {
    doc.fillColor('#666').text(k, 330, y, { width: 80 });
    doc.fillColor('#222').text(v, 410, y, { width: W - 370, align: 'right' });
    y += Math.max(13, doc.heightOfString(v, { width: W - 370 }) + 2);
  }
  y = Math.max(y, doc.y) + 10;
  doc.moveTo(40, y).lineTo(40 + W, y).strokeColor('#d0d7e2').stroke();
  // Customer
  doc.fillColor('#666').fontSize(8).text('BILL TO / DELIVER TO', 40, y + 8);
  doc.fillColor('#222').fontSize(10).font('Helvetica-Bold').text(inv.customer.name, 40, doc.y + 2);
  doc.font('Helvetica').fontSize(9).text(inv.customer.address, { width: 300 });
  doc.text([inv.customer.phone, inv.customer.email].filter(Boolean).join(' · '));
  doc.moveDown(0.8);
  // One section per seller
  for (const sec of inv.sellers) {
    if (doc.y > doc.page.height - 200) doc.addPage();
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(10).text(`Sold by ${sec.sellerName}`, 40, doc.y);
    doc.font('Helvetica').fontSize(8).fillColor('#555').text([sec.sellerPan ? `PAN/VAT ${sec.sellerPan}` : '', sec.sellerAddress ?? '', `Order ${sec.orderNumber} (${label(live.orderStatus[sec.orderId] ?? '')})`].filter(Boolean).join(' · '), 40, doc.y + 1, { width: W });
    doc.moveDown(0.3);
    table(doc, [
      { label: 'Product', width: 125 }, { label: 'SKU', width: 62 }, { label: 'Qty', width: 26, align: 'right' }, { label: `Unit price (${cur})`, width: 62, align: 'right' },
      { label: 'Subtotal', width: 62, align: 'right' }, { label: 'Discount', width: 56, align: 'right' }, { label: 'VAT', width: 58, align: 'right' }, { label: 'Amount', width: 64, align: 'right' },
    ], sec.items.map((i) => [i.name, i.sku, String(i.quantity), num(i.unitPrice), num(i.subtotal), i.productDiscount + i.couponDiscount ? num(-(i.productDiscount + i.couponDiscount)) : '-', `${num(i.tax)}${i.taxPercent ? `\n(${i.taxPercent}%)` : ''}`, num(i.lineTotal)]));
    const rows: [string, number][] = [['Product subtotal', sec.subtotal], ['Product discount', -sec.productDiscount], ['Coupon discount', -sec.couponDiscount], ['VAT', sec.tax], ['Delivery charge', sec.delivery], ['COD charge', sec.codCharge]];
    for (const [k, v] of rows.filter(([, v], i) => i === 0 || v !== 0)) doc.fontSize(8).fillColor('#444').text(`${k}: ${m(v)}`, 300, doc.y, { width: W - 260, align: 'right' });
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#222').text(`Seller total: ${m(sec.total)}`, 300, doc.y + 2, { width: W - 260, align: 'right' }).font('Helvetica');
    doc.moveDown(0.8);
  }
  // Grand totals
  if (doc.y > doc.page.height - 170) doc.addPage();
  const t = inv.totals;
  const boxY = doc.y;
  const lines = ([['Product subtotal', t.subtotal], ['Product discount', -t.productDiscount], ['Coupon discount', -t.couponDiscount], ['VAT', t.tax], ['Delivery charge', t.delivery], ['COD charge', t.codCharge]] as [string, number][])
    .filter(([k, v]) => v !== 0 || k === 'Product subtotal' || k === 'VAT' || k === 'Delivery charge');
  doc.rect(300, boxY, W - 260, 18 + lines.length * 13 + 22).fill('#f3f6f9');
  let ty = boxY + 8;
  for (const [k, v] of lines) { doc.fillColor('#444').fontSize(9).text(k, 310, ty, { width: 120 }); doc.text(m(v), 430, ty, { width: W - 400, align: 'right' }); ty += 13; }
  doc.font('Helvetica-Bold').fontSize(11).fillColor(NAVY).text('Grand total', 310, ty + 6, { width: 120 }).text(m(t.total), 430, ty + 6, { width: W - 400, align: 'right' }).font('Helvetica');
  doc.y = ty + 34;
  doc.fontSize(8).fillColor('#666').text(`Payment and order status shown as of ${new Date().toLocaleString('en-GB')}. ${inv.company.footer}`, 40, doc.y, { width: W });
  doc.end();
}

/** Vendor settlement statement (A4): period, every line with its order and commission rate, totals and payout status. */
export function settlementStatementPdf(out: Writable, s: Settlement, d: { settings: PlatformSettings; vendor: Vendor | null }) {
  const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `Settlement statement ${s.ref}` } });
  doc.pipe(out);
  const m = (n: number) => formatMoney(n === 0 ? 0 : n, d.settings.currency);
  const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '-');
  header(doc, d.settings, `Settlement statement ${s.ref}`, `${s.vendorName} · ${s.periodStart ? `${day(s.periodStart)} – ` : 'Up to '}${day(s.periodEnd)} · ${label(s.kind)} · Status: ${label(s.status)}`);
  const v = d.vendor;
  doc.fontSize(9).fillColor('#222').text([v?.businessName, v?.panVat ? `PAN/VAT ${v.panVat}` : '', v?.address, v?.email].filter(Boolean).join(' · '));
  if (s.payoutAccount) doc.text(`Payout to: ${label(s.payoutAccount.method)} · ${s.payoutAccount.account}`);
  doc.moveDown();
  const t = s.totals;
  const summary: [string, number][] = [['Previous balance carried over', t.previousBalance], ['Eligible sales', t.eligibleSales], ['Platform commission', -t.commission], ['Refunds', -t.refunds], ['COD cash kept by you', -t.codHeldByVendor], ['Deductions', -t.deductions], ['Adjustments', t.adjustments]];
  for (const [k, val] of summary.filter(([k, v]) => v !== 0 || k === 'Eligible sales' || k === 'Platform commission')) {
    const y = doc.y;
    doc.fontSize(9).fillColor('#444').text(k, 40, y, { width: 300 });
    doc.text(m(val), 340, y, { width: 215, align: 'right' });
  }
  const ny = doc.y + 4;
  doc.font('Helvetica-Bold').fontSize(11).fillColor(NAVY).text(t.net >= 0 ? 'Net payable to you' : 'Net amount you owe', 40, ny, { width: 300 });
  doc.text(m(Math.abs(t.net)), 340, ny, { width: 215, align: 'right' }).font('Helvetica');
  doc.x = 40;
  doc.moveDown();
  table(doc, [{ label: 'Date', width: 62 }, { label: 'Order', width: 78 }, { label: 'Description', width: 215 }, { label: 'Rate', width: 70 }, { label: 'Amount', width: 90, align: 'right' }],
    s.lines.map((l) => [day(l.occurredAt), l.orderNumber ?? '-', `${l.carriedOver ? '[carried over] ' : ''}${l.description}`, l.kind === 'COMMISSION' ? l.commissionRate ?? '' : '', m(l.amount)]));
  doc.fontSize(9).fillColor('#222').text(`Payout status: ${label(s.status)}${s.payout?.reference ? ` · Payment reference ${s.payout.reference}` : ''}${s.payout?.paidAt ? ` · Paid ${day(s.payout.paidAt)}` : ''}`);
  doc.fontSize(8).fillColor('#666').text('Generated statements are not payments. Money is transferred only after approval, and recorded as paid only once the transfer is verified.', { width: 515 });
  doc.end();
}

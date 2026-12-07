// Server-generated PDFs (comparative statement, purchase order, invoice) using PDFKit.
import PDFDocument from 'pdfkit';
import type { Writable } from 'node:stream';
import { formatMoney } from '../../../shared/calc';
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
  header(doc, settings, `Tax Invoice — ${o.orderNumber}`, `Sold by ${vendorName} · ${new Date(o.createdAt).toLocaleDateString()} · Payment ${o.paymentMethod} (${o.paymentStatus})`);
  doc.fontSize(9).text(`Bill / ship to: ${o.address.fullName}, ${o.address.line1}, ${o.address.city}, ${o.address.country} · ${o.address.phone}`);
  doc.moveDown();
  table(doc, [{ label: 'Item', width: 200 }, { label: 'SKU', width: 70 }, { label: 'Qty', width: 40, align: 'right' }, { label: 'Price', width: 70, align: 'right' }, { label: 'Discount', width: 60, align: 'right' }, { label: 'Tax', width: 55, align: 'right' }],
    o.items.map((i) => [i.name, i.sku, String(i.quantity), formatMoney(i.unitPrice, cur), formatMoney(i.discount, cur), formatMoney(i.tax, cur)]));
  [['Subtotal', o.subtotal], ['Discount', -o.discount], ['Tax', o.tax], ['Shipping', o.shipping], ['Total', o.total]].forEach(([l, v]) => doc.fontSize(9).text(`${l}: ${formatMoney(v as number, cur)}`, 300, doc.y, { width: 255, align: 'right' }));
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
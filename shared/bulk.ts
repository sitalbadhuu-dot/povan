// Bulk deals: a seller marks an existing product as a bulk listing, buyers offer a price for a quantity, and the two
// negotiate. An agreed price becomes an ordinary cart line. Separate from reverse bidding on buyer requirements.
import { z } from 'zod';
import { round2 } from './calc';
import type { BaseDoc } from './types';

/** Stored on the product. Price excludes VAT, like every product price. */
export interface BulkDeal {
  active: boolean;
  minQty: number;
  unitPrice: number;
  negotiable: boolean;
  note?: string;
  endsAt?: string | null;
}
export const bulkDealSchema = z.object({
  active: z.boolean(),
  minQty: z.coerce.number().int().min(2, 'At least 2').max(1_000_000),
  unitPrice: z.coerce.number().max(1e9).transform(round2).refine((v) => v > 0, 'Enter a price'),
  negotiable: z.boolean(),
  note: z.string().trim().max(300).optional(),
  endsAt: z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Enter a valid date').nullable().optional(),
});
export const dealLive = (d: BulkDeal | null | undefined, nowMs: number): d is BulkDeal => Boolean(d?.active && (!d.endsAt || Date.parse(d.endsAt) > nowMs));

/** Days the other side has to answer, and days an agreed price stays valid. */
export const BULK_OFFER_DAYS = 7;

export type BulkOfferStatus = 'PENDING' | 'COUNTERED' | 'ACCEPTED' | 'ORDERED' | 'REJECTED' | 'WITHDRAWN' | 'EXPIRED';
export const OPEN_OFFER: BulkOfferStatus[] = ['PENDING', 'COUNTERED'];
export interface BulkOffer extends BaseDoc {
  ref: string;
  productId: string;
  productName: string;
  unit: string;
  vendorId: string;
  buyerUserId: string;
  buyerName: string;
  quantity: number;
  unitPrice: number;
  /** PENDING waits for the seller, COUNTERED waits for the buyer. */
  status: BulkOfferStatus;
  expiresAt: string;
  history: { by: 'BUYER' | 'SELLER'; action: 'OFFER' | 'COUNTER' | 'ACCEPT' | 'REJECT' | 'WITHDRAW'; unitPrice: number; quantity: number; note?: string; at: string }[];
  orderId?: string;
}
/** Open and agreed offers lapse on their own once the time is up. */
export const offerStatus = (o: Pick<BulkOffer, 'status' | 'expiresAt'>, nowMs: number): BulkOfferStatus =>
  [...OPEN_OFFER, 'ACCEPTED'].includes(o.status) && Date.parse(o.expiresAt) <= nowMs ? 'EXPIRED' : o.status;

const note = z.string().trim().max(500).optional();
export const bulkOfferSchema = z.object({
  productId: z.string().min(1).max(60), quantity: z.coerce.number().int().positive().max(1_000_000), unitPrice: z.coerce.number().max(1e9).transform(round2).refine((v) => v > 0, 'Enter a price'), note,
});
export const bulkReplySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('ACCEPT'), note }),
  z.object({ action: z.literal('REJECT'), note }),
  z.object({ action: z.literal('WITHDRAW'), note }),
  z.object({ action: z.literal('COUNTER'), unitPrice: z.coerce.number().max(1e9).transform(round2).refine((v) => v > 0, 'Enter a price'), quantity: z.coerce.number().int().positive().max(1_000_000), note }),
]);

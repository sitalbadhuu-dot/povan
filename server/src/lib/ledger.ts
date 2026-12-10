// Append-only double-entry ledger. Entries are never updated or deleted; corrections are new entries.
// Each entry's id is derived from a business key (e.g. "commission:o_123"), so booking the same event twice is impossible.
import type { Tx } from '../db/store';
import { nowIso } from './core';
import { balancePostings, ledgerId, type LedgerEntry, type LedgerEvent, type Posting } from '../../../shared/finance';

/** Keys booked earlier in this transaction (a transaction cannot read its own pending writes). */
const pending = new WeakMap<Tx, Set<string>>();

export interface PostInput {
  key: string;
  event: LedgerEvent;
  memo: string;
  postings: Posting[];
  occurredAt?: string;
  orderId?: string;
  orderNumber?: string;
  vendorId?: string;
  partnerId?: string;
  refundId?: string;
  settlementId?: string;
  remittanceId?: string;
  amount?: number;
}

/** Books an entry once. Returns null when the key was already booked (duplicate) or nothing moves. Throws if unbalanced. */
export async function post(tx: Tx, input: PostInput, by: string): Promise<LedgerEntry | null> {
  const id = ledgerId(input.key);
  const seen = pending.get(tx) ?? new Set<string>();
  pending.set(tx, seen);
  if (seen.has(id) || (await tx.get('ledgerEntries', id))) return null;
  const postings = balancePostings(input.postings);
  if (!postings.length && input.event !== 'ORDER_CREATED') return null;
  const at = nowIso();
  const entry: LedgerEntry = { ...input, id, postings, occurredAt: input.occurredAt ?? at, createdAt: at, createdBy: by };
  // Optional fields left undefined are dropped by the Firestore adapter; strip them here for the local store too.
  for (const k of Object.keys(entry) as (keyof LedgerEntry)[]) if (entry[k] === undefined) delete entry[k];
  seen.add(id);
  tx.set('ledgerEntries', entry);
  return entry;
}

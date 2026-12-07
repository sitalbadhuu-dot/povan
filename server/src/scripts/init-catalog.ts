// `npm run init-catalog` — loads the 18 standard categories (with subcategories) into a real database.
// Safe to run more than once: categories that already exist (by id) are left untouched, and nothing is deleted.
// This is NOT demo data: records are not flagged as samples and no users, vendors or products are created.
import { db, initStore } from '../db';
import { LocalStore } from '../db/localStore';
import { nowIso } from '../lib/core';
import { standardCategories } from '../seed/seed';
import type { Category } from '../../../shared/types';

const store = await initStore();
const t = nowIso();
let added = 0;
for (const c of standardCategories({ createdAt: t, updatedAt: t })) {
  if (await db().get<Category>('categories', c.id)) continue;
  await db().set('categories', c);
  added++;
}
if (store instanceof LocalStore) store.flushNow();
console.log(`init-catalog: added ${added} categor${added === 1 ? 'y' : 'ies'}; existing ones were left unchanged.`);
process.exit(0);

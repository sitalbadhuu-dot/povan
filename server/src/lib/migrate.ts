// Idempotent startup migration: brings data written by earlier versions up to the current model
// without deleting anything. Safe to run on every boot.
import { db } from '../db';
import { nowIso } from './core';
import { provinceOfDistrict } from '../../../shared/nepal';
import { hideStarterBanners, importSettingsBanners } from './promotions';
import { backfillOrderFinance, ensurePlatformCommissionRule } from './finance';
import type { Address, Order, Organization, User } from '../../../shared/types';

const STATUS_MAP: Record<string, Order['status']> = { PLACED: 'PENDING', DISPATCHED: 'SHIPPED' };

function upgradeAddress(a: Address): Address {
  if (a.province && a.street && a.municipality) return a;
  const district = a.district || a.city || '';
  return {
    ...a,
    district,
    province: a.province || (provinceOfDistrict(district) ?? 'Bagmati') as Address['province'],
    municipality: a.municipality || a.city || district,
    street: a.street || a.line1 || '',
  };
}

export async function migrate() {
  let changed = 0;
  for (const o of await db().list<Order>('orders')) {
    const status = STATUS_MAP[o.status as string];
    const history = o.history.map((h) => ({ ...h, status: STATUS_MAP[h.status as string] ?? h.status }));
    const address = o.address ? upgradeAddress(o.address) : o.address;
    if (status || history.some((h, i) => h.status !== o.history[i].status) || address !== o.address) {
      await db().update<Order>('orders', o.id, { ...(status ? { status } : {}), history, address, updatedAt: nowIso() });
      changed++;
    }
  }
  for (const u of await db().list<User>('users')) {
    const addresses = (u.addresses ?? []).map(upgradeAddress);
    if (addresses.some((a, i) => a !== u.addresses[i])) { await db().update<User>('users', u.id, { addresses }); changed++; }
  }
  // One login for buying and selling: accounts registered only as sellers gain the buyer role. Nothing is removed.
  for (const u of await db().list<User>('users', { where: [['roles', 'array-contains', 'VENDOR']] })) {
    if (!u.roles.includes('CUSTOMER')) { await db().update<User>('users', u.id, { roles: ['CUSTOMER', ...u.roles], updatedAt: nowIso() }); changed++; }
  }
  for (const org of await db().list<Organization>('organizations')) {
    if (!org.verificationStatus) { await db().update<Organization>('organizations', org.id, { verificationStatus: 'UNVERIFIED' }); changed++; }
  }
  // Finance (0.0.2): initial platform commission rule, then ledger / delivery records for earlier orders.
  if (await ensurePlatformCommissionRule()) changed++;
  for (const o of await db().list<Order>('orders')) if (await backfillOrderFinance(o)) changed++;
  // Homepage banners moved from the platform settings to their own collection.
  changed += await importSettingsBanners();
  changed += await hideStarterBanners();
  if (changed) console.log(`Migrated ${changed} record(s) to the current data model.`);
  return changed;
}

// Advertisement / campaign popups. Admins (permission campaign:manage) create and schedule campaigns; the storefront
// reads only the campaigns that are live right now. Every rule is enforced here, not in the browser.
import { Router } from 'express';
import { db } from '../db';
import { requirePerm } from '../auth/auth';
import { ah, badRequest, newId, notFound, now, nowIso, parse, stamp } from '../lib/core';
import { audit } from '../lib/services';
import { CAMPAIGN_IMAGE_MAX_BYTES, CAMPAIGN_IMAGE_TYPES, campaignSchema, campaignStatus, type CampaignInput } from '../../../shared/campaigns';
import type { Campaign, PublicCampaign, StoredFile } from '../../../shared/types';

const r = Router();
const MAX_CAMPAIGNS = 200;

/** The banner must be an uploaded PUBLIC image (PNG / JPEG / WEBP, ≤ 5 MB). The upload route already checked its real content type. */
async function assertBanner(fileId: string) {
  const f = await db().get<StoredFile>('files', fileId);
  if (!f) throw badRequest('The banner image was not found. Upload it again.');
  if (f.scope.kind !== 'PUBLIC') throw badRequest('Upload the banner as a public image.');
  if (!CAMPAIGN_IMAGE_TYPES.includes(f.mimeType)) throw badRequest('The banner must be a PNG, JPEG or WEBP image.');
  if (f.size > CAMPAIGN_IMAGE_MAX_BYTES) throw badRequest(`The banner must be ${CAMPAIGN_IMAGE_MAX_BYTES / 1024 / 1024} MB or smaller.`);
}

const withStatus = (c: Campaign) => ({ ...c, status: campaignStatus(c, now().getTime()), imageUrl: `/api/files/${c.imageFileId}` });

function toDoc(input: CampaignInput) {
  // Optional fields are stored as '' when cleared, so the Firestore adapter (which drops undefined) also clears them.
  return { ...input, description: input.description ?? '', ctaText: input.ctaText ?? '', startAt: input.startAt ?? '', endAt: input.endAt ?? '' };
}

// ── Storefront ──
r.get('/campaigns/active', ah(async (_req, res) => {
  const t = now().getTime();
  const live = (await db().list<Campaign>('campaigns')).filter((c) => campaignStatus(c, t) === 'ACTIVE');
  const out: PublicCampaign[] = live
    .sort((a, b) => b.priority - a.priority || b.updatedAt.localeCompare(a.updatedAt))
    .map((c) => ({
      id: c.id, name: c.name, description: c.description || undefined, linkUrl: c.linkUrl, openInNewTab: c.openInNewTab, clickTarget: c.clickTarget,
      ctaText: c.ctaText || undefined, durationSeconds: c.durationSeconds, frequency: c.frequency, delaySeconds: c.delaySeconds, devices: c.devices,
      priority: c.priority, updatedAt: c.updatedAt, imageUrl: `/api/files/${c.imageFileId}`,
    }));
  res.setHeader('Cache-Control', 'no-store');
  res.json(out);
}));

// ── Admin ──
r.get('/admin/campaigns', requirePerm('campaign:manage'), ah(async (_req, res) => {
  const list = (await db().list<Campaign>('campaigns')).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json(list.map(withStatus));
}));

r.get('/admin/campaigns/:id', requirePerm('campaign:manage'), ah(async (req, res) => {
  const c = await db().get<Campaign>('campaigns', req.params.id);
  if (!c) throw notFound('Campaign not found');
  res.json(withStatus(c));
}));

r.post('/admin/campaigns', requirePerm('campaign:manage'), ah(async (req, res) => {
  const input = parse(campaignSchema, req.body);
  await assertBanner(input.imageFileId);
  if ((await db().count('campaigns')) >= MAX_CAMPAIGNS) throw badRequest(`There are already ${MAX_CAMPAIGNS} campaigns. Delete old ones first.`);
  const doc = stamp({ id: newId('cmp_'), ...toDoc(input) }, req.user!.id) as Campaign;
  await db().set('campaigns', doc);
  await audit(req, 'campaign.create', 'campaigns', doc.id, { name: doc.name, enabled: doc.enabled });
  res.status(201).json(withStatus(doc));
}));

r.put('/admin/campaigns/:id', requirePerm('campaign:manage'), ah(async (req, res) => {
  const cur = await db().get<Campaign>('campaigns', req.params.id);
  if (!cur) throw notFound('Campaign not found');
  const input = parse(campaignSchema, req.body);
  if (input.imageFileId !== cur.imageFileId) await assertBanner(input.imageFileId);
  const doc = await db().update<Campaign>('campaigns', cur.id, { ...toDoc(input), updatedAt: nowIso() });
  await audit(req, 'campaign.update', 'campaigns', cur.id, { name: doc.name, enabled: doc.enabled });
  res.json(withStatus(doc));
}));

/** Switch a campaign on or off without resending the whole form. */
r.post('/admin/campaigns/:id/enabled', requirePerm('campaign:manage'), ah(async (req, res) => {
  const cur = await db().get<Campaign>('campaigns', req.params.id);
  if (!cur) throw notFound('Campaign not found');
  const enabled = req.body?.enabled === true;
  const doc = await db().update<Campaign>('campaigns', cur.id, { enabled, updatedAt: nowIso() });
  await audit(req, enabled ? 'campaign.enable' : 'campaign.disable', 'campaigns', cur.id);
  res.json(withStatus(doc));
}));

/** "Run only this campaign": enables it and disables every other campaign in one step. */
r.post('/admin/campaigns/:id/activate-only', requirePerm('campaign:manage'), ah(async (req, res) => {
  const cur = await db().get<Campaign>('campaigns', req.params.id);
  if (!cur) throw notFound('Campaign not found');
  const others = await db().list<Campaign>('campaigns', { where: [['enabled', '==', true]] });
  await db().transaction(async (tx) => {
    for (const c of others) if (c.id !== cur.id) tx.update('campaigns', c.id, { enabled: false, updatedAt: nowIso() });
    tx.update('campaigns', cur.id, { enabled: true, updatedAt: nowIso() });
  });
  await audit(req, 'campaign.activate_only', 'campaigns', cur.id, { disabled: others.filter((c) => c.id !== cur.id).map((c) => c.id) });
  res.json(withStatus((await db().get<Campaign>('campaigns', cur.id))!));
}));

r.delete('/admin/campaigns/:id', requirePerm('campaign:manage'), ah(async (req, res) => {
  const cur = await db().get<Campaign>('campaigns', req.params.id);
  if (!cur) throw notFound('Campaign not found');
  await db().delete('campaigns', cur.id);
  await audit(req, 'campaign.delete', 'campaigns', cur.id, { name: cur.name });
  res.json({ ok: true });
}));

export default r;

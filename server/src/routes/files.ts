// Secure file upload/download. Local mode stores files under data/uploads; Firebase mode uses
// Cloud Storage. Downloads always pass through this route so access is checked server-side.
import fs from 'node:fs';
import path from 'node:path';
import { Router, type Request } from 'express';
import multer from 'multer';
import { config } from '../config';
import { db } from '../db';
import { isAdmin, requireAuth } from '../auth/auth';
import { ah, badRequest, newId, notFound, now, stamp } from '../lib/core';
import type { Bid, Requirement, StoredFile, Vendor } from '../../../shared/types';
import { canDownloadConstructionFile } from '../lib/constructionMarket';
import { canViewRequirementAsBuyer, OPEN_STATUSES, vendorEligibility } from './procurementAccess';

const r = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxUploadBytes, files: 1 } });

// Content sniffing: the declared MIME type must match the file's magic bytes.
const MAGIC: Record<string, (b: Buffer) => boolean> = {
  'application/pdf': (b) => b.subarray(0, 5).toString() === '%PDF-',
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/webp': (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': (b) => b[0] === 0x50 && b[1] === 0x4b,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': (b) => b[0] === 0x50 && b[1] === 0x4b,
};

r.post('/files', requireAuth, upload.single('file'), ah(async (req, res) => {
  const f = req.file;
  if (!f) throw badRequest('Choose a file to upload.');
  if (!config.allowedUploadTypes.includes(f.mimetype) || !MAGIC[f.mimetype]?.(f.buffer)) throw badRequest('Only PDF, PNG, JPEG, WEBP, XLSX and DOCX files are allowed.');
  const id = newId('f_');
  const safeName = path.basename(f.originalname).replace(/[^\w.\- ]+/g, '_').slice(0, 150);
  const storagePath = `${req.user!.id}/${id}`;
  if (config.dataMode === 'firebase') {
    const { getStorage } = await import('firebase-admin/storage');
    const { getAdmin } = await import('../lib/firebaseAdmin');
    await getStorage(getAdmin()).bucket().file(`uploads/${storagePath}`).save(f.buffer, { contentType: f.mimetype, resumable: false });
  } else {
    const dest = path.join(config.uploadDir, storagePath);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, f.buffer);
  }
  const scope = req.body.scope === 'PUBLIC' && f.mimetype.startsWith('image/') ? { kind: 'PUBLIC' as const } : { kind: 'PRIVATE' as const };
  const doc: StoredFile = stamp({ id, ownerUserId: req.user!.id, fileName: safeName, mimeType: f.mimetype, size: f.size, storagePath, scope });
  await db().set('files', doc);
  res.status(201).json({ id, fileName: safeName, size: f.size, mimeType: f.mimetype });
}));

async function canDownload(req: Request, file: StoredFile) {
  const u = req.user;
  if (file.scope.kind === 'PUBLIC') return true;
  if (!u) return false;
  if (file.ownerUserId === u.id) return true;
  // Sealed bids: administrators follow the same opening rule as the buyer (checked below).
  if (isAdmin(u) && file.scope.kind !== 'BID') return true;
  if (file.scope.kind === 'VENDOR') return u.vendorId === file.scope.vendorId;
  if (file.scope.kind === 'CONSTRUCTION' || file.scope.kind === 'CONSTRUCTION_QUOTE') return canDownloadConstructionFile(u, file.scope);
  if (file.scope.kind === 'REQUIREMENT' || file.scope.kind === 'BID') {
    const reqmt = await db().get<Requirement>('requirements', file.scope.requirementId);
    if (!reqmt) return false;
    if (file.scope.kind === 'REQUIREMENT') {
      if (await canViewRequirementAsBuyer(u, reqmt)) return true;
      if (!u.vendorId) return false;
      // Vendors who already quoted keep access; others only while bidding is open and only if they may bid.
      const mine = await db().list<Bid>('bids', { where: [['requirementId', '==', reqmt.id], ['vendorId', '==', u.vendorId]], limit: 1 });
      if (mine.length) return true;
      if (!OPEN_STATUSES.includes(reqmt.status) || now().getTime() >= Date.parse(reqmt.bidDeadline)) return false;
      const vendor = await db().get<Vendor>('vendors', u.vendorId);
      return (await vendorEligibility(vendor, reqmt)).ok;
    }
    // Bid documents: buyers only after bid opening; the bidding vendor always.
    const bids = await db().list<Bid>('bids', { where: [['requirementId', '==', reqmt.id]] });
    const bid = bids.find((b) => b.documents.some((d) => d.fileId === file.id));
    if (!bid) return false;
    if (u.vendorId === bid.vendorId) return true;
    return (await canViewRequirementAsBuyer(u, reqmt)) && Date.parse(reqmt.bidOpeningAt) <= now().getTime() && bid.status !== 'DRAFT';
  }
  return false;
}

r.get('/files/:id', ah(async (req, res) => {
  const file = await db().get<StoredFile>('files', req.params.id);
  if (!file || !(await canDownload(req, file))) throw notFound('File not found');
  res.setHeader('Content-Type', file.mimeType);
  // ASCII fallback plus RFC 5987 UTF-8 name, so Nepali (Devanagari) file names download instead of breaking the header.
  const asciiName = file.fileName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '');
  res.setHeader('Content-Disposition', `inline; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (config.dataMode === 'firebase') {
    const { getStorage } = await import('firebase-admin/storage');
    const { getAdmin } = await import('../lib/firebaseAdmin');
    getStorage(getAdmin()).bucket().file(`uploads/${file.storagePath}`).createReadStream().pipe(res);
  } else {
    const p = path.join(config.uploadDir, file.storagePath);
    if (!fs.existsSync(p)) throw notFound('File missing from storage');
    fs.createReadStream(p).pipe(res);
  }
}));

export default r;

/** Reads a stored file's bytes (e.g. the invoice logo). Null when missing. Callers must do their own access checks. */
export async function readStoredFile(file: StoredFile): Promise<Buffer | null> {
  try {
    if (config.dataMode === 'firebase') {
      const { getStorage } = await import('firebase-admin/storage');
      const { getAdmin } = await import('../lib/firebaseAdmin');
      const [buf] = await getStorage(getAdmin()).bucket().file(`uploads/${file.storagePath}`).download();
      return buf;
    }
    const p = path.join(config.uploadDir, file.storagePath);
    return fs.existsSync(p) ? fs.readFileSync(p) : null;
  } catch {
    return null;
  }
}

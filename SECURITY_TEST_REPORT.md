# Security Test Report: Byapari v0.01

This was a defensive test, run only against local scratch and in-memory environments, with no destructive testing. It does not claim the system is completely secure; it reports what was tested and found.

## Findings

| ID | Finding | Risk | Status |
|---|---|---|---|
| QA-004 | ADMIN and SUPER_ADMIN could download sealed bid documents before the bid opening time | High: breaks sealed-bid confidentiality and procurement fairness | Fixed, regression test added |
| QA-005 | Any vendor could download attachments of open requirements they were not eligible for (wrong category, unverified) | Medium: needs the random file ID, but exposes private procurement documents | Fixed, regression test added |
| QA-002 / QA-003 | An award could be approved on a cancelled requirement; the recommended or awarded bid could be disqualified after approval was requested | High: integrity of awards and purchase orders | Fixed, regression tests added |
| QA-001 | Unknown variant ID let a customer order without stock deduction | High: inventory integrity | Fixed, regression test added |
| QA-008 | Oversized upload produced a 500 and a server error log | Low | Fixed |

## Controls verified (tests executed)

**Authentication**
- Bcrypt password hashes are never returned.
- Email verification is required for sensitive actions.
- Reset and verify tokens are single-use.
- Unknown emails get the same response, so emails cannot be enumerated.
- After 5 wrong passwords the account is locked.
- `logout-all` revokes tokens.
- Suspended users are blocked immediately.
- Forged, expired and missing JWTs → 401.

**Authorization (backend)**
- Role and permission checks were verified on admin, settings, campaign, finance, vendor-verification, evaluation, approval and PO endpoints.
- The frontend is not relied upon.

**IDOR**
- Other vendors' orders, bids, revisions, buyer bid lists, POs and finance → 404 or 403.
- Organization requirements are isolated.

**Privilege escalation**
- Only a super admin can grant super admin.
- Admins cannot change settings.
- Approvers cannot approve their own requests (separation of duties).
- The second approval level must be a different person.

**Sealed bidding**
- Before opening, only the bid count is visible.
- No prices appear in notifications.
- Deadlines are checked on the server clock.
- There is no admin endpoint that alters bids.

**Injection**
- The data layer is a document store (LocalStore / Firestore), so there is no SQL.
- All input is validated with zod.
- Malformed JSON → 400.

**XSS**
- React escapes output.
- Uploads are sniffed by their magic bytes: an HTML file or a PDF-disguised script → 400.
- Downloads are sent with `X-Content-Type-Options: nosniff`.
- CSV exports are formula-safe (previous release).

**Uploads**
- Type allow-list plus content sniffing.
- Size limit (now a clean 413).
- Files are served only through the access-checked route.

**Payments**
- Browser success is never trusted.
- A forged eSewa callback is rejected.
- Gateways are disabled without credentials.
- Only finance confirms bank transfers.
- Duplicate PO payments are refused.

**Rate limiting**
- 600 requests per minute per IP on `/api`, with HTTP 429 and `Retry-After` observed.
- A stricter limiter applies to auth endpoints.

**Headers**
- helmet is enabled.
- CSP is enforced in production builds (disabled in development).
- `x-powered-by` is removed.

**Secrets**
- `.env` and `data/` are git-ignored.
- No credentials were added by this QA pass.

## Remaining limitations and risks

1. **CSRF:** the API uses bearer tokens in an `Authorization` header (not cookies), so classic CSRF does not apply. Tokens live in `localStorage`, so any future XSS would expose them. Keep dependencies patched and the CSP on.
2. **Firestore mode was not tested:** concurrency guarantees were verified only on LocalStore (a serialized lock). The Firestore transactions are written the same way but were not exercised (no credentials).
3. **External integrations not verified:** eSewa / Khalti signature verification is covered by unit tests with constructed payloads, not by live sandbox calls.
4. **Admin file access:** admins can still read non-bid private files, such as KYC documents, by design for verification. Consider audit-logging admin downloads.
5. **Penetration testing:** no third-party penetration test or dependency audit (`npm audit`) was run as part of this pass. Run `npm audit` after the dependency upgrade that is currently in progress.

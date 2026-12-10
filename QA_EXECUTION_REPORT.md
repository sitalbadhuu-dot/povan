# QA Execution Report: Byapari v0.01

**Run date:** 2026-12-10.

Every result below was actually executed. Nothing is marked PASS without a run.

## 1. Build and static checks

| Check | Command | Result |
|---|---|---|
| Type check (server + web) | `npm run typecheck` | PASS (exit 0) |
| Production build | `npm run build` | PASS (exit 0). Main JS chunk 358 KB across 56 chunks after the route code-splitting in the working tree; the earlier 700 KB chunk warning no longer appears |
| Lint | none | NOT AVAILABLE: the project has no lint script, and none was invented |

## 2. Automated tests

**Final run:** `npm test` → **7 files, 81 tests, 81 passed, 0 failed** (82 s).

| File | Tests | Result |
|---|---|---|
| api.test.ts | 18 | PASS |
| byapari.test.ts | 13 | PASS |
| calc.test.ts | 8 | PASS |
| campaigns.test.ts | 8 | PASS |
| finance.test.ts | 11 | PASS |
| hardening.test.ts | 9 | PASS |
| qa.test.ts (new) | 14 | PASS |

**History of the QA suite**
- **Baseline before QA:** 6 files, 67 tests, all passing.
- **First run of the new probes:** 13 probes, of which **9 failed**. Each failure was a confirmed defect: QA-001 to QA-008, plus the attachment-visibility case QA-005.
- **After the fixes:** all pass.
- **Return-window test:** added after its fix, so it has no recorded failing run before it. Without the fix, `canReturn` stays true because the wall clock does not advance in tests.

## 3. Browser execution

**Setup**
- Scratch server on `localhost:4100` serving the production build, with a scratch database.
- Your own dev server on :4000 and `data/db.json` were not used.

| Run | Result |
|---|---|
| Route crawl at 375 px, before fixes: public (16), customer (18), vendor (10), super admin (22), admin (5), platform finance (7), procurement (6), approver (1), org admin (1), support (1) | 3 overflow pages for the customer and 2 for the organization page (QA-009). No crashes, no error text, no broken images |
| Route crawl at 375 px, final build: 71 page loads over 6 roles | PASS. No crash, error text or overflow; 6 short pages were confirmed as legitimate empty states or forms |
| End-to-end checkout via UI (ASUS Vivobook, COD) | PASS. Order ORD-2026-00002 for NPR 89,396.56 (89,900 − 10,788 discount + 13% VAT 10,284.56); stock 11 → 10 |
| Vendor quotation via UI, negative (unit price 0) | PASS. Refused with "Enter a unit price above zero" (shown under the wrong field: QA-012, P3) |
| Vendor quotation via UI, valid (5 × 85,000) | PASS. Status SUBMITTED, QTN-2026-00007 v1, server total NPR 480,250, sealed notice shown |
| "Sample data" badge on a user-created requirement | FAIL → fixed (QA-010) → PASS |

## 4. Performance (measured, local only)

**Setup**
- Scratch server with demo data, measured on the same machine.
- 100 requests per endpoint, 10 in parallel, after 3 warm-up requests.
- This is a small dataset; the numbers are not a production capacity claim.

| Endpoint | p50 | p95 | max | errors |
|---|---|---|---|---|
| GET /products | 12.8 ms | 39.2 ms | 47.3 ms | 0 |
| GET /products?q=laptop | 9.2 ms | 17.1 ms | 22.4 ms | 0 |
| GET /search/suggest | 12.6 ms | 23.1 ms | 26.1 ms | 0 |
| GET /public/requirements | 27.7 ms | 47.7 ms | 55.3 ms | 0 |
| GET /opportunities (vendor) | 35.4 ms | 63.6 ms | 71.4 ms | 0 |
| GET /finance/overview | 11.1 ms | 26.9 ms | 33.4 ms | 0 |
| GET /admin/audit-logs | 9.7 ms | 32.5 ms | 35.8 ms | 0 |
| GET /reports/summary | 34.5 ms | 62.9 ms | 71.0 ms | 0 |

The first attempt exceeded the API rate limit (600 requests/minute per IP) and received HTTP 429 with `Retry-After`. That is correct behaviour, so the three affected endpoints were re-measured after the window reset.

**Scalability note:** several list endpoints load whole collections and filter in memory (for example requirements, opportunities and vendors). This is fine at demo scale but should be indexed or paginated in the database before large catalogs. See the sign-off recommendations.

## 5. Summary of statuses

| Status | Count | Items |
|---|---|---|
| PASS | 81 automated tests + 6 browser runs + 1 performance run | — |
| FAIL (open) | 0 | — |
| BLOCKED | 4 | eSewa / Khalti live sandbox, SMTP email, SMS, Firebase / Firestore production mode (no credentials configured) |
| NOT TESTED | 6 | Tablet 768 px layout, screen-reader accessibility, network disconnection mid-operation, backup / restore procedure, production-scale load, Firestore transaction behaviour |
| PASS WITH LIMITATIONS | 1 | Performance (local, small dataset only) |

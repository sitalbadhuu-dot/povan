# Byapari testing report (v0.0.1)

**Date:** 7 December 2026. **Machine:** Windows 11, Node.js 26.14.0, npm 11.21.3 (CI is set up for Node 20 and 22).

This report lists only what was **actually executed**. Anything that could not be executed is marked **BLOCKED - External configuration required** or **NOT TESTED**.

## 1. Summary

| Check | Command / method | Result |
|---|---|---|
| Install | `npm install` (workspaces) | PASS. Lockfile refreshed to 0.0.1; only the version and `engines` fields changed |
| Typecheck (server + web, strict, `noUnused*`) | `npm run typecheck` | PASS, 0 errors |
| Lint | No lint script in the project | NOT AVAILABLE. Not run |
| Automated tests | `npm test` (Vitest + Supertest) | PASS, **39 / 39** (3 files) |
| Production build | `npm run build` | PASS. Web bundle 551 kB (149 kB gzip); Vite warns about chunk size |
| Database validation | Fresh `npm run seed`; `init-catalog` run twice (68 added, then 0); production start on an empty store | PASS |
| Production start-up | `NODE_ENV=production`, scratch data, built web | PASS (details in section 4) |
| API smoke test | 42 GET endpoints × 11 roles = 462 requests against the running dev server | PASS. **0 server errors**; responses were 200 or 403 according to role |
| Browser workflows | Built-in browser against `npm run dev` | PASS for the flows in section 5 |
| Dependency audit | `npm audit` | 27 advisories (2 critical, 7 high, 18 moderate); see [SECURITY.md §3](SECURITY.md#3-dependency-advisories-npm-audit-run-2026-12-07) |
| Secrets scan | Pattern search for private keys and cloud or API tokens; file search for `.env` and key files | PASS. Only `.env.example` (placeholders) exists |

## 2. Automated tests (39)

| File | Test | Covers |
|---|---|---|
| `calc.test.ts` (8) | bid pricing ×2, order totals ×2, weighted evaluation ×3, role permissions table | Server-side maths, lowest price not auto-picked, failing bids ranked last |
| `api.test.ts` (18) | authentication ×3 | Registration, verification, login, session revocation, weak passwords, single-use reset, suspension |
| | role permissions ×2 | Denials for the wrong roles; only a Super Admin grants Super Admin |
| | vendor verification ×2 | DRAFT → documents → submit → verify; listing only when verified |
| | products ×2 | Ownership isolation; search, filter and sort |
| | cart, checkout and orders ×3 | Server totals, split by vendor, stock reservation, idempotency, seller flow, COD paid on delivery, unconfigured gateways refused, out of stock, cancellation restores stock |
| | procurement: individual buyer end to end | Create → publish → matching → sealed bids → deadline lock → evaluation → award → PO → GRN → invoice → payment |
| | procurement: organization ×2 | Separate approver, organization isolation, two approval levels, reverse auction rank and decrement |
| | organization management | Members and budgets by the organization admin only |
| | payment verification | Forged callbacks refused; only finance confirms bank transfers |
| | reports | CSV and Excel export |
| `byapari.test.ts` (13) | Nepal localization ×2 | Phone, province and district validation, address schema; bulk tiers and minimum order quantity |
| | orders ×2 | Courier required to ship, buyer confirms delivery (COD → PAID), return only with a reason; combined order and PO history |
| | payments never trust the browser | Gateways off without keys; forged eSewa signature rejected |
| | multi-line RFQ | Every line required, early close, shortlist, lower-only negotiated offers |
| | demo sign-in exposure | Demo panel offered in development, never in production |
| | bank transfer details | Admin-set account shown at checkout and to the buyer only; support fallback when unset |
| | requirement attachments | Eligible vendor and colleague can download; stranger and anonymous user cannot; files uploaded by others are rejected |
| | tickets and verification ×3 | Dispute parties and isolation, resolution note required, organization verification by admin only, PDF report |
| | seller staff | Owner-only staff management; staff act only for their vendor; removal revokes sessions |

## 3. Bugs found and fixed during this release pass

| # | Bug | Fix | Verified by |
|---|---|---|---|
| 1 | A COD order confirmed as delivered by the customer stayed unpaid | Mark it PAID in the confirm-delivery transaction | Test (orders) |
| 2 | Requirement attachments returned 404 for invited vendors and for the buyer's colleagues | Re-scope attached files to the requirement; reject files uploaded by others | New test |
| 3 | Bank-transfer checkout pointed customers to an account that was never shown | New **Bank transfer details** setting; details shown at checkout and on the unpaid order | New test + browser |
| 4 | The demo-account panel (with its password) and the dev banner would appear on a production server using the local store | A `demoLogin` flag that is false in production | New test + production start-up |
| 5 | The checkout said "prices include VAT" while VAT is added on top | Copy corrected | Browser |
| 6 | The payment method showed as a raw code (`BANK_TRANSFER`) on order pages | Readable label | Typecheck/build (UI copy) |
| 7 | Open redirect through `?next=` after login | `safeNext` same-site check | Earlier pass |
| 8 | Malformed JSON returned 500 | Now returns 400 | Smoke test |
| 9 | Seller staff role could not be used | Staff management endpoints and UI | Test |
| 10 | The Firestore index file referenced fields that do not exist | Replaced with the real `reviews` index | Review |

## 4. Production start-up check (executed)

The check ran with scratch data (`DATA_FILE` in a temporary folder) and `NODE_ENV=production`.

1. `init-catalog`: "added 68 categories".
2. `create-admin` with a weak password: refused. With a strong password: "created Super Admin".
3. The server started. `/api/health` returned `{"ok":true,"version":"0.0.1","dataMode":"local","authMode":"local"}`.
4. `/api/auth/config` returned `demoLogin=false`. There were 68 categories, **0 products** (no demo data), and a demo-account login returned **401**.
5. `GET /` served the built web app, with a `Content-Security-Policy` header.
6. A request from a foreign origin got `Access-Control-Allow-Origin` set to `APP_URL` only.
7. An earlier run confirmed the server **refuses to start** with a weak `JWT_SECRET`, and that `npm run seed` is refused in production.

## 5. Workflow verification

| Workflow | How | Result |
|---|---|---|
| Shopping: browse → product → cart → checkout (bank transfer) → order page | Browser, demo customer | PASS. Order `ORD-2026-00002` was created with a server-computed total of NPR 30,916.80. With no bank details set, the instructions point to support |
| Admin sets bank transfer details | Browser, Super Admin → Settings | PASS. Saved, then shown on the customer's unpaid order |
| Vendor order handling | Browser, vendor (TechNova) → Orders → Confirm | PASS. Status Confirmed. The remaining steps (process, pack, ship with courier, deliver) are covered by automated tests |
| Finance confirms the bank transfer | Browser, platform finance → Payments → Confirm receipt | PASS. Payment PAID with the reference recorded, and the instructions were removed from the order |
| Procurement evaluation | Browser, procurement officer → sealed-bid requirement → Bids & evaluation | PASS. 4 opened bids; weighted ranking, with the lowest-price partially compliant bid ranked last |
| Vendor opportunity | Browser, vendor (Everest) → multi-item RFQ | PASS. Countdown, items and terms; budget shown as permitted |
| Admin vendor verification queue | Browser, admin | PASS |
| Full procurement lifecycle, organization approvals, reverse auction, negotiation, PO / GRN / invoice / payment | Automated API tests | PASS |
| Registration with email verification | Automated tests (the dev link is returned in the response) | PASS. Real email delivery is BLOCKED (SMTP) |
| Browser console / server log | After the session | No JavaScript exceptions; no server errors |

## 6. Not tested / blocked

| Area | Status |
|---|---|
| eSewa payments (sandbox or live) | **BLOCKED - External configuration required** (merchant product code and secret). Signature rejection is tested offline only |
| Khalti payments (sandbox or live) | **BLOCKED - External configuration required** (secret key) |
| Fonepay, card payments | Not implemented |
| Email delivery via SMTP | **BLOCKED - External configuration required** (SMTP account). The outbox queueing logic exists, but nothing has been sent |
| Firestore / Firebase Auth / Cloud Storage mode | **BLOCKED - External configuration required** (Firebase project and service account). The adapter has never run against a live project |
| Cloud Run / Firebase Hosting deployment | **BLOCKED - External configuration required.** No Dockerfile; the buildpack path is not verified |
| GitHub Actions CI | **NOT RUN.** The workflow is written with existing commands only, but Git is not installed on this machine and nothing has been pushed |
| Cross-browser and mobile-device testing | NOT TESTED (only the built-in Chromium-based browser, desktop width) |
| Load and performance testing | NOT TESTED |
| Accessibility audit | NOT TESTED beyond labelled form fields and buttons |
| Penetration test / external security review | NOT DONE |

## 7. Remaining gaps

- Payment gateways, SMTP and Firebase need real accounts, and then the tests above.
- No reconciliation for abandoned online payments; their stock stays reserved.
- The session token is kept in `localStorage`; there is no MFA and no account lockout.
- Single-process background jobs, and in-memory filtering of lists, limit how far it scales.
- The server runs TypeScript through `tsx` (a dev dependency) in production. A compiled build is planned.
- Dependency major upgrades are pending (see SECURITY.md).
- Not yet built: guest checkout, awarding different lines to different vendors, two-envelope RFP, courier and SMS integration, and fee billing.
- Policies are placeholders and need a legal review.

## 8. Release classification

**v0.0.1 = development / alpha release.**

| Use | Ready? |
|---|---|
| Local testing | **Yes** |
| GitHub upload | **Yes**, once Git is installed (not done here; nothing pushed) |
| Staging deployment (test data, one instance, persistent disk) | **Yes**, following DEPLOYMENT_GUIDE option A |
| Public testing with real users | **Limited.** Needs SMTP first (verification and reset emails), plus final policies; online payments stay off |
| Production with real money | **No.** Gateways are unverified, there has been no security review, and the limitations above remain |

# Changelog

All notable changes to Byapari are recorded here. Versions follow [Semantic Versioning](https://semver.org). Releases before 1.0.0 are development releases and may change without notice.

## 0.0.2 - Unreleased (in progress)

Plan: [RELEASE_PLAN_v0.0.2.md](RELEASE_PLAN_v0.0.2.md).

### Added
- **Abandoned online payment clean-up.** Every 5 minutes the server checks unpaid eSewa / Khalti checkouts older than a configurable time limit (Admin → Settings → *Online payment time limit*, default 30 minutes) with the gateway itself. Confirmed paid → order marked paid (covers a lost browser return). Confirmed not paid → still-open orders cancelled, stock released, buyer and seller notified. Gateway unreachable or pending → nothing is cancelled; after a day platform finance is asked to check. Orders the seller has already started are never cancelled automatically; finance is told instead.
- A payment confirmed **after** its order was cancelled now creates a refund request for finance instead of marking a cancelled order paid.
- Checkout tells eSewa / Khalti buyers the payment time limit.
- **Per-account sign-in lockout:** 5 wrong passwords in a row pause sign-in for that account for 15 minutes (even with the right password), and the owner is emailed. A successful sign-in or a password reset clears it. Unknown emails always get the same "Incorrect email or password" response, with equalised timing.

- **Advertisement & Campaign Manager** (Admin → Advertisement & Campaign Manager, new permission `campaign:manage` held by Admin and Super Admin). Admins create, edit, preview, enable/disable, schedule and delete popup campaigns: banner image (PNG/JPEG/WEBP ≤ 5 MB, uploaded through the existing secure upload), title, optional description, destination link (internal path or http(s) URL only), what opens the link (image, button or both), button text, open in a new tab, duration (5/10/15/20 s, custom 3–300 s, or until closed), frequency (every visit, once per browser session, once per day, once per visitor), show immediately or after a delay, start/end dates, devices (desktop/tablet, mobile or both) and priority. "Run only this" keeps a single campaign live. Status shown as Active / Inactive / Scheduled / Expired. Every change is audited.
- **Storefront campaign popup**: at most one popup per page load (the highest-priority live campaign for the visitor's device and frequency). Banner shown whole without cropping, close button, Escape and overlay click close it, auto-close with a progress bar, open/close animation (off with reduced motion), compact on phones. Never shown on checkout, payment or sign-in pages.

### Fixed
- **Post a Requirement: number fields** (quantity, estimated unit price / budget, auction decrement, evaluation weights) no longer turn "1235" into "01235". The fields can be cleared, accept typing, deleting, select-all and pasting (commas are removed), keep the cursor in place, show a number keypad on phones, and an empty field is saved as 0. Shared `NumberInput` component in `web/src/components/ui.tsx`.
- Cancelling an order that contained several lines of the same product (e.g. two variants) restored the stock of only one line.

### Tests
- 56 automated tests (9 new in `server/test/hardening.test.ts`, 8 in `server/test/campaigns.test.ts`: admin-only access, validation, schedule/expiry, priority, and every duration, frequency and device rule). The gateway replies in these tests are simulated; eSewa and Khalti have still not been tested against their sandbox services.

## 0.0.1 - Initial development release

**Status:** development / alpha. Fit for local testing, uploading to GitHub, and a staging deploy with test data. **Not production-ready** (see [TESTING_REPORT.md](TESTING_REPORT.md) and [SECURITY.md](SECURITY.md)).

### Added: e-commerce marketplace
- Product catalog with 18 standard categories (and subcategories), brands, specifications, variants, bulk price tiers, minimum order quantity, VAT, discounts and stock.
- Search with suggestions, filters (category, brand, price, rating, discount, stock, bulk, featured), sorting, product comparison, recently viewed products, wishlist and seller storefronts.
- Cart with live repricing and coupons. Checkout splits orders by seller, uses idempotency keys and server-computed totals, and reserves stock.
- Order lifecycle: Pending → Confirmed → Processing → Packed → Shipped → Out for delivery → Delivered, plus cancellation, return requests within a configurable window, and refunds. The courier and tracking number are entered by the seller.
- Reviews after delivery (one per product), and product questions and answers.
- Payments: Cash on Delivery and bank transfer (confirmed by finance) work end to end. eSewa ePay v2 and Khalti KPI v2 adapters with server-side verification are implemented but need merchant credentials. Fonepay and cards are not implemented.
- Customer order invoices as PDF.

### Added: procurement and reverse bidding
- Requirements: single or multi-item, with five methods (RFQ, sealed bid, reverse auction, RFP, direct), visibility rules, attachments, required documents, and budgets that can be kept confidential.
- Vendor matching by category, location and brand specialization; invitations; anonymous Q&A; recorded amendments; early close (RFQ / direct); reopening.
- Quotations with line-by-line pricing, compliance, documents and revisions; withdrawal; reverse-auction decrements with ranking; sealed until opening; locked at the deadline.
- Evaluation with weighted scoring, committee scores, disqualify, shortlist and reject, clarifications, negotiation rounds, a comparative statement PDF, and an award recommendation.
- Approvals: multi-level, with separation of duties, delegation, and a second level above the threshold.
- Purchase orders (PDF), acknowledgement, dispatch, goods receipt (GRN) with accepted and rejected quantities, completion, delivery exceptions, vendor rating, vendor invoices capped at the accepted value, and invoice payments.
- Organizations with departments and budgets, member roles, and document verification by admins.

### Added: administration and platform
- 12 roles with server-enforced permissions, including seller staff (`VENDOR_STAFF`) managed by the vendor owner.
- Admin pages: user and role management, vendor and organization verification, catalog, coupons, product moderation, orders, broadcasts, the email outbox, the audit log, and platform settings (commission, shipping, VAT, fees, payment methods, bank transfer details, banners, policies, return window and approval thresholds).
- Finance: payments and refunds. Support tickets, complaints and disputes, with assignment and resolution.
- Reports (sales, inventory, vendors, procurement, invoices) exportable as CSV, Excel and PDF.
- In-app notifications, plus email via SMTP through a retrying outbox.
- Nepal localization: NPR, 13% VAT default, the 7 provinces with their districts, municipality and ward addresses, and Nepal phone validation. The interface is English only.
- Storage: a local JSON store for development and staging, and a Firestore adapter (not yet run live). Local and Firebase authentication modes.
- Production bootstrap: `npm run create-admin` and `npm run init-catalog`. Demo seeding is disabled in production.

### Security
- bcrypt password hashing; HS256-pinned JWTs with revocation through `tokenVersion`; hashed single-use email tokens.
- Production start-up refuses a weak or placeholder `JWT_SECRET`.
- zod validation on every input; 1 MB body limit; rate limiting; helmet; CORS limited in production.
- Same-site check on the post-login redirect, fixing an open redirect.
- File uploads checked by magic bytes, with per-file access scopes.
- Append-only audit log.

### Fixed during release preparation
- Cash-on-delivery orders confirmed as delivered by the customer were not marked paid (the seller-side path already did this).
- Requirement attachments could not be downloaded by invited vendors or by the buyer's colleagues, because files stayed private to the uploader.
- Bank-transfer checkout pointed customers to an account "shown on your invoice" that no page actually displayed. An admin-managed **Bank transfer details** setting now drives the instructions.
- The login page's demo-account panel (with the demo password) and the "local development mode" banner appeared on any server using the local store, including production. They now appear only on development installs.
- Seller staff could not be added through the product. Owner-only staff management was added.
- The Firestore composite index file referenced fields that do not exist.
- Malformed JSON request bodies returned 500 instead of 400.

### Known limitations
See [TESTING_REPORT.md](TESTING_REPORT.md#remaining-gaps) and the Roadmap in the [README](../README.md#roadmap).

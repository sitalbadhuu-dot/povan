# Changelog

All notable changes to Byapari are recorded here. Versions follow [Semantic Versioning](https://semver.org). Releases before 1.0.0 are development releases and may change without notice.

## Unreleased - PostgreSQL and Docker

### Added
- **PostgreSQL is now the database** (`server/src/db/postgresStore.ts`): one JSONB table per collection, indexes on filtered fields, database-level uniqueness for email and order number, and SERIALIZABLE transactions that retry after a collision.
- **Docker:** `Dockerfile` and `compose.yaml` (Caddy with automatic HTTPS, app, PostgreSQL), `deploy/make-env.sh` (random passwords), `deploy/backup.sh` and `docs/DOCKER_GUIDE.md`.
- The owner's Super Admin (`SUPERADMIN_*` in `.env`) and the standard categories are created on first start.
- `npm run db:up` and `npm run import-json` (copies an older `data/db.json`). CI runs the tests in memory and on PostgreSQL.

### Changed
- `DATA_MODE` defaults to `postgres`. The JSON file needs `DATA_MODE=local`. The server also reads `.env` from the project folder.
- `/api/health` returns 503 when the database cannot be reached, and the server shuts down cleanly on SIGTERM.
- `tsx` is a normal dependency, so production installs can leave out development packages.

### Fixed
- The site and checkout work when opened by IP address over plain http (security header and random-key function).
- Two registrations with the same email at the same moment can no longer both succeed.

## 4.0.0 (v4) - 2026-12-20 - Version naming and local testing notes

The owner chose the name v4 for the version after 0.0.5. It is still a development (alpha) release and **not production-ready**; the number does not mean that Firebase uploads and sign-in, eSewa, Khalti or email have been tested. There are no application code changes since 0.0.5.

### Changed
- Version set to 4.0.0 in `package.json` (root, server, web) and `package-lock.json`; `/api/health` reports it.
- Developer guide: how to switch between local demo mode and Firebase with `DATA_MODE` and `AUTH_MODE`, and a corrected note on the one-click demo buttons.

### Checked
- First connection to a real Firebase test project: the server starts and reads from Firestore. Registration, sign-in and uploads on Firebase are not tested yet.

## 0.0.5 - 2026-12-16 - Easier seller onboarding

### Added
- Version numbers in `package.json` (root, server, web) and `package-lock.json` set to 0.0.5, so `/api/health` reports the right version. Guides no longer mention the old 0.0.3 number.
- `docs/DEVELOPER_GUIDE.md`: onboarding guide for the development team (setup, code layout, rules, workflow, what is unfinished). README and root SECURITY.md now say v0.0.4 and list the new guides.
- `docs/FREE_TEST_GUIDE.md` (and a PDF in `docs/print`): two free ways to put a test site online, Render free plan with demo data, or your own computer with a Cloudflare tunnel.
- **Buyer | Seller switch in the top bar** on every page for approved sellers (tablet and desktop widths). People who may apply see **Become a Seller** or **Seller application** there instead.
- **Four-step checklist on the seller application**: verify email, save business details, upload a document, submit. It shows which steps are done, has its own **Submit for verification** button, and can send the verification email again (in development without email delivery it shows the link itself).
- **New features guide (PDF)**: `docs/print/Byapari-New-Features-Guide-v0.0.4.pdf`, with its HTML source.

### Changed
- **Vendor verification** opens on a new **Waiting for decision** tab (submitted, under review and documents requested together). The draft tab is named **Not submitted (drafts)** and says why a draft is stuck, including when the owner has not verified their email. `GET /api/vendors?status=` accepts several statuses separated by commas, and each row includes `ownerEmailVerified`.

### Fixed
- New accounts that saved a seller application but could not submit it (the email was not verified, so the submit button stayed disabled) now see why, and what to do next.

### Tests
- New test: a brand-new account registers, cannot submit before verifying its email, reaches the review queue after submitting, is approved, then lists a product and submits a quotation on a purchase requirement with the same login.

## 0.0.4 - 2026-12-15 - One account, buyer and seller dashboards

### Added
- **One login for buying and selling.** An approved seller keeps the same account, orders and buyer pages. Capabilities (buyer, wholesale buyer, seller, wholesale seller, construction customer, construction vendor, engineering professional, contractor) are worked out from existing approval records, so there is no second list to keep in step.
- **Buyer / Seller switch** at the top of the dashboard, on desktop and phone. It opens the other dashboard in the same session and remembers the last one used.
- **Become a Seller** page with the status: Not applied, Submitted, Under review, Additional documents required, Approved, Rejected, Suspended. Seller pages and seller APIs open only after approval.
- **Buyer dashboard**: overview figures, order tracking, bulk bids, recently viewed, recommendations, quotations, messages, returns, invoices, personalization.
- **Seller dashboard**: overview figures, inventory, discounts, bulk listings and bids, fulfilment, reviews, sales analytics, product performance, recommendations, commission history, settings.
- **Bulk deals**: a seller publishes a bulk price and minimum quantity; buyers take it or make an offer; both sides can counter. An agreed offer is ordered through the normal cart and checkout. This is separate from reverse bidding.
- **Two recommendation engines**, one for buyers and one for sellers. Each suggestion states its reason. Demand figures come from real visits and searches and are hidden below 3 separate shopper-days.
- **Personalization page**: view or clear history, hide or prefer categories, price range, district for nearby vendors (off until turned on), or switch personalization off, which deletes the history.
- **Admin → Account & Role Management**: accounts and capabilities, applications, module access by role, dashboard sections and recommendation switches, with audit history.
- **Categories**: visible/hidden, featured, image, and whether they are used in buyer or seller recommendations.
- 18 new tests (159 in total).

### Changed
- Existing seller accounts receive the buyer role once at start-up, so every seller can also buy.
- Construction pages leave the dashboard menus while the construction module is switched off.
- `GET /orders` accepts several statuses; `GET /products` can filter and sort by low stock.

### Limits
- Sign-in is by email only. Messages is one inbox that links to each conversation; there is no live chat.
- Dashboard section switches hide menu items and pages. To stop an action on the server, switch off its module or suspend the capability.

## 0.0.3 - 2026-12-12 - Homepage, advertising and cloud preparation (development release, alpha)

Step-by-step hosting guide: [CLOUD_GUIDE.md](CLOUD_GUIDE.md).

### Fixed: problems that would have stopped a cloud deployment
- **Firebase sign-in, Google sign-in and the eSewa payment form were blocked** by the production security headers when the server also serves the website. The headers now allow exactly those services.
- **Firebase mode:** the first sign-in could create two profiles; password reset and "Resend link" used the local-account routes; a verified email was not recognised for up to an hour; the phone number was not saved at registration; errors were technical.
- **Connecting Firebase on a development computer no longer loads demo data** into the real database.
- **Node.js 22.12 or newer is now required.** On Node 20, npm silently skips the Firestore and Storage packages; this is also why GitHub Actions had failed since the dependency upgrade. CI now runs on Node 22 and 24.
- The documented build command left out `tsx` when `NODE_ENV=production` is set. It is now `npm ci --include=dev && npm run build`.
- 4 new tests (141 in total). Firebase mode has still **not** been run against a real Firebase project.

### Fixed
- **Coupons could not be edited or deleted.** The API only had "list" and "create" routes and the admin screen had no edit or delete controls. Admin → Categories, brands & coupons now has a full coupon table: create, edit, enable/disable, delete, archive and restore, with confirmation dialogs and success/error messages.
- **Duplicate coupon codes** were accepted on create. Codes are now unique, checked inside the database transaction (archived coupons keep their code).
- **Checkout silently dropped a coupon** that had become invalid and charged the higher price. Checkout now stops, says why, and removes the coupon from the cart so the customer sees the new total first.

### Added
- Coupon maximum discount (percentage coupons), total usage limit, limit per customer, start and expiry date. They are enforced when the coupon is applied, in the cart and again at checkout.
- Deletion rule: a coupon with any order is never deleted (409); it can be disabled or archived. Orders, payments and ledger entries are never touched. Orders now store `couponId` next to the code used.
- One checkout counts as one use even when split by seller; cancelled orders give the use back.
- Coupon changes are audit-logged (`coupon.update`, `enable`, `disable`, `archive`, `restore`, `delete`). 12 new tests (114 in total).

### Added: homepage management and advertising
- **Banner Management**: homepage banners are now records with desktop and phone images, title, subtitle, button, destination, colour, image position, alignment, order, enable/disable, start/end dates and a desktop/phone preview. The banners that were in Admin → Settings are copied over once at start-up; the old setting is kept but no longer used.
- **Homepage Section Builder**: 18 section types that can be added, removed, moved, enabled/disabled, renamed, coloured and laid out. Changes stay in a draft until **Publish**. Until someone publishes, the homepage is the same as before.
- **Advertisements** for 12 placements (homepage hero, promotional section, sponsored companies, sponsored products, sponsored suppliers, sidebar; shop banner, category, listing; product page; bulk procurement; footer). Each placement has its own on/off switch, maximum, template, seller access and daily rate. Every advertisement carries a label.
- **Seller advertising** (Vendor → Advertising, new permission `promotion:submit_own`, vendor owners only): submit, edit, pause, resume, remove, views/clicks/CTR and history. Nothing is shown without admin approval, and editing a live advertisement sends it back for approval.
- **Campaign Approvals, Advertising Analytics and Advertising Settings** for admins (`campaign:manage`). Scheduling and expiry are worked out from the dates, so no job has to run.
- **Counting**: a view needs half the advertisement on screen for one second and counts once per visitor, advertisement, placement and day (Nepal time). Staff, the advertiser's own visits and known bots are left out.
- **Optional campaign payment** (off by default): price = daily rate × days. There is **no online payment for advertising**: sellers pay outside the system and finance staff record the payment received.
- 23 new tests (137 in total).

### Changed
- Admin → Settings no longer edits homepage banners (it links to Banner Management), and `GET /api/auth/config` no longer returns `banners`; the homepage reads `GET /api/home`.
- The menu item "Advertisement & Campaign Manager" is now called **Popup campaigns**. The admin menu has new groups and scrolls to the current page.

## 0.0.2 - 2026-12-11 - Construction features (development release, alpha)

Plan: [RELEASE_PLAN_v0.0.2.md](RELEASE_PLAN_v0.0.2.md).

### Added
- **Abandoned online payment clean-up.** Every 5 minutes the server checks unpaid eSewa / Khalti checkouts older than a configurable time limit (Admin → Settings → *Online payment time limit*, default 30 minutes) with the gateway itself. Confirmed paid → order marked paid (covers a lost browser return). Confirmed not paid → still-open orders cancelled, stock released, buyer and seller notified. Gateway unreachable or pending → nothing is cancelled; after a day platform finance is asked to check. Orders the seller has already started are never cancelled automatically; finance is told instead.
- A payment confirmed **after** its order was cancelled now creates a refund request for finance instead of marking a cancelled order paid.
- Checkout tells eSewa / Khalti buyers the payment time limit.
- **Per-account sign-in lockout:** 5 wrong passwords in a row pause sign-in for that account for 15 minutes (even with the right password), and the owner is emailed. A successful sign-in or a password reset clears it. Unknown emails always get the same "Incorrect email or password" response, with equalised timing.

- **Advertisement & Campaign Manager** (Admin → Advertisement & Campaign Manager, new permission `campaign:manage` held by Admin and Super Admin). Admins create, edit, preview, enable/disable, schedule and delete popup campaigns: banner image (PNG/JPEG/WEBP ≤ 5 MB, uploaded through the existing secure upload), title, optional description, destination link (internal path or http(s) URL only), what opens the link (image, button or both), button text, open in a new tab, duration (5/10/15/20 s, custom 3–300 s, or until closed), frequency (every visit, once per browser session, once per day, once per visitor), show immediately or after a delay, start/end dates, devices (desktop/tablet, mobile or both) and priority. "Run only this" keeps a single campaign live. Status shown as Active / Inactive / Scheduled / Expired. Every change is audited.
- **Storefront campaign popup**: at most one popup per page load (the highest-priority live campaign for the visitor's device and frequency). Banner shown whole without cropping, close button, Escape and overlay click close it, auto-close with a progress bar, open/close animation (off with reduced motion), compact on phones. Never shown on checkout, payment or sign-in pages.

- **Marketplace finance: invoices, commission, delivery & COD, vendor settlements** (full description: [FINANCE.md](FINANCE.md)).
  - **Customer invoice**: one numbered invoice per checkout (`CI-YYYY-NNNNN`) with a section per seller (PAN/VAT), SKU, discounts, coupon, VAT %, delivery and COD charges, payment method/status and order status; A4 PDF with logo; issued automatically when every seller has confirmed (or on delivery, configurable). Never shows commission. Customers see only their own.
  - **Commission engine**: platform, per-vendor and per-product rates (percentage or fixed per item), versioned and never back-dated; each order line stores an immutable commission snapshot. Configurable base (default: price after discounts, excluding VAT; delivery and COD charges never included) and who funds coupons.
  - **Double-entry financial ledger** (`ledgerEntries`): every money event booked once with a unique key; append-only; revenue recognised on delivery.
  - **Delivery & COD**: per-order seller- or platform-managed delivery, delivery partners and rates (district/province, weight, order value), partner charges and fees, delivery profit/loss, COD collected vs remitted, COD remittances with references, failed deliveries.
  - **Settlements**: weekly / monthly / manual statements (`STL-YYYY-NNNNN`) for the last completed period, minimum payout with carry-forward, vendor holds, eligibility after delivery + return window + no open return/dispute + COD remitted; Draft → Pending review → Approved → Processing → Paid / On hold / Rejected; approval needs a verified payout account; "paid" needs a unique, verified transaction reference; nothing is transferred automatically. Settlement statement PDFs.
  - **Partial refunds** by line and quantity (partial deliveries, damaged items); payment status `PARTIALLY_REFUNDED`; cancellation of a paid order creates the refund request.
  - **Finance dashboard** (Finance → Marketplace finance) with date / vendor / payment / delivery filters and CSV, Excel and PDF reports (commission, settlements, delivery P&L, COD reconciliation, ledger); **vendor Earnings & payouts** page.
  - New permissions `commission:manage` (Admin, Super Admin), `finance:payout` (Finance officer, Admin, Super Admin), `vendor:finance_own` (Vendor). New settings `finance` and `invoice`; optional COD charge to customers (default 0); product shipping weight.
  - Start-up migration seeds the platform commission rule and backfills earlier orders (historical commission, delivery records, ledger). Nothing is deleted.

### Added (Construction Marketplace: simple requirement-and-quotation flow)
- **System settings → Construction marketplace** (also under Admin → Construction management → Landing page; new permission `construction:manage`, held by Admin and Super Admin):
  - desktop and mobile banner images uploaded from the computer (PNG/JPEG/WEBP up to 5 MB, through the existing secure upload), with preview, replace and remove;
  - heading, description, two buttons with destinations (site path or https only), show/hide;
  - Construction tab: show/hide, name and position;
  - days vendors have to quote.
  - Saved in the database (`settings/construction`) and live immediately.
- **Construction tab** in the main navigation (desktop and mobile). Hidden when the tab is switched off or the construction module is off for the visitor.
- **Landing page** `/construction`: admin banner, three admin-managed service categories (name, image, description, visibility, order), how it works, featured vendors. **Vendor directory** `/construction/vendors`.
- **Post a Requirement** `/construction/post`: four plain-language steps (what you need → describe it → contact → review). Contact details are pre-filled for signed-in customers, optional fields stay optional, the draft survives signing in midway, and each requirement gets an ID `CR-YYYY-NNNNN`. Customers can edit until the first quotation, and cancel or close.
- **Vendor → Construction Requirements**:
  - vendors fill in a construction profile (services, districts) and an admin approves it after the business is verified;
  - requirement list with 11 filters and search;
  - details page, quotation form with an automatic total and optional PDF;
  - vendors can edit a quotation (earlier versions are kept) or withdraw it.
- **Customer → My construction requirements**:
  - quotations with vendor name, verification, rating and time;
  - side-by-side comparison and a link to the vendor profile;
  - questions through the platform;
  - accept or reject a quotation, close the requirement, mark it completed.
  - The lowest price is never selected automatically.
- **Privacy and contact reveal** (enforced in the API):
  - vendors never receive the customer's name, phone, email, exact address or account id;
  - phone numbers and emails typed into a requirement or into messages are refused;
  - contact details and addresses are shared only after the customer accepts and the vendor confirms. A SHA-256 fingerprint of the accepted terms is stored, and every reveal and contact view is audit-logged.
- **Admin → Construction management**:
  - overview counts and quick feature switches (master, posting, quotations, privacy, revisions, contact sharing);
  - all requirements, active and completed projects, all quotations;
  - construction vendor approve, reject or suspend, and featured vendors;
  - reported requirements (suspend, restore, mark handled);
  - landing page editor and activity log.
- Notifications for new matching requirements, new or revised quotations, selection, confirmation, decline and messages.
- Contact reveal now depends only on vendor quotations (no longer on project contracts), so the simple flow can run on its own.
- 8 new tests (102 in total).

### Added (Construction Marketplace, Phases 2–3)
- **Printable documents** (`docs/print/`):
  - *Byapari Technical Documentation* (24 pages).
  - *Construction Marketplace Handbook* (BYP-CM-HB-001 v1.0, 19 pages, with diagrams, an administrator guide and a document-control page for filing).
  - HTML sources are included, so both can be edited and printed again.
- **Plan and data model.** [docs/construction/PHASE1_ARCHITECTURE_AND_PLAN.md](construction/PHASE1_ARCHITECTURE_AND_PLAN.md) and [SCHEMA.md](construction/SCHEMA.md).
  - `shared/construction.ts` holds the types for profiles, team members, qualifications, private sites, engagements (contact reveal), projects, milestones, reports, invoices, commission rules, agreements and landing-page content.
  - 22 new collections (69 in total).
  - Optional `active`, `vertical` and `imageFileId` on categories.
  - Nothing existing changes behaviour.
- **Marketplace Feature Management** (Admin → Marketplace Feature Management).
  - **Catalogue:** the emergency stop, 20 main modules and 21 individual features, each with an enable switch, status, visibility (everyone / signed in / approved vendors / selected roles / hidden from navigation / temporarily unavailable), allowed roles, optional activation and deactivation dates, and settings. Stored in `featureFlags`. **Everything is off by default.**
  - **Dependencies:** a feature stays inactive while something it depends on is off. Admins are told which features will stop, and how many live records are affected, before they switch something off. Nothing is switched off silently and no record is deleted.
  - **Critical features:** switching off a financial or contractual feature needs a confirmation and a reason.
  - **Emergency stop:** switches off the whole construction marketplace without touching the shop or procurement, and resuming restores the previous settings.
  - **Server enforcement:** the `requireFeature` route guard and `GET /api/features` (navigation only).
  - **Permissions:** new permission `feature:manage` (Super Admin). A Super Admin can make chosen Admins "feature managers".
  - **Audit:** every change is logged with before and after values, the reason and the features affected.
  - **Tests:** 13 new tests (`server/test/features.test.ts`).

### Fixed
- **Strict QA pass (10 Dec)**: 13 defects found and 12 fixed; full detail is in `QA_DEFECT_REGISTER.md`.
  - An unknown product variant could be bought without any stock deduction.
  - An award approved after the requirement was cancelled created a purchase order; a cancelled requirement could be revived by its publication approval.
  - The recommended or awarded quotation could be disqualified, and completed requirements could be cancelled.
  - Admins could open sealed bid documents before the opening time.
  - Vendors who were not eligible could download requirement attachments.
  - Reopening a requirement accepted invalid dates.
  - Zero-price quotations and negotiated offers were accepted.
  - An oversized upload returned a server error instead of 413.
  - Several pages scrolled sideways on phones.
  - Real records were labelled "Sample data".
  - The return window used the wall clock instead of the server clock.
- **Order and payment numbers in multi-seller checkouts**: two orders created in one checkout could receive the same order number (and payment reference), because a transaction cannot read its own counter update. `nextRef` now tracks numbers taken earlier in the same transaction.
- The per-order PDF printed an empty address for structured Nepali addresses; it is now titled "Order summary" (the customer invoice is the official document).
- A seller marking an order shipped could undo finance's assignment of a platform delivery partner.
- The admin dashboard's commission figure now uses the commission stored on each order instead of recomputing with today's rate.
- **Post a Requirement: number fields** (quantity, estimated unit price / budget, auction decrement, evaluation weights) no longer turn "1235" into "01235". The fields can be cleared, accept typing, deleting, select-all and pasting (commas are removed), keep the cursor in place, show a number keypad on phones, and an empty field is saved as 0. Shared `NumberInput` component in `web/src/components/ui.tsx`.
- Cancelling an order that contained several lines of the same product (e.g. two variants) restored the stock of only one line.

### Tests
- 67 automated tests. 11 new in `server/test/finance.test.ts`: one vendor/one product COD, multi-vendor checkout (unique numbers, one invoice, no commission on it, access), commission precedence / future-only / no back-dating, prepaid weekly settlement with approval, verified payout and duplicate-payout prevention, monthly schedule with minimum carry-forward, hold and rejection, partial refund, full cancellation, return, platform COD with remittance and failed delivery, permissions, and the migration backfill. Every test also checks that each ledger entry balances.
- Earlier: 56 automated tests (9 new in `server/test/hardening.test.ts`, 8 in `server/test/campaigns.test.ts`: admin-only access, validation, schedule/expiry, priority, and every duration, frequency and device rule). The gateway replies in these tests are simulated; eSewa and Khalti have still not been tested against their sandbox services.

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

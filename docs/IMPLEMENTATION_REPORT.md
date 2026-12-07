# Byapari: implementation report

> **Superseded for v0.0.1.** This report records the 6 Dec 2026 pass. For the v0.0.1 release, use [CHANGELOG.md](CHANGELOG.md), [TESTING_REPORT.md](TESTING_REPORT.md), [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md) and [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md). v0.0.1 also adds:
> - seller staff management
> - requirement attachment access for vendors and colleagues
> - bank transfer details in Settings
> - the COD payment fix
> - the production bootstrap commands
> - security hardening

Status as of 6 Dec 2026, after the Byapari rebrand and the Nepal marketplace + procurement pass. "Done" means working code that enforces its rules on the server and was exercised by the automated tests or by hand in the browser. Anything partial or missing is listed in section 7. The before/after audit is in `AUDIT_CHECKLIST.md`.

## 1. Implemented features

### Brand, design and Nepal localization
- Renamed from ProcureHub to **Byapari** everywhere: UI, PDFs, emails, settings, seed data, package names and docs.
- Palette:
  - navy `#173B65`, blue `#2878B5`, red `#DC4545` (calls to action)
  - background `#F5F7FA`, text `#263445`, muted `#718096`
  - success `#219653`, warning `#E9A23B`
- English-only UI. NPR amounts use Indian digit grouping (NPR 1,20,000).
- `shared/nepal.ts` holds Nepal's location data:
  - all 7 provinces and 77 districts
  - municipality lists for the major districts, with free text allowed elsewhere
  - ward numbers
- Phone validation accepts Nepal mobiles (97/98, optional +977) and landlines.
- Structured addresses with province, district, municipality, ward, street, landmark and delivery instructions. Used at checkout, in saved addresses, organizations and vendors.
- Main menu: Home, Shop Products, Categories, Bulk Procurement, Post a Requirement, Find Suppliers, How It Works, About Us, Help & Support. Header icons: search with suggestions, wishlist, cart, notifications, login/register, account. Mobile drawer.
- Public pages: How It Works, About, Help (FAQ and support contacts), Categories, Bulk Procurement (open public requirements) and Find Suppliers (verified vendor directory). Terms, Privacy and Returns pages are edited from admin settings.

### Marketplace
- **Categories:** the 18 categories from the spec, with subcategories. Admins can add, rename, re-parent, reorder (display order) and delete them.
- **Home page:**
  - banner carousel, edited in admin
  - trust bar and categories
  - best sellers, new arrivals, offers and featured products
  - procurement band, verified sellers, brands, and recently viewed products
- **Shop:**
  - search with suggestions for products, categories and brands
  - filters: category, brand, price, rating, stock, discount, on sale, bulk pricing available, featured
  - sorts: trending, popular, newest, biggest discount, price, rating, name
- **Product page:**
  - gallery with hover zoom, variants and specifications
  - bulk price tiers and minimum order quantity, both enforced on the server
  - verified-buyer reviews
  - **Ask the seller** questions and answers (rate-limited; sellers answer from their dashboard)
- **Listing approval:** new and edited listings are `PENDING_REVIEW` and return 404 to the public until an admin approves them. Rejecting requires a note to the seller. Sellers choose Published or Unpublished, can upload product images, and set tiers and MOQ.
- **Cart and checkout:**
  - The server recalculates every price, tier, MOQ, coupon, VAT and shipping amount.
  - Checkout is idempotent and splits the cart into one order per vendor.
  - The customer chooses a Nepal address, enters delivery instructions and picks a delivery method; each method's fee is shown.
- **Orders:**
  - 10 statuses: Pending, Confirmed, Processing, Packed, Shipped, Out for delivery, Delivered, Cancelled, Returned, Refunded.
  - Marking an order Shipped requires a courier or delivery method.
  - The seller enters the tracking number.
  - The customer confirms receipt, and can request a return within the configured window by giving a reason.
  - Each order shows a 7-step timeline and has an invoice PDF.
- **Unified history:** "My orders" has All / Shopping / Procurement tabs (`/api/my/transactions`).
- **Account:** saved Nepal addresses, wishlist, recently viewed, my reviews, and support requests.

### Payments
- **Cash on delivery and manual bank transfer:** work end to end. Finance confirms bank transfers and COD collection.
- **eSewa (ePay v2) and Khalti (KPI v2):** server adapters are written.
  - **eSewa:** the server signs the form with HMAC-SHA256. On return it checks the signature and then calls eSewa's status API.
  - **Khalti:** the server initiates the payment and confirms it with the lookup API.
  - The browser's success message is never trusted.
  - Both methods stay **disabled** until credentials are set in the server environment. `configured` is computed from environment variables only.
- **Fonepay and cards:** not implemented. They return HTTP 503 and cannot be enabled.

### Procurement (reverse bidding)
- Existing features kept: RFQ, sealed bid, reverse auction, RFP and direct procurement; deadlines from the server clock; sealed bids; versioned quotations; weighted evaluation; multi-level approvals; separation of duties; PO, goods receipt, invoice and payment.
- **New in this pass:**
  - **Requirements:**
    - **multiple line items** per requirement, with vendors pricing each line
    - top-level category plus subcategory
    - preferred brand, alternatives allowed, minimum specifications
    - a preview of what suppliers will see
    - the procurement service fee shown before submitting
  - **Buyer actions:**
    - **close bidding early**, with a reason
    - **shortlist**, unshortlist, **reject** (with a reason)
    - **ask one vendor for clarification**
    - **negotiation rounds**: shortlisted vendors may only lower their price, with one offer per round before its deadline
  - **Vendors:**
    - the award fee is shown before they submit a quotation
    - notices when they are shortlisted, rejected or in negotiation
  - **Completion:**
    - The buyer can **rate the vendor once** after a PO is completed, and the rating feeds the vendor's public score.
    - An awarded requirement becomes COMPLETED when its PO completes.

### Vendors and organizations
- **Vendor profile:**
  - province, district, municipality and business type
  - Admins can **request more documents** with a list of what is missing. The vendor uploads them and resubmits.
- **Vendor dashboard:**
  - won / lost / shortlisted counts and win rate
  - listings awaiting approval
  - unanswered customer questions
  - customer questions inbox
- **Organizations:**
  - registered with a Nepal location, contact person and the full list of organization types (hospital, hotel, contractor, municipality, NGO, INGO and others)
  - New organizations start **Unverified**. The organization admin uploads a registration certificate (required) and other documents and submits them. An admin verifies or rejects (a note is required to reject). No verification is automatic.

### Admin, support and trust
- **Admin dashboard:** adds queues for listings awaiting approval, payments awaiting confirmation, open tickets and disputes, and organizations awaiting verification.
- **Settings:**
  - VAT, product-approval toggle, return window
  - **platform fees**: listing, procurement service, award, seller and vendor subscription
  - email on/off (SMS is shown as unavailable)
  - support contacts
  - **home banners** (internal links only)
  - **Terms, Privacy and Returns** text
  - existing: commission, shipping, weights, thresholds, payment methods
- **Fees:** shown to users before they list, post or quote. The award fee is written into PO terms. Nothing is charged automatically.
- **Support:**
  - Support tickets, complaints and **disputes** are raised against an order or PO. The other party can see the ticket and reply.
  - Support staff assign, prioritise, resolve (a resolution note is required), close and reopen tickets.
  - New **Support Staff** role with its own dashboard.
  - Tickets never edit orders, bids or awards.
- **Email:** a worker sends queued email over SMTP (nodemailer). A message is marked SENT **only after the SMTP server accepts it**; otherwise it stays QUEUED or becomes FAILED with the error. Admin → Notifications shows SMTP status and the queue.
- **Reports:** CSV, Excel and now **PDF** export.
- **Unchanged guarantees:**
  - The audit log is append-only.
  - Admins have no route to edit bids, scores or awards.
  - Reviews come only from verified buyers, and there is no admin route to create them.

## 2. Files and components changed

**Shared**
- `shared/types.ts`: order statuses, address, organization verification, vendor type, price tiers, MOQ, product questions, tickets, requirement items, bid lines, negotiation, settings fields, `vendorRating`.
- `shared/schemas.ts`: Nepal address, organization, vendor, product (tiers, MOQ, visibility) and requirement items.
- `shared/nepal.ts` (new).
- `shared/roles.ts`: `SUPPORT_STAFF`, plus `ticket:handle` and `product:approve` permissions.
- `shared/calc.ts`: tier pricing and per-line bid pricing.

**Server**
- `routes/catalog.ts`: approval, suggestions, questions, my reviews.
- `routes/shop.ts`: tiers and MOQ, shipment, confirm delivery, returns, eSewa and Khalti verify, `/my/transactions`.
- `routes/requirements.ts` and `routes/bids.ts`: items, close early, shortlist, reject, clarification, negotiation.
- `routes/fulfilment.ts`: PO rating, requirement completion.
- `routes/orgs.ts`: verification.
- `routes/vendors.ts`: documents requested.
- `routes/admin.ts`: settings, stats, outbox, PDF reports.
- `routes/tickets.ts` (new).
- `routes/auth.ts`: public settings in `/auth/config`.
- `lib/payments.ts`: eSewa and Khalti adapters.
- `lib/mailer.ts` (new).
- `lib/migrate.ts` (new).
- `lib/pdf.ts`: brand colours, `reportPdf`.
- `seed/seed.ts`, `index.ts`.

**Web**
- `components/layout.tsx`: navigation, search suggestions, footer, dashboard menus.
- `components/nepal.tsx`, `components/fees.tsx`, `components/product.tsx`.
- **Public pages:** `Home`, `Shop`, `ProductDetail`, `Cart`, `Checkout`, `PaymentReturn` (new), `Info` (new).
- **Account:** `Account`, `Orders`.
- **Procurement:** `RequirementForm`, `RequirementDetail`, `PurchaseOrders`.
- **Vendor:** `Products`, `Profile`, `Overview`, `OpportunityDetail`, `Questions` (new).
- **Other:** `shared/Support` (new), `org/Org`, `admin/Admin`.
- `App.tsx` routes, `lib/auth.tsx`, `lib/format.ts`, `index.css` theme.

**Tests:** `server/test/api.test.ts` updated; `server/test/byapari.test.ts` (new).

## 3. Database changes
These are additive. No collection was dropped and no existing record is deleted.
- **New collections:** `tickets`, `productQuestions`, `clarifications`.
- **New fields:**
  - products: `priceTiers`, `minOrderQty`, `model`, `reviewNote`; new status `PENDING_REVIEW`
  - addresses: province, district, municipality, ward, street, landmark, instructions
  - orders: `shipment`, `contactEmail`; new statuses
  - organizations: location, `contactPerson`, `verificationStatus`, `verificationNote`, `documents`
  - vendors: province, district, municipality, `vendorType`; status `DOCUMENTS_REQUESTED`
  - requirements: `items`, `subcategoryId`, brand fields, `negotiation`; statuses `NEGOTIATION` and `COMPLETED`
  - bids: `lines`, `negotiationRound`; statuses `SHORTLISTED` and `REJECTED`
  - purchase orders: `vendorRating`
  - settings: fees, banners, policies, support, notifications, VAT, return window, approval toggle
- **Startup migration (`lib/migrate.ts`, idempotent):**
  - order status PLACED → PENDING and DISPATCHED → SHIPPED, including history
  - legacy addresses (`line1`, `city`) mapped into the structured fields
  - organizations without a status set to UNVERIFIED
  - Legacy fields are kept readable.
- Local demo data was backed up to `data/db.backup-20261206.json` before reseeding.

## 4. API and integration status
| Integration | Status |
|---|---|
| COD, manual bank transfer | **Working** (finance confirms) |
| eSewa ePay v2 | **Code complete, not connected.** Needs `ESEWA_PRODUCT_CODE` and `ESEWA_SECRET_KEY`, then sandbox test payments. Not tested against eSewa in this session. A forged-signature rejection is covered by a unit test. |
| Khalti KPI v2 | **Code complete, not connected.** Needs `KHALTI_SECRET_KEY`, then sandbox test payments. Not tested against Khalti. |
| Fonepay, cards | **Not implemented** (HTTP 503) |
| Email (SMTP) | **Code complete, not configured.** Set `SMTP_*` and `MAIL_FROM`. Messages are currently QUEUED. |
| SMS, push (FCM) | **Not implemented.** There is an SMS provider interface only. |
| Courier tracking | **No courier integration.** Sellers type in the courier name and tracking number. |
| Firebase Auth / Firestore / Storage | The adapter exists but **has not been run against a live project**. Local JSON mode is in use. |

No secret reaches the browser. `/api/auth/config` returns only public settings and the public Firebase web config.

## 5. Testing results
- **Automated: `npm test` — 35 of 35 passing.**
  - `calc.test.ts` (8)
  - `api.test.ts` (18): auth, RBAC, vendor verification, product approval, checkout, the 10-status order flow, full procurement, organization approvals and isolation, auction
  - `byapari.test.ts` (9):
    - Nepal validation
    - tiers and MOQ
    - shipment needs a courier; confirm delivery; return with a reason
    - transaction-type filter
    - gateways disabled; forged eSewa signature rejected
    - multi-line RFQ: close early, shortlist, negotiation
    - dispute ticket access
    - organization verification
    - report PDF
- **Typecheck and build:** `tsc --noEmit` is clean for the server and the web app. `vite build` succeeds; it warns that the main JS chunk is larger than 500 kB.
- **Browser and live API checks on the dev server:**
  - **A. Shopping:**
    - The bulk tier price applied in the cart (5 boxes at NPR 3,300 instead of 3,450).
    - Checkout with COD and a Lalitpur address.
    - The seller moved the order Confirmed → Processing → Packed.
    - Marking it Shipped without a courier was refused (400). Shipped with Nepal Can Move and a tracking number.
    - The customer confirmed receipt. The order page shows the timeline, tracking, address and instructions.
  - **B. Listing approval:**
    - A vendor's new listing was PENDING_REVIEW, and its public page returned 404.
    - The admin approved it from Admin → Products, and it went live with MOQ 2.
  - **C. Procurement:**
    - The multi-item requirement page renders items, brand and minimum specs.
    - The full award → PO → GRN → invoice → payment path is covered by the automated tests.
  - **D. Admin:**
    - A super admin changed the return window, and the change reached `/api/auth/config`.
    - Plain admins see settings read-only.
    - The outbox shows 4 emails QUEUED with "SMTP not configured".
  - **E. Disputes:**
    - The customer opened a dispute on the order (TKT-…, HIGH priority).
    - The seller can read it; an unrelated vendor gets 404.
    - Support resolving without a note was refused (400); resolving with a note worked.
- **Fixed during verification:**
  - "NPR -0" shown for a zero discount
  - "near Near …" in addresses
  - "Rfq" instead of "RFQ" in labels
  - the multi-item demo requirement had copied the wrong special conditions

## 6. Remaining configuration requirements
1. `JWT_SECRET` (required in production with local auth), and `APP_URL`.
2. Firebase project credentials, if you move off the local JSON store. Run against a staging project first.
3. eSewa merchant credentials, then sandbox payments, then `ESEWA_ENV=production`.
4. Khalti secret key, then sandbox payments, then `KHALTI_ENV=production`.
5. SMTP account (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`).
6. **Content:** real Terms, Privacy and Returns text (legal review), support email, phone and hours, banners, and fee values in Admin → Settings.
7. Replace the demo data (`npm run seed` content) with real categories, vendors and products before launch.

## 7. Known issues and next steps
- **Not built:**
  - guest checkout (sign-in is required)
  - **partial award** across vendors per line (the whole requirement goes to one vendor)
  - Fonepay and card payments
  - SMS and push notifications
  - courier API integration
  - buyer–seller chat beyond questions, clarifications and tickets
  - two-envelope RFP
  - billing or collection of platform fees (fees are displayed only)
- ~~**COD payment status** stays Pending after delivery.~~ **Corrected in v0.0.1:** this was an inconsistency, not a design choice. A COD order is now marked PAID when the seller marks it delivered *or* the customer confirms delivery.
- **Organization verification** is a manual document check. There is no integration with Nepal's company registry or the IRD's PAN lookup.
- **Local JSON store:** single process, in-memory filtering. Use Firestore for production. Firestore list queries also filter in memory, so large data will need indexes and cursor pagination.
- **Sessions:** the JWT is stored in localStorage; httpOnly cookies would be stronger.
- **Bundle size:** the web bundle is about 548 kB (148 kB gzipped). Code-splitting by route is a sensible next step.
- ~~**Admin products table:** the stock input is cramped on narrow screens.~~ Fixed in v0.0.1.
- **Next steps, in order:**
  1. Connect eSewa and Khalti sandboxes and test them.
  2. Configure SMTP.
  3. Run on a Firestore staging project.
  4. Legal review of the policies.
  5. Partial award.
  6. Route-based code splitting.

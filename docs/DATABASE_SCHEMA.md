# Byapari database schema (v0.0.1)

Byapari is a document database application: records are JSON documents. Data is held by one of three `Store` implementations behind the same interface (`server/src/db/store.ts`):

| Mode | Implementation | Where the data lives | Used for |
|---|---|---|---|
| `DATA_MODE=postgres` (default) | `PostgresStore` | PostgreSQL (`DATABASE_URL`), one table per collection | Development, Docker, servers |
| `DATA_MODE=local` | `LocalStore` | One JSON file, `data/db.json` (path from `DATA_FILE`) | Quick trials; unit tests (in memory) |
| `DATA_MODE=firebase` | `FirestoreStore` | Cloud Firestore, one top-level collection per entry below | Optional (configured, not yet run live, see [TESTING_REPORT.md](TESTING_REPORT.md)) |

The TypeScript interfaces in `shared/types.ts` are the authoritative schema. Inputs are validated with zod schemas in `shared/schemas.ts` before they are written. This document is derived from those two files. If they disagree with it, the code is right and this file must be fixed.

## PostgreSQL tables

Tables are created on start (`server/src/db/postgresStore.ts`) and named after the collection in snake case: `purchaseOrders` is `purchase_orders`. Each has `id text` (primary key), `doc jsonb` (the whole record), `seq` (insertion order) and `updated_at`.

- Fields used in filters are indexed; the list is `INDEXES` in the same file. Add a field there when a new query filters by it.
- `users.email` and `orders.orderNumber` are UNIQUE in the database.
- Transactions are SERIALIZABLE and retried after a collision, so a transaction callback may run more than once. Reset any variable it fills outside itself at its start.
- `jsonb` does not keep key order. Compare records with `sameData()`, not `JSON.stringify`.

```sql
SELECT doc->>'orderNumber', doc->>'status' FROM orders ORDER BY seq DESC LIMIT 10;
```

## Conventions

- **Base fields.** Every document has `id` (string, primary key), `createdAt` and `updatedAt` (ISO-8601 strings set by the server), optional `createdBy` (user id), and optional `sample` (`true` only for records created by the demo seed).
- **IDs.** IDs are random strings with a type prefix, for example `u_…` (user), `o_…` (order) and `pay_…` (payment). Carts use the user's id as their document id. Auth tokens use the SHA-256 hash of the token as their id.
- **Human references.** Sequence numbers come from the `counters` collection inside the same transaction: `ORD-2026-00001`, `PAY-…`, `REQ-…`, `QTN-…`, `PO-…`, `GRN-…`, `INV-…`, `TKT-…`. They are gap-free per prefix per year.
- **Relationships.** Relationships are stored as id fields, for example `orders.userId → users.id`. There are no database-enforced foreign keys: integrity is enforced by the API handlers, inside transactions where several documents change together.
- **Money.** Amounts are numbers in NPR, rounded to 2 decimals by `round2`. Totals, tax (13% VAT by default), discounts and commission are computed on the server (`shared/calc.ts`) and never taken from the browser.
- **Deletion.** Business records are never hard-deleted: "deleting" a product sets it to `INACTIVE`, so order history stays intact, and audit logs have no update or delete path. Only three things are hard-deleted:
  - A category (admin). Refused while products or subcategories still use it.
  - An `organizationMembers` link record when an organization admin removes a member. The user account stays and is reset to CUSTOMER.
  - A saved address that its owner removes.
- **Embedded vs referenced.** Small, owned lists are embedded: addresses, wishlist, cart items, order items, departments, PO items, ticket messages and history arrays. Anything shared or large gets its own collection.

## Entity-relationship diagram

```mermaid
erDiagram
  USERS ||--o| VENDORS : "owns (ownerUserId)"
  USERS }o--o| VENDORS : "seller staff (users.vendorId)"
  USERS }o--o| ORGANIZATIONS : "member (users.organizationId)"
  ORGANIZATIONS ||--o{ ORGANIZATION_MEMBERS : has
  USERS ||--o{ ORGANIZATION_MEMBERS : is
  VENDORS ||--o{ VENDOR_DOCUMENTS : uploads
  VENDORS ||--o{ PRODUCTS : lists
  CATEGORIES ||--o{ PRODUCTS : classifies
  BRANDS |o--o{ PRODUCTS : brands
  CATEGORIES |o--o{ CATEGORIES : "parentId"
  PRODUCTS ||--o{ REVIEWS : receives
  PRODUCTS ||--o{ PRODUCT_QUESTIONS : receives
  USERS ||--|| CARTS : has
  USERS ||--o{ ORDERS : places
  VENDORS ||--o{ ORDERS : "fulfils (vendorIds)"
  ORDERS ||--o{ PAYMENTS : "paid by (targetId / targetIds)"
  ORDERS ||--o{ REFUNDS : may_have
  USERS ||--o{ REQUIREMENTS : "posts (ownerUserId)"
  ORGANIZATIONS |o--o{ REQUIREMENTS : "on behalf of"
  REQUIREMENTS ||--o{ REQUIREMENT_INVITATIONS : sends
  VENDORS ||--o{ REQUIREMENT_INVITATIONS : receives
  REQUIREMENTS ||--o{ REQUIREMENT_QUESTIONS : has
  REQUIREMENTS ||--o{ REQUIREMENT_AMENDMENTS : has
  REQUIREMENTS ||--o{ BIDS : receives
  VENDORS ||--o{ BIDS : submits
  BIDS ||--o{ BID_REVISIONS : "history"
  BIDS ||--o{ CLARIFICATIONS : has
  REQUIREMENTS ||--o| EVALUATIONS : has
  BIDS ||--o{ EVALUATION_SCORES : scored_by
  REQUIREMENTS ||--o{ APPROVALS : needs
  REQUIREMENTS ||--o| PURCHASE_ORDERS : "awarded as"
  BIDS ||--o| PURCHASE_ORDERS : "winning bid"
  PURCHASE_ORDERS ||--o{ GOODS_RECEIPTS : receives
  PURCHASE_ORDERS ||--o{ INVOICES : billed_by
  INVOICES ||--o{ PAYMENTS : "paid by (targetId)"
  USERS ||--o{ NOTIFICATIONS : receives
  USERS ||--o{ TICKETS : raises
  USERS ||--o{ FILES : uploads
  USERS ||--o{ AUDIT_LOGS : "actor"
```

## Identity and organizations

### `users`
| Field | Type | Notes |
|---|---|---|
| email | string | Unique (enforced at registration), lower-cased |
| name | string | 2–120 chars |
| phone | string? | Nepal format (`98XXXXXXXX` / landline), validated by `isNepalPhone` |
| roles | Role[] | From `shared/roles.ts` (12 roles) |
| status | `ACTIVE` \| `SUSPENDED` | Suspended users cannot sign in |
| emailVerified | boolean | |
| organizationId | string? | → `organizations.id` |
| vendorId | string? | → `vendors.id` (the owner, or seller staff) |
| tokenVersion | number | Bumped to revoke every session (role change, suspension, logout-all, staff removal) |
| passwordHash | string? | bcrypt; local auth only. Never returned by the API |
| failedLoginCount | number? | Wrong passwords in a row since the last successful sign-in (0.0.2). Never returned by the API |
| lockedUntil | string? | Sign-in refused until this time; empty when not locked (0.0.2). Never returned by the API |
| authProvider | `local` \| `firebase` | |
| firebaseUid | string? | Firebase mode |
| addresses | Address[] | Embedded: id, label, fullName, phone, province, district, municipality, ward (1–35), street, landmark?, instructions?, country (`Nepal`), isDefault?. Legacy `line1` / `city` are kept readable |
| wishlist | string[] | Product ids |

| suspendedCapabilities | object? | Capabilities an admin has suspended: key → {reason, at, by}. Everything else on the account keeps working |

**Capabilities are not stored.** `server/src/lib/accounts.ts` works them out from `vendors.status`, `constructionProfiles` (verification and services) and `suspendedCapabilities`.

The API returns `PublicUser`, which is `User` without `passwordHash`, `tokenVersion`, `failedLoginCount` and `lockedUntil`.

### `authTokens`
`id` = SHA-256 of the token, plus `userId`, `purpose` (`VERIFY` / `RESET`), `expiresAt` and `used`. The raw token only ever exists in the emailed link. A token is single-use.

### `organizations`
| Field | Type | Notes |
|---|---|---|
| name, type | string, OrgType | 12 types: COMPANY, SME, EDUCATIONAL, HOSPITAL, HOTEL, NGO, INGO, CONTRACTOR, MUNICIPALITY, GOVERNMENT, OFFICE, OTHER |
| registrationNumber, panVat, contactPerson | string? | |
| address, country, email, phone? | string | |
| province, district, municipality, ward | optional | Validated against the Nepal province and district list |
| verificationStatus | `UNVERIFIED` \| `SUBMITTED` \| `VERIFIED` \| `REJECTED` | A manual admin decision on uploaded documents |
| verificationNote | string? | |
| documents | {fileId, fileName, type}[] | type: REGISTRATION / PAN_VAT / AUTHORIZATION_LETTER / OTHER |
| departments | {id, name, budget, spent}[] | Embedded. `spent` increases when a PO completes |

### `organizationMembers`
organizationId, userId, roles (only `ORG_ASSIGNABLE_ROLES`), and departmentId?. A user who owns or staffs a vendor cannot join an organization.

## Vendors

### `vendors`
| Field | Type | Notes |
|---|---|---|
| ownerUserId | string | → `users.id` |
| businessName, ownerName, authorizedRepresentative, email, phone, address, country | string | |
| province, district, municipality | string? | |
| vendorType | VendorType? | INDIVIDUAL, RETAILER, WHOLESALER, DISTRIBUTOR, MANUFACTURER, SERVICE_PROVIDER |
| registrationNumber, panVat? | string | Frozen once VERIFIED |
| categories, brands, serviceAreas | string[] | Used for requirement matching |
| bankDetails | {bankName, accountName, accountNumberMasked}? | The full account number is never stored |
| status | VendorStatus | DRAFT → SUBMITTED → UNDER_REVIEW → VERIFIED / REJECTED / DOCUMENTS_REQUESTED; VERIFIED ↔ SUSPENDED |
| statusReason | string? | |
| rating, ratingCount, yearsInBusiness, completedContracts | number | Rating comes from PO ratings |
| slug | string | Public store URL `/store/:slug` |
| description | string? | |

### `vendorDocuments`
vendorId, type, fileId (→ `files.id`, VENDOR scope) and fileName.

## Marketplace

### `categories`, `brands`
Categories: name, slug, parentId? (one level of subcategories), icon?, description?, sortOrder?, active?, imageFileId?, featured?, recommendToBuyers? and recommendToSellers? (the last two count as yes when missing). Brands: name and slug. `npm run init-catalog` loads the 18 standard categories with their subcategories.

### `products`
| Field | Type | Notes |
|---|---|---|
| vendorId | string | → `vendors.id` |
| name, slug, sku, description | string | |
| brandId?, manufacturer?, model? | string | |
| categoryId | string | → `categories.id` |
| images | string[] | Up to 10 file URLs |
| specifications | {key, value}[] | Up to 60 |
| variants | {id, name, sku, priceDelta, stock}[] | Variant stock is tracked separately |
| unit | string | Default `pcs` |
| price | number | NPR |
| priceTiers | {minQty ≥ 2, unitPrice}[]? | Bulk prices; must be below the retail price and must not rise with quantity |
| minOrderQty | number? | Default 1 |
| discountPercent | number | 0–90 |
| taxPercent | number | Default 13 |
| stock | number | Reduced at checkout |
| warranty?, returnPolicy?, shippingInfo? | string | |
| status | ProductStatus | PENDING_REVIEW / ACTIVE / INACTIVE / OUT_OF_STOCK / REJECTED |
| reviewNote? , featured? | | |
| rating, ratingCount, soldCount | number | |

### `reviews`
productId, userId, userName, rating (1–5) and comment. The API allows a review only after the user has a DELIVERED order containing the product, and only one review per user per product.

**Firestore composite index** (`firestore.indexes.json`): `reviews` on `productId ASC, createdAt DESC`. Other queries use single-field equality filters, which Firestore indexes automatically.

### `productQuestions`
productId, vendorId, userId, userName, question, and once answered: answer?, answeredAt? and answeredBy?.

### `carts`
`id` = userId, plus `items` [{productId, variantId?, quantity}] and couponCode?. Prices are not stored in the cart: they are re-read at checkout.

### `coupons`
code (upper-case, unique), type `PERCENT` / `FIXED`, value, minSubtotal, active, and optionally maxDiscount (PERCENT only), usageLimit, perUserLimit, startsAt, expiresAt, archivedAt, previousCodes[] and lastUsedAt. Missing or null means no limit, so older coupons need no migration. Usage is counted from `orders`, not stored.

### `orders`
| Field | Type | Notes |
|---|---|---|
| orderNumber | string | `ORD-YYYY-NNNNN` |
| userId | string | → `users.id` (the customer) |
| vendorIds | string[] | One vendor per order: checkout splits the cart by vendor |
| items | OrderItem[] | Price snapshot: productId, variantId?, vendorId, name, sku, unitPrice, quantity, discount, tax, lineTotal |
| address | Address | Snapshot of the delivery address |
| deliveryMethod | `STANDARD` \| `EXPRESS` \| `PICKUP` | |
| paymentMethod | `COD` \| `BANK_TRANSFER` \| `CARD` \| `ESEWA` \| `KHALTI` \| `FONEPAY` | Only enabled **and** configured methods are accepted |
| couponCode?, couponId? | string | The code as used at checkout, and → `coupons.id`. Never changed by later coupon edits |
| subtotal, discount, tax, shipping, total | number | Server-computed |
| commission | number? | Snapshot of the platform commission |
| status | OrderStatus | PENDING → CONFIRMED → PROCESSING → PACKED → SHIPPED → OUT_FOR_DELIVERY → DELIVERED; also CANCELLED, RETURN_REQUESTED, RETURNED, REFUNDED |
| paymentStatus | PaymentStatus | PENDING / AUTHORIZED / PAID / FAILED / REFUND_PENDING / REFUNDED. COD becomes PAID when the order is marked or confirmed DELIVERED |
| history | {status, at, by, note?}[] | Append-only |
| idempotencyKey? , returnReason? , contactEmail? , deliveryConfirmedAt? | | |
| shipment | {managedBy SELLER/PLATFORM, courier?, trackingNumber?, trackingUrl?, estimatedDelivery?} | Entered by hand: there is no courier API |

### `payments`
ref (`PAY-…`), kind (`ORDER` / `INVOICE` / `REFUND`), targetId, targetIds? (one eSewa or Khalti payment can cover every vendor order from one checkout), method, amount, status, gatewayRef?, recordedBy?, note? and reviewFlaggedAt? (0.0.2: set once when an online payment stays unresolved at the gateway for a day and finance was asked to check it). A gateway payment becomes `PAID` only after the server verifies it with the gateway's status API.

### `refunds`
orderId, userId, amount, reason and status (`REQUESTED` → `APPROVED` / `REJECTED` → `PAID`). PAID sets the order to `REFUNDED`.

### `idempotency`
`id` = `checkout:<userId>:<key>`, plus orderIds and paymentId?. A retried checkout returns the orders it already created.

## Procurement (reverse bidding)

Procurement data is fully separate from marketplace orders: there are no shared collections other than users, vendors, categories, files and payments.

### `requirements`
| Field | Type | Notes |
|---|---|---|
| reference | string | `REQ-YYYY-NNNNN` |
| title, description | string | |
| ownerUserId | string | → `users.id` |
| organizationId?, departmentId?, requestingDepartment? | string | |
| categoryId, subcategoryId? | string | → `categories.id` |
| specifications | {key, value}[] | |
| items | RequirementItem[]? | Multi-item lists: {id, name, specifications, quantity, unit, estimatedUnitPrice, preferredBrand?} |
| preferredBrand?, alternativeBrandsAllowed?, minimumSpecifications? | | |
| quantity, unit, estimatedUnitPrice, estimatedBudget | | |
| budgetType | `FIXED` \| `ESTIMATED` \| `NOT_DISCLOSED` | |
| deliveryLocation, deliveryDeadline, bidOpeningAt, bidDeadline | string (ISO) | Opening ≥ deadline; delivery > deadline |
| warrantyRequirement?, specialConditions?, requiredDocuments[], attachments[] | | |
| method | `RFQ` \| `SEALED_BID` \| `REVERSE_AUCTION` \| `RFP` \| `DIRECT` | DIRECT needs `directReason` |
| visibility | `PUBLIC` \| `CATEGORY` \| `LOCATION` \| `INVITED_ONLY` \| `VERIFIED_ONLY` | |
| invitedVendorIds, verifiedOnly, allowBidEdits, allowWithdrawal | | |
| auction | {startAt, endAt, minDecrement, startingPrice?}? | Required for REVERSE_AUCTION |
| weights | {price, technical, warranty, delivery, experience} | Must total 100 |
| negotiation | {round, deadline, note, openedBy, openedAt, closed?}? | |
| status | RequirementStatus | DRAFT, PENDING_APPROVAL, APPROVED, PUBLISHED, OPEN_FOR_BIDDING, CLOSING_SOON, CLOSED, UNDER_EVALUATION, NEGOTIATION, AWARD_PENDING_APPROVAL, AWARDED, COMPLETED, REJECTED, CANCELLED, REOPENED, EXPIRED |
| statusHistory | {status, at, by, note?}[] | Append-only |
| amendmentCount, publishedAt?, awardedBidId?, awardedVendorId?, purchaseOrderId? | | |

Clock-driven transitions (CLOSING_SOON, CLOSED and bid locking) are made on the server by the deadline sweeper, which runs every 60 seconds.

### `requirementInvitations`
requirementId, vendorId, reason (CATEGORY / LOCATION / MANUAL / SPECIALIZATION / PUBLIC), status (SENT / ACCEPTED / DECLINED) and respondedAt?.

### `requirementQuestions`
requirementId, vendorId, question, answer?, answeredAt? and public. Answers are shown to every bidder without naming the vendor who asked.

### `requirementAmendments`
requirementId, number, summary and `changes` [{field, from, to}].

### `bids`
| Field | Type | Notes |
|---|---|---|
| requirementId, vendorId | string | One bid per vendor per requirement |
| quotationRef | string | `QTN-…` |
| line, lines? | BidLine | productOffered, brand, manufacturer?, model, specifications, compliance (FULL / PARTIAL / NON_COMPLIANT), quantity, availableStock, unitPrice |
| pricing | {lineTotal, discount, taxPercent, tax, shipping, additionalCosts, total} | Server-computed |
| warrantyMonths, deliveryDays, paymentTerms, validityDays | | |
| technicalProposal?, financialProposal?, remarks?, documents[] | | |
| status | BidStatus | DRAFT, SUBMITTED, WITHDRAWN, LOCKED, DISQUALIFIED, SHORTLISTED, REJECTED, AWARDED, NOT_SELECTED |
| version, submittedAt?, negotiationRound?, shortlistedAt?, rejectionReason?, disqualificationReason? | | |

**Sealed-bid rule:** before `bidOpeningAt`, only the vendor who owns a bid can read it. No API lets an administrator create, edit or delete another vendor's bid.

### `bidRevisions`
bidId, requirementId, vendorId, version, action (SUBMIT / REVISE / WITHDRAW / AUCTION_DECREMENT / NEGOTIATED_OFFER) and a pricing `snapshot`. Append-only.

### `clarifications`
requirementId, bidId, vendorId, askedBy, message, and response?, respondedAt? and respondedBy?.

### `evaluations`, `evaluationScores`
Evaluation: requirementId, weights, results (ScoredBid[] with rank and weightedTotal), recommendedBidId?, recommendationNote? and status (IN_PROGRESS / RECOMMENDED / APPROVED / RETURNED). Score: requirementId, bidId, evaluatorId, technicalPass, technicalScore (0–100), experienceScore (0–100), comment and submitted. A submitted score cannot be changed.

### `approvals`
subject (`REQUIREMENT_PUBLICATION` / `AWARD`), subjectId, requirementId, organizationId?, ownerUserId, level, amount, status (PENDING / APPROVED / REJECTED / RETURNED), requestedBy, decidedBy?, decidedAt?, comment? and delegatedTo?. The person who requested an approval cannot approve it. Awards above `awardApprovalThreshold` (default NPR 1,000,000) need a second level, decided by a different approver.

### `purchaseOrders`
poNumber (`PO-…`), requirementId, requirementRef, bidId, vendorId, ownerUserId, organizationId?, buyerName, vendorName, items [{description, brand, model, quantity, unit, unitPrice, receivedQty, rejectedQty}], subtotal, discount, tax, shipping, additionalCosts, total, deliveryLocation, deliveryDeadline, paymentTerms, warranty, terms, status (DRAFT / PENDING_APPROVAL / APPROVED / ISSUED / ACKNOWLEDGED / PARTIALLY_DELIVERED / DELIVERED / COMPLETED / CANCELLED), history[], signatures[], dispatch? {carrier, trackingRef, dispatchedAt, expectedAt} and vendorRating? (one per PO).

### `goodsReceipts`
grnNumber, purchaseOrderId, receivedBy, lines [{index, receivedQty, acceptedQty, rejectedQty, note?}], inspectionNote, evidenceFileIds and confirmed. For each line, accepted + rejected must equal received, and the total received cannot exceed the ordered quantity.

### `invoices`
invoiceNumber, kind (`VENDOR` / `CUSTOMER`), purchaseOrderId?, orderId?, vendorId?, ownerUserId, organizationId?, amount, tax, status (SUBMITTED / APPROVED / PAID / REJECTED), dueDate, fileId? and paidAmount. A vendor invoice cannot exceed the accepted value of the goods.

## Platform

| Collection | Fields |
|---|---|
| `notifications` | userId, event, title, body, link?, read, channels (IN_APP / EMAIL / SMS / PUSH) |
| `outbox` | channel (EMAIL / SMS), to? or userId?, subject, body, link?, status (QUEUED → SENT / FAILED / SKIPPED), attempts (max 5), error?, providerId? |
| `tickets` | ref (`TKT-…`), type (SUPPORT / COMPLAINT / DISPUTE), status (OPEN / IN_PROGRESS / RESOLVED / CLOSED), subject, raisedBy, raisedByName, subject_ref? {kind, id, label?}, partyUserIds, assignedTo?, priority (LOW / NORMAL / HIGH), messages[] {id, by, byName, role, body, at}, resolution? |
| `campaigns` (0.0.2) | name, description ('' = none), imageFileId (PUBLIC image in `files`), linkUrl, openInNewTab, clickTarget (IMAGE_AND_BUTTON / IMAGE / BUTTON), ctaText ('' = no button), enabled, durationSeconds (number, or null = until closed), frequency (EVERY_VISIT / ONCE_PER_SESSION / ONCE_PER_DAY / ONCE_PER_VISITOR), delaySeconds, startAt / endAt ('' = none), devices (ALL / DESKTOP / MOBILE), priority (1–100). Status is computed, not stored. Visitors' "already seen" marks live in their own browser (sessionStorage / localStorage), not in the database |
| `homeBanners` | title, subtitle, imageFileId, mobileImageFileId (→ `files`), linkUrl, design {background, textAlign, imagePosition, focal, buttonText, buttonStyle}, enabled, startAt, endAt ('' = always), order |
| `homeLayouts` | Two documents, `draft` and `published`: version, sections[] (id, type, enabled, title, subtitle, background, imageFileId, columns, limit, layout, width, textAlign, template, productIds → `products`, vendorIds → `vendors`, categoryId → `categories`, linkLabel, linkUrl, cards[]). Section items are part of the layout document so that publishing is one write |
| `promotions` | type (BANNER / COMPANY / SUPPLIER / PRODUCT), source (ADMIN / SELLER), ownerVendorId, vendorId → `vendors`, productId → `products`, advertiserName, title, description, logo and image file ids, linkUrl, contact fields, placements[], categoryId?, startAt, endAt, priority, budget (information only), design, state (DRAFT / PENDING / APPROVED / PAUSED / REJECTED), reviewNote, reviewedBy/At, submittedAt, pausedBy, payment {status, amount, reference, recordedBy, recordedAt}, archivedAt?. ACTIVE and EXPIRED are computed from state and dates. Product price, seller name and verification are always read live, never copied |
| `promoPlacements` | id = placement, enabled, maxAds, template, sellerAllowed, dailyRate. Missing = defaults from `PLACEMENT_INFO` |
| `promoStats` | One per advertisement, placement and day: promoId, placement, day (Nepal date), impressions, clicks |
| `promoSeen` | Hashed "already counted" markers (no readable visitor data), deleted after about 2 days |
| `commissionRules` (0.0.2) | scope (PLATFORM / VENDOR / PRODUCT), vendorId?, productId?, type (PERCENT / FIXED_PER_ITEM), value, effectiveFrom, note?. Append-only history; only a rule not yet started can be removed |
| `ledgerEntries` (0.0.2) | id = `le_` + business key (unique per event), event, occurredAt, orderId?, orderNumber?, vendorId?, partnerId?, settlementId?, remittanceId?, amount?, memo, postings[] {account, amount (debit +, credit −), vendorId?, partnerId?} summing to 0. Never updated or deleted |
| `deliveries` (0.0.2) | id = orderId, orderNumber, vendorId, managedBy (SELLER / PLATFORM), partnerId?, partnerName?, codPartnerId?, trackingNumber?, status, paymentMethod, customerCharge, codCharge, weightKg, codExpected, codCollected, codRemitted, charges {partnerCharge, codCollectionFee, pickupFee, returnFee, failedDeliveryFee, additional[]}, chargesBooked, chargeBookings |
| `deliveryPartners` (0.0.2) | name, active, phone?, email?, codFeePercent, codFeeMin, pickupFee, returnFee, failedDeliveryFee |
| `deliveryRates` (0.0.2) | partnerId, province?, district?, minWeightKg, maxWeightKg?, minOrderValue, maxOrderValue?, charge |
| `codRemittances` (0.0.2) | ref (`REM-…`), partnerId, partnerName, reference (unique per partner), receivedAt, lines[] {orderId, orderNumber, amount}, deductions, netReceived |
| `settlements` (0.0.2) | ref (`STL-…`), vendorId, vendorName, kind (WEEKLY / MONTHLY / MANUAL), periodStart?, periodEnd, status (DRAFT / PENDING_REVIEW / APPROVED / PROCESSING / PAID / ON_HOLD / REJECTED), lines[] (one per ledger entry, with order and commission rate), totals {previousBalance, eligibleSales, commission, refunds, codHeldByVendor, deductions, adjustments, net}, minimumPayout, payoutAccount?, payout? {method, reference, paidAt, verifiedBy}, holdReason?, history[] |
| `vendorFinance` (0.0.2) | id = vendorId, schedule (null = platform default), minimumPayout (null = default), hold, holdReason?, payoutMethod?, payoutAccount?, payoutAccountVerified, payoutAccountVerifiedBy? |
| `customerInvoices` (0.0.2) | id = `ci_` + checkoutId, invoiceNumber (`CI-…`), checkoutId, orderIds, userId, issuedAt, stage, title, company {…}, customer {…}, paymentMethod, sellers[] (per seller order: items with SKU, discounts, VAT %, totals), totals. Immutable once issued |
| `userPreferences` | id = user id, lastDashboard?, personalization, useLocation, district?, favouriteCategoryIds, hiddenCategoryIds, priceMin?, priceMax? |
| `userActivity` | id = user id, views[] {productId, at}, searches[] {q, at}. Deleted when the person clears history or turns personalization off |
| `demandStats` | day, kind (VIEW / SEARCH), key (product id or search term), categoryId?, district?, count. No user ids. Deleted after 90 days |
| `bulkOffers` | ref (`BO-…`), productId → `products`, productName, unit, vendorId, buyerUserId, buyerName, quantity, unitPrice, status (PENDING / COUNTERED / ACCEPTED / REJECTED / WITHDRAWN / ORDERED; expiry is computed), expiresAt, history[], orderId? |
| `settings` / `accountControl` | Account & Role Management: modules {enabled, blockedRoles}, buyerOff, sellerOff, recommendations |
| `auditLogs` | actorId, actorEmail?, action, entity, entityId, organizationId?, details?, ip?. Append-only: the API has no update or delete |
| `settings` | A single document, `platform` (`PlatformSettings`): platformName, tagline, currency (NPR), commissionPercent, defaultWeights, shipping {standard, express, freeOver}, paymentMethods {enabled, configured, label} per method, awardApprovalThreshold, closingSoonHours, vatPercent, productApprovalRequired, fees, notifications {email, sms}, support, banners, policies, returnWindowDays, finance {commissionBase, couponFundedBy, refundCommissionOnReturn, codCharge, settlementSchedule, weekStartsOn, minimumPayout} and invoice {title, stage, legalName, address, panVat, phone, email, logoFileId?, footer} (0.0.2), bankTransferDetails (the platform account shown to bank-transfer customers), onlinePaymentExpiryMinutes (0.0.2; default 30) |
| `settings` / `promotions` | Second settings document: sellerAdsEnabled, maxDays, label, paymentRequired, paymentInstructions, bannersImported |
| `files` | ownerUserId, fileName, mimeType, size, storagePath, scope (PUBLIC / VENDOR / REQUIREMENT / BID / PRIVATE), which controls who can download |
| `counters` | `id` = `<sequence>-<year>`, value |

## Data integrity and business rules (enforced in code)

1. Checkout runs in one transaction: it re-reads prices and stock, rejects stale carts (409), creates one order per vendor, reserves stock, empties the cart and stores the idempotency record.
2. A payment is marked `PAID` only by server-side gateway verification (eSewa / Khalti), by a finance user confirming a bank transfer, or by delivery of a COD order.
3. Order status changes must follow the allowed transition map. Sellers cannot change orders that belong to other vendors.
4. Bids are hidden until opening, become LOCKED at the deadline, and every change is copied to `bidRevisions`.
5. Evaluation weights lock once results are published, and submitted scores cannot be changed.
6. Approvals enforce separation of duties.
7. Goods receipts and invoices cannot exceed what was ordered or accepted.
8. Role changes, suspensions and staff removal bump `tokenVersion`, which signs the user out everywhere.

## Migrations

`server/src/lib/migrate.ts` runs at startup and is idempotent. It:
- renames the legacy order statuses (PLACED → PENDING, DISPATCHED → SHIPPED),
- maps legacy `line1` / `city` addresses into the structured fields,
- marks organizations that have no verification status as UNVERIFIED,
- (0.0.2) creates the initial PLATFORM commission rule from `settings.commissionPercent` if none exists, and backfills every order without `financeVersion`: commission snapshot (historical rate from the stored commission), delivery record and ledger entries for what already happened (payment, delivery, paid refunds).
- copies the banners in `settings/platform.banners` into `homeBanners` once (flag `bannersImported` in `settings/promotions`); the old field stays in place.
- adds the CUSTOMER role to accounts that only had VENDOR, so every seller can also buy.

It never deletes anything.

## Backups

- **PostgreSQL:** `sh deploy/backup.sh`, see [DOCKER_GUIDE.md](DOCKER_GUIDE.md#backups).
- **JSON file mode:** copy `data/db.json` and the `UPLOAD_DIR` folder while the server is stopped, or at a quiet moment, since writes are flushed to disk shortly after each change.
- **Firestore:** use scheduled exports (`gcloud firestore export gs://<bucket>`) and Cloud Storage versioning for uploaded files. See [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md).

## Known schema limitations

- Most list endpoints load the whole collection and then filter in memory. That is fine for thousands of documents but not for millions. Pagination is applied after filtering.
- Only email and order number are unique at database level. Coupon code and one-bid-per-vendor are checked by the API.
- The local JSON store is a single file with a single writer, so run only one server process against it.

# Byapari REST API (v0.0.1)

This reference lists all **152** endpoints that `server/src/app.ts` and `server/src/routes/*.ts` register, and only those. It was produced by extracting every `r.get/post/put/patch/delete(...)` call and reading its handler. When a route is added or changed, update this file in the same change.

## Conventions

| Topic | Rule |
|---|---|
| Base URL | `/api`. In development the Vite dev server proxies `/api` to the API on port 4000. With Firebase Hosting, `/api/**` is rewritten to Cloud Run |
| Format | JSON request and response bodies (`Content-Type: application/json`), 1 MB body limit. The exception is `POST /api/files`, which takes `multipart/form-data` |
| Authentication | `Authorization: Bearer <token>`. In local auth mode the token is a JWT (HS256) issued by `/api/auth/login` or `/api/auth/register`. In Firebase mode it is a Firebase ID token, checked for revocation |
| Access column | **public**: no token needed. **auth**: any signed-in, active user (the handler may check ownership further). **perm X, Y**: the user's roles must grant *at least one* of the listed permissions (`shared/roles.ts`) |
| Ownership | Data belonging to someone else returns **404**, not 403, so that its existence is not revealed |
| Pagination | Paginated lists accept `?page=` (default 1) and `?pageSize=` (default 20, max 100), and return `{ items, total, page, pageSize }` |
| Money | NPR numbers. All totals are computed on the server; any client-sent totals are ignored |
| Rate limits | 600 requests per minute per IP on `/api`. Register, login, resend-verification, forgot-password and reset-password are limited to 30 requests per 15 minutes per IP. A limited request gets **429** `{ error }` |

### Error format

```json
{ "error": "Human-readable message", "details": { } }
```

| Status | When |
|---|---|
| 400 | Business-rule violation (`badRequest`), or the body is not valid JSON |
| 401 | Missing, invalid, expired or revoked token |
| 403 | Signed in, but the user lacks the permission or is not the owner |
| 404 | Not found, or not visible to this user. Unknown `/api/*` routes also return 404 |
| 409 | State conflict: wrong status, duplicate, stale cart, already decided |
| 413 | Body larger than 1 MB (or larger than `MAX_UPLOAD_MB` for uploads) |
| 422 | zod validation failed. `details` holds `{ formErrors, fieldErrors }` |
| 429 | Rate limited |
| 500 | Unexpected error. The message is generic, and the server logs the method, URL and stack (never the body) |
| 502 / 503 | Payment gateway error / gateway not configured |

Request-body shapes below refer to the zod schemas in `shared/schemas.ts` by name (`registerSchema`, `productSchema` and so on). `?` marks an optional field.

---

## Health

| Method | Route | Purpose | Access | Request | Response |
|---|---|---|---|---|---|
| GET | `/api/health` | Liveness and version check | public | none | `{ ok: true, version: "0.0.1", dataMode, authMode }` |

## Authentication and account (`routes/auth.ts`)

| Method | Route | Purpose | Access | Request | Response / notable errors |
|---|---|---|---|---|---|
| GET | `/api/auth/config` | Public storefront configuration | public | none | `{ authMode, dataMode, demoLogin, platformName, tagline, currency, paymentMethods, shipping, vatPercent, fees, commissionPercent, returnWindowDays, support, banners, policies, firebaseWeb }`. `firebaseWeb` is only set in Firebase mode and holds public web keys only |
| POST | `/api/auth/register` | Create an account (local mode only) | public, rate-limited | `registerSchema`: name, email, phone (Nepal), password (8+ characters with a letter and a number), accountType `CUSTOMER`/`VENDOR`/`ORGANIZATION` | 201 `{ token, user }`, plus `devVerificationLink` outside production. 409 if the email exists; 400 in Firebase mode |
| POST | `/api/auth/login` | Sign in (local mode only) | public, rate-limited | `{ email, password }` | `{ token, user }`. 401 for bad credentials (same message for unknown emails); 403 when suspended; **429** after 5 wrong passwords in a row for that account (sign-in paused 15 minutes; a password reset clears it) |
| POST | `/api/auth/verify-email` | Confirm email with an emailed token | public | `{ token }` | `{ user }`. 400 if the link is invalid or expired (single-use, hashed at rest) |
| POST | `/api/auth/resend-verification` | Send a new verification email | auth, rate-limited | none | `{ ok }`, plus `devVerificationLink` outside production |
| POST | `/api/auth/forgot-password` | Request a reset email | public, rate-limited | `{ email }` | Always `{ ok: true }`, whether or not the email exists, so accounts cannot be enumerated. `devResetLink` outside production |
| POST | `/api/auth/reset-password` | Set a new password with a reset token | public, rate-limited | `{ token, password }` | `{ ok }`. Bumps `tokenVersion`, which signs out every session |
| GET | `/api/auth/me` | The current user | auth | none | `{ user }` (PublicUser) |
| PATCH | `/api/auth/me` | Update name and phone | auth | `profileSchema`: `{ name, phone? }` | `{ user }` |
| POST | `/api/auth/logout-all` | Revoke every session | auth | none | `{ ok }` |
| POST | `/api/auth/me/addresses` | Add a Nepal delivery address | auth | `addressSchema` (province, district must belong to the province, municipality, ward 1–35, street, ...) | 201 `{ user }` |
| DELETE | `/api/auth/me/addresses/:id` | Remove a saved address | auth | none | `{ user }` |
| POST | `/api/auth/me/wishlist/:productId` | Add a product to, or remove it from, the wishlist | auth | none | `{ user }` |

## One account: dashboards, history and recommendations (`routes/account.ts`)

All need sign-in. Seller endpoints return 403 unless the caller's business is approved (or suspended, read-only).

| Method and path | What it does |
|---|---|
| `GET /me/account` | Capabilities, seller application status, remembered dashboard, switched-off sections, effective permissions |
| `PUT /me/dashboard` | `{dashboard: 'buyer' \| 'seller'}`; 403 for seller without approval |
| `GET` / `PUT /me/preferences` | Personalization, district, categories, price range |
| `POST /me/activity` | Record a product view or a search; nothing is kept when personalization is off |
| `GET` / `DELETE /me/history` | Recently viewed; clear history |
| `GET /me/buyer/overview` | Buyer figures and waiting items |
| `GET /me/quotations`, `/me/refunds`, `/me/invoices` | The caller's own records |
| `GET /me/messages?side=buyer\|seller` | One inbox across questions, offers, construction messages and tickets |
| `GET /me/recommendations/buyer`, `/me/recommendations/seller` | Two separate engines, each with reasons |
| `GET /me/seller/overview`, `/me/seller/analytics?days=`, `/me/seller/reviews`, `/me/seller/construction-quotes` | The caller's own business |

## Bulk deals and offers (`routes/bulk.ts`)

| Method and path | What it does |
|---|---|
| `GET /bulk-deals` | Public list of live bulk deals |
| `PUT /products/:id/bulk-deal` | Seller publishes or ends a bulk price on an own product |
| `POST /bulk/offers`, `GET /bulk/offers?side=&status=` | Make an offer; list own offers (buyer) or received offers (seller) |
| `POST /bulk/offers/:id/reply` | ACCEPT, REJECT, COUNTER or WITHDRAW, only by the side whose turn it is |
| `POST /bulk/offers/:id/cart` | Buyer puts an agreed offer in the cart at the agreed price and quantity |
| `PATCH /products/:id/discount`, `PATCH /vendors/me/settings` | Seller discount; low-stock limit |

## Account & Role Management (`routes/adminAccounts.ts`)

| Method and path | What it does |
|---|---|
| `GET /admin/accounts`, `/admin/accounts/:id` | Accounts with capabilities; one account with its activity |
| `POST /admin/accounts/:id/capabilities` | `{capability, action: 'SUSPEND' \| 'RESTORE', reason}`; never deletes records |
| `GET /admin/applications` | Seller and construction applications. Decisions use the existing vendor and construction endpoints |
| `GET` / `PUT /admin/account-control` | Module access, dashboard sections, recommendations. Changing needs Super Admin |

## Catalog, products, reviews and Q&A (`routes/catalog.ts`)

| Method | Route | Purpose | Access | Request | Response / notable errors |
|---|---|---|---|---|---|
| GET | `/api/categories` | List categories | public | none | `Category[]` |
| POST | `/api/categories` | Create a category | perm catalog:manage | `{ name, parentId?, icon?, description?, sortOrder? }` | 201 Category |
| PUT | `/api/categories/:id` | Update a category | perm catalog:manage | same as POST | Category. 400 if the category is set as its own parent |
| DELETE | `/api/categories/:id` | Delete an unused category | perm catalog:manage | none | `{ ok }`. 409 while products or subcategories use it |
| GET | `/api/brands` | List brands | public | none | `Brand[]` |
| POST | `/api/brands` | Create a brand | perm catalog:manage | `{ name }` | 201 Brand |
| GET | `/api/products` | Search and browse | public (a token enables `mine` / `review`) | Query: `q`, `category` (includes subcategories), `brand`, `vendor`, `minPrice`, `maxPrice`, `inStock=1`, `minRating`, `minDiscount`, `onSale=1`, `bulk=1`, `featured=1`, `ids=a,b` (max 50), `sort` = trending\|popular\|price_asc\|price_desc\|rating\|newest\|discount\|name, `mine=1` (own products), `review=<status>\|ALL` (needs product:approve), plus pagination | Paginated products with `vendorName`. The public view shows only ACTIVE / OUT_OF_STOCK products from VERIFIED vendors |
| GET | `/api/products/:idOrSlug` | Product detail | public | none | `{ product, vendor, reviews (latest 50), related, brand, category, questions }`. 404 if not public, unless the caller is the owner or an admin |
| POST | `/api/products` | Create a listing | perm product:manage_own, product:manage_any | `productSchema` (admins may also pass `vendorId`) | 201 Product. Status is PENDING_REVIEW when approval is required. 403 unless the vendor is VERIFIED; 409 for a duplicate SKU |
| PUT | `/api/products/:id` | Edit a listing | perm product:manage_own, product:manage_any | `productSchema` | Product. A material edit sends the listing back to PENDING_REVIEW |
| PATCH | `/api/products/:id/stock` | Change stock | perm product:manage_own, product:manage_any | `{ stock }` | Product (audited as `inventory.adjust`) |
| DELETE | `/api/products/:id` | Deactivate (soft delete) | perm product:manage_own, product:manage_any | none | `{ ok }`. Sets the status to INACTIVE |
| POST | `/api/products/:id/reviews` | Review a delivered product | auth | `{ rating 1–5, comment }` | 201 Review. 400 if the user has no delivered order containing it; 409 if already reviewed |
| POST | `/api/products/:id/review` | Approve or reject a listing (moderation) | perm product:approve | `{ decision: APPROVE\|REJECT, note? }` | Product |
| GET | `/api/search/suggest` | Search-box suggestions | public | `?q=` (at least 2 characters) | `{ products (max 6), categories (max 4), brands (max 4) }` |
| POST | `/api/products/:id/questions` | Ask the seller a question | auth | `{ question }` (min 5 characters) | 201 ProductQuestion. 400 on your own product, or after more than 10 questions in an hour |
| GET | `/api/vendor/questions` | Questions on my products | auth (403 without a vendorId; owner or staff) | none | ProductQuestion[] with productName and productSlug, unanswered first |
| POST | `/api/products/questions/:qid/answer` | Answer a question | auth (the product's vendor, or product:manage_any) | `{ answer }` | ProductQuestion |
| GET | `/api/my/reviews` | My reviews | auth | none | Review[] with productName and productSlug |
| GET | `/api/stores/:slug` | Public seller storefront | public | none | `{ vendor (public profile), products (public only) }`. 404 unless the vendor is VERIFIED |

## Cart, checkout, orders and payments (`routes/shop.ts`)

| Method | Route | Purpose | Access | Request | Response / notable errors |
|---|---|---|---|---|---|
| GET | `/api/cart` | Cart with live prices | auth | `?delivery=STANDARD\|EXPRESS\|PICKUP` | Cart view: lines with current price, stock problems, per-vendor groups, shipping, tax and total |
| PUT | `/api/cart/items` | Set a line's quantity (0 removes it) | auth | `cartItemSchema`: `{ productId, variantId?, quantity }` | `{ ok, count }`. 400 when buying your own product, below the minimum order quantity, or over 50 lines |
| POST | `/api/cart/coupon` | Apply or clear a coupon | auth | `{ code }` (empty clears it) | `{ ok }`. 400 if the coupon is invalid |
| POST | `/api/orders/checkout` | Place orders (one per vendor) | perm shop:buy | `checkoutSchema`: `{ addressId, deliveryMethod, paymentMethod, couponCode?, deliveryInstructions?, idempotencyKey }` | 201 `{ orders, payment }`; 200 when replaying the same `idempotencyKey`. For ESEWA, `payment` holds the signed form fields; for KHALTI it holds the `payment_url`. 400 if the method is not enabled and configured; 409 when the price or stock changed |
| GET | `/api/orders` | List orders | auth | `scope=mine` (default) \| `vendor` (needs vendorId) \| `all` (needs order:view_any or finance:manage); `status`, `paymentStatus`, `from`, `to`, `q` (order number); pagination | Paginated orders |
| GET | `/api/orders/:id` | Order detail | auth: the buyer, the order's vendor, order:view_any or finance:manage | none | `{ order, payments, returnWindowDays, canReturn, paymentInstructions }`. `paymentInstructions` holds the bank-transfer details, shown only to the buyer of an unpaid bank-transfer order; otherwise it is `null` |
| POST | `/api/payments/esewa/verify` | Verify an eSewa return | auth (the order's buyer) | `{ data }`: the base64 `data` eSewa appends to the success URL | `{ ok, orderIds }` or `{ ok: false, pending, reason }`. The server checks the HMAC signature **and** calls eSewa's status API; the browser redirect alone never marks an order paid |
| POST | `/api/payments/khalti/verify` | Verify a Khalti return | auth (the order's buyer) | `{ pidx }` | Same as eSewa. The server calls Khalti's lookup API and checks the amount |
| GET | `/api/my/transactions` | My payment history | auth | `type=ALL\|...`; pagination | Paginated rows |
| PATCH | `/api/orders/:id/status` | Move an order through its lifecycle | auth. The seller (order:fulfil_own) follows the seller transition map; the buyer may cancel while PENDING/CONFIRMED and request a return within the return window | `{ status, note?, shipment? }` | Order. 400 for an illegal transition, or SHIPPED without a courier; 409 if someone else changed the order at the same time. RETURN_REQUESTED creates a refund request; DELIVERED marks COD as PAID |
| PATCH | `/api/orders/:id/shipment` | Set courier and tracking details | auth: the order's vendor, an admin, or delivery:update | `{ managedBy, courier?, trackingNumber?, trackingUrl?, estimatedDelivery? }` | Order. 409 once the order is delivered or closed |
| POST | `/api/orders/:id/confirm-delivery` | Buyer confirms receipt | auth (the buyer) | none | Order. A COD payment becomes PAID |
| GET | `/api/coupons` | List coupons | perm catalog:manage | none | Coupon[] with `status` and `usage { orders, uses }` |
| POST | `/api/coupons` | Create a coupon | perm catalog:manage | `couponSchema`: `{ code, type PERCENT\|FIXED, value, minSubtotal?, maxDiscount?, usageLimit?, perUserLimit?, startsAt?, expiresAt?, active? }` | 201 Coupon. 422 for invalid values (PERCENT is capped at 90); 409 if the code exists |
| PUT | `/api/coupons/:id` | Edit a coupon | perm catalog:manage | Same fields; omitted ones keep their value, `null` or `''` clears an optional one | Coupon. 404, 409 (code exists, or archived), 422 |
| PATCH | `/api/coupons/:id/status` | Enable or disable | perm catalog:manage | `{ active }` | Coupon. 409 if archived |
| POST | `/api/coupons/:id/archive`, `/restore` | Retire a used coupon, or bring it back (disabled) | perm catalog:manage | none | Coupon |
| DELETE | `/api/coupons/:id` | Permanently delete an unused coupon | perm catalog:manage | none | `{ ok, id }`. 409 if any order used it; 404 if already gone |

## Vendors and seller staff (`routes/vendors.ts`)

| Method | Route | Purpose | Access | Request | Response / notable errors |
|---|---|---|---|---|---|
| GET | `/api/vendors/me` | My vendor profile | auth | none | `{ vendor, documents }`, or `{ vendor: null, documents: [] }` |
| POST | `/api/vendors` | Register a business | perm vendor:register | `vendorSchema` | 201 Vendor (DRAFT). 409 if the user already has one, or the registration number is taken. The bank account number is stored masked |
| PUT | `/api/vendors/me` | Edit the business profile | auth (the owner only) | `vendorSchema` | Vendor. Identity fields are frozen once VERIFIED |
| GET | `/api/vendors/me/staff` | List seller staff | auth (the owner) | none | `[{ id, name, email, roles, status }]` |
| POST | `/api/vendors/me/staff` | Add seller staff by email | auth (the owner) | `{ email }` | 201 `{ ok }`. 400 if no such account; 409 if the user already belongs to a vendor, organization, or platform staff |
| DELETE | `/api/vendors/me/staff/:userId` | Remove seller staff | auth (the owner) | none | `{ ok }`. Revokes the staff member's sessions |
| POST | `/api/vendors/me/documents` | Attach an uploaded document | auth (vendor) | `{ type, fileId }` | 201 VendorDocument |
| POST | `/api/vendors/me/submit` | Submit for verification | auth (the owner) | none | Vendor (SUBMITTED). 400 if the email is unverified or no documents are attached |
| GET | `/api/vendors/directory` | Public directory of verified vendors | public | `?q`, `?category`, `?type` (vendor type), `?location` | Public vendor profiles, sorted by rating and then completed contracts |
| GET | `/api/vendors` | Verification queue | perm vendor:verify | `status`, `q`; pagination | Paginated vendors |
| GET | `/api/vendors/:id` | Vendor detail | auth | none | An admin or the vendor itself gets `{ vendor, documents }`; anyone else gets the public profile only |
| POST | `/api/vendors/:id/status` | Verification decision | perm vendor:verify | `{ status: UNDER_REVIEW\|DOCUMENTS_REQUESTED\|VERIFIED\|REJECTED\|SUSPENDED, reason? }` | Vendor. A reason is required to reject, suspend or request documents; 400 for an illegal transition |

## Organizations (`routes/orgs.ts`)

| Method | Route | Purpose | Access | Request | Response / notable errors |
|---|---|---|---|---|---|
| POST | `/api/orgs` | Create an organization (the caller becomes ORGANIZATION_ADMIN) | perm org:create | `organizationSchema` | 201 Organization. 409 if the caller is already a member somewhere |
| GET | `/api/orgs/me` | My organization and its members | auth | none | `{ organization, members }` |
| PUT | `/api/orgs/me` | Edit the organization | auth (ORGANIZATION_ADMIN) | `organizationSchema` | Organization |
| POST | `/api/orgs/me/departments` | Add a department with a budget | auth (ORGANIZATION_ADMIN) | `{ name, budget }` | 201 Organization. 409 for a duplicate name |
| PATCH | `/api/orgs/me/departments/:id` | Change a budget | auth (ORGANIZATION_ADMIN) | `{ budget }` | Organization |
| POST | `/api/orgs/me/members` | Add a member by email | auth (ORGANIZATION_ADMIN) | `{ email, roles: ORG_ASSIGNABLE_ROLES[], departmentId? }` | 201 member. 409 for a vendor account or a member of another organization |
| PATCH | `/api/orgs/me/members/:userId` | Change a member's roles or department | auth (ORGANIZATION_ADMIN) | same as POST, without email | Member. The admin cannot remove their own admin role |
| DELETE | `/api/orgs/me/members/:userId` | Remove a member | auth (ORGANIZATION_ADMIN) | none | `{ ok }`. The user is reset to CUSTOMER |
| POST | `/api/orgs/me/verification` | Submit documents for verification | auth (ORGANIZATION_ADMIN) | `{ documents: [{ fileId, type: REGISTRATION\|PAN_VAT\|AUTHORIZATION_LETTER\|OTHER }] }` | Organization (SUBMITTED). A REGISTRATION document is required |
| POST | `/api/orgs/:id/verification/decision` | Verify or reject an organization | perm vendor:verify | `{ decision: VERIFIED\|REJECTED, note? }` | Organization. A note is required to reject |
| GET | `/api/orgs` | List organizations | perm user:manage, vendor:verify | `?verification=` | Organization[] |

## Procurement: requirements and opportunities (`routes/requirements.ts`)

"Manager" means the requirement owner, or a PROCUREMENT_OFFICER / ORGANIZATION_ADMIN of the owning organization. "Buyer view" adds the organization's approvers, evaluators and finance staff, plus admins with requirement:view_any.

| Method | Route | Purpose | Access | Request | Response / notable errors |
|---|---|---|---|---|---|
| POST | `/api/requirements` | Create a requirement (DRAFT) | perm requirement:create | `requirementSchema` | 201 Requirement. 403 for another organization; 400 if an attachment was not uploaded by the caller. Attached files are re-scoped to the requirement, so the buyer team and eligible vendors can download them |
| GET | `/api/requirements` | My or my organization's requirements | auth | `status`, `q`; pagination | Paginated items with `bidCount` |
| GET | `/api/requirements/:id` | Requirement detail | auth (buyer view) | none | Requirement with questions, amendments, invitations and approvals |
| PUT | `/api/requirements/:id` | Edit a draft, or amend a published requirement | auth (manager) | `requirementSchema`, plus `amendmentSummary` once published | Requirement. Amendments cannot bring the deadline forward, must leave at least 24 h, and notify every invited vendor |
| POST | `/api/requirements/:id/submit` | Submit for approval (or auto-approve when no approval is needed) | auth (manager) | none | Requirement. 400 if the email is unverified, the deadline is under 1 h away, or the department budget is exceeded |
| POST | `/api/requirements/:id/publish` | Publish and invite matching vendors | perm requirement:publish | none | `{ requirement, invited }`. 400 unless APPROVED |
| POST | `/api/requirements/:id/cancel` | Cancel | auth (manager) | `{ reason }` | Requirement |
| POST | `/api/requirements/:id/reopen` | Reopen with new dates | auth (manager) | `{ bidDeadline, bidOpeningAt, reason }` | Requirement. Only when CLOSED, UNDER_EVALUATION or EXPIRED with no award |
| POST | `/api/requirements/:id/close` | Close bidding early (RFQ / DIRECT only) | auth (manager) | `{ reason }` | Requirement. 409 for sealed bids, RFPs and auctions |
| POST | `/api/requirements/:id/questions` | Vendor asks a question | perm vendor:bid (an eligible vendor) | `{ question }` | 201 RequirementQuestion |
| POST | `/api/requirements/:id/questions/:qid/answer` | Buyer answers a question (shown to every bidder, asker anonymous) | auth (manager) | `{ answer }` | The question without the asker's identity |
| GET | `/api/opportunities` | Opportunities for my vendor | perm vendor:bid | Filters (`q`, `category`, `method`, ...); pagination | Paginated vendor-safe views |
| GET | `/api/opportunities/:id` | Opportunity detail | perm vendor:bid | none | `{ requirement (vendor view, budget hidden when NOT_DISCLOSED), eligible, ineligibleReason, invitation, questions, amendments, serverTime }` |
| POST | `/api/opportunities/:id/respond` | Accept or decline an invitation | perm vendor:bid | `{ accept: boolean }` | Invitation. Withdraw a submitted bid before declining |
| GET | `/api/public/requirements` | Public open-tender list | public | Filters; pagination | Vendor-safe views of PUBLIC requirements |

## Procurement: bids (`routes/bids.ts`)

| Method | Route | Purpose | Access | Request | Response / notable errors |
|---|---|---|---|---|---|
| GET | `/api/requirements/:id/my-bid` | My bid and its context | perm vendor:bid | none | `{ bid, revisions, auction, clarifications, negotiation, serverTime }` |
| PUT | `/api/requirements/:id/my-bid` | Save a draft or submit / revise a quotation | perm vendor:bid (eligible) | `bidSchema`, plus `submit: boolean` | Bid. 409 after the deadline or when edits are not allowed; 400 if required documents are missing, the full quantity is not quoted, or the email is unverified |
| POST | `/api/requirements/:id/my-bid/withdraw` | Withdraw | perm vendor:bid | none | Bid (WITHDRAWN). 409 if withdrawal is not permitted |
| POST | `/api/requirements/:id/my-bid/decrement` | Reverse-auction price drop | perm vendor:bid | `{ unitPrice }` | Bid. 409 outside the auction window; 400 if the drop is below `minDecrement` |
| POST | `/api/requirements/:id/my-bid/negotiated-offer` | Best and final offer in a negotiation round | perm vendor:bid (SHORTLISTED) | `bidSchema` pricing fields | Bid. 400 if higher than the current offer; 409 if already sent this round |
| POST | `/api/clarifications/:id/respond` | Answer the buyer's clarification | perm vendor:bid (the addressed vendor) | `{ response }` | Clarification |
| GET | `/api/my-bids` | My bids | perm vendor:bid | pagination | Paginated bids |
| GET | `/api/requirements/:id/bids` | Bids on a requirement | auth (buyer view) | none | Before opening: `{ sealed: true, opensAt, count, auctionBoard }`, with no prices or vendor names. After opening: `{ sealed: false, count, bids }` |
| GET | `/api/bids/:id/revisions` | A bid's revision history | auth: the bid's vendor, or the buyer after opening | none | BidRevision[] |

## Procurement: evaluation, award and approvals (`routes/evaluation.ts`)

| Method | Route | Purpose | Access | Request | Response / notable errors |
|---|---|---|---|---|---|
| GET | `/api/requirements/:id/evaluation` | Comparative statement and scores | auth (buyer view) | none | Weights, ranked results, my scores, `canScore`, `canRecommend`. 409 while bids are sealed |
| PUT | `/api/requirements/:id/evaluation/weights` | Set the weights (total 100) | auth (manager) | `weightsSchema` | Requirement. 409 once published or scored |
| PUT | `/api/requirements/:id/evaluation/scores/:bidId` | Score a bid | auth + evaluation:score (buyer view) | `scoreSchema`: `{ technicalPass, technicalScore, experienceScore, comment, submit }` | EvaluationScore. 409 once submitted |
| POST | `/api/requirements/:id/bids/:bidId/disqualify` | Disqualify a bid | auth + award:recommend (manager) | `{ reason }` | Bid |
| POST | `/api/requirements/:id/bids/:bidId/shortlist` | Shortlist a bid | auth + award:recommend (manager) | none | Bid |
| POST | `/api/requirements/:id/bids/:bidId/unshortlist` | Remove a bid from the shortlist | auth + award:recommend (manager) | none | Bid |
| POST | `/api/requirements/:id/bids/:bidId/reject` | Reject a bid | auth + award:recommend (manager) | `{ reason }` | Bid |
| GET | `/api/requirements/:id/clarifications` | List clarifications | auth (buyer view) | none | Clarification[] |
| POST | `/api/requirements/:id/bids/:bidId/clarifications` | Ask one vendor a clarification | auth (manager) | `{ message }` | 201 Clarification |
| POST | `/api/requirements/:id/negotiation` | Open a negotiation round with the shortlisted vendors | auth + award:recommend (manager) | `{ deadline, note }` | Requirement (NEGOTIATION). 409 for auctions; 400 with no shortlist |
| POST | `/api/requirements/:id/negotiation/close` | Close the round | auth (manager) | none | Requirement |
| POST | `/api/requirements/:id/recommend` | Recommend the award | auth + award:recommend (manager) | `{ bidId, note }` | `{ evaluation, approval }`. 400 for a technically failed bid |
| GET | `/api/requirements/:id/comparative.pdf` | Comparative statement as a PDF | auth (buyer view) | none | `application/pdf` |
| GET | `/api/approvals` | Approvals I can decide | auth | none | Approval[] |
| POST | `/api/approvals/:id/delegate` | Delegate to another approver | auth (an eligible approver) | `{ email }` | Approval. The delegate must be an APPROVING_AUTHORITY in the same organization |
| POST | `/api/approvals/:id/decide` | Approve, reject or return | auth + award:approve / requirement:approve | `{ decision: APPROVE\|REJECT\|RETURN, comment }` | `{ approval, purchaseOrder }`. Separation of duties: the requester cannot decide, and level 2 needs a different approver. A final award approval creates the PO |

## Fulfilment, invoices, payments and refunds (`routes/fulfilment.ts`)

| Method | Route | Purpose | Access | Request | Response / notable errors |
|---|---|---|---|---|---|
| GET | `/api/purchase-orders` | List POs | auth (buyer side, vendor side or finance) | `scope`, `status`; pagination | Paginated POs |
| GET | `/api/purchase-orders/:id` | PO detail | auth (a party, finance or admin) | none | `{ purchaseOrder, receipts, invoices, access }` |
| GET | `/api/purchase-orders/:id/pdf` | PO as a PDF | auth (a party) | none | `application/pdf` |
| POST | `/api/purchase-orders/:id/issue` | Issue to the vendor | perm po:manage (manager) | none | PO (ISSUED). 409 unless APPROVED |
| POST | `/api/purchase-orders/:id/acknowledge` | Vendor accepts the PO | perm po:acknowledge (the PO's vendor) | none | PO (ACKNOWLEDGED) |
| POST | `/api/purchase-orders/:id/dispatch` | Record a dispatch | perm delivery:update (the PO's vendor) | `{ carrier, trackingRef, expectedAt }` | PO |
| POST | `/api/purchase-orders/:id/cancel` | Cancel | perm po:manage (manager) | `{ reason }` | PO. 409 once goods are received |
| POST | `/api/purchase-orders/:id/receipts` | Record a goods receipt (GRN) | perm grn:record (manager) | `{ lines: [{ index, receivedQty, acceptedQty, rejectedQty, note? }], inspectionNote?, evidenceFileIds? (max 10), confirm? }` | 201 `{ grn, status }`. With `confirm: true` and everything received, the PO completes immediately. 400 if accepted + rejected ≠ received or more is received than ordered |
| POST | `/api/purchase-orders/:id/confirm` | Confirm completion | perm grn:record (manager) | none | PO (COMPLETED). Updates the department's `spent` |
| POST | `/api/purchase-orders/:id/exception` | Approve a delivery exception | perm award:approve (buyer side) | `{ reason }` | PO |
| POST | `/api/purchase-orders/:id/rate` | Rate the vendor once | auth (manager) | `{ score 1–5, comment? }` | PO. 409 unless COMPLETED, or if already rated |
| POST | `/api/purchase-orders/:id/invoices` | Vendor raises an invoice | perm invoice:submit (the PO's vendor) | `{ amount, dueDate, fileId? }` | 201 Invoice. 400 if it exceeds the accepted value |
| GET | `/api/invoices` | List invoices | auth (a party or finance) | pagination | Paginated invoices |
| POST | `/api/invoices/:id/decide` | Approve or reject an invoice | auth (finance, or the buyer organization's finance) | `{ approve: boolean, reason? }` | Invoice |
| POST | `/api/invoices/:id/payments` | Record an invoice payment | auth (as above) | `{ amount, method: BANK_TRANSFER\|COD, reference }` | 201. 409 for a duplicate reference or an unapproved invoice; 400 for an overpayment |
| GET | `/api/payments` | All payments | perm finance:manage | `status`; pagination | Paginated payments |
| POST | `/api/payments/:id/confirm` | Confirm a received bank transfer | perm finance:manage | `{ reference }` | Payment (PAID). 409 unless it is a PENDING bank transfer |
| GET | `/api/refunds` | Refund queue | perm finance:manage | none | Refund[] |
| POST | `/api/refunds/:id/decide` | Approve, reject or pay a refund | perm finance:manage | `{ decision: APPROVED\|REJECTED\|PAID, note? }` | Refund. PAID sets the order to REFUNDED |
| GET | `/api/orders/:id/invoice.pdf` | Customer order invoice (PDF) | auth (the buyer, the order's vendor, finance or admin) | none | `application/pdf` |

## Files (`routes/files.ts`)

| Method | Route | Purpose | Access | Request | Response / notable errors |
|---|---|---|---|---|---|
| POST | `/api/files` | Upload a file | auth | multipart field `file`; optional field `scope=PUBLIC`, honoured for images only. Everything else is stored PRIVATE to the uploader | 201 `{ id, fileName, size, mimeType }`. 400 unless the file is PDF, PNG, JPEG, WEBP, XLSX or DOCX **and** its magic bytes match; 413 over `MAX_UPLOAD_MB` |
| GET | `/api/files/:id` | Download | public route; access is checked per file (`canDownload`): PUBLIC files need no token; other files need the uploader or a user the attached record allows, such as admins for vendor documents, or the buyer after bid opening | none | File bytes with a safe `Content-Disposition`. 404 when not allowed |

## Support tickets (`routes/tickets.ts`)

| Method | Route | Purpose | Access | Request | Response / notable errors |
|---|---|---|---|---|---|
| POST | `/api/tickets` | Open a ticket, complaint or dispute | auth | `ticketSchema`. A DISPUTE needs `ref` to an ORDER or PURCHASE_ORDER the caller is party to | 201 Ticket. The other party (seller or buyer) is added to `partyUserIds` and notified; support staff are notified. Disputes default to HIGH priority |
| GET | `/api/tickets` | My tickets, or all tickets for support | auth | `scope=all` (support), `status`, `type`, `assigned=me` | Tickets with `messageCount` and `lastMessageAt` |
| GET | `/api/tickets/:id` | Ticket thread | auth (a party or support) | none | Ticket |
| POST | `/api/tickets/:id/messages` | Reply | auth (a party or support) | `{ body }` | Ticket. 409 when CLOSED |
| PATCH | `/api/tickets/:id` | Triage: status, priority, assignment, resolution | perm ticket:handle | `{ status?, priority?, assignTo?, resolution? }` | Ticket. RESOLVED needs a resolution; staff cannot handle a ticket they are party to |
| GET | `/api/support/staff` | Assignable support staff | perm ticket:handle | none | `[{ id, name }]` |

## Advertisement campaigns (`routes/campaigns.ts`)

Validation: `campaignSchema` in `shared/campaigns.ts`. The link must be an internal path starting with `/` or an absolute http(s) URL (no `javascript:`, `data:`, `//host` or credentials). The banner must be an existing PUBLIC PNG, JPEG or WEBP file of at most 5 MB. Duration is `null` (until closed) or 3–300 s; delay 0–120 s; priority 1–100; the end must be after the start; button-only campaigns need button text.

| Method | Route | Purpose | Access | Request | Response / notable errors |
|---|---|---|---|---|---|
| GET | `/api/campaigns/active` | Campaigns live right now, for the storefront popup | public | none | `PublicCampaign[]` sorted by priority, with `imageUrl`; no admin fields. `Cache-Control: no-store` |
| GET | `/api/admin/campaigns` | All campaigns with computed `status` (ACTIVE / INACTIVE / SCHEDULED / EXPIRED) | perm campaign:manage | none | newest first |
| GET | `/api/admin/campaigns/:id` | One campaign | perm campaign:manage | none | 404 when missing |
| POST | `/api/admin/campaigns` | Create | perm campaign:manage | `campaignSchema` | 201. 422 invalid fields; 400 bad banner |
| PUT | `/api/admin/campaigns/:id` | Edit (whole form) | perm campaign:manage | `campaignSchema` | Campaign |
| POST | `/api/admin/campaigns/:id/enabled` | Enable / disable | perm campaign:manage | `{ enabled: boolean }` | Campaign |
| POST | `/api/admin/campaigns/:id/activate-only` | Enable this one and disable all others | perm campaign:manage | none | Campaign |
| DELETE | `/api/admin/campaigns/:id` | Delete (the banner file is kept) | perm campaign:manage | none | `{ ok: true }` |

Visitors get 401 and customers/vendors 403 on every `/api/admin/campaigns` route. All changes are written to the audit log (`campaign.*`).

## Homepage and advertising (`routes/promotions.ts`)

Validation: `shared/promotions.ts`. Destinations must be an internal path or an `https://` address. Images must be existing PUBLIC PNG, JPEG or WEBP files of at most 5 MB whose content matches the type; sellers can only use images uploaded by their own team. Action requests send the `updatedAt` they were looking at; 409 means someone changed the record meanwhile.

| Method | Route | Purpose | Access |
|---|---|---|---|
| GET | `/api/home` | Published homepage: live banners, sections with their products, suppliers and advertisements | public |
| GET | `/api/promotions/live?placement=&category=&product=` | Live advertisements for one placement, plus its template. No contact, budget, note or payment fields | public |
| POST | `/api/promotions/track` | Report views and clicks: `{ visitor, events[] { id, placement, kind } }` → `{ counted }`. Rate limited | public |
| GET / POST | `/api/promotions/mine` | The seller's advertisements with numbers and open placements / create a draft | perm promotion:submit_own |
| PUT / DELETE | `/api/promotions/mine/:id` | Edit (a live one returns to PENDING) / remove | perm promotion:submit_own |
| POST | `/api/promotions/mine/:id/submit`, `/pause`, `/resume` | Send for approval, pause, resume (not if an admin paused it) | perm promotion:submit_own |
| PUT | `/api/promotions/mine/logo` | Set the company logo | perm promotion:submit_own |
| GET / POST | `/api/admin/promotions` | List / create | perm campaign:manage |
| GET / PUT / DELETE | `/api/admin/promotions/:id` | One advertisement / edit / remove (kept as an archived record) | perm campaign:manage |
| POST | `/api/admin/promotions/:id/approve`, `/reject`, `/pause`, `/resume` | Decisions. Reject needs a reason. Approve gives 400 while a payment is due | perm campaign:manage |
| POST | `/api/admin/promotions/:id/payment` | Record a payment that was received outside the system | perm finance:manage |
| GET | `/api/admin/promo-analytics?days=` | Totals, per day, per advertisement, placement and advertiser | perm campaign:manage |
| GET / PUT | `/api/admin/promo-settings` | Seller access, longest campaign, label, payment rule | perm campaign:manage |
| PUT | `/api/admin/promo-placements/:id` | Configure one placement | perm campaign:manage |
| GET / POST | `/api/admin/home-banners` | List / create banners | perm campaign:manage |
| PUT / DELETE | `/api/admin/home-banners/:id` | Edit / delete | perm campaign:manage |
| PUT | `/api/admin/home-banners/order` | Save the display order | perm campaign:manage |
| GET / PUT | `/api/admin/home-layout` | Draft and published layout / save the draft (409 on an old `version`) | perm campaign:manage |
| GET | `/api/admin/home-layout/default` | The original section list | perm campaign:manage |
| POST | `/api/admin/home-layout/preview`, `/publish` | Build unsaved sections without saving / make the draft live | perm campaign:manage |

Changes are written to the audit log.

## Marketplace finance (`routes/finance.ts`, since 0.0.2)

See [FINANCE.md](FINANCE.md) for the rules. `VIEW` = perm finance:manage, `PAYOUT` = perm finance:payout, `COMMISSION` = perm commission:manage, `OWN` = perm vendor:finance_own (the signed-in seller's own vendor only).

| Method | Route | Purpose | Access |
|---|---|---|---|
| GET | `/api/finance/vendors` | Vendor names for filters | VIEW or COMMISSION |
| GET | `/api/finance/commission` | Platform rate, rate per vendor, rule history | VIEW or COMMISSION |
| POST | `/api/finance/commission/rules` | New rule `{scope, vendorId?, productId?, type, value, effectiveFrom?, note?}`; 400 if back-dated or percent > 50 | COMMISSION |
| DELETE | `/api/finance/commission/rules/:id` | Withdraw a rule that has not started; 409 if in effect | COMMISSION |
| PUT | `/api/finance/settings` | `{finance, invoice}` settings | COMMISSION |
| GET | `/api/finance/overview` | Dashboard; query `from, to (YYYY-MM-DD), vendorId, paymentMethod, managedBy, orderNumber` | VIEW |
| GET | `/api/finance/ledger` | Ledger entries (same filters + `event`, paginated) | VIEW |
| GET | `/api/finance/reports/:type` | `commission`, `ledger`, `settlements`, `deliveries`, `cod`; `format=json/csv/xlsx/pdf`; audited | VIEW |
| GET | `/api/finance/orders/:id` | Order money detail: delivery, refunds, payments, ledger | VIEW |
| POST | `/api/finance/orders/:id/refunds` | Partial refund request `{lines:[{index, quantity}], shipping, codCharge, reason}` | VIEW |
| GET/POST/PUT | `/api/finance/partners`, `/api/finance/partners/:id` | Delivery partners and their fees | VIEW |
| POST | `/api/finance/partners/:id/payments` | Record a payment to a partner `{amount, reference}`; 409 duplicate reference | PAYOUT |
| GET/POST/DELETE | `/api/finance/delivery-rates`, `/:id` | Courier rate table | VIEW |
| GET | `/api/finance/deliveries` | Delivery records (`codOutstanding=1` filter) | VIEW |
| PUT | `/api/finance/deliveries/:orderId` | Who delivers, partner, charges, tracking; a reason is needed to change booked charges | VIEW |
| POST | `/api/finance/deliveries/:orderId/failed` | Failed delivery `{note, failedDeliveryFee?, returnFee?}` | VIEW |
| GET/POST | `/api/finance/cod-remittances` | COD received from a partner `{partnerId, reference, lines:[{orderId, amount}], deductions, netReceived}`; 400 if the sums do not match, 409 duplicate reference | VIEW |
| POST | `/api/finance/adjustments` | `{vendorId, kind: CREDIT/DEDUCTION, amount, reason, orderId?}` | PAYOUT |
| GET | `/api/finance/settlements` | List (`status, vendorId`) | VIEW |
| GET | `/api/finance/settlements/preview` | Per vendor: available vs waiting (with reasons) | VIEW |
| POST | `/api/finance/settlements` | Manual settlement `{vendorId, note?}`; 409 if nothing eligible | PAYOUT |
| POST | `/api/finance/settlements/run` | Generate scheduled statements now (also hourly) | PAYOUT |
| GET | `/api/finance/settlements/:id`, `/statement.pdf` | Detail / statement | VIEW, or the vendor's own (otherwise 404) |
| POST | `/api/finance/settlements/:id/status` | `{status, note?, method?, reference?, verified?}`; PAID needs `verified: true` and a unique reference | PAYOUT (not on one's own settlement) |
| GET/PUT | `/api/finance/vendors/:vendorId/profile` | Schedule, minimum, hold, verify payout account | VIEW / PAYOUT |
| GET | `/api/vendor/finance` | Seller dashboard | OWN |
| GET | `/api/vendor/finance/orders` | Seller orders with commission (`format=csv/xlsx`) | OWN |
| PUT | `/api/vendor/finance/payout-account` | `{method: BANK_TRANSFER/ESEWA/KHALTI, account}`; resets verification | OWN |
| GET | `/api/orders/:id/customer-invoice` | Invoice data, or `{invoice: null, reason}` if not issued yet | buyer, finance, admin (else 404) |
| GET | `/api/orders/:id/customer-invoice.pdf` | Invoice PDF; 409 if not issued | buyer, finance, admin (else 404) |

Changed: `POST /api/refunds/:id/decide` accepts `reference` and sets `PARTIALLY_REFUNDED` for partial refunds; `GET /api/cart` returns `codCharge`; `PATCH /api/orders/:id/status` `shipment.managedBy` is optional.

## Notifications, administration and reports (`routes/admin.ts`)

| Method | Route | Purpose | Access | Request | Response / notable errors |
|---|---|---|---|---|---|
| GET | `/api/notifications` | My notifications | auth | `?limit=` (default 50) | `{ unread, items }` |
| POST | `/api/notifications/:id/read` | Mark one as read | auth (the owner) | none | `{ ok }` |
| POST | `/api/notifications/read-all` | Mark all as read | auth | none | `{ ok }` |
| GET | `/api/admin/users` | Search users | perm user:manage | `q`, `role`; pagination | Paginated PublicUser |
| PATCH | `/api/admin/users/:id/roles` | Set roles | perm user:manage | `{ roles: Role[] }` | PublicUser. Only a SUPER_ADMIN can grant or change SUPER_ADMIN. Revokes the user's sessions |
| POST | `/api/admin/users/:id/status` | Suspend or reactivate | perm user:manage | `{ status: ACTIVE\|SUSPENDED, reason? }` | PublicUser. Admins cannot suspend themselves or a super admin |
| GET | `/api/admin/settings` | Platform settings | perm settings:manage, user:manage | none | PlatformSettings |
| PUT | `/api/admin/settings` | Update settings | perm settings:manage (SUPER_ADMIN only) | Settings body (see `admin.ts`): platformName, tagline, currency, commissionPercent, defaultWeights, shipping, awardApprovalThreshold, closingSoonHours, paymentMethods{enabled}, vatPercent, productApprovalRequired, returnWindowDays, fees, notifications, support, banners (internal links only), policies, bankTransferDetails (max 1000 characters), onlinePaymentExpiryMinutes (15–1440; 0.0.2) | PlatformSettings. 400 when enabling a payment method that is not configured |
| GET | `/api/admin/outbox` | Email delivery status | perm settings:manage | none | `{ smtpConfigured, smsConfigured: false, counts, recent }` |
| GET | `/api/admin/audit-logs` | Audit trail | perm audit:view | `entity`, `entityId`, `action` (prefix), `actor`; pagination | Paginated AuditLog |
| POST | `/api/admin/broadcast` | In-app announcement | perm user:manage | `{ title, body, role? }` | `{ sent }` |
| GET | `/api/reports/summary` | Dashboard numbers for the caller's roles | auth | none | Sections (`marketplace`, procurement, vendor, ...) depending on role |
| GET | `/api/reports/:type` | Export a report | perm report:view, requirement:create, vendor:bid, finance:manage, product:manage_own | `:type` = `sales`/`orders` (admin, finance), `inventory` (admin, or own products), `vendors` (admin, finance), `requirements`/`procurement` (scoped), `invoices` (scoped); `?format=json\|csv\|xlsx\|pdf` | Rows, or a file download. CSV cells are protected against formula injection. 404 for an unknown type |

## Payment gateway notes

| Method | Status in v0.0.1 |
|---|---|
| Cash on Delivery | Works (no external service). Becomes PAID on delivery |
| Bank transfer | Works. Finance confirms it with `POST /api/payments/:id/confirm` |
| eSewa ePay v2 | Implemented, with HMAC-SHA256 signature checking and a status-API check. **BLOCKED: external configuration required** (`ESEWA_PRODUCT_CODE`, `ESEWA_SECRET_KEY`). Not tested against eSewa |
| Khalti KPI v2 | Implemented (initiate + lookup). **BLOCKED: external configuration required** (`KHALTI_SECRET_KEY`). Not tested against Khalti |
| Fonepay, Card | Not implemented. They cannot be enabled, and checkout refuses them |

There are no server-to-server webhook endpoints. Payments are verified when the buyer returns from the gateway, by the server calling the gateway's status API. See [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md#payment-gateways).

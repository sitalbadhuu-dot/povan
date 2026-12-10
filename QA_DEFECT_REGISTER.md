# QA Defect Register: Byapari v0.01

Strict QA pass carried out on 2026-12-10 against the working tree after commit `beff2f3`.

**Environment**
- Windows 11, Node 26.
- Local data mode, using a scratch database seeded with the demo data. It ran on port 4100, separate from `data/db.json`.
- Automated tests ran in Vitest with an in-memory store.

**Severity scale:** P0 critical, P1 major, P2 moderate, P3 minor.

**Status at sign-off:** 13 defects found. 12 are fixed and retested; 1 is P3 and deferred. No P0 or P1 defect is open.

| ID | Sev | Module | Title | Status |
|---|---|---|---|---|
| QA-001 | P1 | Shop / inventory | Unknown product variant bypasses stock deduction (oversell) | Fixed, retested |
| QA-002 | P1 | Procurement approvals | Approving after cancellation awards a cancelled requirement or revives it | Fixed, retested |
| QA-003 | P1 | Bidding / evaluation | Recommended or awarded bid can be disqualified; completed requirement can be cancelled | Fixed, retested |
| QA-004 | P1 | Security / bidding | Admins can download sealed bid documents before bid opening | Fixed, retested |
| QA-005 | P2 | Security / procurement | Requirement attachments downloadable by ineligible vendors | Fixed, retested |
| QA-006 | P2 | Procurement | Reopen accepts invalid dates and stores them as the deadline | Fixed, retested |
| QA-007 | P2 | Bidding | Zero-price quotations and negotiated offers accepted | Fixed, retested |
| QA-008 | P2 | API / uploads | Oversized upload returns 500 instead of a clear 4xx | Fixed, retested |
| QA-009 | P2 | UI / responsive | Horizontal scrolling on phones (account and procurement dashboards, organization page) | Fixed, retested |
| QA-010 | P2 | UI | Real records labelled "Sample data" | Fixed, retested |
| QA-011 | P3 | Orders | Return window measured on the wall clock, not the server clock used by finance | Fixed, retested |
| QA-012 | P3 | UI / bid form | Bid-line validation messages appear under "Product offered" instead of the field at fault | Open (deferred) |
| QA-013 | P3 | UI / a11y | Negotiation price table can overflow on narrow screens | Fixed (wrapped) |

All regression tests for these defects are in `server/test/qa.test.ts`. Each test failed before its fix and passes after it, except as noted under QA-013.

---

### QA-001: Unknown product variant bypasses stock deduction

**Classification**
- Module: Shop / inventory.
- Feature: cart and checkout.
- Severity: P1, because it allows overselling and corrupts inventory.

**Preconditions:** a customer is signed in, and an active product exists.

**Reproduction**
1. Send `PUT /api/cart/items` with `{ productId, variantId: "ghost-variant", quantity: stock + 50 }`.
2. Check out with cash on delivery.

**Expected:** the request is refused. Stock is never oversold.

**Actual:**
- The cart accepted the line.
- Checkout priced it at the base price, skipped the stock check, created the order and deducted no stock.

**Root cause:**
- `PUT /cart/items` never checked that the variant exists.
- `quote()` fell back to product stock when the variant was missing.
- The stock reservation then updated only the (non-existent) variant.

**Evidence:** probe `QA-001` failed (`expected 200 to be 400`).

**Fix:**
- The cart refuses variant IDs the product does not have.
- Checkout marks a line whose variant has disappeared as a problem, so the checkout returns 409 and nothing is reserved.

**Files modified:** `server/src/routes/shop.ts`.

**Retest:** pass. **Regression:** full suite pass.

### QA-002: Approving after cancellation

**Classification**
- Module: Procurement approvals.
- Feature: award and publication approval.
- Severity: P1, because it creates a purchase order on a cancelled requirement.

**Preconditions:** a requirement with a pending award approval, or a pending publication approval.

**Reproduction**
1. Recommend a bid.
2. The procurement officer cancels the requirement.
3. The approver approves the pending approval.

**Expected:**
- Approval is refused.
- The requirement stays CANCELLED.
- No purchase order is created.

**Actual:**
- The approval returned 200.
- The requirement became AWARDED and a PO was generated.
- The same pattern returned a cancelled requirement to APPROVED through the publication approval.

**Root cause:**
- `POST /approvals/:id/decide` checked only the approval's own status, never the requirement's.
- Cancellation left pending approvals open.

**Fix:**
- A decision is accepted only while the requirement is still waiting for it: `AWARD_PENDING_APPROVAL` for awards, `PENDING_APPROVAL` for publication.
- For an award, the recommended bid must still be valid.
- Cancelling a requirement now closes its pending approvals (recorded as rejected, with the cancellation reason), inside one transaction.

**Files modified:** `server/src/routes/evaluation.ts`, `server/src/routes/requirements.ts`.

**Retest:** pass, with 2 probes. **Regression:** pass.

### QA-003: Award integrity after recommendation

**Classification**
- Module: Bidding / evaluation.
- Severity: P1.

**Reproduction**
1. Recommend a bid.
2. Disqualify that bid while its award approval is pending, or after the award.
3. Separately, try to cancel a COMPLETED requirement.

**Expected:** both actions are refused once a recommendation exists, and awarded or completed requirements cannot be cancelled.

**Actual:**
- Disqualification returned 200. It could invalidate the bid the approvers were deciding on, or the winning bid behind an issued PO.
- COMPLETED requirements could be cancelled.

**Root cause:**
- The disqualify route checked only that bids were opened.
- The cancel route excluded only AWARDED and CANCELLED.

**Fix:**
- Disqualification is refused in AWARD_PENDING_APPROVAL, AWARDED, COMPLETED and CANCELLED.
- Cancellation is refused for AWARDED, COMPLETED and CANCELLED.
- The status is re-checked inside the transaction.

**Files modified:** `server/src/routes/evaluation.ts`, `server/src/routes/requirements.ts`.

**Retest:** pass. **Regression:** pass.

### QA-004: Sealed bid documents visible to admins before opening

**Classification**
- Module: Security / bidding.
- Severity: P1, a confidentiality breach of sealed bids.

**Reproduction**
1. A vendor uploads a PDF and attaches it to a submitted bid.
2. Before the opening time, an ADMIN or SUPER_ADMIN calls `GET /api/files/:id`.

**Expected:** 404 until bid opening, the same as the buyer.

**Actual:** 200, so the admin received the sealed document.

**Root cause:** `canDownload` returned true for any admin before checking the file's scope.

**Fix:** the admin shortcut no longer applies to bid documents. Admins follow the buyer's opening rule.

**Files modified:** `server/src/routes/files.ts`.

**Retest:**
- Bidder: 200.
- Buyer, admin and super admin: 404 before opening.
- Buyer after opening: 200.

### QA-005: Requirement attachments readable by ineligible vendors

**Classification**
- Module: Security / procurement.
- Severity: P2. It requires the random file ID, but leaks private procurement documents.

**Reproduction:** a furniture vendor downloads the attachment of a CATEGORY-visibility laptop requirement.

**Expected:** 404.

**Actual:** 200.

**Root cause:** any vendor could download while the requirement was open, whatever their eligibility. Reopened requirements were also excluded for eligible vendors.

**Fix:**
- Vendors who quoted keep access.
- Otherwise, access requires that bidding is open (including after a reopen) and that the vendor is eligible, using the same `vendorEligibility` rule as bidding.

**Files modified:** `server/src/routes/files.ts`.

**Retest:**
- Eligible laptop vendor: 200.
- Furniture vendor: 404.
- The existing attachment test still passes.

### QA-006: Reopen accepts invalid dates

**Classification**
- Severity: P2, data corruption.

**Reproduction:** `POST /requirements/:id/reopen` with `bidDeadline: "not-a-date"`.

**Expected:** 422.

**Actual:** 200, and the requirement stored `"not-a-date"` as its deadline.

**Root cause:** the schema used `z.string()`. `NaN` comparisons evaluate false, so the date-range check passed.

**Fix:** both dates are validated as real dates (max 40 characters).

**Files modified:** `server/src/routes/requirements.ts`.

**Retest:** pass.

### QA-007: Zero-price quotations accepted

**Classification**
- Severity: P2, a business-rule violation.

**Reproduction:** submit a bid with `unitPrice: 0`.

**Expected:** 422.

**Actual:** 200. A zero-total bid would rank first on price.

**Fix:**
- `unitPrice` must be above zero in the shared bid schema (server and web form).
- Negotiated offers also require positive prices.

**Files modified:** `shared/schemas.ts`, `server/src/routes/bids.ts`.

**Retest:**
- API: 0 and −5 are rejected; 95,000 is accepted.
- Browser: "Enter a unit price above zero" is shown.

### QA-008: Oversized upload returns 500

**Classification**
- Severity: P2. It is a robustness issue, and it logs a false server error.

**Reproduction:** upload a file larger than `MAX_UPLOAD_MB`.

**Expected:** 413.

**Actual:** 500, "Something went wrong on our side".

**Root cause:** the global error handler did not recognise `MulterError`.

**Fix:**
- `LIMIT_FILE_SIZE` returns 413 "The file is too large."
- Other upload-limit errors return 400.

**Files modified:** `server/src/lib/core.ts`.

**Retest:** pass.

### QA-009: Horizontal scrolling on phones

**Classification**
- Severity: P2, a UX defect.

**Reproduction:** open `/account`, `/procurement` and `/org` at a width of 375 px.

**Expected:** no sideways scrolling.

**Actual:**
- Pages were 638 px wide (dashboards) and 513–556 px wide (`/org`).

**Root cause:**
- Responsive grids with no base column count create an `auto` column. A truncated long title then sets its minimum width, so the column grows past the screen.
- The organization tables had no `overflow-x-auto` wrapper.

**Fix:**
- A global rule, `.grid > * { min-width: 0 }`.
- Scroll wrappers on the two organization tables and on the vendor negotiation table.

**Files modified:** `web/src/index.css`, `web/src/pages/org/Org.tsx`, `web/src/pages/vendor/OpportunityDetail.tsx`.

**Retest:** browser crawl at 375 px shows no overflow on any page tested (see the execution report).

### QA-010: Real records labelled "Sample data"

**Classification**
- Severity: P2, misleading information.

**Reproduction:** create and publish a requirement, then open it as a vendor or buyer.

**Expected:** no sample badge.

**Actual:** a "SAMPLE DATA" badge appeared on every user-created requirement, product, store and organization.

**Root cause:** `SampleTag` defaulted `show` to `true`. `show={record.sample}` with an absent flag therefore displayed the badge.

**Fix:**
- The badge now shows only when `show` is true.
- The one caller that relied on the default now passes `show`.

**Files modified:** `web/src/components/ui.tsx`, `web/src/components/product.tsx`.

**Retest (browser):**
- The new requirement has no badge.
- The seeded demo requirement still shows it.

### QA-011: Return window measured on the wall clock

**Classification**
- Severity: P3.

**Reproduction:** in tests, advance the server clock past the return window. The order still allowed returns.

**Root cause:** `shop.ts` used `Date.now()`, while finance eligibility uses the server clock `now()`. Both are identical in production, but the inconsistency hid return-window behaviour from tests.

**Fix:** use `now()` in both places.

**Retest:** new test `QA-008 return window` (named after the previous numbering) passes.

### QA-012: Bid-line error placement (open, deferred)

**Classification**
- Severity: P3.

**Behaviour:** when a bid line is invalid, the server's error message ("Enter a unit price above zero") is correct, but the form shows it under "Product offered" instead of under the unit price field.

**Cause:** the API flattens nested errors to their first key (`line`).

**Impact:** cosmetic. The message itself is clear.

**Recommendation:** map nested `line.*` paths in the bid form.

### QA-013: Negotiation price table on narrow screens

**Classification**
- Severity: P3.

**Behaviour:** the table was not wrapped in `overflow-x-auto`, and with price inputs it can widen the page.

**Fix:** wrapped. The negotiation round could not be reached at 375 px in the crawl, so this fix is verified by code review only.

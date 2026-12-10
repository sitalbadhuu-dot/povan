# QA Test Cases: Byapari v0.01

**Type codes**
- **A**: automated (Vitest file and test name).
- **B**: browser (scratch server, built app).
- **M**: manual or measurement.

**Results** come from the 2026-12-10 runs (see `QA_EXECUTION_REPORT.md`).

## A. Customer / buyer

| ID | Case | Type | Result |
|---|---|---|---|
| TC-A01 | Register, then email verification is required; token is single-use; password hash never returned | A `api` authentication | PASS |
| TC-A02 | Duplicate email → 409; wrong password → 401; weak password → 422 | A `api` | PASS |
| TC-A03 | Logout-all revokes existing tokens | A `api` | PASS |
| TC-A04 | Password reset: single-use link; unknown email gets the same response (no enumeration) | A `api` | PASS |
| TC-A05 | Suspended user blocked immediately (token and login) | A `api` | PASS |
| TC-A06 | Lockout after 5 wrong passwords; no email enumeration; reset unlocks | A `hardening` | PASS |
| TC-A07 | Forged JWT, expired JWT and missing token → 401 | A `qa` robustness | PASS |
| TC-A08 | Nepal phone, province / district and ward validation | A `byapari` | PASS |
| TC-A09 | Search, category filter (incl. subcategories), price sort | A `api` products | PASS |
| TC-A10 | Product detail, store and category pages render; no broken images | B crawl | PASS |
| TC-A11 | Cart: MOQ enforced; bulk price tiers; own product refused | A `byapari` | PASS |
| TC-A12 | Cart: negative, non-numeric and oversized input → 422 | A `qa` | PASS |
| TC-A13 | Cart: unknown variant refused (QA-001) | A `qa` | PASS after fix |
| TC-A14 | Checkout: server-side totals, vendor split, coupon, stock reserved, idempotent replay | A `api` | PASS |
| TC-A15 | Checkout: unconfigured gateway refused; out-of-stock → 409 | A `api` | PASS |
| TC-A16 | Concurrent checkout of the last unit: exactly one succeeds, stock 0 | A `qa` | PASS |
| TC-A17 | Customer cancels → stock restored | A `api` | PASS |
| TC-A18 | Return requires a reason and is refused after the window (QA-011) | A `byapari`, `qa` | PASS |
| TC-A19 | Buyer confirms delivery; COD marked paid | A `byapari` | PASS |
| TC-A20 | Full UI checkout (product → cart → checkout → COD → confirmation); totals correct; stock 11→10 | B | PASS |
| TC-A21 | Unified order history (shopping + POs) with type filter | A `byapari` | PASS |

## B. Marketplace orders and payments

| ID | Case | Type | Result |
|---|---|---|---|
| TC-B01 | Vendor status flow enforced; courier required before shipping | A `api`, `byapari` | PASS |
| TC-B02 | Another vendor cannot read or update the order (404) | A `api` | PASS |
| TC-B03 | Bank transfer details shown only on the unpaid order; only finance confirms | A `byapari`, `api` | PASS |
| TC-B04 | Forged eSewa callback rejected; gateways off without credentials | A `byapari` | PASS |
| TC-B05 | Abandoned online payment: cancel only when the gateway says unpaid; late payment → refund | A `hardening` | PASS |
| TC-B06 | eSewa / Khalti live sandbox payment | M | BLOCKED (no credentials) |

## C. Procurement requirements

| ID | Case | Type | Result |
|---|---|---|---|
| TC-C01 | Create → submit (individual self-approval) → publish; reference format | A `api` | PASS |
| TC-C02 | Publish before approval refused | A `api` | PASS |
| TC-C03 | Vendor matching by category / location; furniture and unverified vendors excluded | A `api` | PASS |
| TC-C04 | Organization isolation; org requirement needs a different approver | A `api` | PASS |
| TC-C05 | Amendments need a summary; vendors notified | A `api` | PASS |
| TC-C06 | Multi-line RFQ; close early; reopen | A `byapari` | PASS |
| TC-C07 | Reopen with invalid dates → 422 (QA-006) | A `qa` | PASS after fix |
| TC-C08 | Cancel during award approval → approval cannot be applied (QA-002) | A `qa` | PASS after fix |
| TC-C09 | Cancel during publication approval → not revived (QA-002) | A `qa` | PASS after fix |
| TC-C10 | Awarded / completed requirement cannot be cancelled (QA-003) | A `qa` | PASS after fix |
| TC-C11 | Attachments: eligible vendors and colleagues yes; strangers no | A `byapari` | PASS |
| TC-C12 | Attachments: ineligible-category vendor → 404 (QA-005) | A `qa` | PASS after fix |
| TC-C13 | Requirement created via API shows no "Sample data" badge (QA-010) | B | PASS after fix |

## D. Vendor

| ID | Case | Type | Result |
|---|---|---|---|
| TC-D01 | Registration starts as DRAFT; documents required; bank account masked | A `api` | PASS |
| TC-D02 | Verification enables listing; rejection needs a reason; duplicate SKU → 409 | A `api` | PASS |
| TC-D03 | Product CRUD only by the owner; listings need admin approval | A `api` | PASS |
| TC-D04 | Seller staff act for their own vendor only | A `byapari` | PASS |
| TC-D05 | Vendor isolation for bids, revisions, buyer bid list and finance | A `qa`, `finance` | PASS |
| TC-D06 | All vendor pages render on mobile | B crawl | PASS |

## E. Bidding engine

| ID | Case | Type | Result |
|---|---|---|---|
| TC-E01 | Ineligible vendors refused (403); full quantity required | A `api` | PASS |
| TC-E02 | Server recomputes totals (client total ignored); versioned revisions | A `api` | PASS |
| TC-E03 | Sealed: buyer sees only the count before opening; no prices in notifications | A `api` | PASS |
| TC-E04 | Deadline enforced on the server clock; late bid and withdrawal → 409; bids locked | A `api` | PASS |
| TC-E05 | Duplicate / concurrent submissions → one bid per vendor | A `qa` | PASS |
| TC-E06 | Zero / negative unit price → 422 (QA-007) | A `qa`, B | PASS after fix |
| TC-E07 | Reverse auction: rank only, minimum decrement | A `api` | PASS |
| TC-E08 | Scoring immutable once submitted; comparative PDF | A `api` | PASS |
| TC-E09 | Lowest price not automatically the winner | A `api`, `calc` | PASS |
| TC-E10 | Shortlist → negotiation → only lower offers accepted | A `byapari` | PASS |
| TC-E11 | Recommended / awarded bid cannot be disqualified (QA-003) | A `qa` | PASS after fix |
| TC-E12 | Separation of duties; 2-level approval above NPR 1,000,000 | A `api` | PASS |
| TC-E13 | Award → PO with exact quotation lines; losers told "not selected" without the winner | A `api` | PASS |
| TC-E14 | Admins cannot alter bids (no endpoint); actions audited | A `api` | PASS |
| TC-E15 | Sealed bid documents hidden from buyer and admins before opening (QA-004) | A `qa` | PASS after fix |
| TC-E16 | UI quotation: submit → sealed, QTN reference, v1, server total 480,250 | B | PASS |
| TC-E17 | PO lifecycle: issue, acknowledge, goods receipt, over-receipt refused, invoice, payment duplicate refused | A `api` | PASS |

## F. Admin and permissions

| ID | Case | Type | Result |
|---|---|---|---|
| TC-F01 | Anonymous → 401; customer / vendor → 403 on admin APIs | A `api` | PASS |
| TC-F02 | Settings super-admin only; only super admin grants super admin | A `api` | PASS |
| TC-F03 | Campaign admin refused for visitors, customers and vendors | A `campaigns` | PASS |
| TC-F04 | Finance areas restricted per permission | A `finance` | PASS |
| TC-F05 | Organization verification needs an admin decision | A `byapari` | PASS |
| TC-F06 | Admin, finance and support pages render for their roles | B crawl | PASS |

## G. API robustness and uploads

| ID | Case | Type | Result |
|---|---|---|---|
| TC-G01 | Malformed JSON → 400 | A `qa` | PASS |
| TC-G02 | Unknown IDs → 404 | A `qa` | PASS |
| TC-G03 | HTML upload and PDF-disguised script refused (400) | A `qa` | PASS |
| TC-G04 | Oversized upload → 413 (QA-008) | A `qa` | PASS after fix |
| TC-G05 | Rate limiting returns 429 with Retry-After at 600 requests/min | M | PASS (observed) |

## H. Finance (regression from the previous release)

| ID | Case | Type | Result |
|---|---|---|---|
| TC-H01 | All 11 `finance.test.ts` cases (commission, settlements, refunds, COD, migration) | A | PASS |

## I. UI / responsive

| ID | Case | Type | Result |
|---|---|---|---|
| TC-I01 | 71 route loads across 6 roles at 375 px: no crash, no error text, no broken image | B | PASS |
| TC-I02 | No horizontal overflow at 375 px (QA-009) | B | PASS after fix |
| TC-I03 | Visible text English-only (spot check; no Nepali-script UI strings found) | B | PASS |
| TC-I04 | Tablet (768 px) layout | — | NOT TESTED |
| TC-I05 | Screen-reader accessibility audit | — | NOT TESTED |

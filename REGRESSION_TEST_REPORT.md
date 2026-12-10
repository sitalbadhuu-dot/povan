# Regression Test Report: Byapari v0.01

**Date:** 2026-12-10.

**Scope:** every fix in `QA_DEFECT_REGISTER.md`. The working tree also included the dependency upgrade in progress (zod 4.6.7, vitest 5, react-router 7, firebase-admin 14) and the lazy-loaded routes in `web/src/App.tsx`.

## Final run

| Check | Result |
|---|---|
| `npm run typecheck` | PASS |
| `npm test`: 7 files / 81 tests | 81 PASS, 0 FAIL |
| `npm run build` | PASS |
| Browser route crawl of the final build (71 page loads, 6 roles, 375 px) | PASS |

## Mandatory regression areas

| Area | Evidence | Result |
|---|---|---|
| Authentication | api / hardening / qa auth tests | PASS |
| Product browsing | api products test + crawl of shop, category and product pages | PASS |
| Cart and checkout | api checkout tests, qa variant and concurrency tests, UI checkout | PASS |
| Order management | api / byapari order flow, cancel, return; qa return window | PASS |
| Vendor management | api vendor verification and products; byapari seller staff | PASS |
| Procurement requirements | api end-to-end, org workflow; byapari multi-line; qa reopen and cancel | PASS |
| Bid submission | api tests, qa price and duplicate tests, UI quotation | PASS |
| Bid comparison | api evaluation and comparative PDF; calc weighted scoring | PASS |
| Winning vendor selection | api award and PO; qa award-integrity tests | PASS |
| Payment status | byapari / hardening payment tests; finance tests | PASS |
| Notifications | api tests assert bid, amendment and award notifications | PASS |
| Admin permissions | api / campaigns / finance permission tests | PASS |
| Database consistency | stock, ledger balance and duplicate-payout tests; one bid per vendor; no PO on a cancelled requirement | PASS |

## Behaviour changes users may notice

- A quotation with a unit price of 0 is now refused.
- A requirement that is awarded or completed can no longer be cancelled. Cancel the purchase order instead.
- Cancelling a requirement closes its pending approvals. Approvers see them as rejected, with the cancellation reason.
- After a recommendation, bids can no longer be disqualified. The approver returns the award instead.
- Admins can no longer open sealed bid documents before the opening time.
- Vendors can open requirement attachments only if they may bid, or have already quoted.

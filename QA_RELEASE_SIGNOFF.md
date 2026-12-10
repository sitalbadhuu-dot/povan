# QA Release Sign-off: Byapari v0.01

**Date:** 2026-12-10.

**Decision: APPROVED WITH DOCUMENTED LIMITATIONS**

## Basis for the decision

The core release criteria are met:
- Zero open P0 or P1 defects.
- 81 out of 81 automated tests pass.
- Typecheck and the production build pass.
- The critical workflows passed both in automated tests and through the real UI: shopping checkout, requirement posting, vendor bidding, comparison and award, and admin permissions.

The approval is limited because some integrations could not be verified (below). It covers a release in which those features stay switched off or clearly marked as pending.

**This is not a statement that the system is production-ready for online payments or email, and not a claim that it is completely secure.**

## QA dashboard

| Metric | Value |
|---|---|
| Total modules | 10: auth, catalog, cart / checkout, orders, vendor, procurement, bidding / evaluation, admin, finance, uploads |
| Total features tested | 96 test cases in `QA_TEST_CASES.md` |
| Automated tests | 81 (67 existing + 14 new) |
| Passed | 81 automated, 6 browser runs, 71 / 71 page loads |
| Failed (open) | 0 |
| Blocked | 4 (eSewa / Khalti live sandbox, SMTP, SMS, Firebase mode) |
| Not tested | 6 (tablet layout, screen-reader audit, network drop, backup / restore, production load, Firestore transactions) |
| Total defects | 13 |
| P0 | 0 |
| P1 | 4: QA-001, QA-002, QA-003, QA-004; all fixed |
| P2 | 6: QA-005 to QA-010; all fixed |
| P3 | 3: QA-011 and QA-013 fixed; QA-012 open (deferred) |
| Bugs fixed | 12 |
| Bugs retested | 12 |
| Regression tests passed | 81 / 81 |
| Security findings | 2 confidentiality issues (QA-004, QA-005) and 3 integrity issues (QA-001 to QA-003); all fixed |
| Build status | PASS |
| Database status | PASS (LocalStore: stock, ledger, one bid per vendor, no PO on a cancelled requirement). Firestore: not tested |
| End-to-end status | PASS (UI checkout, UI quotation; API end-to-end procurement through PO, receipt, invoice and payment) |

## Files

**Created**
- `QA_TEST_PLAN.md`
- `QA_TEST_CASES.md`
- `QA_DEFECT_REGISTER.md`
- `QA_EXECUTION_REPORT.md`
- `SECURITY_TEST_REPORT.md`
- `REGRESSION_TEST_REPORT.md`
- `QA_RELEASE_SIGNOFF.md`
- `server/test/qa.test.ts`

**Modified by QA**
- `server/src/lib/core.ts`
- `server/src/routes/bids.ts`
- `server/src/routes/evaluation.ts`
- `server/src/routes/files.ts`
- `server/src/routes/requirements.ts`
- `server/src/routes/shop.ts`
- `shared/schemas.ts` (bid unit price rule)
- `web/src/index.css`
- `web/src/components/ui.tsx`
- `web/src/components/product.tsx`
- `web/src/pages/org/Org.tsx`
- `web/src/pages/vendor/OpportunityDetail.tsx`
- `docs/CHANGELOG.md`
- `pocloudev0.01-summary.md`

**Changed in the working tree by the owner during QA (not by QA; included in the final runs)**
- Dependency upgrade: `package.json` files and `package-lock.json`.
- zod 4 syntax changes in `server/src/routes/admin.ts`, `server/src/routes/requirements.ts` and `shared/schemas.ts`.
- `server/src/config.ts`.
- Lazy routes in `web/src/App.tsx`.

**Deleted:** none.

## Remaining defects

- **QA-012 (P3):** bid-line validation messages are shown under the wrong field.

## External dependencies

These need credentials and live verification before they can be called working:
- eSewa and Khalti (merchant credentials and sandbox runs);
- SMTP provider;
- SMS provider;
- Firebase project (Auth, Firestore, Storage).

## Outstanding manual verification

- Live eSewa and Khalti sandbox payments, including callback and lookup.
- Email delivery once SMTP is configured.
- The Firebase / Firestore deployment: transactions under concurrent bids and checkouts.
- Tablet layout and a screen-reader pass.
- A backup and restore drill of the production data store.

## Recommended next steps

1. Commit the QA fixes together with, or right after, the dependency upgrade, then run `npm audit`.
2. Configure and sandbox-test the payment gateways and SMTP before enabling them.
3. Fix QA-012: map nested `line.*` errors in the bid form.
4. Move whole-collection reads to indexed, paginated queries before large catalogs: requirements, opportunities, vendors and the public requirements board.
5. Add audit logging for admin downloads of private files.

# QA Test Plan: Byapari v0.01

## 1. Objective

Independently verify that the platform works end to end before the v0.01 release. The platform combines a multi-vendor e-commerce marketplace with B2B procurement and reverse bidding, plus marketplace finance.

The QA pass has four goals:
- find defects;
- fix them with regression tests;
- retest;
- issue an evidence-based release decision.

## 2. Scope

| Area | In scope |
|---|---|
| Customer / buyer | Registration, verification, login, lockout, password reset, profile, addresses, wishlist, browsing, search, suggestions, filters, sorting, product detail, cart, coupon, checkout, orders, tracking, cancel, return, reviews, notifications |
| Marketplace | Vendor-split orders, server-side pricing, stock reservation and restore, idempotent checkout, order status flow, COD and bank transfer, refunds |
| Procurement | Requirement create, edit, amend, submit, approve, publish, cancel, close early, reopen and expire; attachments; visibility and eligibility; clarifications |
| Vendor | Registration, documents, verification, products, inventory, orders, opportunities, bids, revisions, withdrawal, purchase orders, invoices, earnings |
| Bidding engine | Sealed bids, deadlines, duplicates, versions, reverse auction decrements, opening, scoring, shortlist, negotiation, recommendation, multi-level approval, award, PO generation, audit |
| Admin | Users, roles, vendor and organization verification, catalog, product review, orders, settings (super admin only), audit log, campaigns, reports |
| Finance | Commission, ledger, settlements, payouts, COD remittance, invoices and statements (previous release work, regression only) |
| API | Status codes, validation, auth, authorization, IDOR, malformed input, oversize input, rate limiting |
| Security | Authentication, authorization, IDOR, privilege escalation, injection and XSS surface, uploads, sealed-bid confidentiality, payment verification |
| UI | All routes for 6 roles at 375 px, desktop spot checks, error, empty and loading states, English-only text |
| Performance | Measured latency of key endpoints at 10 concurrent requests (local) |

**Out of scope, or blocked by missing credentials:**
- live eSewa and Khalti sandbox;
- SMTP email delivery;
- SMS;
- Firebase / Firestore production mode;
- production load testing.

## 3. Environments

- **Automated:** Vitest + Supertest against the Express app with an in-memory LocalStore. Each test reseeds the database, and the server clock is advanced for deadlines.
- **Browser:** a scratch API and built web app on `localhost:4100`, using a scratch `DATA_FILE` / `UPLOAD_DIR` in the session scratch folder.
  - The user's `data/db.json` and their dev server on :4000 were not touched.
- **Toolchain:** Node 26, TypeScript 5, Vite 6, React 18, react-router 7, zod 4.6.7 (the user's dependency upgrade was in progress in the working tree during QA, and the final runs include it).

## 4. Strategy

1. Inventory the routes, API endpoints and existing tests (67 tests at the start).
2. Review the code of the highest-risk modules: bids, requirements, evaluation and award, shop, files.
3. Write **probe tests** that assert the correct behaviour for each suspected defect. A failing probe means a confirmed defect.
4. Fix each defect at its root cause, keep its probe as a regression test, and run the full suite.
5. Browser pass:
   - crawl every route per role at 375 px, checking for crashes, error text, broken images and horizontal overflow;
   - complete a real checkout and a real vendor quotation through the UI, including one negative case.
6. Measure performance.
7. Run the final regression: typecheck, full test suite, production build and a crawl of the final build.

## 5. Release criteria

- Zero open P0 or P1 defects.
- All critical customer, vendor, procurement, bidding and admin workflows pass.
- Admin permissions are verified on the backend.
- No known critical security issue remains.
- Typecheck, tests and build pass.
- Regression testing is complete.
- Blocked and untested items are documented.

The release decision is in `QA_RELEASE_SIGNOFF.md`.

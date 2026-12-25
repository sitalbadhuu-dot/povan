# Byapari security (v0.0.1)

This document describes the security controls that are **implemented and tested** in v0.0.1, and the **limitations and risks that remain**. Byapari is **not** claimed to be completely secure. It is an alpha release that has not had an independent security review or penetration test.

## Reporting a vulnerability

Do not open a public GitHub issue for a security problem. Report it privately to the repository owner. Once the repository is on GitHub, enable **Settings → Code security → Private vulnerability reporting**, which lets reporters use **Security → Report a vulnerability**. Include the steps to reproduce, what is affected, and how bad the impact is.

---

## 1. Implemented controls

### Authentication
- **Local mode:**
  - Passwords are hashed with bcrypt: cost 10 for users, cost 12 for the admin created by `create-admin`.
  - Passwords need at least 8 characters with a letter and a number, or 12+ characters for the bootstrap admin.
  - Sessions are HS256 JWTs: the algorithm is pinned when signing and verifying, the issuer is `byapari`, and the default lifetime is 12 h.
- **Revocation.** Each user has a `tokenVersion` that is embedded in their token. It is bumped on password reset, "log out everywhere", role change, suspension and removal of seller staff, which instantly invalidates every existing session. Suspended users are refused on every request.
- **Email tokens.** Verification and reset tokens are random, stored only as SHA-256 hashes, single-use and time-limited (verification 48 h, reset 1 h). "Forgot password" gives the same answer whether or not an account exists.
- **Production start-up checks.** The server refuses to start in production with local auth if `JWT_SECRET` is missing, shorter than 32 characters, or still the example placeholder.
- **Firebase mode.** ID tokens are verified with the Admin SDK, with revocation checking. Roles live only on the server.

### Authorization
- **Role-based permissions.** There are 12 roles, each mapped to permissions in `shared/roles.ts`, and **every** API route enforces them on the server. The web app uses the same table only to decide what to show.
- **Ownership checks.** Buyers, vendors, organizations, purchase-order parties and ticket parties can only reach their own records. Records the caller may not see return **404**, so the API does not reveal that they exist.
- **Procurement integrity:**
  - Bids stay sealed until the opening time (even admins cannot read them before then).
  - Bids lock at the deadline, and every revision is kept.
  - Admins have **no** API to create, edit or delete bids or evaluation scores.
  - A submitted score cannot be changed, and evaluation weights lock once they are used.
  - Approvals enforce separation of duties: requesters cannot approve their own request, and level 2 needs a different approver.
  - Vendors cannot bid on their own requirements.
- **One account, separate rights.** Approval opens seller functions; applying does not. Seller endpoints always use the caller's own `vendorId`, never one sent by the browser. Admins can suspend one capability, or switch a module off for some roles, and the API enforces both. Platform administrators cannot be limited this way. A seller cannot quote on their own construction requirement or make an offer on their own product.
- **Browsing history** is kept per account only while personalization is on, and the person can delete it. Demand counters hold no user ids, are hidden below 3 shopper-days and are deleted after 90 days.
- **Conflict-of-interest rules.** A vendor account cannot join a buyer organization. Seller staff cannot belong to a buyer organization or be platform staff. Only a Super Admin can grant or change Super Admin.
- **Audit log.** Sign-ins, role changes, verification decisions, orders, payments, bids, awards, settings changes and report exports are written to an append-only `auditLogs` collection, with the actor, entity and IP. There is no API to edit or delete it.

### Input handling
- Every request body is validated with zod schemas (types, lengths, ranges, enums, Nepal phone and location rules). Unknown fields are dropped.
- JSON bodies are limited to 1 MB. Malformed JSON returns 400, not 500.
- All prices, taxes, discounts, commissions and totals are **computed on the server**. Any amounts sent by the client are ignored.
- Report CSV exports escape cells to block spreadsheet formula injection (`=`, `+`, `-`, `@`).
- After sign-in, the `next` redirect parameter is checked to be a same-site path, which closes an open-redirect bug.

### Payments
- **The browser is never trusted.**
  - eSewa: the response signature is verified with HMAC-SHA256 **and** the transaction-status API is called.
  - Khalti: the payment is confirmed through the lookup API, with an amount check.
  - Only then is a payment marked PAID. Forged or failed responses mark it FAILED.
- **Idempotency:**
  - A repeated checkout with the same key returns the original orders.
  - A duplicate invoice payment reference is rejected.
  - Payments that are already PAID are not processed again.
- **Manual confirmation.** Bank transfers can only be confirmed by finance staff. Gateways cannot be enabled until their server credentials are present.
- **No secrets in the browser.** Gateway secrets are read from server environment variables only and are never sent to the browser.

### Marketplace finance (0.0.2)
- Finance routes are checked on the server: `finance:manage`, `finance:payout`, `commission:manage`; sellers reach only their own data through `vendor:finance_own` (another seller's settlement returns 404); customers can open only their own invoices.
- The ledger is append-only with one entry per business key, so commission, payments, refunds and payouts cannot be booked twice. Each sale belongs to one settlement only.
- A payout is recorded only after an authorised finance user confirms it was checked in the bank / wallet statement, with a transaction reference that cannot be reused. A seller cannot approve or pay their own settlement. A changed payout account must be verified again. The system never initiates a money transfer.
- Expected COD is never counted as cash until a remittance is recorded.
- Commission rates cannot be back-dated; every finance change and export is written to the audit log.

### Files
- **Campaign banners and links.** Campaign management is server-checked (`campaign:manage`). Banners must be PUBLIC PNG/JPEG/WEBP files ≤ 5 MB that passed the upload's magic-byte check; links must be internal paths or http(s) URLs, so a campaign cannot run `javascript:` or send visitors to `//other-host` look-alikes.
- **Allowed types.** Uploads must be PDF, PNG, JPEG, WEBP, XLSX or DOCX, and the file's **magic bytes** must match its declared type. The size limit is set by `MAX_UPLOAD_MB`.
- **Storage.** Files are stored under random ids, and file names are sanitized. Downloads are sent with a safe `Content-Disposition` (ASCII fallback plus RFC 5987).
- **Access scope.** Each file has an access scope that is checked on every download:
  - PUBLIC images
  - PRIVATE (the uploader only)
  - VENDOR documents (the vendor and admins)
  - REQUIREMENT attachments (the buyer team, and vendors eligible to bid)
  - BID documents (the bidding vendor, and the buyer only after opening)

### Transport and headers
- `helmet` security headers, with a Content-Security-Policy in production. `x-powered-by` is disabled.
- In production, CORS is limited to `APP_URL`. No cookies are used, so there is no CSRF exposure from cookie-based sessions.
- Rate limits: 600 requests per minute per IP across the API, and 30 requests per 15 minutes on sign-in, registration and password-reset endpoints.
- Firestore and Storage security rules **deny all** direct client access. All data goes through the API.

### Secrets and data
- `.env` files, service-account keys, `data/` (the database and uploads) and logs are excluded by `.gitignore`. `.env.example` contains placeholders only.
- Demo data is never loaded in production unless explicitly forced, and demo records are tagged `sample`. The one-click demo sign-in panel and the "local development mode" banner appear only on development installs (`demoLogin` in `/api/auth/config`), never on a production server.
- **Warning for public demo sites:** demo accounts, including a Super Admin, share a password that is published in the source code (`server/src/seed/seed.ts`). A site run with `ALLOW_DEMO_DATA_IN_PRODUCTION=1` can be administered by anyone. Use it only for throw-away demos, with no real data.
- Full bank account numbers for vendors are never stored, only masked ones.
- Unexpected errors return a generic message. The server logs the method, URL and stack trace, never request bodies or passwords.

## 2. Known limitations and risks

| # | Risk | Impact | Mitigation now | Planned |
|---|---|---|---|---|
| 1 | The session token is stored in `localStorage` | An XSS bug could steal a session | React escapes output; CSP in production; no `dangerouslySetInnerHTML` for user content | Move to httpOnly secure cookies plus CSRF protection |
| 2 | No multi-factor authentication | A stolen password gives full access, including to admin accounts | Strong admin password rules; audit log; session revocation | TOTP MFA for admin, finance and approver roles |
| 3 | No CAPTCHA; per-IP rate limits are kept in memory | Slow password guessing from many IPs; IP limits reset on restart and are not shared between instances | Per-IP limits; bcrypt; **since 0.0.2: per-account lockout** (5 wrong passwords in a row pause sign-in for 15 minutes, the owner is emailed, a password reset unlocks; unknown emails get the same 401 and equal timing). A determined attacker can use this to keep a known account paused | A shared rate-limit store; CAPTCHA after repeated failures |
| 4 | PostgreSQL and uploads are unencrypted at rest on the server's disk | Disk access exposes all data | Port 5432 is open only to the machine itself; restrict server access; back up | Turn on EBS encryption, or use a managed database with encryption at rest |
| 5 | Payment gateways never tested against the real services; no webhooks | Gateway behaviour is assumed from documentation | Server-side verification only. **Since 0.0.2:** every 5 minutes, unpaid eSewa/Khalti checkouts older than the time limit are checked with the gateway: paid → marked PAID; confirmed unpaid → cancelled and stock released; unreachable or pending → never cancelled, flagged to finance after a day; payment after cancellation → refund for finance | Sandbox tests with real test keys; webhooks if the gateways offer them |
| 6 | No malware scanning of uploads | A malicious document could be passed to another user | Type allow-list; magic-byte check; downloads served as attachments | Antivirus scanning (e.g. ClamAV or a cloud scanner) |
| 7 | Email verification links are returned in API responses outside production | Mistakenly running with `NODE_ENV` unset would let anyone verify any email | Production deployments must set `NODE_ENV=production` (checklist item) | Remove dev links unless explicitly enabled |
| 8 | Background jobs run inside the API process | More than one instance would duplicate the deadline sweeper, the payment sweep and the outbox worker | Run one instance in local mode | A scheduled job runner and an outbox lock |
| 9 | No independent penetration test or code audit | Unknown vulnerabilities | Automated tests cover the authorization rules (38 tests) | External review before production |
| 10 | Policies (terms, privacy, returns) are placeholders | Legal and compliance exposure | The text is marked as needing replacement | Legal review |

## 3. Dependency advisories (`npm audit`, run 2026-12-07)

`npm audit` reports **27** advisories: 2 critical, 7 high and 18 moderate. **Every** fix npm offers is a semver-major change: react-router 7, zod 4, vitest 5, firebase-admin 14, and, for exceljs and firebase, a move to a different major line. Those were deliberately **not** applied in v0.0.1: the release rules prohibit risky large-scale changes, and each upgrade needs migration work and a full re-test.

| Package (path) | Severity | Where it runs | Exposure assessment |
|---|---|---|---|
| `vitest` 2.1.9, `tinypool`, `vite` 5 (via vitest), `@vitest/mocker`, `vite-node`, `esbuild` | critical / high / moderate | **Development and test only.** Never deployed | The critical issues need the Vitest UI server or a crafted worker option; neither is used. Upgrade to Vitest 4+ in a later release |
| `react-router` / `react-router-dom` 6 | high (ReDoS in `matchPath` with trailing slashes); moderate (open redirect in `<Link>` / `useNavigate`; SSR hydration) | Browser | SSR is not used. Our own redirect parameter is validated (`safeNext`). The ReDoS affects the user's own browser tab only. Plan: upgrade to React Router 7 |
| `zod` 3 | high (memory exhaustion on oversized constrained collections) | Server | Bodies are capped at 1 MB and arrays carry `.max()` limits, which bounds the work. Plan: upgrade to zod 4 |
| `firebase` (web SDK), `@firebase/firestore`, `@grpc/grpc-js` | high | The gRPC path is Node-only; the web app uses Firebase **Auth** only in Firebase mode | Low exposure in the browser bundle. Plan: upgrade the Firebase SDKs |
| `firebase-admin` 13, `@google-cloud/*`, `google-gax`, `gaxios`, `retry-request`, `teeny-request` | moderate | Server, Firebase mode only | Firebase mode is not yet live. Upgrade before the Firebase production rollout |
| `exceljs` and `archiver`, `glob`, `uuid`, `zip-stream`, `rimraf` | moderate | Server: report export only (we write Excel files; we never parse uploaded Excel) | Low |

Re-run `npm audit` before every release, and before any production deployment.

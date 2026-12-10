# Release plan: v0.0.2 (staging / beta)

**Goal of v0.0.2:** Byapari running on a real **staging server** with working **email**, **eSewa and Khalti tested in sandbox**, and the most important security gaps from v0.0.1 closed. Still **not** a production release with real money.

**Starting point (10 Dec 2026):** v0.0.1 on GitHub; all 4 CI runs passed; 39/39 tests; nothing deployed yet. The repository is **public**.

Work is split into what **you** must do (accounts, sign-ups, payments, decisions; Claude cannot create accounts or enter passwords) and what **Claude** can do in the code.

---

## Step 1: Decisions (you)

| Decision | Options | Notes |
|---|---|---|
| Repository visibility and license | Keep public with a license (e.g. MIT, or a proprietary "all rights reserved" notice), or make it private | Public with **no license** means others can read the code but have no right to use it. Choose deliberately |
| Staging host | **Render** or **Railway** (easiest, has a disk add-on, ~USD 7+/month) or a **VPS** (DigitalOcean, Linode, or a Nepali provider) | Must have a **persistent disk** (see DEPLOYMENT_GUIDE §6). One instance only |
| Domain | e.g. `staging.yourdomain.com.np`, or the free host subdomain at first | Optional for staging |
| Email provider | Gmail with an **app password** (needs 2-step verification), or Brevo / Mailgun / Zoho (free tiers) | Gives the `SMTP_*` values |

## Step 2: Accounts and keys (you)

1. **eSewa sandbox:** no account needed. eSewa's developer documentation publishes the test product code `EPAYTEST`, the test secret and test login. Note them for `server/.env` on staging.
2. **Khalti sandbox:** sign up as a merchant on Khalti's **test** dashboard and copy the **test secret key**.
3. **SMTP:** host, port, user, password and "from" address from your email provider.
4. **Hosting account:** create it and connect it to the GitHub repository.
5. Put all secrets **only** in the host's environment-variable settings (or `server/.env` on your PC). Never in GitHub, never in chat.

## Step 3: Code work for v0.0.2 (Claude)

In priority order. Each item ends with typecheck + tests passing and docs updated.

| # | Task | Why |
|---|---|---|
| 1 | ✅ **Done (10 Dec):** **Abandoned online payment clean-up:** expire unpaid eSewa/Khalti orders after a time limit, release reserved stock, re-check status with the gateway before expiring | Today reserved stock stays locked forever if a buyer abandons payment |
| 2 | ✅ **Done (10 Dec):** **Login protection:** throttle repeated failed logins per account and IP; temporary lockout with a clear message | No lockout in v0.0.1 |
| 3 | **Compiled server build:** compile the server to JavaScript so production runs `node` and can install with `--omit=dev` | v0.0.1 runs TypeScript through `tsx` (a dev tool) in production |
| 4 | **Safe dependency upgrades:** apply the non-breaking `npm audit` fixes; plan the major ones (Vite/Vitest) with tests | 27 advisories in v0.0.1 |
| 5 | **Smaller website bundle:** load dashboard pages on demand (code splitting) | Main bundle is ~551 kB |
| 6 | **Staging smoke-test checklist** in TESTING_REPORT, and any fixes found on staging | Proves the deployed site works |

Deferred to v0.0.3 or later: session cookie instead of `localStorage` (bigger change), two-factor login, Firebase/Firestore mode, Fonepay/cards, courier/SMS, fee billing, guest checkout.

## Step 4: Test on your PC with sandbox keys (you + Claude)

1. You put the sandbox/SMTP values in `server/.env` (copy from `.env.example`).
2. Claude runs: eSewa sandbox payment → success, failure, tampered response; Khalti sandbox → success, cancel; registration and password-reset emails actually arrive.
3. Results are recorded honestly in `docs/TESTING_REPORT.md`. Only then may eSewa/Khalti/SMTP be marked "tested (sandbox)".

## Step 5: Release v0.0.2 (Claude, with your OK)

1. Bump the version to **0.0.2** in `package.json`, `server/package.json`, `web/package.json`.
2. `npm install` (lockfile), `npm run typecheck`, `npm test`, `npm run build`.
3. Update `docs/CHANGELOG.md`, `TESTING_REPORT.md`, `SECURITY.md`, `pocloudev0.01-summary.md`.
4. Commit "Byapari v0.0.2", tag `v0.0.2`, push **only after you say so**, and check CI passes.

## Step 6: Deploy to staging (you + Claude)

Follow DEPLOYMENT_GUIDE option A:

1. Build command `npm ci && npm run build`; start command `npm start`.
2. Environment: `NODE_ENV=production`, strong `JWT_SECRET`, `APP_URL=https://<staging address>`, `DATA_FILE` and `UPLOAD_DIR` on the persistent disk, SMTP and sandbox gateway keys.
3. Once, in the host's shell: `npm run init-catalog`, then `npm run create-admin` (strong password, set through environment variables).
4. Smoke test on the live address: home page, register + email, login, vendor onboarding, product, checkout with COD and eSewa/Khalti sandbox, a small procurement flow, admin settings.
5. Optional: publish a GitHub **pre-release** for `v0.0.2`.

## Done when

- Staging site reachable over HTTPS, with no demo login and no demo data.
- Emails delivered; eSewa and Khalti sandbox payments verified by the server.
- Abandoned payments release stock; repeated wrong passwords are throttled.
- Tests, typecheck, build and CI pass; docs and changelog updated; tag `v0.0.2` pushed.
- Status stays honest: **staging/beta. Real-money production still needs live merchant keys, a security review and legal review of the policies.**

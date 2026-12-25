# Byapari deployment guide

> **New to this?** Follow [CLOUD_GUIDE.md](CLOUD_GUIDE.md) instead: one path, step by step, including connecting Firebase. This page is the reference.

This guide is written for someone deploying Byapari for the first time. Commands are for **Windows PowerShell**; the Linux / macOS equivalents are the same `git` and `npm` commands.

> **Release status.** v0.0.3 is a development (alpha) release. It is fine for local testing, uploading to GitHub, and a staging server with test data. It is **not** ready for production with real customers and real money; see [Production checklist](#10-production-checklist).

---

## 1. Prerequisites

| Tool | Version | Check | Install |
|---|---|---|---|
| Node.js | 22.12 or newer (older versions skip the Firebase packages) | `node -v` | https://nodejs.org |
| npm | Comes with Node | `npm -v` | |
| Git | Any recent version | `git --version` | https://git-scm.com/download/win |
| GitHub account | | | https://github.com |

## 2. Put the project on GitHub

### 2.1 Check what will be uploaded

`.gitignore` already excludes:
- `node_modules/`, `dist/` and build output
- every `.env` file except `.env.example`
- `data/` (the local database and uploads)
- service-account keys (`serviceAccount*.json`, `*.pem`, `*.key`), logs, editor folders and `.claude/`

**Never commit a real `.env` file or a Firebase service-account key.**

### 2.2 Create the repository on GitHub

1. On github.com, choose **New repository**.
2. Name it, for example `byapari`, and make it **Private** (recommended until a license is chosen).
3. Do **not** add a README, `.gitignore` or license; the project already has the first two.
4. Copy the repository URL, for example `https://github.com/<you>/byapari.git`.

### 2.3 First commit and push

Run these in the project folder. `git init` is only needed once: skip it if `git status` already works.

```powershell
git init
```

```powershell
git add .
```

Before committing, check that no secrets are listed:

```powershell
git status
```

```powershell
git commit -m "Byapari v0.0.1 - initial development release"
```

```powershell
git branch -M main
```

```powershell
git remote add origin https://github.com/<you>/byapari.git
```

```powershell
git push -u origin main
```

### 2.4 Tag the release

```powershell
git tag -a v0.0.1 -m "Byapari v0.0.1 - initial development release"
```

```powershell
git push origin v0.0.1
```

On GitHub you can then go to **Releases → Draft a new release**, pick tag `v0.0.1`, tick **Set as a pre-release**, and paste the 0.0.1 section of [CHANGELOG.md](CHANGELOG.md).

### 2.5 Later updates

```powershell
git checkout -b feature/short-description
```

Make the changes, then run `npm run typecheck`, `npm test` and `npm run build`.

```powershell
git add .
```

```powershell
git commit -m "Describe the change"
```

```powershell
git push -u origin feature/short-description
```

Open a pull request on GitHub. The CI workflow (`.github/workflows/ci.yml`) runs typecheck, tests and build. Merge once it passes.

## 3. Environment variables

Copy `.env.example` to `server/.env`. The server reads `.env` from its working directory, and `npm` scripts run the server inside `server/`.

```powershell
Copy-Item .env.example server\.env
```

| Variable | Needed | Purpose |
|---|---|---|
| `NODE_ENV` | Yes | `production` on any public server. This turns off the dev links in API responses, tightens CORS and the Content-Security-Policy, and disables demo seeding |
| `PORT` / `API_PORT` | Host-dependent | Port to listen on. In production `PORT` (injected by most hosts) is used; in development `API_PORT` (default 4000) |
| `APP_URL` | Yes | The public origin, e.g. `https://byapari.example.com`. Used for CORS, email links and payment return URLs |
| `JWT_SECRET` | Yes (local auth) | At least 32 random characters. The server **refuses to start** in production if it is missing, shorter, or the example placeholder |
| `JWT_TTL` | No | Session length, default `12h` |
| `DATABASE_URL` | Yes | PostgreSQL address. Docker Compose sets it for you |
| `DATABASE_SSL`, `DATABASE_POOL_SIZE` | No | `1` for a managed database over the network; connections to keep (default 10) |
| `SUPERADMIN_EMAIL`, `SUPERADMIN_NAME`, `SUPERADMIN_PASSWORD` | First start | Owner account, created when it does not exist |
| `DATA_MODE` / `AUTH_MODE` | No | Data: `postgres` (default), `local` (JSON file) or `firebase`. Sign-in: `local` or `firebase` |
| `DATA_FILE`, `UPLOAD_DIR` | No | Where the JSON database (`DATA_MODE=local` only) and uploaded files are kept (default `data/`). Put them on a **persistent disk** |
| `MAX_UPLOAD_MB` | No | Upload size limit, default 10 |
| `AUTO_SEED` | No | Demo data on first start of an empty store. Default on in development, **off in production** |
| `ALLOW_DEMO_DATA_IN_PRODUCTION` | No | Only for a public demo site. Never set it on a real site |
| `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD` | One-off | Read by `npm run create-admin` (section 5). Set them only for that command |
| `FIREBASE_*`, `GOOGLE_APPLICATION_CREDENTIALS` / `FIREBASE_SERVICE_ACCOUNT_JSON` | Firebase mode | See section 6.2 |
| `ESEWA_*`, `KHALTI_*` | For online payments | See section 8 |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | For email | Without them, emails stay queued and users get in-app notifications only |

Generate a strong secret in PowerShell:

```powershell
[Convert]::ToBase64String((1..48 | ForEach-Object { Get-Random -Maximum 256 }) -as [byte[]])
```

## 4. Build and run on any server

```powershell
npm ci --include=dev
```

```powershell
npm run build
```

```powershell
npm start
```

- `--include=dev` is required: the server runs TypeScript through `tsx`, which is a dev dependency, and npm leaves those out when `NODE_ENV=production` is set.
- `npm run build` typechecks the server and builds the web app into `web/dist`.
- `npm start` runs the API. When `web/dist` exists it also serves the website, so a single process serves everything on one origin, which avoids CORS issues.
- Check it with `GET /api/health`, which should return `{"ok":true,"version":"0.0.3",...}`.

## 5. First-time data setup (real deployments)

A production server starts with an **empty** database: no demo users, products or tenders.

1. Load the standard category list (18 categories with subcategories). It is safe to run again: it never overwrites or deletes.

   ```powershell
   npm run init-catalog
   ```

2. Create the first Super Admin. Set the variables in the same PowerShell window, run the command, then clear them:

   ```powershell
   $env:ADMIN_EMAIL = "you@your-domain.example"; $env:ADMIN_PASSWORD = Read-Host "Admin password (12+ chars)"; npm run create-admin; Remove-Item Env:ADMIN_PASSWORD
   ```

   The password must have at least 12 characters, including letters and numbers. In Firebase mode, sign in to the site once with that email first; the script then grants the Super Admin role.

3. Sign in, open **Admin → Settings**, and set commission, shipping, VAT, the return window, support contacts, bank transfer details and policies. Enable payment methods (section 8).

`npm run seed` **wipes** the database and loads demo data. Use it only on development or demo machines, and never on a server with real data. It refuses to run in production unless `ALLOW_DEMO_DATA_IN_PRODUCTION=1`.

## 6. Hosting options

| Option | Data | Suits | Notes |
|---|---|---|---|
| **Docker Compose on one server** (EC2 or any VPS) | PostgreSQL | **Recommended** | See [DOCKER_GUIDE.md](DOCKER_GUIDE.md). Tested with Docker Desktop, not yet on EC2. Run one app container |
| **A. One Node service with a persistent disk** (a VPS such as DigitalOcean, Linode or a Nepali cloud provider; or Render / Railway with a disk) | Local JSON file (`DATA_MODE=local`) | Older setup, kept for small trials | Simplest setup, and it is the configuration that was actually tested. Run **one instance only**: the JSON store has a single writer |
| **B. Firebase Hosting + Cloud Run + Firestore + Cloud Storage** | Firestore | Production target | Already set up in the code (`firebase.json`, rules, index), but **not yet run against a live Firebase project**. Test it fully on a staging project first |
| Vercel / Netlify functions | | **Not suitable** | The API is a long-running Express process with background timers (deadline sweeper and email outbox). Serverless functions would stop those |

**Recommendation:** use Docker Compose with PostgreSQL. Consider option B only if a staging Firebase project has passed the full workflow test, the payment gateways are verified, and the items in section 10 are done.

### 6.1 Option A: a VPS (Ubuntu example)

1. Install Node 22 and Git, then clone your repository.
2. Create `server/.env` with `NODE_ENV=production`, `APP_URL`, `JWT_SECRET`, and `DATA_FILE` / `UPLOAD_DIR` pointing at a persistent folder (for example `/var/lib/byapari/db.json` and `/var/lib/byapari/uploads`).
3. Run `npm ci`, `npm run build`, `npm run init-catalog`, and `npm run create-admin` (section 5).
4. Keep the server running with a process manager. Use a systemd service running `npm start` in the project folder, or `pm2 start npm --name byapari -- start`.
5. Put a reverse proxy (Caddy or nginx) in front for HTTPS (section 7).

On Render or Railway: use the build command `npm ci --include=dev && npm run build` and the start command `npm start`, attach a persistent disk, and point `DATA_FILE` and `UPLOAD_DIR` at it. Without a disk, **all data is lost on every redeploy**.

### 6.2 Option B: Firebase + Cloud Run (production target, not yet verified live)

1. Create a Firebase project. Enable **Authentication** (Email/Password), **Firestore** (Native mode, region close to Nepal, e.g. `asia-south1`) and **Storage**.
2. Create a service account (Project settings → Service accounts). Store its JSON in the host's secret manager, **never** in the repository.
3. Set `FIREBASE_PROJECT_ID`, `FIREBASE_STORAGE_BUCKET`, `FIREBASE_SERVICE_ACCOUNT_JSON` (or `GOOGLE_APPLICATION_CREDENTIALS`), and the public web config (`FIREBASE_WEB_API_KEY`, `FIREBASE_AUTH_DOMAIN`, `FIREBASE_WEB_APP_ID`).
4. Deploy the security rules (they deny all direct client access) and the index:

   ```powershell
   npx firebase-tools deploy --only firestore:rules,firestore:indexes,storage
   ```

5. Deploy the API to Cloud Run as service `byapari-api` in `asia-south1` (the name `firebase.json` expects). The repository has no Dockerfile yet, so `gcloud run deploy byapari-api --source . --region asia-south1` relies on Google's Node.js buildpack. Check that the build keeps dev dependencies, because `tsx` is needed at runtime. Set `--min-instances 1 --max-instances 1 --no-cpu-throttling`: by default Cloud Run gives no CPU between requests, so the deadline, payment and email timers would stall.
6. Build and deploy the website. `firebase.json` rewrites `/api/**` to Cloud Run.

   ```powershell
   npm run build
   ```

   ```powershell
   npx firebase-tools deploy --only hosting
   ```

## 7. Domain, HTTPS and CORS

- Point your domain's DNS (A / AAAA, or CNAME) at the host. Firebase Hosting, Render and Railway issue HTTPS certificates automatically. On a VPS, Caddy does it automatically; with nginx, use certbot.
- Set `APP_URL` to the exact public origin (`https://` plus the domain, with no trailing slash). In production the API accepts cross-origin requests **only** from `APP_URL`. If the website and API share one origin (option A, or Hosting rewrites), CORS never comes into play.
- The app trusts exactly one proxy hop (`trust proxy = 1`) for client IPs and rate limiting. If you add more proxy layers, review this setting.

## 8. Payment gateways

Byapari **never** marks an online payment as paid because the browser says it succeeded. The server checks with the gateway itself. Each method is **enabled** by an admin in **Admin → Settings → Payment methods**, and the switch only works once the method is **configured** on the server.

| Method | Status in v0.0.1 | What to do |
|---|---|---|
| Cash on Delivery | Works | Enable it in Settings. The order is marked paid when it is delivered or the customer confirms delivery |
| Bank transfer | Works | Enter your account details in **Admin → Settings → Bank transfer details**. They are shown at checkout and on the unpaid order; without them, customers are told to contact support. A finance officer confirms each transfer under **Finance → Payments** once the money has actually arrived |
| eSewa (ePay v2) | Code complete. **BLOCKED: external configuration required.** Never tested against eSewa | See below |
| Khalti (KPI v2) | Code complete. **BLOCKED: external configuration required.** Never tested against Khalti | See below |
| Fonepay | **Not implemented** | Needs a Fonepay merchant agreement and its integration documents. It cannot be enabled |
| Cards | **Not implemented** | It cannot be enabled |

### 8.1 eSewa

1. Get merchant credentials from eSewa: a product code and an HMAC secret key. For testing, eSewa publishes sandbox credentials in its developer documentation (product code `EPAYTEST`). Take the sandbox secret from that documentation.
2. Set `ESEWA_PRODUCT_CODE` and `ESEWA_SECRET_KEY`, and leave `ESEWA_ENV` unset (sandbox). Restart the server.
3. Make sure `APP_URL` is right. The return URLs are `APP_URL/payment/esewa/success` and `APP_URL/payment/esewa/failure`.
4. Enable eSewa in Settings and make a sandbox test payment. Confirm that the order shows **Paid** only after verification, and that a tampered or failed return leaves it unpaid.
5. Only then set `ESEWA_ENV=production` with your live product code and secret.

**How it is verified:** the signed form is created on the server. On return, the server checks the HMAC-SHA256 signature of eSewa's response, and then calls eSewa's transaction-status API for the amount and reference before marking the payment PAID.

### 8.2 Khalti

1. Get a secret key from the Khalti merchant dashboard (test key for the sandbox, live key for production).
2. Set `KHALTI_SECRET_KEY`, and leave `KHALTI_ENV` unset (sandbox, `dev.khalti.com`). Restart the server.
3. The return URL is `APP_URL/payment/khalti/return`.
4. Enable Khalti in Settings, run a sandbox payment and check that the order becomes Paid only after verification. Then set `KHALTI_ENV=production` with the live key.

**How it is verified:** the server initiates the payment, and on return it calls Khalti's lookup API with the `pidx`, checking both the status and the amount (in paisa).

There are no webhooks. If a customer closes the browser before returning from the gateway, the payment stays **Pending** and its stock stays reserved, so finance must check it by hand. Automatic reconciliation is planned.

## 9. Email (SMTP)

Set `SMTP_HOST`, `SMTP_PORT` (587 is typical), `SMTP_USER`, `SMTP_PASS` and `MAIL_FROM`, using any SMTP provider. The outbox worker sends queued emails every 30 seconds and retries a failed one up to 5 times. Check delivery under **Admin → Notifications → Outbox**. Without SMTP, verification and reset emails are **not delivered** in production, so configure it before inviting real users.

## 10. Production checklist

Before any real customers or real money:

- [ ] `NODE_ENV=production`, a unique `JWT_SECRET` (32+ characters), and the correct `APP_URL` over HTTPS
- [ ] `AUTO_SEED` off and `ALLOW_DEMO_DATA_IN_PRODUCTION` unset; no `@byapari.test` demo accounts in the database
- [ ] First Super Admin created with `create-admin`; that password stored in a password manager
- [ ] Categories loaded (`init-catalog`); settings, policies, terms, privacy and returns text reviewed by the business owner (legal review recommended)
- [ ] SMTP configured and a test email received
- [ ] Each payment method to be used is tested end to end in sandbox, then switched to production keys and tested with a small real amount
- [ ] Persistent storage confirmed (redeploy and check that the data survives); daily backups set up (`data/` folder, or `gcloud firestore export`) and a restore tested once
- [ ] Only **one** API instance in local mode; `min-instances 1` on Cloud Run
- [ ] `npm audit` reviewed; see [SECURITY.md](SECURITY.md) for the known dependency advisories
- [ ] Full workflow test on the staging site (shopping, vendor, procurement, admin), following [TESTING_REPORT.md](TESTING_REPORT.md)
- [ ] Monitoring: uptime check on `/api/health`; server logs collected

## 11. Backups and restore

- **Local mode:** back up `DATA_FILE` and `UPLOAD_DIR` together, at least daily. To restore, stop the server, put both back, and start it again.
- **Firestore:** run `gcloud firestore export gs://<bucket>/backups/<date>` on a schedule, and turn on versioning for the Storage bucket.

## 12. Updating a running server

1. Back up the data (section 11).
2. Pull the new version (`git pull`, or a new release tag).
3. Run `npm ci --include=dev` and `npm run build`.
4. Restart the service. Start-up migrations are idempotent and never delete data.
5. Check that `/api/health` reports the new version, then spot-check sign-in, the shop and an order.

## 13. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| The server exits with "JWT_SECRET is too weak for production" | Set a real secret of at least 32 characters |
| The site loads but every API call fails with CORS errors | `APP_URL` does not exactly match the address in the browser (check https vs http, www, trailing slash) |
| "AUTO_SEED ignored in production" in the log | Expected on a real deployment. Run `init-catalog` and `create-admin` |
| A payment method cannot be enabled in Settings | Its gateway variables are not set, or it is not implemented (Fonepay, cards) |
| Data disappears after a redeploy | No persistent disk. Set `DATA_FILE` and `UPLOAD_DIR` to a mounted volume |
| Emails are not arriving | Check SMTP settings, then the outbox under Admin → Notifications |

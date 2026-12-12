# Put Byapari online, step by step

For v0.0.3. No earlier cloud experience is needed. Commands are for Windows PowerShell, run in the project folder.

> **Please read first.** v0.0.3 is a development (alpha) release. Use this guide to put up a **test site**. Firebase mode is written and its sign-in connection was checked with a fake key, but it has **never been run against a real Firebase project**, and eSewa, Khalti and email have never been tested with real accounts. Do not take real customers or real money until the [checklist](#part-7-before-real-customers) is finished.

## What the yellow bar means

> "Local development mode: data is stored in `data/db.json` and records labelled Sample data are demonstration records. Connect Firebase in .env for production."

| The bar says | What it means | What makes it go away |
|---|---|---|
| Local development mode | The site runs with test settings and one-click demo sign-in | `NODE_ENV=production` on the server, **or** connecting Firebase |
| Data is stored in `data/db.json` | All data is in one file on your computer | Firebase (Part 2), or a permanent disk on the host (Plan B) |
| Sample data | The shops, products and users are invented | Nothing to delete: a production site starts empty |

**You do not edit any code.** It is only settings. Never put the demo data on a public site: its password is published in the project.

## Choose a plan

| | **Plan A: Render + Firebase** (this guide) | **Plan B: Render with a disk** |
|---|---|---|
| Where the data is | Google Firebase | One file on the host's disk |
| Sign-in | Firebase (email and Google) | Byapari's own accounts |
| Accounts needed | GitHub, Google (with a payment card), Render | GitHub, Render |
| Tested so far | Connection only | Yes, this is the mode all automated tests use |
| Good for | The long-term setup | The quickest test site. Go to [Plan B](#plan-b-without-firebase) |

Render is one example of a host. Any host works if it can keep a Node.js program running all the time. **Vercel and Netlify do not work**, because Byapari has timers that close bids and send emails.

**Cost:** neither plan is completely free. You need a paid Render instance (free ones go to sleep, which stops the timers), and Firebase file storage needs the pay-as-you-go "Blaze" plan. Check current prices at [render.com/pricing](https://render.com/pricing) and [firebase.google.com/pricing](https://firebase.google.com/pricing).

---

## Part 1: Create the Firebase project

1. Open [console.firebase.google.com](https://console.firebase.google.com), sign in with Google and choose **Create a project**. Name it, for example, `byapari-test`. Google Analytics is not needed.
2. **Upgrade to Blaze.** In the project, choose **Upgrade** and add a billing account. Then set a **budget alert** (for example USD 10), so that you get an email if costs rise.
3. **Authentication → Get started → Sign-in method:** switch on **Email/Password**. Switch on **Google** too if you want that button to work.
4. **Firestore Database → Create database:**
   - Location: **asia-south1 (Mumbai)**, the closest to Nepal. It can **never be changed** later.
   - Choose **production mode**.
5. **Storage → Get started:** same location, production mode. Note the bucket name on the page, for example `byapari-test.firebasestorage.app`.
6. **Project settings (gear) → General → Your apps → Web (`</>`):** register an app called `byapari-web`, without Hosting. Note these values:

   | Firebase shows | You will use it as |
   |---|---|
   | `projectId` | `FIREBASE_PROJECT_ID` |
   | `storageBucket` (without `gs://`) | `FIREBASE_STORAGE_BUCKET` |
   | `apiKey` | `FIREBASE_WEB_API_KEY` |
   | `authDomain` | `FIREBASE_AUTH_DOMAIN` |
   | `appId` | `FIREBASE_WEB_APP_ID` |

7. **Project settings → Service accounts → Generate new private key.** A JSON file is downloaded.

   **This file is the master key to all your data.** Keep it outside the project folder, for example `C:\Users\<you>\Documents\byapari-keys\firebase.json`. Never email it, paste it in a chat or put it on GitHub. If it leaks, delete the key on the same page and make a new one.

## Part 2: Connect Firebase on your own computer

Do this before going online, because mistakes are easier to see here.

1. Check that `node -v` shows **22.12 or newer**. Older versions silently leave out the Firebase packages.
2. Make a settings file. If `server\.env` already exists, edit that one instead.

   ```powershell
   if (-not (Test-Path server\.env)) { Copy-Item .env.example server\.env }
   ```

3. Open `server\.env` in VS Code and fill in these lines with **your** values:

   ```ini
   NODE_ENV=development
   APP_URL=http://localhost:5173

   FIREBASE_PROJECT_ID=byapari-test
   FIREBASE_STORAGE_BUCKET=byapari-test.firebasestorage.app
   GOOGLE_APPLICATION_CREDENTIALS=C:/Users/<you>/Documents/byapari-keys/firebase.json

   FIREBASE_WEB_API_KEY=...
   FIREBASE_AUTH_DOMAIN=byapari-test.firebaseapp.com
   FIREBASE_WEB_APP_ID=...
   ```

   `server\.env` is never uploaded to GitHub.

4. In Firebase, open **Authentication → Settings → Authorized domains** and check that `localhost` is listed. Add it if not.
5. Upload the safety rules and the search index. The first command opens a browser for you to sign in.

   ```powershell
   npx firebase-tools login
   ```

   ```powershell
   npx firebase-tools deploy --only firestore,storage --project byapari-test
   ```

6. Load the standard categories:

   ```powershell
   npm run init-catalog
   ```

7. Start the site:

   ```powershell
   npm run dev
   ```

   The window must say `data: firebase, auth: firebase`. Open http://localhost:5173: the yellow bar is gone and the shop is empty. That is correct. Your old `data/db.json` is still there, but it is **not copied** to Firebase.

8. **Make yourself the administrator.** On the site choose **Register** and use your real email. Open the verification email from Firebase (look in spam too). Then stop the site with `Ctrl+C` and run:

   ```powershell
   $env:ADMIN_EMAIL = "you@example.com"; npm run create-admin; Remove-Item Env:ADMIN_EMAIL
   ```

   Start the site again, sign in and check that you have the **Admin** menu.

**To go back to local test data:** put `#` in front of the `FIREBASE_` and `GOOGLE_` lines in `server\.env` and restart.

## Part 3: Put the site on Render

1. Make sure the latest version is on GitHub.
2. Sign up at [render.com](https://render.com) with your GitHub account. Choose **New → Web Service** and pick the repository.
3. Fill in:

   | Field | Value |
   |---|---|
   | Region | Singapore |
   | Branch | `main` |
   | Root directory | leave empty |
   | Build command | `npm ci --include=dev && npm run build` |
   | Start command | `npm start` |
   | Instance type | The smallest **paid** one, not Free |
   | Health check path | `/api/health` |
   | Number of instances | 1. Never more |

   Keep `--include=dev` in the build command. Without it the server cannot start.

4. Under **Environment variables** add:

   | Name | Value |
   |---|---|
   | `NODE_VERSION` | `22` |
   | `NODE_ENV` | `production` |
   | `APP_URL` | `https://<your-service>.onrender.com`, with no `/` at the end |
   | `FIREBASE_PROJECT_ID` | as in Part 1 |
   | `FIREBASE_STORAGE_BUCKET` | as in Part 1 |
   | `FIREBASE_WEB_API_KEY` | as in Part 1 |
   | `FIREBASE_AUTH_DOMAIN` | as in Part 1 |
   | `FIREBASE_WEB_APP_ID` | as in Part 1 |
   | `FIREBASE_SERVICE_ACCOUNT_JSON` | Open the key file from step 7 in Notepad, copy **everything** and paste it here |

   Do **not** set `GOOGLE_APPLICATION_CREDENTIALS` here, and never set `ALLOW_DEMO_DATA_IN_PRODUCTION`.

5. Choose **Create Web Service** and wait for the build.
6. In Firebase, **Authentication → Settings → Authorized domains → Add domain**, add `<your-service>.onrender.com`. Without this, Google sign-in fails.

## Part 4: Check that it works

1. Open `https://<your-service>.onrender.com/api/health`. It must show `"ok":true`, `"dataMode":"firebase"` and `"authMode":"firebase"`.
2. Open the site: no yellow bar and no demo buttons on the sign-in page.
3. Sign in as administrator. Open **Admin → Settings** and set commission, delivery fees, VAT, support contacts, bank details and policies.
4. Go through one full round with test accounts:
   - [ ] register, verify the email, reset a password
   - [ ] a seller applies, uploads a document and you verify them
   - [ ] the seller adds a product with a picture and you approve it
   - [ ] a customer orders it with cash on delivery, and the seller delivers it
   - [ ] a customer posts a requirement, a seller quotes and the customer awards it
   - [ ] a coupon, a homepage banner and a seller advertisement
5. **Data check:** in Render choose **Manual Deploy → Restart service** and confirm that the order and the picture are still there.

If something fails, open **Logs** in Render and look for the last red lines. If a message says *"The query requires an index"*, open the link in that message and choose **Create**.

## Part 5: Use your own domain

1. Buy a domain, or register a free `.com.np` name at [register.com.np](https://register.com.np).
2. In Render: **Settings → Custom Domains → Add**. Enter the DNS records it shows at your domain provider. HTTPS is set up for you.
3. Change `APP_URL` in Render to the new address, for example `https://www.example.com.np`.
4. Add the new domain to Firebase's **Authorized domains** as well.

## Part 6: Email and online payment

Both are optional for a test site. Add the values in Render's environment variables.

- **Email** (order and bid notices): `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` from an email provider. Firebase sends the verification and password emails itself.
- **Cash on delivery and bank transfer** work without any account. Enable them in **Admin → Settings**.
- **eSewa and Khalti** need merchant accounts. Start with their **test** keys and follow [section 8 of the deployment guide](DEPLOYMENT_GUIDE.md#8-payment-gateways). Use live keys only after test payments pass.
- **Advertising** has no online payment. Finance staff record the money received.

## Part 7: Before real customers

- [ ] Everything in Part 4 passes on the online site
- [ ] **Backups on.** In the [Google Cloud console](https://console.cloud.google.com/firestore) open your database → **Disaster recovery** and schedule daily backups. Practise restoring once
- [ ] Budget alert set, and Firebase **Usage** checked after the first busy days. Byapari reads whole lists for some pages, so reads (and cost) grow with the number of products and visits
- [ ] Terms, privacy and returns text reviewed by a lawyer; invoice and VAT wording reviewed by an accountant
- [ ] Each payment method tested with the gateway's test account, then with one small real payment
- [ ] Strong administrator password, and 2-step verification on your Google, GitHub and Render accounts
- [ ] The service-account key exists only in your private folder and in Render
- [ ] An uptime monitor watches `/api/health`
- [ ] The rest of the [production checklist](DEPLOYMENT_GUIDE.md#10-production-checklist)

## Updating the site later

1. Test on your own computer, then run `npm run typecheck` and `npm test`.
2. Push to `main`. Render builds and restarts by itself. If the build fails, the old version keeps running.
3. Check `/api/health` for the new version number.
4. **If the new version is bad:** in Render choose **Events**, pick the last good deploy and **Rollback**.

## Plan B: without Firebase

Skip Parts 1 and 2. Do Part 3 with these differences:

1. Use only these environment variables:

   | Name | Value |
   |---|---|
   | `NODE_VERSION` | `22` |
   | `NODE_ENV` | `production` |
   | `APP_URL` | your Render address |
   | `JWT_SECRET` | a long random text (command below) |
   | `DATA_FILE` | `/var/data/db.json` |
   | `UPLOAD_DIR` | `/var/data/uploads` |

   ```powershell
   $b = New-Object byte[] 48; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b)
   ```

2. Under **Disks**, add a disk with the mount path `/var/data`. **Without a disk, all data is lost at every update.**
3. When it is running, open **Shell** in Render and run these. Choose your own password (12 or more characters, with letters and numbers).

   ```bash
   npm run init-catalog
   read -s ADMIN_PASSWORD && export ADMIN_PASSWORD
   ADMIN_EMAIL=you@example.com npm run create-admin
   ```

4. **Restart the service straight away**, before anyone uses the site. The running server keeps the data in memory and only sees the new administrator after a restart. If you cannot sign in afterwards, repeat steps 3 and 4.
5. Set up `SMTP_*`, because verification and password emails depend on it in this plan.

Continue with Part 4; `/api/health` shows `local` instead of `firebase`. Data does not move from Plan B to Firebase automatically.

## Common problems

| You see | Do this |
|---|---|
| Build or start fails with `tsx` not found | The build command must be `npm ci --include=dev && npm run build` |
| `Cannot find module '@google-cloud/firestore'` | Node is too old. Set `NODE_VERSION` to `22` |
| `JWT_SECRET must be set in production` | Plan A: a `FIREBASE_` value is missing. Plan B: set `JWT_SECRET` |
| `/api/health` says `local` although you set Firebase | `FIREBASE_PROJECT_ID` or `FIREBASE_SERVICE_ACCOUNT_JSON` is missing |
| Error about JSON at start | The service-account text was not pasted completely, from `{` to `}` |
| "This website address is not allowed in Firebase…" | Add the domain under Authentication → Settings → Authorized domains |
| Signed in, but no Admin menu | Run `create-admin` with the same email, then sign out and in |
| Picture upload fails | Storage is not switched on, or `FIREBASE_STORAGE_BUCKET` is wrong (no `gs://`) |
| The shop is empty | Normal on a new site. Run `init-catalog`, then add sellers and products |

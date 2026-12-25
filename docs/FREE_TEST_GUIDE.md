# Put Byapari online for free, for testing

For v4. Two free ways to let other people try Byapari from their own phone or computer. Neither is for real customers or real money: use [CLOUD_GUIDE.md](CLOUD_GUIDE.md) for that.

> **What "test site" means here.** These sites run with **demo data**. The demo accounts share a password that is published in the project's code, so anyone with the link can sign in as the demo administrator. Never put real customer details, real business documents or real passwords into a test site.

## Which way to choose

| | Way 1: Render free plan | Way 2: your own computer + a free tunnel |
|---|---|---|
| Cost | Free, usually no card needed | Free |
| Your computer must stay on | No | Yes |
| Address | Fixed, for example `byapari-test.onrender.com` | New random address each time you start it |
| Data | **Reset to fresh demo data** whenever the site sleeps or is updated | Kept between restarts |
| Speed | First visit after 15 minutes of quiet takes about a minute | Fast |
| New accounts can verify their email | **No** (see below) | Yes, with the on-screen verification link |
| Good for | Showing the demo to people any time | Testing new sign-ups, seller applications and bids with your team |

**Why new accounts cannot verify their email on Render's free plan:** Byapari sends email over SMTP, and Render's free plan blocks outgoing SMTP. In production mode the on-screen verification link is also hidden. New accounts can still shop, but cannot apply as a seller, quote or post requirements until their email is verified. Test those with the **demo accounts**, or use Way 2.

**Why not Firebase for free?** Firebase's free (Spark) plan no longer includes file storage: Firebase now needs the paid Blaze plan, with a card, before any file can be stored. Without it, product pictures and seller documents cannot be uploaded. Byapari's Firebase mode has also only had a first connection test so far. Leave Firebase for the real launch in [CLOUD_GUIDE.md](CLOUD_GUIDE.md).

## Way 1: Render free plan

### Before you start

Render builds what is on GitHub. Make sure your latest work is committed and pushed to `main`.

### Step 1: Make a secret key

Run this on your computer and copy the long line it prints. Keep it private.

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### Step 2: Create the web service

1. Sign up at [render.com](https://render.com) with your GitHub account.
2. Choose **New → Web Service** and pick the Byapari repository.
3. Fill in:

| Field | Value |
|---|---|
| Name | for example `byapari-test` (this becomes the address) |
| Region | Singapore (closest to Nepal) |
| Branch | `main` |
| Root directory | leave empty |
| Build command | `npm ci --include=dev && npm run build` |
| Start command | `npm start` |
| Instance type | **Free** |

4. Under **Environment variables** add:

| Name | Value |
|---|---|
| `NODE_VERSION` | `22` |
| `NODE_ENV` | `production` |
| `APP_URL` | `https://byapari-test.onrender.com` (your own name, no `/` at the end) |
| `JWT_SECRET` | the long line from Step 1 |
| `DATA_MODE` | `local` |
| `AUTO_SEED` | `true` |
| `ALLOW_DEMO_DATA_IN_PRODUCTION` | `true` |

Do **not** add any `FIREBASE_` values: with `DATA_MODE=local` Byapari keeps its data in a file on the server.

5. Choose **Create Web Service**. The first build takes about 5 to 10 minutes.
6. In **Settings**, set **Health check path** to `/api/health`.

### Step 3: Check it

1. Open `https://<your-name>.onrender.com/api/health`. It should show `"ok":true` and `"dataMode":"local"`. It also shows the version number, for example `4.0.0`.
2. Open the site. The sign-in page shows **demo sign-in** buttons for each role.
3. Try, with the demo accounts:
   - [ ] a customer buys with Cash on Delivery
   - [ ] a seller adds a product, and the admin approves it
   - [ ] a customer posts a requirement, a seller sends a quotation, and the customer awards it
   - [ ] a seller account uses the **Buyer | Seller** switch in the top bar
   - [ ] a picture and a document upload work (they disappear when the site next resets)

### Things to know

- **It sleeps.** After 15 minutes with no visitors the site stops. The next visit wakes it in about a minute.
- **It forgets.** Every sleep, restart or update loads fresh demo data. Anything testers added is gone. Tell your testers.
- **Updating:** push to `main` and Render rebuilds by itself.
- **Free hours:** Render gives a monthly allowance of free running hours; one test site normally stays inside it.

## Way 2: your own computer and a free Cloudflare tunnel

A tunnel gives your computer a public `https://` address for as long as it runs. Data stays on your computer, in a separate test file, so your own working data is not touched.

### Step 1: Install the tunnel program (once)

```powershell
winget install --id Cloudflare.cloudflared
```

Close and reopen PowerShell afterwards. No Cloudflare account is needed for this kind of tunnel.

### Step 2: Build Byapari

In the project folder (stop `npm run dev` first with `Ctrl+C`, because it uses port 4000):

```powershell
npm run build
```

### Step 3: Start the tunnel

In one PowerShell window:

```powershell
cloudflared tunnel --url http://localhost:4000
```

After a few seconds it prints an address like `https://some-random-words.trycloudflare.com`. Copy it and leave this window open.

### Step 4: Start Byapari with that address

In a **second** PowerShell window, in the project folder, put your address in the first line and run:

```powershell
$env:APP_URL = "https://some-random-words.trycloudflare.com"; $env:DATA_MODE = "local"; $env:DATA_FILE = "$PWD\data\online-test.json"; $env:UPLOAD_DIR = "$PWD\data\online-test-uploads"; npm start
```

The first time, it loads demo data into the new test file. Wait for `API ready on http://localhost:4000`, then open your address on your phone.

### What works here that Way 1 cannot do

- New accounts see a **verification link** on screen after registering, so they can verify, apply as a seller, quote and post requirements.
- Data is kept until you delete `data\online-test.json`.

### Things to know

- Testers can use the site only while both windows are open and your computer is awake and online.
- Each time you start the tunnel the address changes: repeat Steps 3 and 4 with the new address.
- This runs in development mode: demo sign-in buttons and verification links are visible to everyone with the address. Stop both windows (`Ctrl+C`) when you finish testing.
- To start again with fresh demo data, stop Byapari, delete `data\online-test.json` and the `data\online-test-uploads` folder, and start it again.

## Common problems

| You see | Do this |
|---|---|
| Render build fails with `tsx` not found | The build command must be `npm ci --include=dev && npm run build` |
| Render build fails with "out of memory" | Retry the deploy once; if it keeps failing, Way 2 or a paid instance is needed |
| Render site shows "Application error" or `JWT_SECRET must be set` | Check `JWT_SECRET` is set to the long line from Step 1 |
| No demo sign-in buttons on Render | `AUTO_SEED` and `ALLOW_DEMO_DATA_IN_PRODUCTION` must both be `true`; then choose **Manual Deploy → Restart** |
| Sign-in fails with a network or CORS error | `APP_URL` must be exactly the address in the browser, starting with `https://`, with no `/` at the end |
| New account cannot apply as a seller on Render | Expected on the free plan: email cannot be verified. Use a demo seller, or Way 2 |
| Way 2: `EADDRINUSE` port 4000 | Another copy of Byapari is running. Stop it, then start again |
| Way 2: the tunnel address shows an error page | Byapari is not running yet in the second window, or it stopped |
| Pictures disappeared (Render) | Expected: the free plan has no lasting disk, and the site reset |

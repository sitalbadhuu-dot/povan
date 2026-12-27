# Byapari

A marketplace for Nepal with two separate parts: a multi-vendor **shop**, and **reverse bidding**, where buyers post what they need and verified vendors send quotations. Still in development, not ready for real customers.

**Stack:** React, Vite and Tailwind (`web/`), Express and TypeScript (`server/`), shared types and rules (`shared/`), PostgreSQL, Docker.

## Run it

You need Docker, and Node.js 22.12+ for development. Create `.env` once, in Git Bash (it generates the passwords):

```bash
sh deploy/make-env.sh you@example.com "Your Name" http://localhost:8080
```

**Everything in Docker**, at http://localhost:8080. Sign in with your email and `SUPERADMIN_PASSWORD` from `.env`:

```bash
docker compose up -d --build
```

**Development**, with demo data, at http://localhost:5173:

```bash
npm install
npm run db:up
npm run dev
```

## Other commands

| Command | What it does |
|---|---|
| `npm test`, `npm run typecheck` | Run before committing |
| `npm run e2e` | Run before deploying. Buys, sells, bids and administers in a real browser (Edge or Chrome) on its own throwaway database, then lists what was tested and how it ended. Add `-- --headed` to watch |
| `npm run seed` | Empty the development database and reload demo data |
| `sh deploy/backup.sh` | Back up the Docker database and uploaded files |

Merging into `main` runs the tests and then updates the live site. If the new version does not start, the previous one is put back. To undo a change, revert it on `main`.

When something fails, look at **Admin > Error log**. If the site itself does not open, run `docker compose logs app`.

All settings are listed in [.env.example](.env.example).

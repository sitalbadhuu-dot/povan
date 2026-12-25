# Byapari: notes for Claude

- npm workspaces: `server/` (Express + TS via tsx), `web/` (React + Vite + Tailwind), `shared/` (types, zod schemas, roles, calc).
- `npm run dev` uses the database `byapari_dev` (demo data); the Docker site (:8080) uses `byapari`. Start PostgreSQL with `npm run db:up`.
- Before saying work is done: run `npm run typecheck` and `npm test`; add tests for new business rules. Set `TEST_DATABASE_URL` (name must contain "test") to run the tests on PostgreSQL.
- Database (`server/src/db/postgresStore.ts`): transaction callbacks can run more than once, so reset outside variables at their start. Compare records with `sameData()`, not `JSON.stringify`. Index new filter fields in `INDEXES`.
- Never commit `.env`, `data/` or `backups/`. Never push, tag or release without the owner's explicit OK in chat.
- Keep the repo lean: no reports, guides or changelogs. The README stays short; planning notes live in the owner's Google Doc.
- The server decides every permission, price, total and payment. Never trust browser payment success. Don't call eSewa, Khalti, SMTP or Firebase working unless configured and tested.
- New accounts are `PENDING` until an admin approves them. `membersGate` (`server/src/auth/auth.ts`) closes every API route to everyone else, except `OPEN_PATHS` (signing in) and `VISITOR_PATHS` (the public homepage; send only what a product card shows).
- Keep shopping and reverse bidding separate; admins cannot alter bids; UI English-only, Nepal-friendly. Don't delete user data: change its status instead.

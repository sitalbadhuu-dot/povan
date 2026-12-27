# Byapari: notes for Claude

- npm workspaces: `server/` (Express + TS via tsx), `web/` (React + Vite + Tailwind), `shared/` (types, zod schemas, roles, calc).
- `npm run dev` uses the database `byapari_dev` (demo data); the Docker site (:8080) uses `byapari`. Start PostgreSQL with `npm run db:up`.
- Before saying work is done: run `npm run typecheck` and `npm test`; add tests for new business rules. Set `TEST_DATABASE_URL` (name must contain "test") to run the tests on PostgreSQL.
- `npm run e2e` (folder `e2e/`) runs the main flows in a browser on the database `byapari_e2e`. When a page or rule in those flows changes, change the test with it.
- Database: real tables with typed columns and foreign keys, described in `server/src/db/tables.ts`. To add or change a field: its type, `tables.ts` (`.index()` if it is filtered on), and the next SQL file in `server/src/db/migrations/`; never edit a released migration. Save records after the ones they point to, or together in one transaction. Transaction callbacks can run more than once, so reset outside variables at their start. Compare records with `sameData()`, not `JSON.stringify`.
- Never commit `.env`, `data/` or `backups/`. Never push, tag or release without the owner's explicit OK in chat.
- Keep the repo lean: no reports, guides or changelogs. The README stays short; planning notes live in the owner's Google Doc.
- The server decides every permission, price, total and payment. Never trust browser payment success. Don't call eSewa, Khalti, SMTP or Firebase working unless configured and tested.
- New accounts are `PENDING` until an admin approves them. With a verified email they are customers meanwhile (no selling, no organizations); approved accounts work even with an unverified email, with a warning (`accessOf` in `shared/accounts.ts`). `membersGate` (`server/src/auth/auth.ts`) closes every API route to everyone else, except `OPEN_PATHS` (signing in) and `VISITOR_PATHS` (the public homepage; send only what a product card shows).
- The site reads in English or Nepali. Write texts in English in the code and add the Nepali to `web/src/i18n/ne.json` (a test lists what is missing). Saved values, server messages and emails stay English.
- Keep shopping and reverse bidding separate; admins cannot alter bids; UI Nepal-friendly. Don't delete user data: change its status instead.

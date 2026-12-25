# Byapari: notes for Claude

Read **`pocloudev0.01-summary.md`** first: it is the full handover (what was built, current status, decisions, rules, next steps). Then `README.md` and `docs/` (`docs/FILE_STRUCTURE.md` explains every file).

Essentials:
- npm workspaces: `server/` (Express + TS via tsx), `web/` (React + Vite + Tailwind), `shared/` (types, zod schemas, roles, calc).
- Commands: `npm install`, `npm run db:up` (PostgreSQL in Docker), `npm run dev` (web :5173, API :4000, database `byapari_dev`), `npm test`, `npm run typecheck`, `npm run build`, `npm run seed` (resets `byapari_dev`). Docker site: `docker compose up -d --build` (:8080, database `byapari`); see `docs/DOCKER_GUIDE.md`.
- Before saying work is done: run `npm run typecheck` and `npm test`; add tests for new business rules.
- Never commit `.env` or `data/`. Never push, tag or release without the owner's explicit OK in chat.
- Don't mark eSewa/Khalti/SMTP/Firebase as working unless configured and tested. Never trust browser payment success.
- Keep shopping and reverse bidding separate; admins cannot alter bids; UI English-only, Nepal-friendly.
- When you finish a meaningful piece of work, update `pocloudev0.01-summary.md` (history + status) and `docs/CHANGELOG.md`.

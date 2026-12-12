# Contributing to Byapari

Thank you for helping. Byapari is at an early stage (v0.0.1), so stability and correctness come before new features.

## Getting started

1. Install Node.js 22.12+ and Git.
2. Fork or clone the repository and run `npm install`.
3. Copy `.env.example` to `server/.env`. No changes are needed for local development.
4. Run `npm run dev`. Demo data and one-click demo sign-in are available locally.

## Workflow

1. Create a branch from `main`, named `feature/<short-name>` or `fix/<short-name>`.
2. Keep each change focused: one feature or fix per pull request.
3. Before pushing, run:

   ```powershell
   npm run typecheck
   ```

   ```powershell
   npm test
   ```

   ```powershell
   npm run build
   ```

4. Open a pull request and fill in the template. CI runs the same three commands.

## Rules for code changes

- **The server is the authority.** Every permission, price, total, status transition and payment decision must be enforced in `server/`. The web app may hide things, but it must never be the only check.
- **Add tests** in `server/test/` for every new business rule, permission or bug fix.
- **Validate input** with zod: shared schemas go in `shared/schemas.ts`, route-specific ones in the route file.
- **Never trust the browser for payments.** A payment becomes PAID only after server-side verification with the gateway, or a finance user's confirmation.
- **Keep shopping and procurement separate.** Do not let marketplace orders and requirements or bids create each other.
- **Do not add fake integrations.** If a gateway, courier or SMS provider is not really connected, the UI must say so.
- **Keep it Nepal-friendly and English-only:** NPR, Nepal phone and address formats.
- **Do not delete data.** Prefer status changes such as INACTIVE, CANCELLED or WITHDRAWN. Startup migrations must be idempotent.
- **Update the docs** when you change behaviour: `docs/API_DOCUMENTATION.md` for routes, `docs/DATABASE_SCHEMA.md` for fields, and `docs/CHANGELOG.md` under an "Unreleased" heading.

## Secrets

Never commit `.env` files, service-account JSON, private keys, real API keys or passwords. `.gitignore` covers the usual files; check `git status` before every commit. If a secret is committed by mistake, treat it as leaked: rotate it immediately, because removing it from history is not enough.

## Reporting bugs and security issues

- Bugs and feature requests: open a GitHub issue using the templates.
- Security problems: **do not** open a public issue. See [SECURITY.md](SECURITY.md).

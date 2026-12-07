## What this changes

## Why

## How it was tested
- [ ] `npm run typecheck` passes
- [ ] `npm test` passes (new tests added for new rules or fixes)
- [ ] `npm run build` passes
- [ ] Checked by hand in the browser (describe below, if relevant)

## Checklist
- [ ] Permissions and business rules are enforced on the server, not only in the UI
- [ ] No secrets, `.env` files or keys are included
- [ ] Shopping and procurement remain separate
- [ ] Docs updated (API / schema / user guide / changelog) where behaviour changed
- [ ] No existing data is deleted; migrations (if any) are idempotent

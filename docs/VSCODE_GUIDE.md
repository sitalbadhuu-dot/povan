# Working on Byapari in VS Code

A beginner's guide for Windows. You already have **VS Code**, **Node.js** (with npm) and **Git** installed.

## 1. Open the project

- In VS Code: **File → Open Folder…** → `C:\Users\lenovo\Documents\po vendoero`.
- Or from any terminal: `code "C:\Users\lenovo\Documents\po vendoero"`.
- If VS Code asks "Do you trust the authors of the files in this folder?", choose **Yes, I trust the authors** (it is your own project).

## 2. Install the recommended extensions

When the project opens, VS Code shows a pop-up offering the recommended extensions. Click **Install**. If you missed it: press `Ctrl+Shift+X`, type `@recommended`, and install each one under **Workspace Recommendations**.

| Extension | What it does for this project |
|---|---|
| **Tailwind CSS IntelliSense** | Autocompletes and previews the Tailwind classes used in every `.tsx` page |
| **Vitest** (Vitest Explorer) | Shows the 39 tests in the Testing panel (flask icon) so you can run one with a click |
| **Error Lens** | Shows TypeScript errors on the line itself, not only as a red squiggle |
| **Markdown Preview Mermaid Support** | Draws the diagrams in `docs/SYSTEM_ARCHITECTURE.md` in Markdown preview (`Ctrl+Shift+V`) |
| **DotENV** | Colours `.env` and `.env.example` files |

Not needed: TypeScript and Git support are built into VS Code. The project has no ESLint or Prettier setup, so don't turn on "Format on Save" with a formatter. It would rewrite whole files and make your Git changes hard to read.

## 3. First-time setup (once)

Open the built-in terminal: **Terminal → New Terminal** (or `` Ctrl+` ``). Then:

```powershell
npm install
```

Optional: create `server\.env` by copying `.env.example` if you want to change settings. The defaults work for local development without it. **Never commit `.env`**; it is already in `.gitignore`.

## 4. Everyday commands

Run these in the VS Code terminal, from the project folder:

| Command | What it does |
|---|---|
| `npm run dev` | Starts the API (port 4000) and the web app. Open **http://localhost:5173**. Code changes reload automatically. Stop with `Ctrl+C` |
| `npm run db:up` | Starts PostgreSQL in Docker (Docker Desktop must be running). Needed before `npm run dev` |
| `npm run seed` | Resets the development database. Deletes your local test orders |
| `npm test` | Runs the automated tests |
| `npm run typecheck` | Checks the TypeScript in server and web for errors |
| `npm run build` | Typecheck plus a production build of the web app |

Tip: the **NPM Scripts** section at the bottom of the Explorer sidebar lists these too; click ▶ to run one. If it is hidden, right-click the Explorer header and tick **NPM Scripts**.

If `npm run dev` fails with "port already in use", another copy is still running. Close the other terminal, or restart VS Code.

## 5. Where things are

| Folder | Contents |
|---|---|
| `web/src/pages/` | The screens (public shop, account, vendor, procurement, admin, finance) |
| `web/src/components/` | Shared UI pieces (buttons, layout, product cards) |
| `server/src/routes/` | The API endpoints, one file per area |
| `server/src/lib/` | Payments, email, PDFs, shared server logic |
| `shared/` | Types, validation rules, roles and price maths used by both sides |
| `server/test/` | The automated tests |
| `docs/` | Architecture, database, API, user and deployment guides |

Useful shortcuts: `Ctrl+P` open a file by name · `Ctrl+Shift+F` search all files · `F12` go to definition · `Shift+F12` find all uses · `F2` rename a symbol everywhere.

## 6. Saving your work with Git (Source Control panel)

1. Click the **Source Control** icon (branches symbol) on the left, or press `Ctrl+Shift+G`.
2. Review each changed file: click it to see what changed.
3. Type a short message, e.g. "Fix checkout wording", and click **Commit**. If asked "stage all changes?", choose **Yes**.
4. Click **Sync Changes** (or `git push` in the terminal) to upload to GitHub.

Before committing: run `npm test` and `npm run typecheck`, and make sure no `.env` file or `data/` file is in the list. They should never appear, because `.gitignore` excludes them.

Pushing to GitHub triggers the CI checks; see the repository's **Actions** tab.

## 7. Getting help

- Hover over any red squiggle to read the error; **Problems** panel: `Ctrl+Shift+M`.
- Project docs: start with [README.md](../README.md) and [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md).

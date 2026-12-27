# BookMate — Mandatory Release Gate & Agent Team Protocol

Every push and production deploy to `https://bookmate-il.vercel.app` MUST follow this release gate without exceptions. Never ship a "feature-only" spot check that skips core regressions.

## 1. Mandatory Pre-Push Local Gate
Before ANY `git commit` / `git push`:
1. Run `npm run verify:local` (`tsc --noEmit && vitest run`) — must exit `0` with all unit & API contract tests green.
2. Add or update unit tests covering any bug fix or new behavior (especially `gemini.ts`, `catalogs.ts`, `isbn.ts`, `api-routes.test.ts`).

## 2. Mandatory Post-Deploy Production Regression Gate
After EVERY `vercel deploy --prod --yes` (even for small UI or new feature changes):
1. Run `npm run verify:prod` (`node scripts/verify-prod.mjs`) against `https://bookmate-il.vercel.app`.
2. ALL 10 live checks MUST pass:
   - Home page HTTP 200 + `Permissions-Policy: camera=(self)` + Vercel Analytics CSP
   - `POST /api/recommend` with 32 rated books + explicit custom genre (`"מדע בדיוני"`) → HTTP 200, 100% on-genre
   - `POST /api/recommend` with 32 rated books + default mood (`"סוחף ומרתק"`) → HTTP 200
   - `GET /api/books/metadata` Hebrew-only page counts (`מוקף באידיוטים` = `277`, `המטופלת השקטה` = `336`, `עוזרת הבית 1` = `null`) + `cdn.booknet.co.il` covers
   - `GET /api/books/isbn` exact Israeli Danacode match (`0036200060278` → `המטופלת השקטה`, `336` pages), garbage Danacode rejection (`found: false`), invalid ISBN `400`
   - `GET /api/books/search` Hebrew autocomplete non-empty results
3. Confirm GitHub Actions CI (`CI` workflow on `main`) completed with `conclusion: success`.
4. For any UI feature or GitHub issue, verify the live UI in the browser on `https://bookmate-il.vercel.app` (including visual check) BEFORE closing the issue.
5. **Never auto-close GitHub Issues via `Fixes #N` / `Closes #N` in commit messages** before live production verification succeeds — reference `Ref #N` in commits, deploy, verify live (`verify:prod` + browser UI check), and only then close/report the issue.
6. Never declare a release "done" if ANY check in `verify:prod` or CI fails.

## 3. Agent Team Responsibilities
- **QA Engineer (Live Tester):** Mandatory on every production release — runs `npm run verify:prod` and inspects Vercel logs immediately on any 5xx.
- **Security & Performance Auditor:** Mandatory on any API route, auth, CSP/header, timeout budget, or rate-limit change.
- **Firestore Rules Author:** Mandatory specialist whenever `firestore.rules` is modified.
- **Mobile RTL UI/UX Designer:** Mandatory on any layout, typography, modal, or 390px iPhone/Android viewport change.
- **Bookworm Literary Critic:** Mandatory on any recommendation prompt, genre detection, series logic, or Hebrew catalog matching change.
- **Product & Project Manager (PM):** Synthesizes multi-agent audits into prioritized P1/P2 sprints.

## 4. Non-Negotiable Product Invariants
- **100% Free Tier:** Vercel Hobby, Firebase Spark, Gemini Free Tier, Google Books Free API.
- **Strict Hebrew-Only Page Counts:** Never guess page counts with AI and never fall back to English editions for `pages`.
- **Exact Barcode Verification:** Never return a fuzzy Booknet/Steimatzky result whose `productId`/SKU does not match the scanned Danacode.
- **Multi-Model AI Resilience:** Always maintain fast independent Flash + Lite fallbacks with guaranteed per-model timeout slices inside `maxDuration = 60`.

# Daily Expenses + Google Sheets Sync — Design

## Goals
1. Log daily expenses per month, tag by category, see a breakdown.
2. Sync app data to a Google Sheet (no database, no OAuth).

## 1. Daily expenses
- `budgetData.dailyExpenses: [{id, date:'YYYY-MM-DD', amount, category, note, paidBy}]`, per month (lives with the month's budget, so month navigator switches it).
- `paidBy`: `''`, `'spouse1'`, `'spouse2'`. Selector shown only when second person visible.
- `appState.expenseCategories: string[]` — global, editable. Defaults: Groceries, Dining, Gas, Shopping, Entertainment, Health, Other. `Other` cannot be deleted/renamed. Entries reference category by name; rename updates all entries in all months; delete reassigns entries to `Other`.
- New month rollover (`advanceOneMonth`, `normalizeAppState` auto-advance) resets `dailyExpenses` to `[]`, like `monthlyHistory`.
- UI card "Daily Expenses" (before Monthly Tracking): add form (date, amount, category, note, paid by), entry table sorted by date with inline edit + delete, category manager (`<details>`), breakdown list (category, total, % of spending) + doughnut chart, month total.
- Date input constrained to the viewed month; default today if inside month, else the 1st.
- Not in scope: receipts, bank import, per-line budget comparison.

## 2. Google Sheets sync (Apps Script web app)
- `apps-script/Code.gs`: user pastes into a Sheet, deploys as web app (Execute as me, access Anyone). `doGet` returns saved state JSON. `doPost` stores state JSON chunked across rows of a `Data` tab (cells cap at 50k chars) and rewrites an `Expenses` tab (Month, Date, Category, Amount, Note, Paid by) from rows the client supplies. Uses `LockService`.
- `sheets-sync.js` (new file, keeps `app.js` from growing): stores URL in localStorage; POST uses `Content-Type: text/plain` to avoid CORS preflight.
- `appState.updatedAt` (ms) set on every `saveData`. `localStorage['budget-sheet-synced-at']` = `updatedAt` of last state in sync with the Sheet.
- Push: debounced (2s) after `saveData`. Pull: on app load.
- Conflict rules on pull (remote R, local L, synced S):
  - R == S, L > S → push.
  - R > S, L == S → adopt remote.
  - R > S and L > S → confirm: OK = use Sheet version, Cancel = keep this device and overwrite Sheet.
  - Remote empty → push.
- UI: collapsible panel in header: URL field, Save & Test, Sync now, Disconnect, status line. Failures show in status, never block local saving.
- Existing local-file save and Export/Import remain.
- Security note (in setup doc): anyone with the URL can read/write. Treat as a password.

## 3. Testing
No test harness in repo. Verify in browser (Playwright/manual) with a mock endpoint for sync; node check of pure helpers where practical.

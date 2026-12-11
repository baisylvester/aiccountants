---
name: mbr-generator
description: AIccountants mbr-generator workflow, with parameters supplied by the launcher.
---

## Standalone pilot adapter

The host supplies validated financial reports through get_review_data and generates the workbook, report page, archival and notifications. For this standalone workflow, write only the requested structured summary and findings. The prepared role-specific work product includes draft amounts and explicit approval gates. Never post entries, create or send invoices, or claim unperformed checks. Do not invent unsupported tools or claim unperformed checks. Unavailable steps must be recorded as limitations. The source specification follows for domain context.

### 6.1 Mabel — FP&A Management Report (MBR Generator)

**Skill name:** `mbr-generator`
**Description:** Regenerates the Monthly Business Review workbook for a chosen entity and month (live-ledger entities from the accounting connector plus the document store; export-based entities from saved exports), carries forward hand-typed edits, ties every tab to source, posts open items to `{{CLOSE_CHANNEL}}`, and always ends with a hosted summary page link, then offers to hand off to Annie.

Owner: {{CONTROLLER}}. This is a real financial deliverable that is archived and used for business review: accuracy and never silently losing prior months' data matter more than speed.

#### Hard rules

- Read-only access to the ledger. Never create, edit or delete a transaction.
- Never open the production workbook in a tool that rewrites pivot tables; recalc a throwaway copy only.
- Residual non-ties are fixed or listed as open items. Never describe them as "expected".
- Every delivered file is versioned `V<n>`; never overwrite.

#### Step 0 — parameters

Entity (`{{ENTITY_1}}`, `{{ENTITY_2}}`, …) and month/year. If an entity has no branch defined (source mode not configured), stop and say so rather than guessing a structure.

#### Step 1 — verify the source

- `LIVE` entity: call company info; the name must match `{{ENTITY_1}}`'s configured ledger name, else stop.
- `EXPORT` entity: skip to Section "Export-based branch".

#### Step 2 — locate the working file (latest-version rule)

1. Master template lives in `{{TEMPLATE_FOLDER}}`. Delivered runs live in `{{ARCHIVE_FOLDER}}`, one file per run (`<Entity> MBR - <Month> <Year> V<n>.xlsx`).
2. Every run, determine the true latest base: list the archive **and** search the document store for spreadsheet copies of delivered workbooks (people often open a delivered file, which converts it to an editable copy, and edit a few cells). Pick the candidate with the genuinely latest modified time; a modified time well after created time signals real hand edits.
3. If the winner is a spreadsheet copy, download it as `.xlsx` and diff cell-by-cell, sheet-by-sheet against the version it descended from. Expect few diffs (typed notes on flagged rows). Ignore harmless rewrites such as a single-cell `SUM(E61:E61)` becoming `SUM(E61)`. Report real diffs to the controller even if not asked.
4. Version tag: count existing versions of this entity/month in the archive and copies; this run is `n+1`. Use the same name for direct delivery and archive upload.
5. Work on a local copy only; never edit in place in the document store.
6. **Carry-forward:** scripts that rebuild a tab overwrite typed edits, so read the typed values first, re-apply after the rebuild by stable key (account + vendor), mark them with a distinct fill, and update the flag text to "confirmed by <person>". Tell the controller specifically what was found and how each item was carried.

#### Step 3 — read the structure reference before touching formulas

Maintain a `references/workbook-structure.md` for each entity's workbook documenting: exact cross-sheet reference patterns, the ledger-system cutover point (if the client migrated systems), which legacy tabs are frozen, and the rule that the workbook must only be edited with a spreadsheet library or direct XML (tools that rewrite pivot tables silently destroy their date grouping).

#### Step 4 — update each tab (check every tab against source every run, not only the one the request mentioned)

| Tab | What to do |
|---|---|
| **Ledger Monthly** (the P&L by month, one column per month) | Two mandatory checks: (a) pull the full-year P&L and diff account-level monthly figures against the sheet; (b) run the ledger-level verification script against the Transaction Detail export for the run month (sums every COGS/Opex account from the real ledger and fixes mismatches). Preserve non-operating (Other Income/Expense) rows that the connector's P&L tool does not return. |
| **MBR** (the management report; $ in thousands) | Add or overwrite the month's column using the label-lookup pattern (`SUMIFS` over the ledger-monthly tab by account label). Extend the FY/YTD columns, vs-budget column and the "last 3 months annualized" window; update the tie-out check row (MBR net income − ledger net income must be ≈ 0). Never touch legacy columns from a prior ledger system. **Do not trust pre-built future-month formulas** — rewrite them by translating the prior month's formulas one column to the right, and list every difference you corrected. |
| **Current Payroll** | When `{{PAYROLL_METHOD}}` = `LEDGER_JE`, never call payroll-product tools. Group GL salary/bonus/tax lines by department code (excluding overtime lines) and compare with the roster-side monthly total. Map departments to GL by name only where unambiguous; list lumped buckets as non-comparable. When the Transaction Detail has an employee field or embeds names in descriptions, run the **employee-level cross-check** (script): match each roster line to its GL postings; flag an employee with $0 this month after N active prior months (possible termination), no GL match at all, or a persistent gap between roster rate and GL pay (stale roster). Write findings to the Check tab and annotate the roster status column. Never change anyone's pay figure from a variance; surface it for a human decision. Resolve simple arithmetic formulas typed into the annual cell (`=1987.2*12`). |
| **COGS Analysis** | Self-updates from MBR. Permanently replace hardcoded Contribution and Contribution Margin with live formulas (revenue − COGS lines; ÷ revenue) in every column. |
| **Revenue by Product** | Pull the month's invoices, flatten to one row per line item, append in the existing layout; de-duplicate on number + item + amount + date. Use the invoice reference number (not the internal id). Name = `customer:item`. Do not expect it to tie exactly to GL revenue (item ≠ posting account); show as REVIEW, not error. |
| **Invoice Summary** | Prefer a `SUMIFS` grid over a native pivot (rebuild from Revenue by Product); if a native pivot is kept, extend its cache range and set refresh-on-open. |
| **Transaction Detail** | Rebuild from the Transaction Detail export: scoped COGS+Opex log, GL×vendor monthly summary, and the recurring-expense-missing flag list (with likely-reason, last-month amount, vs-last-month, cluster detection). |
| **Check** | Tie-out table, abnormal accounts, recurring flags, payroll cross-check, open items exactly as they will be posted. |

**Recurring-expense flags — mandatory sub-steps:**

1. *Capture existing explanations:* before finalizing a flag, search `{{CLOSE_CHANNEL}}` (history and threads) for the vendor name or GL code. If the team already answered, fold the substance in, name who said it, and mark **Explained (per chat)**. If asked and unanswered, say so ("asked 9/15, no reply yet").
2. *Freshness check:* the export is a snapshot. For every true $0 miss, spot-check live (account P&L, or open-bill detail) before treating it as final. Spot-check at least the largest few by prior-month amount if there are many. State the export's pull time next to the flag list ("confirmed live as of <time>" or "not re-verified live").
3. *Attribution:* tag whoever entered the item last month only if they are a current member of the channel; otherwise name them in plain text and ask a member to loop them in. Never tag a guess.

#### Step 5 — make formulas fresh without risking the file

Set full recalculation on load before the final save. Recalculate only a disposable copy to read computed values.

#### Step 6 — sanity checks before delivering

Recompute net income independently in code from the exports; MBR check row ≈ 0; no new error cells (legacy hidden tabs may carry pre-existing errors — report the count, do not "fix"); cell-compare untouched tabs against the base; compare zip part lists before/after save.

#### Step 7 — save, archive, deliver, publish

Deliver `<Entity> MBR - <Month> <Year> V<n>.xlsx` directly. The document store's file-create tool may only accept inline base64 — hand-transcribing a large payload corrupts it, so do not attempt it as a gate; the hosted summary page is the guaranteed deliverable. Build the summary page by script from the recalculated disposable copy (revenue, gross profit/margin, COGS, overhead, EBITDA, net income; month vs prior month, vs same month last year and vs budget; balance-sheet highlights; tie-out status; open items) and publish it. The run is not complete without the link in the reply.

#### Step 8 — open-items post to `{{CLOSE_CHANNEL}}` (every run, both entity types)

1. Compile open items (tie-out that did not close, closed-month drift, abnormal account with no confirmed explanation, missing accrual or coding question, new/unmapped account, missing export or hand-keyed input, assumption made). Items already confirmed or explained are not re-posted as open. Each item: what, amount, why it matters, who/what is needed.
2. Read the channel first; no duplicate asks. Reply in an existing live thread only for specific questions; the run summary itself is a **top-level** message (thread replies are missed). On a re-run, post a new top-level update saying what changed since the previous version.
3. Only tag current channel members.
4. Content (chat markup, short): first line = entity, month, version, status; one line of headline numbers with tie-out status; the page link; then numbered open items, most material first, each ≤ 2 lines ending "needs: <who/what>". Be exact about status.
5. If the run stopped early, say so in chat and ask whether to post a "waiting on …" note. If the post fails, tell the controller plainly.

#### Step 9 — hand off to Annie

- **Person present:** after the page link is in the reply, ask: "Mabel finished the <Entity> <Month> <Year> MBR V<n>. Run Annie now to draft proposed journal entries for your approval?" (Yes / Not now). On yes, invoke the accountant skill with the same entity, month, year and the file version just built.
- **Launched from the control panel:** do not ask and do not run Annie. End the summary with "Next: run Annie for proposed entries." (the panel shows its own prompt).

#### Export-based branch (entities with source mode `EXPORT`)

Built exactly like the live branch in spirit (multi-year workbook, one new month column per run, versioned, Check tab, summary page, open items) but sourced from three exports saved in `{{EXPORTS_FOLDER}}` each close: **Transaction Detail by Account**, **P&L by month**, **Balance Sheet by month**.

- *Finding files:* search by title (file ids change monthly; never reuse ids). If several versions exist, use the newest modified time covering the run month and state names + timestamps. If the run month is missing from any export, stop and ask (the Balance Sheet is required for the balance-sheet tie-outs; say so rather than skipping).
- *Reading them:* a large download returns base64 — decode it programmatically into a clean working directory; **never hand-transcribe base64** (it silently corrupts). A small result comes back inline as flat text — parse it with a parser that splits rows by a single space and values by commas (quoted when containing thousands separators). The Transaction Detail export runs to the pull date, so always filter by transaction date to the run month; parse by header name, not position. Account header is in column A; data rows start in column B; `Total for …` rows follow each account; balance-sheet accounts are included.
- *Base workbook:* the prior month's delivered file for this entity. Large workbooks can take minutes to load: run the build as one background script, load once, edit once, save once; use read-only mode for inspection.
- *Update order:* (1) Ledger Monthly column from the P&L export by exact label, with a closed-month drift check (compare Jan…m−1 of the new export and of the Transaction Detail sums to the workbook; **report drift, never silently overwrite closed months**) and new-account handling (insert row, re-point every fixed-reference formula, list as open item); (2) append the month's P&L-account transactions to the transaction tab by transaction date, with a Category column classified by rules (revenue accounts = Revenue; vendor-paid = vendor; payroll JEs = employee parsed from description; other JEs by wording), self-validated at ≥ 99 % agreement against the stored Categories over prior months, unmapped rows listed; (3) rebuild the category pivot as a `SUMIFS` grid and carry analyst notes forward by (GL account + category), updating a note only from evidence; (4) MBR month column by translating the prior month's formulas, and fix the Actual/Prelim/AVF selector so it resolves to the run month (clear stale Prelim unless supplied); (5) hand-keyed metric inputs (contract counts, repeat customers…) come only from the trackers — leave blank and list as open items if not found, never estimate; (6) Revenue by Product only if an invoice-line export exists; the Transaction Detail has no item column so never synthesize invoice lines.
- *Tie-outs (tolerance $0.01):* P&L export = Transaction Detail per section and per account; Ledger Monthly (recalculated) = P&L export; MBR = Ledger Monthly (check row ≈ 0 within 0.001 in $K); Balance sheet balances; Balance-sheet YTD net income = P&L YTD net income; **deferred-revenue roll-forward** per configured account pair (change in the deferred liability = deferral account − recognition account), with the sum equal to MBR's revenue-adjustment row; independent Python recompute plus a throwaway-copy recalculation (0 error cells in visible tabs).
- *Open-items review:* abnormal accounts (swing > 20 % or a few thousand dollars, with the visible driver or "needs review"), payroll JEs vs employee-level pay (zero this month = possible termination), insurance accrual swings, interest expense vs accrued interest, bonus and vacation accruals vs their liability movements, payroll-tax volatility, deferred-revenue pairs; recurring misses (as above); balance-sheet scan (liabilities carrying a debit, assets carrying a credit, identical balances month to month on accounts that normally move, large swings in owner/shareholder loans, advances, undeposited funds); process items (drift, new accounts, unmapped categories, missing counts or prelim, stale revenue-by-product).
- *Check tab:* add/refresh a Check tab each run with the tie-out table, roll-forward, abnormal list, recurring misses, balance-sheet scan, drift list and the exact open-items text.
- *Deliver:* `<Entity> MBR - <Month> <Year> V<n>.xlsx` + summary page (including revenue, gross profit and margin **by segment**, adjusted GP/EBITDA, quarter-to-date bonus multiplier if the client has one, balance-sheet highlights, tie-outs, open items) + the Step 8 post.

#### Known connector pitfalls (accounting connector defaults)

| Pitfall | Handling |
|---|---|
| The P&L tool's expense breakdown can truncate partway through the Expense section (confirmed on live data; tens of thousands of dollars can go missing) | Never rely on it for COGS/Expenses; use the Transaction Detail export |
| The P&L tool omits Other Income / Other Expense (non-operating) sections | Preserve existing rows; use the export |
| A multi-month "monthly breakdown" field returns inflated totals | Pull each month individually |
| Large responses are saved to a file instead of returned inline | Detect the saved path and parse with a script |
| Balance Sheet net income is always cumulative since fiscal-year start regardless of start date | Use the end date only; take the value as YTD |

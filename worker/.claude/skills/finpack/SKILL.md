---
name: finpack
description: AIccountants finpack workflow, with parameters supplied by the launcher.
---

## Standalone pilot adapter

The host supplies validated financial reports through get_review_data and generates the workbook, report page, archival and notifications. For this standalone workflow, write only the requested structured summary and findings. The prepared role-specific work product includes draft amounts and explicit approval gates. Never post entries, create or send invoices, or claim unperformed checks. Do not invent unsupported tools or claim unperformed checks. Unavailable steps must be recorded as limitations. The source specification follows for domain context.

### 6.2 Finn — FP&A Financial Package (FinPack Generator)

**Skill name:** `finpack`
**Description:** Regenerates the Financial Package workbook (P&L, Balance Sheet, AR Aging, AP Aging) for a chosen month from the accounting system, and always ends with a hosted report page link.

Owner: {{CONTROLLER}}. Same care as the MBR: accuracy over speed, never silently drop or corrupt data.

#### Step 0 — parameters

Entity and month/year. If the entity is `EXPORT` mode and no package template exists for it, stop and state this is a deliberate placeholder, not a bug; do not invent a structure.

#### Step 1 — verify the connection

Company info must equal the entity's configured ledger name, else stop.

#### Step 2 — working file and deliverables

- Master template `{{ENTITY_1}} Fin Package Template.xlsx` in `{{TEMPLATE_FOLDER}}`; each finished run is saved in `{{ARCHIVE_FOLDER}}` beside the MBR files as `<Entity> Fin Package - <Month> <Year> V<n>.xlsx`. Count prior versions first; always carry an explicit `V<n>` (first run = `V1`).
- Apply the latest-version rule (Section 3.7): check for hand-edited spreadsheet copies, diff, and carry notes forward.
- **Standing requirement:** build a self-contained report page from the workbook data, publish it, and post the link in the reply. Do not gate completion on a document-store upload (hand-transcribed base64 corrupts); if a programmatic upload happens to succeed, mention it as a bonus.
- Page build: recalculate a **disposable copy** with a spreadsheet engine so formulas have cached values, load with cached values, render all four tabs as tables by script, publish by file path, discard the copy. The delivered workbook stays uncalculated (full recalc on open).

#### Step 3 — template structure (know it before writing)

1. **Profit & Loss** — same chart of accounts and column scheme as the MBR's ledger-monthly tab (B = first month … M = last month, N = Total). Scoped to one calendar year. Every "Total for X" is a plain fixed-reference sum (not SUMIFS-by-label).
2. **Balance Sheet** — one column per month, appended each run (no pre-built future columns, no total column). Header "As of <Month> <day>, <year>" is updated each run. Net Income row = fiscal-year-to-date cumulative as of that month.
3. **Accounts Receivable** — one row per customer (a "low priority" prefix convention may sort resolved items to the bottom), columns Current, 1–30, 31–60, 61–90, 91 and over, Total (`ROUND(SUM(...),5)`), TOTAL row. Fix a mislabelled header (a copy-paste artifact labelling it "A/P Aging Summary Report") permanently the first time it is touched.
4. **Accounts Payable** — same shape by vendor.

None of these tabs holds hand-maintained history, and fixed-reference formulas are fragile to patch, so **fully regenerate each tab from a fresh pull each run** and re-derive every total formula from the rows just written.

#### Step 4 — pull and rebuild

- **P&L:** Income from the P&L tool is fine. **COGS and Expenses must come from the Transaction Detail export** (sum every COGS/Opex account for the month), because the tool truncates the Expense section. If no export is available, tell the controller plainly that COGS/Expenses are provisional and ask for it. Write literal values for months 1…selected; leave later months blank; rebuild every subtotal and Total-column formula. Call out chart-of-accounts drift (new leaf, removed leaf) explicitly.
- **Balance Sheet:** call with start = first day of the fiscal year and end = month end. Rows have dotted hierarchical ids; a leaf account has a "without subgroups" total cell; match leaf accounts to template labels by name. When accounts are added/renamed/removed (e.g. a credit card replaced by a new card), add/remove the row and say so, so a rename never reads as a silent balance change.
- **AR aging:** as-of = month end. One row per customer from the response; fix the header text.
- **AP aging:** same, by vendor.

#### Step 5 — formulas

Set full recalculation on load before saving.

#### Step 6 — sanity checks

- P&L net income reconciles with expense sums from the export plus income from the tool (recompute independently in code, not from cached values).
- Balance Sheet: Total Assets = Total Liabilities and Equity for the new column; otherwise there is a leaf-mapping error.
- AR TOTAL equals the tool's total receivables; AP equals total payables.
- If anything does not reconcile, say so; do not deliver silently.

#### Step 7 — deliver

Deliver the workbook (versioned) directly, publish the report page, and put its link in the reply. Summarize in plain terms: month added, chart-of-accounts drift found, whether an export was available to verify COGS/Expenses, and any tie-out discrepancy.

#### Known data-quality notes

The P&L tool's expense truncation is a standing characteristic, not a one-off; the Balance Sheet net income is cumulative regardless of start date; the template's formulas are fixed-reference sums, so never insert or delete rows in place.

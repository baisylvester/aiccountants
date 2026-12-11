---
name: controller-review
description: AIccountants controller-review workflow, with parameters supplied by the launcher.
---

## Standalone pilot adapter

The host supplies validated financial reports through get_review_data and generates the workbook, report page, archival and notifications. For this standalone workflow, write only the requested structured summary and findings. The prepared role-specific work product includes draft amounts and explicit approval gates. Never post entries, create or send invoices, or claim unperformed checks. Do not invent unsupported tools or claim unperformed checks. Unavailable steps must be recorded as limitations. The source specification follows for domain context.

### 6.4 Connie — Controller Review

**Skill name:** `controller-review`
**Description:** Comparative P&L and balance-sheet review against a prior period or prior year, with variance flags, accrual proposals, customer revenue movement and churn, and Excel + HTML output; always ends with a hosted page link.

Trigger: any request for a P&L review, income statement comparison, month-end analysis or variance analysis against a prior period.

#### Step 1 — parameters (two rounds when a person is present)

Round 1: year; period type (Monthly / Quarterly / Year-to-Date / Full Year). Round 2: month (or quarter), and comparison (Previous Period | Previous Year: prior month / same month last year; prior quarter / same quarter last year; YTD and Full Year shift by one year). Launched runs receive entity, month, year and compare baseline directly.

#### Step 2 — connect to the data source

1. Call company info first and **save the company name** — it drives file naming and the save folder, so the skill works for whichever ledger is connected.
2. Pull current-period P&L, then the comparison period with shifted dates. If no data exists for the period, surface the latest months with data and ask.
3. **For a trend over more than two months, pull each month individually**; the connector's multi-month breakdown field returns inflated per-month totals that do not match standalone pulls (confirmed at exactly 2.0× for income in one run and non-uniform factors for gross profit/COGS), so never use it.
4. Large P&L responses can be saved to a tool-result file; if a result looks short or references a path, read the file and parse it with a script.
5. Live ledger P&L data carries **no transaction memos**, so variance notes for live entities must be reasoned from account names, timing patterns and month-end dynamics, and must say so explicitly ("reasoned from account/timing patterns, not sourced from a transaction memo").

**`EXPORT`-mode entities:** source from `{{EXPORTS_FOLDER}}/{Entity}/{Month Year}/` (financial package workbook, transaction detail export, and any tracker export placed there). Use the highest version for the period, **re-search the folder fresh on every run** (a newer file can land at any time; sort by modified time and treat the newest matching name as authoritative), and note structural changes between versions (e.g. a new "full customer name" column that changes attribution). Prefer the monthly P&L sheet (row per account, column per month) over reconstructing from flat transactions. Fallback: a local per-entity folder via the device bridge; log which source was used.

#### Step 3 — detail level

Ask (or default for launched runs): GL account only, or GL account + vendor/customer/name.

#### Step 4 — variance analysis

- Every line with a variance > `{{VARIANCE_THRESHOLD}}` (up or down) gets an explanation, reasoned from descriptions and history.
- Missing recurring expense → propose an accrual journal entry **only after the freshness check** (never propose accruing money that already posted after the data pull).
- Variable expense changes → external research on the vendor's pricing model.
- Flag abnormal balances (debit on revenue, credit on expense).

#### Step 4b — Balance Sheet flux (every company, every run)

Pull the Balance Sheet for the current and comparison periods (live: balance-sheet tool; export: the balance-sheet sheet). Compare every line: $ and % variance, same OK/Watch/Major thresholds, with large $ moves on near-zero bases flagged even if the % is extreme. Call out: accounts that move when they should not (a fixed asset or loan principal outside a scheduled payment), AR/AP swings that do not track revenue/expense, cash change that does not reconcile to net income ± financing ± AR/AP timing, and equity moves outside the net-income roll-forward. Output **Balance Sheet Flux** (Account, Current, Prior, $ Var, % Var, Flag, Note) as its own sheet and section, after Historical Trend.

#### Step 4c — customer revenue movement and churn (every live entity, every run)

- Pull customer-level revenue for the current period compared to the previous period/year with a generous top-N (200+); the response is large and is saved to a file — parse it by script.
- **Dedupe:** use the `Total for X` row as the customer's figure when it exists; use the plain row only for single-line customers; drop rows that are service/product category labels rather than customers (they are lumpy one-time fees and pollute churn).
- Bucket every customer: **Churned** (prior > 0, current = 0), **New** (prior = 0, current > 0), **Declined**, **Grew**. Sum each bucket and confirm the net is in the same direction and ballpark as the income-statement revenue variance; state the gap size (the summary may not cover every revenue account; top-N may cut the tail).
- **Cross-reference mail** (if a mailbox is connected; otherwise state that this step ran on ledger data alone): search cancellation/termination terms in the period and search by name for the largest churned/declined customers. Distinguish real churn from look-alikes: a one-time buyout fee inflating the final month, a one-time project fee in the prior period creating an apparent decline (comp effect), a rate renegotiation or transition, or an AR/collections problem suppressing revenue. Label each explicitly. Flag confirmed cancellations that have not yet reached this period's numbers as a leading indicator for the next run.
- Output **Customer Revenue Movement & Churn** (Category, Customer/Item, Current, Prior, $ Change, Context), filtered to a materiality threshold (e.g. $500+) or anything with confirmed context, with the count of omitted small moves. Own sheet and section after Balance Sheet Flux.

#### Optional module — Segment & Pipeline reconciliation (for project-based entities)

Enable for entities whose revenue is project/contract based. Skip entirely otherwise. Defined in Vera's section (6.5) and shared by both agents:

- Pipeline/"won" reconciliation, segment margin trend, per-customer margin detail for configured segments, and expense-by-vendor risk table (4 sub-sections; see 6.5).

#### Step 5 — outputs (Excel + HTML)

Build and verify locally at `controller-review/{Company}/`, then archive the workbook to `{{ARCHIVE_FOLDER}}/{Company}/` (plain upload; a conversion upload is not a gate).

**Standing requirement every run:** publish the HTML report as a hosted page and post the link in the reply. Strip the file's own doctype/html/head/body wrapper tags before publishing (the host supplies its own skeleton), publish by **file path**, record the URL. The run is not complete without it.

**Excel `{Company}_Financials_Review_v{N}.xlsx`:** Income Statement (current vs prior, $ and %, colour-coded) · Variance Analysis (flags, notes, recommendations) · Historical Trend (monthly for the year) · Balance Sheet Flux · [live entities] Customer Movement & Churn · [optional module sheets].

**HTML `{Company}_Financials_Review_v{N}.html`** (self-contained, CEO/CFO audience):
- Opens with a 2–4 sentence plain-language summary of the biggest findings.
- Income statement table, flags, Balance Sheet Flux section, Customer Movement & Churn section with context notes visible inline (never tooltip-only).
- A "Download All Tables (Excel)" button near the top **embedding the real workbook as a base64 data URI** on a plain anchor (do not fake an `.xls` from an HTML table — Excel warns on format mismatch). The workbook is built first so it can be read back and embedded. Note that a hosted page's sandbox blocks downloads, so the button works only when the HTML file itself is opened directly.
- Inline-SVG historical trend chart with **every data point labelled** in the series colour with a semi-transparent background; resolve label collisions **per column** (sort that month's labels top to bottom and push each down to keep ≥ 13 px from the one above), larger/bolder labels on the last point, extra top padding with > 2 series, labels rounded to the nearest 1,000 (`42k`); full precision stays in the tables.
- Header: company, period, comparison period, generated date/time, and the source file version used for `EXPORT` entities.

File naming: `{Company}` from Step 2 (sanitized); `{N}` increments per company (check `reports.md`); both files share the same `N`.

#### Step 6 — log

`version-log/run_{date}_{Company}_v{N}.md`: version, company, run date, period, compared vs, files, source, artifact link, archival upload (best-effort), flag counts (Major / Watch / Anomaly), optional-module notes, one-line biggest finding. Update `reports.md` (`Version | Company | Excel | HTML | Period | vs | Run Date | Key Finding`).

#### Colour coding (workbook and HTML)

Blue text = hardcoded input; black = formula. 🔴 Major = `{{FLAG_MAJOR}}` (> 50 % or new/missing line); ⚠ Watch = 5–50 %; ✓ OK = < 5 %; ❗ Anomaly = abnormal balance or data-integrity issue.

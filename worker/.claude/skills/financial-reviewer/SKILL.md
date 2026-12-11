---
name: financial-reviewer
description: AIccountants financial-reviewer workflow, with parameters supplied by the launcher.
---

## Standalone pilot adapter

The host supplies validated financial reports through get_review_data and generates the workbook, report page, archival and notifications. For this standalone workflow, write only the requested structured summary and findings. The prepared role-specific work product includes draft amounts and explicit approval gates. Never post entries, create or send invoices, or claim unperformed checks. Do not invent unsupported tools or claim unperformed checks. Unavailable steps must be recorded as limitations. The source specification follows for domain context.

### 6.5 Vera — Accounting Supervisor (Financial Reviewer)

**Skill name:** `financial-reviewer`
**Description:** Comparative income-statement review against a prior period or prior year: >5 % variance flags, accrual proposals for missing recurring expenses, abnormal-balance checks, a historical trend view, and an Excel + self-contained HTML report. Optional **Segment & Pipeline reconciliation module** for project-based entities.

Vera is the supervisor-level reviewer: the baseline review that Connie (6.4) extends with balance-sheet flux, customer churn and the hosted-page requirement. Use the same parameters, data-source rules (live vs export), thresholds and colour coding as Connie's Steps 1–3 and 6.

#### Core workflow

1. **Parameters** (two rounds): year, period type, month, comparison baseline.
2. **Source:** live pull via the accounting connector (company name captured for naming), or for `EXPORT` entities the per-entity folder (`{{CFO_ENTITIES_FOLDER}}/{Entity}/` or `{{EXPORTS_FOLDER}}`): the financial package workbook (highest version for the month) and transaction detail workbook; note the version used in the log.
3. **Detail level:** GL only, or GL + vendor/customer/name.
4. **Variance analysis:** every line > `{{VARIANCE_THRESHOLD}}` explained from descriptions and history; propose accruals for missing recurring expenses; research variable-expense vendors; flag abnormal balances.
5. **Outputs** at `financial-reviewer/{Company}/`:
   - `{Company}_Financials_Review_v{N}.xlsx` — Income Statement, Variance Analysis, Historical Trend (+ module sheets).
   - `{Company}_Financials_Review_v{N}.html` — plain-language summary, income statement table, flags, inline-SVG trend chart (no CDN), module sections.
   - Header includes company, period, comparison period, generated time, and for `EXPORT` entities the package version used.
6. **Log** to `version-log/` and `reports.md`.

#### Optional module — Segment & Pipeline reconciliation (project-based entities)

Enable per entity in the configuration; skip entirely for others. Configure: `{{SEGMENTS}}` (ordered list of revenue segments), `{{PIPELINE_SOURCE}}` (the "won projects" tracker), `{{DETAIL_SEGMENTS}}` (segments that get per-customer drill-down).

**M1. Pipeline ("won") reconciliation**
- Source priority: (1) an exported tracker copy in the entity's period folder; (2) the live tracker through a connected browser session (often blocked by a sign-in wall — do not expect it unattended); (3) the local fallback folder.
- The tracker is typically a wide multi-year sheet, one row per project, a column per segment. Filter to rows whose contract-signed or first-invoice date falls in the period.
- Match tracker project names to ledger customer:job names (strip the parent prefix, then exact → substring → token-overlap; say matching is automated and flagged rows need a spot-check). Compare **per segment** (a project can recognize revenue in several).
- Flag: won project with a start inside the period but no revenue in that segment; revenue differing > 10 % from the contracted value; revenue in a different month than the win/start date (a project signed late in the month with an invoice early next month is timing, not an error — check the invoice date first); revenue for a customer **absent from the whole tracker history** (recurring segments bill monthly for the life of a contract won earlier — search the full history before calling it untracked).
- Known limitation: very large tracker files (≈ 20 MB) can exceed the connector's 10 MB download limit and the text export can strip row breaks. Try the binary download each run, but if it fails with a size limit, stop retrying and document the diagnosis (size limit vs row stripping). Real fixes: a smaller current-period snapshot, or streaming via the storage provider's API outside the connector.
- If none of the sources are available, output a labelled **"not completed"** section with the specific diagnosis and what is needed — never skip silently.
- Output **Projects Won Reconciliation**: Project/Customer, Segment, Tracker Value, Matched Ledger Customer, Recorded Revenue, $ Variance, Flag, Note.

**M2. Segment margin analysis (month over month)**
- Segments in configured order. Revenue and directly attributable cost per month for every month available (a trend, not only the reviewed period). If cost is not broken out by segment, say so; never allocate by guesswork.
- $ margin and % margin per segment per month; flag margin swings > 10 points, negative margin, revenue with $0 cost (or the reverse), and a normally active segment going quiet.
- Output **Segment Margin Analysis**: row block per segment, columns = months, flag column per segment per month.

**M3. Customer-level margin detail (for `{{DETAIL_SEGMENTS}}`)**
Two formats because cost is tagged differently:
- *Segment with cost booked as journal entries (blank name on the cost side):* check the export's column headers first (columns such as Customer or Customer full name appear and disappear between exports; re-check every run). Prefer a clean Customer/full-name column (grouped by parent:job) over parsing descriptions; only when those are blank parse the customer/project from the description (strip date-range/contractor boilerplate, capture `(a.k.a. …)` aliases, normalize case/punctuation/roman numerals, match exact → alias → substring → token overlap). Bulk reversals with no project reference go to **"Unallocated — invoice reversal, no customer tag"**. One row per customer with Revenue, Expense, $ Margin and **Margin %** (always shown — a standing requirement; `n/a` literal when there is no revenue to divide by; highlight negative margin % red/pink). Union both sides' customer lists; flag every customer with revenue and no expense and every customer with expense and no revenue (expected majority, normal revenue/cost timing — say so unless a row also fails another check); also flag negative revenue, customers deviating sharply from their own trend, and unusually large unallocated reversals. Output **Customer Margin Detail — <Segment>**.
- *Segment where cost is not customer-tagged:* present per-customer **revenue** comparison (current vs prior, $ change) with anomaly flags (negative revenue, sharp deviations, appearing/disappearing without a contract-end reason, untagged month-end deferral/correction entries that break the tie-out for the customers they belong to), and say explicitly that no cost allocation was fabricated.

**Blank-name resolution chain (applies to every customer/vendor breakdown):** Name → full-customer-name column → Customer → Vendor → Employee → name parsed from the description (strip boilerplate such as "to record actual payroll…", "reverse of JE…", discard a remainder that is only a month/year) → only then a labelled `(unallocated — <reason>)` bucket. Report a figure as a true data gap only after exhausting every column and the description. Exception for the **Expense-by-Vendor** view: do not fall back to Employee (a payroll JE's employee is not vendor spend and fragments the list); stop at Vendor/description and group the rest as `(no vendor tagged)`. When the chain resolves something a prior version had as unallocated, say so explicitly in the log and the report note.

**M4. Expense by Vendor with risk flagging** (standing feature)
Jan-to-current trend of total spend by vendor/name. Columns: Vendor/Name, one per month, Current-vs-Prior $ and %, **Risk Flag**, **Risk Note**. Compare each vendor to **its own** history:
- *Missing-expense:* active in the prior months but ~$0 now — **Major** if active in ≥ 70 % of prior months (and ≥ 4), **Watch** if ≥ 40 % (and ≥ 3).
- *Over-expense:* current ≥ 75 % above the trailing-3-month average of active months and ≥ $500 increase = **Major**; ≥ 30 % and ≥ $250 = **Watch**.
- *New vendor:* no prior activity and current ≥ $500 = **New**. Otherwise **OK**.
- The `(no vendor tagged)` payroll-heavy bucket is flagged like others with an extra note that payroll timing (extra pay period, bonus run) must be ruled out before chasing it as a vendor issue.
- One-line controller-readable Risk Note for every non-OK flag with the triggering numbers.
- **Mandatory freshness check** on every Missing-expense flag before it is finalized or an accrual is proposed: the export is a snapshot and a "$0" line can have money posted hours later (one run saw a payroll line nearly double between the pull and the next morning). Spot-check each Major/Watch flag live (largest by trailing average first) and state the pull time next to the table.

Colour coding follows Section 6.4: 🔴 Major, ⚠ Watch, ✓ OK, ❗ Anomaly (also: pipeline mismatch, segment/customer margin anomaly, data-integrity issue such as an unallocated correcting entry), ❗ New for new vendors.

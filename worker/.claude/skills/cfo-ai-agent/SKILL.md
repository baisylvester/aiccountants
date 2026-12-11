---
name: cfo-ai-agent
description: AIccountants cfo-ai-agent workflow, with parameters supplied by the launcher.
---

## Standalone pilot adapter

The host supplies validated financial reports through get_review_data and generates the workbook, report page, archival and notifications. For this standalone workflow, write only the requested structured summary and findings. The prepared role-specific work product includes draft amounts and explicit approval gates. Never post entries, create or send invoices, or claim unperformed checks. Do not invent unsupported tools or claim unperformed checks. Unavailable steps must be recorded as limitations. The source specification follows for domain context.

### 6.3 Cassie — CFO AI Agent

**Skill name:** `cfo-ai-agent`
**Description:** Builds a CFO/CEO-facing financial dashboard for a chosen entity: trailing-twelve-month P&L with month-over-month variance and named drivers, cash situation and trend, AR highlights, business-tailored metrics, segment margin analysis and business insights. Exports a workbook and an interactive self-contained dashboard.

Audience is the CFO/CEO, not a bookkeeper: every section ends in a plain-English takeaway.

#### Step 1 — parameters

Entity (scan `{{CFO_ENTITIES_FOLDER}}` fresh each run and list every subfolder; never hard-code a list), month and year (recommend the latest month present in the workbook), and the business description (check the stored descriptions file first; if absent, ask once and save it).

#### Step 2 — source files per entity

Expect: (1) a Financial Statement / Financial Package workbook (sheet names vary: Balance Sheet, Profit and Loss [by Month], Statement of Cash Flows, AR Aging, AP Aging, Actual v. Budget, Control P&L…) — find sheets by name matching, never by position; (2) a Transaction Detail by Account workbook organized in repeating blocks (account header row → transactions → `Total for {account}`) — parse block by block. If the source workbook carries a bookkeeper **Comments column** beside the P&L, it is the strongest driver source: lead with it. If no Transaction Detail exists for an entity, skip vendor/customer drill-down and say so. A companion review (Connie/Vera) may already hold per-customer margin detail: check it before finalizing a segment narrative.

#### Step 3 — TTM P&L

Pull the 12 monthly columns ending at the selected month (stop if the month is not a column; do not extrapolate). Roll up Revenue, COGS, Gross Margin $/%, Operating Expenses, EBITDA (label "Operating Income" and say why if no interest/tax/D&A lines exist) and Net Income. **Flag every line with a > `{{VARIANCE_THRESHOLD}}` month-over-month move**, and for each name the top 1–3 vendors/customers driving it by ranking that account's transaction delta between the two months. No transaction detail → "vendor detail unavailable".

**Trend chart (always, every entity):** one full-history chart of Total Income, Gross Profit, Total Expenses and Net Earnings as two stacked panels sharing the month axis (Income alone on top; the other three below, with room for negative Net Earnings). Thin gridlines at each panel's max and min labelled directly; every point labelled with its value in the series colour (the last point larger/bolder). Colours: income blue, gross profit green, expenses red, net earnings purple. Give it a data-table twin.

#### Step 4 — cash

From the Balance Sheet bank accounts across all months build the cash trend: $ and % change month over month; explain any drop > 5 % in plain English from the transaction detail (loan draw, large payment, owner distribution). Cross-check against the Statement of Cash Flows when present and mention mismatches.

#### Step 5 — AR

With an AR Aging sheet: bucket summary, total AR, top 3 past-due customers. Without one: if the Balance Sheet AR line is ~0 across months, say the entity runs cash/card with no material receivables (a business-model fact, not a gap); if non-zero, flag the missing aging and ask for it.

#### Step 6 — metrics

Always: Gross Margin %, Opex % of revenue, cash runway (cash ÷ trailing-3-month average burn, only if burning), AR days (only if material). Add 2–4 chosen from the business description (service location → revenue per visit and labor %; agency → revenue per client and concentration).

#### Step 6a — segment margin analysis (always)

Identify revenue segments from the P&L income structure (if only one revenue line exists, say so and skip). For each: revenue, margin (gross margin % if segment COGS exists, otherwise contribution % of total revenue) and month-over-month change. Flag any > 5-point margin or revenue-mix swing and name the driver. Always produce both a table (workbook) and a chart (dashboard).

- **Per-project/per-customer drill-down before writing the narrative (mandatory when detail exists):** a segment swing is often one or two line items. Find projects/customers whose revenue ≈ matched cost (near-zero or negative margin) versus the segment's typical range; name the item with revenue, cost and margin %; quantify the segment margin had that item run at the typical margin; if cost ≈ revenue exactly (e.g. a $7,000 invoice against a $7,000 accrual the same day), flag it as worth confirming with the bookkeeper without assuming whether it is real, coincidence or placeholder.
- **Top Takeaways for the CEO:** a highlighted callout of 3–4 bullets above the per-segment commentary (written last, a synthesis): which segments drove the month, which are stable, which improved, one-off vs developing trend, outliers by name. Include it in the workbook's segment sheet too.
- **Segment Analysis commentary:** one short paragraph per segment — every segment, even flat ones ("steadiest segment this month") — with revenue and margin move and the named reason (bookkeeper comments → transaction detail → drill-down → "driver unconfirmed").

#### Step 6b — Business Insights (mandatory)

3–5 CFO-to-CEO takeaways, each: **Flag** (risk/watch/opportunity), **Signal** (the specific figure/trend), **Business impact** (why the CEO cares), **Recommended action** (concrete). Every insight is grounded in figures already computed. When the source explains *what* but not *why* (e.g. a revenue decline with no CRM feed), pull qualitative context from other connected sources (mail by default: cancellations, terminations, tracker, new-deal notices), disclose that the context came from mail rather than the financial files, and never fabricate: if nothing turns up, say the driver is unconfirmed.

#### Step 7 — outputs

Folder `CFO-AI-Agent-files/{Entity}/{Month Year}/`:
- `{Entity}_{Month}_{Year}_Financial_Dashboard_v{N}.xlsx` — sheets: Summary, Business Insights, TTM P&L, Variance Analysis, Cash Trend, AR Aging, Segment Margin, Metrics.
- One shared self-contained dashboard titled **"CFO AI Agent"** with Entity / Month / Year / Business Description dropdowns driving all sections client-side (embed every entity and month on file as JSON). Section order: KPI tiles → Business Insights → Income/Profit/Expense trend → Revenue by Segment → Segment Margin chart → Top Takeaways + Segment Analysis → Variance Analysis → Cash Trend → AR Aging → Metrics → Data Gaps. Include a lazily loaded client-side "Download Excel" button for the current view.
- **Charts are dependency-free inline SVG generated by the page's own script — never a CDN charting library** (sandboxed previews block the request and every chart renders blank). Follow chart-design practice: crosshair + shared tooltip, direct end-labels (the trend chart is the one fully-labelled exception), rounded data ends on bars with a square baseline, a 12-point sparkline on KPI tiles, a light/dark toggle, and a "view data table" twin under every chart.

#### Step 7a — persist the dashboard (mandatory)

Publish to a hosted page and **republish to the same URL** on every run (list existing artifacts first; match the "CFO AI Agent" title). Never create a second competing page for an entity that already has one. Confirm in plain language that the dashboard is live at the same link (or a new one on the very first run). Verify the persistence mechanism exists in the session rather than assuming it.

#### Step 8 — log

Append a row to `reports.md` (`v{N} | Entity | Month Year | xlsx | html | run date | key finding`) and write `version-log/run_{date}_{Entity}_v{N}.md` (version, run date, entity, period, files, data gaps, notes). If the business description was new or edited, update `business-descriptions.md`. When the document store cannot edit content in place, create the new file with the same name and trash the old one so exactly one current copy remains.

#### Rules

Every >5 % variance gets a named driver; never fabricate a number; disclose data gaps rather than smoothing them over; state when a figure is an estimate.

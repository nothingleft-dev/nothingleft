# Reports

Ten reports. Each is available as a chart in the UI **and** through the MCP
tool `run_report(name, params)`, which returns a markdown table plus the
underlying series — so an agent works from exactly the numbers the chart is
drawn from.

Report definitions live server-side. The UI and the MCP tool call the same
definition, so they cannot drift.

Every report is scoped by a [search query](./search-query-language.md), which
means any filter expressible in the search bar is expressible as a report
scope. Saved views can be used as report scopes directly.

## The ten

### 1. Issues per assignee

Distribution of issues across assignees.

- **Charts:** bar, pie
- **Params:** `projects[]`, `filter`, `include_unassigned`
- **Notes:** an issue with multiple assignees counts once per assignee; the
  total is stated so the arithmetic is not confusing.

### 2. Issues per project

Distribution across projects in an organisation.

- **Charts:** bar, pie
- **Params:** `org`, `filter`

### 3. Issues per arbitrary field

Distribution by any field — status, assignee, priority, type, sprint, tag, or
any custom field — across one or more projects.

- **Charts:** bar, pie
- **Params:** `field`, `projects[]`, `filter`
- **Notes:** when projects have renamed statuses, grouping by status offers a
  *group by category* toggle so cross-project totals stay meaningful.

### 4. Matrix report

Distribution across **two** fields at once — status × assignee, priority ×
type, or any two custom fields.

- **Charts:** matrix table (with cell heat), stacked bar
- **Params:** `row_field`, `column_field`, `projects[]`, `filter`
- **Notes:** cells link straight to the filtered issue list for that
  intersection.

### 5. Burndown

Remaining work across a sprint.

- **Chart:** line, with an ideal-trend reference line
- **Params:** `sprint`, `measure` (`story_points` | `issue_count` |
  `remaining_estimate`)
- **Source:** `sprint_snapshots`, written nightly. Reading a precomputed
  table rather than replaying the activity log makes the chart instant and
  keeps history accurate even after issues are edited.
- **Notes:** scope changes mid-sprint are shown as a distinct series, so
  "we finished nothing" and "they added 30 points on Tuesday" are
  distinguishable.

### 6. Average issue age

How long issues have been open, grouped by a field.

- **Chart:** bar
- **Params:** `projects[]`, `group_by`, `filter`, `unresolved_only`
- **Source:** `created_at` to `resolved_at`, or to now for open issues.

### 7. Time report

Total time spent on projects or sprints, against original estimates.

- **Charts:** table, bar
- **Params:** `projects[]` or `sprints[]`, `date_range`,
  `group_by` (`work_type` | `user` | `issue` | `project`)
- **Columns:** spent, original estimate, difference, percentage of total
- **Notes:** this is why `work_items.work_type_id` exists. Grouping by work
  type answers "how much of last month was investigation rather than
  implementation?"

### 8. Gantt chart

Timeline of issues with dependencies.

- **Chart:** timeline with dependency arrows
- **Params:** `project`, `filter`, `group_by` (`epic` | `assignee` | `none`)
- **Source:** `start_date` and `due_date` for bars; `depends` links for
  arrows.
- **Notes:** issues missing dates are listed separately rather than silently
  dropped — a Gantt that quietly omits half the work is worse than no Gantt.

### 9. Timesheet report

Per-day grid of logged time.

- **Chart:** table
- **Params:** `users[]`, `date_range`, `projects[]`
- **Layout:** users as rows, days as columns, totals on both axes; drill down
  to the individual work items in a cell.
- **Notes:** the date-range expansion in work-item entry (one row per working
  day) is what keeps this a simple grid rather than a range-overlap
  calculation.

### 10. Issue flow

Per person and period, how many issues hit each of the project's **measures** — Opened, Closed,
Rejected and Reopened unless the project defines its own — the count a QA lead otherwise
collects by hand each day.

- **Charts:** a stat row per measure, grouped bars over time (day, week or month), a sortable
  table of people
- **Params:** the scope (`q`, `view`, `projects`), the period (`period`, `from` + `to`, or
  `sprint`), `interval`, `users`
- **Source:** issue creation and the status changes in each issue's history, read when the
  report runs — no table of its own.
- **Notes:** each measure states its rule, so a reader can always find out what a figure
  counts. A project redefines its measures by its own statuses on its *Issue flow* settings tab.
  See [As built: Issue flow](#as-built-issue-flow-20-dec-2026).

## Implementation notes

- **Charting:** Recharts, using the shared colour palette so tag colours,
  status colours and chart series are one visual system in both light and
  dark mode.
- **Caching:** expensive reports cache in Redis with a short TTL. The key is
  the hash of **report name + canonical params + query AST + the caller's
  user id + the sorted set of project ids the caller may read + the per-org
  data version**. The user id is there because `me` and the user's timezone
  change the result; the readable-project set is there because two callers
  with the same query must never share a result one of them could not see.
  Permission scoping before aggregation protects the computation; this key
  protects the cache. Invalidated by org writes through the data version.
- **Export:** every report exports to CSV. The MCP tool returns the same data
  as markdown.
- **Permissions:** a report never reveals an issue the caller could not open
  directly. Scoping is applied before aggregation, not after.
- **Empty states:** a report with no data says what filter produced nothing
  and offers to widen it, rather than rendering an empty axis.

## As built in Phase 5 (API half, 27 Sep 2026)

Decided with the owner before building. The web half (`/reports`, `/reports/<report>`,
`/projects/PROJ/reports`, `/timesheets`) is a separate session.

### Routes

One route per report, each with its CSV twin, all `GET` and all *View reports* /
*Export report to CSV* (every role; a token needs `issues:read`):

| Report | Route | Parameters beyond the scope |
|---|---|---|
| Issues per assignee | `/v1/reports/issues-per-assignee` | `include_unassigned` (default true) |
| Issues per project | `/v1/reports/issues-per-project` | — |
| Issues per field | `/v1/reports/issues-per-field` | `field`, `by_category` |
| Matrix | `/v1/reports/matrix` | `row_field`, `column_field` |
| Burndown | `/v1/reports/burndown` | `project`, `sprint`, `measure` — no scope query |
| Average age | `/v1/reports/average-age` | `group_by` (a field or `none`), `unresolved_only` (default true) |
| Time | `/v1/reports/time` | `group_by`, the period |
| Gantt | `/v1/reports/gantt` | `project` (one), `group_by`, `q`, `view` |
| Timesheet | `/v1/reports/timesheet` | `users`, the period |
| Timesheet drill-down | `/v1/reports/timesheet/work-items` | `user`, the period, `limit`, `offset` |

`…/export.csv` exists for each of the nine (and for Issue flow, below). Shapes are the DTOs in
`packages/types/src/reports.ts` and `docs/openapi.yaml`.

- **Scope** is `q` (the search query language, `#{views}` included), `view` (a saved view by
  name, ANDed with `q`; an unknown one is `400 report.unknown_view` with the visible views) and
  `projects` (comma-separated keys; one the caller cannot read is `404`). The earlier `filter`
  parameter is `q`; the Time report's `sprints[]` is `sprint:` inside `q`, which already spans
  projects and checks names; `org` is the current organisation as everywhere.
- **One pipeline.** Every issue report runs through `search.context` → `compile` → the
  compiler's scoped predicate, and aggregates over that predicate
  (`packages/db/src/repositories/reports.repository.ts`). Grouping uses the list's own
  definition (`packages/db/src/search/issue-groups.ts`), so a report groups by
  `custom:<slug>` exactly as `group_by` does — empty label, "applies to the issue's type",
  statuses merged across projects by name.
- **Every group carries `query`**, the issue-list query for exactly the issues it counts (the
  scope plus the group's clause; a status category expands to its status names, a due bucket to
  its date range, an empty tag group to `has: -tag`). A matrix cell carries both clauses. Other
  has no query. The route tests check that each query's count equals the group's.
- **Empty results** answer `200` with `empty: {reason, message, filters}`. `message` comes
  from the catalogue, names the filter in the user's own words (*No issues match priority:
  Critical, in ACME.*) and never a request parameter; each filter carries the query without it
  (`widen_query`) or null when it is a parameter to drop (projects, period, people).
  Reasons: `no_issues`, `no_time`, `no_snapshots` (a sprint not yet started), `no_dates` (Gantt:
  issues exist, none has both dates).

### Series and limits

- **The API decides the series** (DESIGN-SYSTEM § 3.5). The eight largest groups get a slot
  1–8 (`--chart-N`), numbered in the field's own order — position for statuses, priorities,
  types and options, name for people, projects, tags and sprints — never by rank, so a colour
  follows its entity. The rest fold into Other. `palette` says what colours a chart: `series`,
  `label` (grouped by status: the statuses' own label colours), `category` (by category) or
  `project` (by project: each group's `hue`).
  A filter that removes a series between two others renumbers the ones after it; accepted.
- **A project is drawn in its own colour** (owner, 5 Nov 2026), on every report that groups by
  project: issues per project, issues per field, a matrix axis, average age and time. Each project
  group carries `hue`, its `avatar_color`. When projects in one result share a colour, the one
  created first keeps it and each later one takes the first hue in `PALETTE_HUES` (gray aside) no
  project in the result owns or wears, with `hue_adjusted: true`. Once every hue is worn the next
  clash is drawn **striped** (`hue_striped: true`): its own hue first, then the first hue nobody
  wears striped; past those 26 treatments it repeats its own striped hue and its name tells it
  apart. Stripes run at 45°, never the 135° of the cancelled hatch. Ordering by id means the choice
  never follows counts or sorting (`resolveProjectHues`), and a project gets its own colour back
  wherever the clash is filtered out. Project marks never change.
- **A person group carries `avatar_url`** - the assignee or person-field value's picture, as
  a `MemberRef` gives it; null for every other group and for Unassigned. Time rows by person
  carry it too.
- Limits: 500 groups per table (`truncated`), 50 × 50 matrix axes (the rest merge into an
  `other` group), 500 Gantt bars and 500 missing-dates issues, a 62-day timesheet, a 366-day
  time report, 200 named users, 100 named projects. Over a limit is `400` naming it.

### Counting

- **Multi-valued fields** (assignee, tag, multi-select, multi-user) count an issue once per
  value. `total_issues` is distinct, `total_counted` is the bars' sum and
  `multi_valued_issues` how many issues have more than one value — the MCP table states it
  (*12 issues; 3 have more than one value, so the groups add up to 15*). Shares are of
  `total_counted`, so a pie adds up to 100%.
- **Time's `other`** is what a chart folds: the rows without a series, which `rows` also lists,
  plus any beyond the 500 listed. The web lists every row and adds an *Other* row only for the
  ones beyond the 500, so nothing is counted twice.
- **Group by category** (`by_category=true`, status only) gives the five status categories,
  merged across projects; `by_category_available` is true when the projects in scope name their
  statuses differently, which is when the web offers the toggle.
- **Average age** runs from `created_at` to `resolved_at`, or to now while unresolved — an
  instant difference, so there is no timezone — in calendar days to one decimal. Unresolved
  issues only unless `unresolved_only=false`.
- **Time** sums `work_items.duration_minutes` with `work_date` in the period on the issues the
  scope matches, never `spent_minutes`. A project whose Spent time is a custom duration field
  changes nothing here — that field mirrors the same rollup. Grouped by `work_type`, `user`,
  `issue`, `project` or `attribute:<Name>` (a work item attribute, merged by name; unknown is
  `400 report.unknown_attribute` with the ones in scope). **The estimate** is the project's
  Estimation field where one is chosen, else the built-in, summed over the distinct issues that
  have time in the period, and only for issue and project groupings — an issue's estimate cannot
  be split between people or work types, so those rows show none. **Difference** is estimate −
  spent (negative is over); **share** is the row's spent over the total. `estimate_sources`
  names each project's source.
- **The period** is `from` + `to`, or `period` in the query language's date words (`Last
  week`, `This month`, `2026-09`, `2026-09-01 .. 2026-09-14`) resolved in the caller's timezone
  and the organisation's week; neither is This week.
- **Timesheet**: one row per author, one column per calendar day (`working_day` marks the
  organisation's working days), totals both ways. `users` absent is everyone with time in the
  period; a named user gets a row even when it is empty. Anyone's time on an issue the caller can
  read is visible (*Read work items*). A cell drills down through
  `/v1/reports/timesheet/work-items?user=&from=&to=` (a one-day period).
- **Gantt**: an issue with both a start date and a due date is a bar; one missing either goes
  in `missing` with its group, never dropped. `dependencies` are `depends` links between two
  drawn bars (`from` is the prerequisite); each bar also lists `depends_on` among the report's
  issues. `group_by`: `epic` is the nearest live ancestor — or the issue itself — whose type is
  named Epic, else *No epic*; `assignee` is the first assignee by username, else *Unassigned*;
  `none` is one group. Groups are ordered by their earliest start.
- **Burndown** reads `sprint_snapshots` (UTC days) and, for an active sprint, today's figures
  read live with the same SQL as the snapshot job (`sprintsRepository.liveFigures`), marked
  `live`. `measure`: `story_points` (default), `issue_count` or `remaining_estimate`
  (the project's Estimation field where chosen). Per day: `remaining`, `scope` (the committed
  total), `scope_added` (net change since the first stored snapshot — snapshots hold totals, so
  it is net, not added and removed separately), `completed`, and `ideal` — a straight line from
  the first snapshot's remaining to 0 on the planned end date, falling only on working days.
  Days with no snapshot are null, never interpolated. The axis runs from the start (or
  `started_at`) to the end or completion, at most 366 days.
  `sprint_snapshots.total_estimate_minutes` gives the remaining-estimate measure its scope line.
  A burndown takes no query: snapshots are whole-sprint.

### Cache

- The key is sha256 of the report name, the canonical parameters, the expanded query AST, the
  caller's id, **timezone and today** (they change `me`, date words and due buckets), the
  sorted readable-project ids, and the organisation's **data version**.
- **The data version is a Redis counter per organisation**, `report:v:{org}`. The access layer
  records every organisation a request resolves (AsyncLocalStorage); an `onSend` hook bumps
  each one on any `POST` / `PUT` / `PATCH` / `DELETE` except an idempotent replay
  (`@plugins/report-version`), before the response is written, so the caller's next read sees
  its own write. A refused write bumps too: it may have committed part of its work (a bulk
  update that fails part-way), and a needless bump costs one `MULTI` (`INCR` + `EXPIRE`). One
  hook covers every route present and future, and MCP writes, which arrive as REST calls. It is
  coarse — a star bumps it too, and `#Star` does affect queries — but it cannot be forgotten.
  Writes outside a request bump it themselves: the nightly `sprint.snapshot` job for each
  organisation it writes to, and `import.csv` at most once a second while it creates issues and
  again whenever a run ends.
- **The counter expires seven days after its last bump or report read**: a bump is `INCR` and
  `EXPIRE` in one `MULTI`, and a report reads it with `GETEX … EX`. It therefore lapses only
  after seven days with no write and no report read, when no result keyed by it can be live,
  so restarting from `0` cannot land on a cached result. Expiring on bumps alone would not be
  safe: a counter that lapsed while its results were still read would restart at a value those
  results are keyed by.
- **TTL five minutes**, which bounds how stale "now" can be in the age report.
- **Redis down means no cache**: a failed read, write or version read computes and serves the
  report, never an error. A failed bump is swallowed too, so a read that reaches Redis after it
  can serve a result computed before the write, for at most one result TTL. The CSV reads the
  same cached result as the JSON.

### CSV

The same figures as the JSON; headers are snake_case ids, durations read `1w 1d 1h 1m` with the
organisation's calendar, and a closing `Total` row where the report has totals:

| Report | Columns |
|---|---|
| Distribution | `label, value, issues, share` |
| Matrix | the row field, one column per column value, `total` |
| Burndown | `date, remaining, ideal, scope, scope_added, completed, live` |
| Average age | `group, value, issues, average_age_days, oldest_days, oldest` |
| Time | `group, value, spent, spent_minutes, estimate, estimate_minutes, difference, difference_minutes, share` |
| Gantt | `key, title, group, start_date, due_date, status, assignees, depends_on, scheduled` (missing dates follow, `scheduled` false) |
| Timesheet | `user, username, <each date>, total, total_minutes` |
| Issue flow | `user, username, <each measure name in snake_case>, <rated measure>_count, <rated measure>_of, <rated measure>_rate`; rate cells empty where the report shows none |

A number keeps its sign; formula-leading text is quoted, as in every CSV.

### MCP

`run_report` with flat arguments — `report` plus the report's own parameters (`query`, `view`,
`projects`, `project`, `field`, `row_field`, `column_field`, `by_category`,
`include_unassigned`, `unresolved_only`, `group_by`, `sprint`, `measure`, `period`, `from`,
`to`, `users`, `user`) — so the kernel validates each and the generated reference lists them;
an argument that does not apply to the chosen report is refused by name with the ones that do.
It answers with the scope line, the table (the CSV's columns), the series the chart uses, the
totals statement, or the empty message with what to drop. `get_time_summary` is folded in:
`run_report` with `report: time` is the same data. No `report://` resource (a URI carrying
parameters is a worse `run_report`) and no new prompt (`standup-summary` and `sprint-report`
already cover time and burndown).

### Analytics

`report_viewed` (`report`, `via`, `empty`, `cached`, `group_count`, `project_count`) once per
user per report per UTC day, and `report_exported` (`report`, `via`) on every CSV — ids, enums
and counts only.

## As built in Phase 5 (web half, 27 Sep 2026)

Proposed to the owner before building; the visual choices were picked from rendered options. These are the decisions:

### Where they live

- `/reports` lists the reports as rows in three groups — *Issues*, *Sprints and schedule*, *Time* —
  each with its one-line description. `/projects/PROJ/reports` is the same list scoped to the
  project (without *Issues per project*): its links carry `?projects=PROJ`, or `?project=PROJ`
  for Burndown and Gantt, and the Burndown row names the active sprint and its days left. A
  report opened from a project is still `/reports/<report>?…`; there are no nested report
  routes.
- **Reports** and **Timesheets** sit in the sidebar's personal section; the project navigation
  already had *Reports*. `g r` opens the project's reports inside a project, else `/reports`.
- **`/timesheets` is the one timesheet page.** `/reports/timesheet?…` redirects to it with the
  same parameters. It shows the viewer (`users` absent means `me`) and This week; *Everyone* is
  `users=*`, which no username can be.

### The page

- Header: the report's name, *Updated 8:48pm* (`generated_at`, with the zone in the tooltip), a
  refresh button that refetches (the cache is keyed by the organisation's data version, so a
  refetch after a change recomputes), and **Export CSV**, disabled while the report is empty or
  failed.
- The scope row: the issue list's query bar (autocomplete, the at-fault span underlined, no
  *Save view*), then **Saved view**, **Projects** and the report's own pickers in one wrapping
  row, with the display toggles on the right. Burndown takes no query; Gantt takes one project.
  The project pickers show each project's mark, in the list and on the trigger.
- A sentence under the pickers says what the figures cover: *242 issues in Partner Portal,
  Mobile app. 25 have more than one assignee, so the counts add up to 267 assignee entries.*
  With no projects picked it says so - *in all 3 projects you can open (A, B, C)* - rather than
  listing names the picker does not show.
- Every chart has its numbers beside it: a bar chart is one table of name, bar, figure and share
  (`BarTable`), so names are listed once; the pie, line and matrix charts keep a table under or
  beside them. Every label, count and cell links to the issue list for its `query`. Other is
  plain text. People carry their avatar wherever a person is named - table rows (24 px), chart
  axis labels, legends and tooltips (16 px), matrix headers and the timesheet's people picker;
  Unassigned is the dashed ring. Projects carry their mark and colour.
- **Units.** Durations read `1w 1d 1h` by default, or in working days or hours (`unit=days`,
  `unit=hours`) on the time report and the remaining-estimate burndown; a line states the working
  day and week behind `d` and `w`.
- **URL.** Parameters carry the API's names and are left out at their defaults, so the
  address is the request. UI-only parameters: `chart=pie` and `sort=name` (distribution),
  `unit` (time, burndown), `chart=stacked` and `cells=length` (matrix), `zoom=month` (Gantt),
  `issue=KEY` (the Gantt's issue modal).
  Committing a query pushes a history entry; a picker replaces it.
- **Refetch** keeps the previous figures on screen at 60 % opacity. Report pages never poll.
- Burndown and Gantt without a project in the address take the last project visited, else
  the first, and write it into the address.

### States

- **Loading**: a skeleton shaped like the report (bars, grid, line, timeline, sheet).
- **Empty**: the API's `message` verbatim, then one button per filter: a clause is *Drop
  priority: Critical* (`q` = `widen_query`), a view drops `view`, projects is *Every project*,
  people is *Everyone*, `unresolved_only` is *Include resolved issues*. A **period** is
  widened by a longer one — *This month*, *This year* — because dropping it means This week
  again. The Gantt's `no_dates` shows the message above its missing-dates list, and its CSV
  stays available because it lists them. A sprint not yet started (`no_snapshots`) links to its
  backlog: *Start it from the backlog*. The scope sentence is left out while a report is empty.
- **400 on `q`**: the query bar's own error, and *Fix the query to see the report.* in the body. **400 on any other parameter** and **404**: an
  inline alert with the message and each `valid_values` entry as a chip that sets that
  parameter (a sprint chip becomes `PROJ/<name>`); a 404 on projects adds *Every project*.
- **Anything else**: *The report could not be loaded.* with the message and *Try again*.

### Charts

Recharts, painted from `markPaint` (`apps/web/lib/reports/colors.ts`): `--chart-N` for a
series, the status's `--label-*-solid` for `palette: label`, the category colours of the status
strip for `category`, `--border-strong` for Other; cancelled hatched, backlog faded. Text is
always a text token. Bars are at most 20 px with a 4 px rounded end; tooltips lead with the value.

- **Distribution**: a bar table, largest first (**Most first | A–Z**; A–Z is the API's order),
  or a donut with the counted total in the middle - *issues*, or *assignee entries* when an issue
  can count more than once - whose groups without a series merge into one *Other* slice while
  the table beside it lists everyone. Bars are neutral ink for the `series` palette (the names
  say who; colour is kept for status, category and project). Issues per assignee leads with a
  stat row: issues, (assignee entries,) people assigned, and Unassigned with its share, linked
  to the list. A closing line says the report counts issues, not effort. *Statuses |
  Categories* appears for status when `by_category_available`. *Include unassigned* is a switch.
- **Matrix**: **Table | Stacked**. The table has sticky row headers, totals both ways, blank
  zero cells, and two cell styles the viewer picks (owner, 27 Sep 2026): **Shade** — five grey
  steps mixed from the text colour into the surface (`--heat-1…5`), capped so ink clears 4.5:1
  on every step in both themes — and **Length**, a hairline bar under each count proportional to
  the largest cell. Rows and columns swap with one button.
- **Burndown**: a sentence against the plan (the latest recorded day's remaining against its
  ideal: on plan within 5 % of the starting scope, else behind - amber - or ahead, by how much),
  a stat row of remaining · completed · scope change since the start (amber when non-zero),
  then *committed at the start* and the days left, finished, or how long ago it passed its end
  date. Remaining (`--chart-1`, 2.5 px, dots, the live day hollow, its latest figure labelled),
  Scope (`--chart-2`, 1.5 px, stepped) and Ideal (`--chart-ideal`, 2 px, dashed);
  non-working days `--chart-off-day`, quieter than
  the lines; a dotted *Today* rule on the live day (the snapshots' own day, which the viewer's
  calendar can be one off); gaps where a day has no figure; and a *Daily figures* table on
  request, whose scope change and completed are to date. Duration ticks are round in the unit
  read: whole weeks past five weeks.
- **Average age**: bars of the average with an ink rule at the overall average; the table names
  each group's oldest issue.
- **Time**: a bar table of spent time, largest first; people with their avatar, projects in
  their colour, everything else neutral. Estimate and Difference appear only for issue and
  project groupings; an issue with no estimate reads *No estimate*, and Difference is signed,
  over the estimate in `--danger-fg`. The footnotes name each project's estimate source or say
  why a person or work type has none, state the working calendar, and say that logged time is
  not a measure of how well anyone worked.
- **Gantt** (not Recharts): issues on the left, the timeline on the right in **Days | Weeks**,
  non-working days shaded, a *Today* rule, group bands linking to their list. Bars are neutral
  with the status category on a 4 px left edge (owner's pick, 27 Sep 2026), cancelled hatched,
  and a red end cap when an unresolved issue is past its due date. A dependency is an elbow
  arrow from the prerequisite's end to the dependent's start, red when the dependent starts
  before its prerequisite ends; hovering a bar lights its arrows. A bar or title opens the issue
  modal. **The missing-dates list is always drawn** under the timeline, with each issue's group,
  status and which date it lacks.
- **Timesheet**: a sticky person column and total column, weekday and date headings,
  non-working days tinted, blank zero cells (a sheet of `--` is noise), totals both ways; a
  month opens scrolled to today. A cell,
  or a person's total, opens a popover with its time entries, 50 at a time.

## As built: Issue flow (20 Dec 2026)

Agreed with the owner on 19 Dec 2026. The tenth report: per person and period, how many issues hit
each **measure**. The common names for this are *created vs resolved* and *defect inflow and
outflow*. It reads the existing history at query time (no transitions table and no nightly
snapshot), so it works on all past history and a setup change applies to past periods too.

### Measures

A project has one to eight ordered measures (`issue_flow_measures`, [data-model.md](./data-model.md)).
Each has a `name` (unique in the project ignoring case, at most 40 characters), a `color` (a palette
hue name) and:

- `event`: `created` (the issue is created) or `status` (the issue moves into a status);
- `into`: for a status measure, one or more of the project's statuses;
- `from`: optional; the move counts only when the old status is one of these;
- `credit`: `actor` (who moved it), `created_by`, `assignee`, or a `user` / `multi_user` custom
  field of the project by slug. `actor` on a created measure is the creator;
- `show_rate`: for a status measure, also show a rate (below). Refused when the project has no
  created measure.

At most one measure counts created issues; it is the base of every rate. **A move between two
statuses that are both in a measure's `into` counts nothing**: Fixed → Closed when both are in
Closed's `into` is not a new close. A created measure counts issues; a status measure counts
moves, so an issue closed, reopened and closed again in the period is two closes. Each measure
also reports how many distinct issues are behind it.

**The defaults.** A project with no saved measures uses these, resolved from its statuses'
categories when the report runs, so a new Done status counts as Closed with no setup:

| Measure | Colour | Rule | Credit |
|---|---|---|---|
| Opened | `blue` | created | `created_by` |
| Closed | `green` | into any Done status | `actor` |
| Rejected | `gray` | into any Cancelled status | `actor` |
| Reopened | `orange` | from any Done or Cancelled status into any Backlog, Unstarted or Started status | `actor` |

No default shows a rate. Rejected stays neutral (owner, 19 Dec 2026): the built-in Cancelled
statuses include Won't fix and Obsolete, which say nothing about the quality of a report, so
crediting them to the creator with a rate would blame testers for product decisions. A project
that wants *whose reports get rejected* points Rejected at its own statuses, credits it to the
creator and turns the rate on. Saving the defaults explicitly keeps the status lists as they are
that day; resetting deletes the project's rows and the measures follow the categories again.

**Setup changes.** Saving replaces the project's whole list in one transaction. A deleted status
drops out of every measure; a status measure left with no `into` counts nothing, and settings and
the report flag it. A measure whose last `from` status is deleted loses its `into` too, so it
counts nothing rather than widening to a move from any status. Deleting a custom field a measure
credits is refused (`409 custom_field.used_by_issue_flow`, naming the measure); archiving it is
allowed and it keeps crediting. Saving and resetting are *Manage statuses, priorities, types,
work types* ([permissions.md](./permissions.md)) and land in the audit log as a schema change.

### Counting

- **Opened events** are the issue's `created_at` and `created_by`. **Status events** are
  `issue_activity` rows with `kind = 'field_changed'` and `field = 'status'`: the row's time is the
  event's time and its actor is the actor. A row with no actor (an automation, a git closing word)
  is credited to the **System** row.
- **Matching is by status name**, ignoring case, against the current statuses of the issue's
  current project. A status row in the period whose new **or** old name matches no current status
  is **unrecognised**: never counted, reported as `unrecognised.count` with up to ten names. It
  covers past renames, and it means that deleting a status and moving its issues, which writes
  one row per issue in the admin's name, does not credit the admin with hundreds of closes.
  Unrecognised rows ignore the people filter.
- **The history's own rules apply.** A change its author made again within five minutes updates
  the same entry, so Fixed → Closed → Reopen inside five minutes is one move, Fixed → Reopen; a
  change undone within five minutes is not in the history at all.
- **Caveats, documented rather than modelled.** A CSV import counts as Opened by whoever ran it,
  on the day it ran. An issue created straight into a rejected status writes no move, so it is in
  the rate's numerator (its current status) but not in the Rejected count.
- **Scope** (`q`, `view`, `projects`) picks issues by their current state, as every other report
  does; deleted issues are out.
- **Period**: `period` (the date words), `from` + `to`, or `sprint` — `PROJ/<name>`, or a name
  when one project is in scope. A sprint runs from the earlier of its start date and the day it
  was started (a sprint started ahead of its planned date keeps those days) to
  its completion, to today while active, or to its end date while planned. At most 366 days;
  This week by default. Days are the caller's timezone; weeks start on the organisation's day.
  A sprint together with a period is `400 report.issue_flow.sprint_and_period`; a sprint with no
  start is `400 report.issue_flow.sprint_not_started`. A bare name with several projects in
  scope, or a key not in scope, is `400 report.issue_flow.unknown_sprint` with `PROJ/<name>`
  choices in `valid_values`; a name the project lacks is `400 report.unknown_sprint`.
- **Interval** for the trend: `day`, `week` or `month`; by default `day` up to 31 days, `week`
  up to 183, else `month`. Buckets are calendar ranges clipped to the period.
- **Credit** resolves per event: `actor` is the row's actor, `created_by` the issue's creator,
  `assignee` and a person field the issue's **current** value, once per person for several
  (`multi_valued` on the measure; its total is distinct events, not the column's sum). An empty
  value is the **No-value** row, *Unassigned* or *No <field>*; when measures credit different
  fields, the row is labelled with each (*Unassigned, No QA*).
- **Rate**: for a `show_rate` measure, per person, `of` is the issues the created measure
  credits to them in the period and `count` how many of those are in the measure's `into`
  statuses now; `share` is a whole percent, 0 when `of` is 0. Shown as *5 of 18 · 28%*, never
  highlighted. It answers *what share of someone's issues were rejected*, which the Rejected
  count (rejections during the period, older issues included) cannot.
- **Rows**: people by name, then System, then No value; at most 500 (`truncated`). With
  `users` (usernames, `me`) exactly those people are listed, a named person with nothing
  recorded as a row of zeros, and System and No value are left out; the totals then cover only
  them. The totals and the trend count distinct events, not the column sums.
- **Empty**: `no_flow` when every measure's total is 0, with the period and the scope as filters
  to widen; a single day reads *on 20 Dec 2026*. Never with `users`, whose people each keep a
  row of zeros, nor when a move is unrecognised, so the note naming its statuses still shows.

### Several projects

Each issue is counted by **its own project's** measures. Measures merge across projects by name,
ignoring case: name, order and colour come from the first project by key that has the name, and
the others' names follow in their own order. A merged measure whose rule differs between
projects carries every project's rule in `rules[]`, and the report's ⓘ lists them. More than
eight merged names is `400 report.issue_flow.too_many_measures`, naming the projects to narrow
to. A merged measure shows a rate when any project turns it on, over the issues of every project
that has both a created measure and that measure.

### Routes

| Route | Capability | Parameters |
|---|---|---|
| `GET /v1/reports/issue-flow` | *View reports* | the scope, the period or `sprint`, `interval`, `users` |
| `GET /v1/reports/issue-flow/export.csv` | *Export report to CSV* | the same |
| `GET /v1/reports/issue-flow/events` | *View reports* | the same, plus `measure` (its name), `credited` (a username, `me`, `system` or `none`; `@` before it always means a username), `bucket` (a bucket's start date), `limit` (50, at most 100), `offset` |
| `GET /v1/projects/{key}/issue-flow` | *Read project* | the project's setup, `is_default`, `can_edit`, its statuses and person fields |
| `PUT /v1/projects/{key}/issue-flow` | *Manage statuses, priorities, types, work types* | the whole list; statuses by name, credit as `actor` / `created_by` / `assignee` / `field` with a slug |
| `DELETE /v1/projects/{key}/issue-flow` | the same | back to the defaults |

**The drill-down** (`…/events`) lists the events behind one cell, newest first, each once: the
issue, the measure, when, from and to which status, the actor, and who was credited (null for
System, No value, or an event credited to several people). An unknown measure is
`400 report.issue_flow.unknown_measure` with the measure names in `valid_values`.

### CSV

`user, username, <each measure name in snake_case>, <rated measure>_count, <rated measure>_of,
<rated measure>_rate`, one row per table row, then a closing `Total` row; *5 of 18 · 28%* is
`5,18,28`. The three rate cells are empty, never 0, where the report shows *–*: System, the
no-value row, and anyone who opened nothing in the period. A measure name with no letter or digit
is `measure_<n>` (its position, from 1); a repeated id gets `_2`, `_3`, so headers are unique.

### MCP

`run_report` with `report: issue-flow` takes `query`, `view`, `projects`, `period`, `from`, `to`,
`sprint`, `interval` and `users`. It answers with the scope line, one line per measure stating its
rule and credit, the table with rates as *5 of 18 · 28%*, the System and No-value rows and the
unrecognised line. `get_issue_flow_setup` and `set_issue_flow_setup` (`measures`, or
`reset: true`) read and change a project's setup; `list_issue_flow_events` is the drill-down, for
*which bugs did Casey get rejected?*

### Web

- `/reports/issue-flow`, listed under *Issues*, and in a project's reports with
  `?projects=KEY`. The scope row adds **People** and a period of Today · This week · Sprint
  (one project only) · This month · Custom range.
- A sentence says what each measure credits; a stat row has one figure per measure (*on N
  issues* when moves outnumber issues) and one per rate; the trend is grouped bars by Day, Week or
  Month, left out for a single-bucket period.
- The table sorts by any heading, the first measure highest first by default; System, No value
  and Total stay last. Each measure heading's ⓘ states its rule (every project's, when they
  differ) and whether it counts moves. A count opens its events, 50 at a time.
- Notes under the table say what the rate means, what System is, which status names were
  unrecognised, and the five-minute rule.
- Project settings gain an **Issue flow** tab, after *Fields*: the measures in order (drag to
  reorder), one editor at a time (name, colour, *Counts when an issue* is created or moves into a
  status, Into and From with whole-category shortcuts, *Credited to*, *Also show as a rate*), *Add
  measure* up to eight, and *Reset to defaults*. Read-only for anyone who cannot manage the
  project's statuses.
- The report header has **Issue flow settings** beside *Export CSV* for a viewer who can manage
  a project in scope (the picked projects, else every project): a link to that project's tab, or
  a menu of them, with marks, in the picked order or the sidebar's, when there are several.

### Analytics

`report_viewed` and `report_exported` with `report: issue-flow`, and `issue_flow_setup_saved`
(`via`, `measure_count`, `reset`) ([analytics.md](./analytics.md)).

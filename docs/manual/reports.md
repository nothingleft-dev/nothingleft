# Reports

Ten reports turn your issues and logged time into numbers and charts. Every report is also
available to an AI agent through the [MCP tools](./mcp.md): `run_report` answers with the same
table the chart is drawn from, so an agent and a chart never disagree.

## Opening a report

- **Reports** in the sidebar lists all ten; press `g r` from anywhere. Inside a project, `g r`
  and the project's own **Reports** entry open the same list scoped to that project.
- **Timesheets** in the sidebar opens your own time for this week.
- The address holds every choice you make on a report, so copying it shares exactly what you
  see.

Across the top of a report:

- The **search bar** narrows it with a query, exactly as on the issue list.
- **Saved view** picks one of your saved views, and **Projects** picks one or several projects.
- Then come the report's own choices: the field, the sprint, the period, the people.
- **Export CSV** downloads the numbers on screen.

Beside the title, *Updated 8:48pm* says when the figures were worked out; the refresh button
next to it picks up anything that has changed since. A report does not refresh by itself.

A bar chart lists each name once, with its bar, figure and share on the same row; a pie or
line chart has a table with the same numbers under or beside it. Hover a slice or point to
read its figure; click a name, a figure or a slice to open the issues it counts. People appear
with their pictures, and projects in their own colours.

Durations can be read three ways - **Mixed** (`1w 2d 3h`), **Days** or **Hours**. Days and
weeks are your organisation's working ones, and the report says how long they are.

## Choosing what a report covers

Every issue report is scoped the way you search:

- **A query** in the [search language](./search.md) - `type: Bug #Unresolved`,
  `sprint: {September 2026}`, `assignee: me`. Anything the search bar understands works here.
- **A saved view**, by name - *My open bugs*. A query and a view together narrow each other.
- **Projects** - one or several. Without them, a report covers every project you can open.

A report **never counts an issue you could not open yourself**: issues in projects you are not a
member of, deleted issues, and - for an agent - projects outside its access token are left out
before anything is counted.

Every bar, slice and cell leads to the issue list with exactly the issues it counts. A cell of
*Open × High* opens the list for `status: Open severity: High` within the same scope.

When a report finds nothing, it says which filter did it - *No issues match priority: Critical,
in ACME* - and offers to drop each filter in turn. A period is widened to *This month* or *This
year* rather than dropped.

## The ten

### Issues per assignee

How issues spread over the people they are assigned to. Three figures lead: the issues, the
people assigned, and how many issues have nobody - click that one for the list. People are
listed with the most issues first; **A-Z** sorts them by name instead.

An issue assigned to both Alex Lee and Casey Kim counts once for each, so the report states
both numbers: *12 issues; 3 have more than one assignee, so the counts add up to 15 assignee
entries*. Unassigned issues are their own row, which you can leave out. The pie shows the eight
largest groups and puts the rest together as *Other*; the table beside it still lists everyone.

It counts issues, not effort: a one-line fix and a month of work count the same.

### Issues per project

How issues spread over the organisation's projects.

### Issues per field

How issues spread over any field: status, priority, type, assignee, tag, sprint, due date
(Overdue, Today, This week, Later, No due date), or a custom field - a select, multi-select,
person, people or checkbox field. Issues without a value are counted under the field's empty
label (*No severity*), and a custom field counts only on the issue types it applies to. For
status and priority the second sort is **Workflow order**; for people, tags and projects it is
**A–Z**. Issues with no value (*Unassigned*, *No tags*) are always listed last.

When the projects in a report name their statuses differently, **group by category** adds them
up by the five status categories - Backlog, Unstarted, Started, Done, Cancelled - so *Fixed* in
one project and *Closed* in another both count as Done.

### Matrix

Every column is the same width so shades compare fairly; the row names and the Total column stay
in place while the rest scrolls sideways.

Two fields at once: status × assignee, priority × type, or any two custom fields. Each cell is
the number of issues with both values and leads to them. At most 50 values per side; the rest
are added up as *Other*. Pick **Rows** and **Columns**, or swap them with the arrows between.
**Shade** greys each cell by its size; **Length** puts a short bar under each count instead;
**Stacked** draws one bar per row value.

### Burndown

Remaining work across a sprint, day by day, against a straight ideal line that reaches zero on
the sprint's end date and falls only on working days. Measure it in story points, issue count
or remaining estimate.

A sentence at the top answers the question a burndown is opened for - *Behind plan by 12 points
today: 30 left where the ideal line is at 18* - then come what is remaining, what is completed
and how much the scope has changed since the start, with what was committed at the start and
the days left underneath.

The figures are recorded every night and when the sprint starts and finishes, so the chart
shows how the sprint really went even after issues are edited later; today's point is read
live and labelled with its figure; a day with no recorded figure is bridged by a dashed line. **Scope added after the start is its own line**, so *we
finished nothing* and *they added 30 points on Tuesday* look different. Non-working days are
shaded; the dashed Today line marks where the figures stop. When some of the commitment was
already done on the first day, the line under the figures says so (*Committed at the start: 37,
with 35 still to do*) and the ideal line starts from what was still to do. A sprint that has not started yet has no figures. Choose the project and the sprint at
the top; **Daily figures** under the chart lists every day's numbers, with scope change and
completed work counted from the start of the sprint to that day.

### Average issue age

How long issues have been open, per field value - from creation to resolution, or to now while
they are still open - in days. It looks at unresolved issues unless you include resolved ones,
and names the oldest issue in each group.

### Time report

Time logged over a period on the issues in scope, by work type, person, issue, project or one
of the project's work item attributes (*Billable*). It adds up the time entries themselves, so a
subtask's time is never counted twice through its parent.

Grouped by issue or project, each row also shows the estimate - the project's Estimation field
if it has chosen one - the difference (negative means over the estimate) and its share of the
total; an issue nobody estimated says *No estimate*. An estimate belongs to a whole issue, so a
report by person or work type has no estimate columns.

The period is two dates, or words the search language knows: *Last week*, *This month*,
*2026-09*, *2026-09-01 .. 2026-09-14*. It is this week unless you say otherwise, and covers at
most 366 days. To report on a sprint, add `sprint: {September 2026}` to the query.

### Gantt chart

The month in view is named above the days and today is marked. A bar that starts before the
visible window still shows its status at the window's edge, and a row whose bar is out of view
has an arrow that scrolls to it.

A project's issues on a timeline, from start date to due date, with an arrow for every
*depends on* link between two of them. **Group by** puts the bars under their
epic (the issue's nearest Epic above it), under their assignee, or in one list.

An issue without both a start date and a due date is **listed underneath, not dropped** - a
timeline that quietly leaves out half the work is worse than none.

Each bar is grey with its status on the left edge - amber once started, green when done - and
a red end when it is past its due date and still open. An arrow turns red when an issue starts
before the one it depends on ends. Click a bar to open the issue over the chart; **Days** and
**Weeks** change the scale.

### Timesheets

People as rows, days as columns, totals both ways - this week for you unless you choose other
people or dates, up to 62 days, so the period picker offers this and last week, this and last
month, or a range you choose. Non-working days are marked. Open a cell to see the time entries
behind it - or a person's total, for the whole period. **People** adds colleagues or shows
*Everyone*. You see time logged on any issue you can open, whoever logged it. The line under the
controls says how long a day and a week are (for example *8-hour days, 5-day weeks*), so 1d and 1w
read correctly. On a phone the timesheet lists each person's total for the period; tap a person to
see their entries and the day each was logged.

### Issue flow

How many issues each person opened, closed, rejected and reopened over a period - the daily count
a QA lead would otherwise collect from every tester by hand. Each column is a **measure**: a moment
in an issue's life, and the person it is credited to. Until a project changes anything, the
measures follow its status categories:

| Measure  | Counts                                                                             | Credited to        |
| -------- | ---------------------------------------------------------------------------------- | ------------------ |
| Opened   | an issue being created                                                             | whoever created it |
| Closed   | a move into any Done status                                                        | whoever moved it   |
| Rejected | a move into any Cancelled status                                                   | whoever moved it   |
| Reopened | a move from a Done or Cancelled status back to a Backlog, Unstarted or Started one | whoever moved it   |

Because they follow the categories, a new Done status counts as Closed with no setup.

**Reading it.** Pick the period: **Today**, **This week**, a **Sprint** (when one project is
picked), **This month** or a range of your own, up to 366 days. **People** names whoever you
want to see - anyone in the organisation - and a person you name with nothing recorded still gets
a row of zeros, so you can see who has nothing to show. A sentence says who each measure
credits; then comes one figure per measure for the whole period, with *on 9 issues* under it
when some issues moved more than once; then the trend by day, week or month (left out when the
period is a single day, week or month at that scale); then the table. Click a heading to sort by it - until you do, the first measure
sorts highest first - and the **ⓘ** beside a measure says exactly what it counts. Click a count
to see the events behind it, 50 at a time: the issue, when it moved, and from which status. Each
project can change what its measures count ([Setting up Issue flow](#setting-up-issue-flow)).

- **Opened counts issues; the others count moves.** A bug closed, reopened and closed again in
  the period is two closes, and the ⓘ says so.
- **A move between two statuses of the same measure counts nothing.** Fixed → Closed is not a
  second close when Fixed and Closed both count as Closed.
- **System** is changes with no person behind them, such as an automation or a git closing word.
- Credit to the assignee or a person field goes to whoever holds it **now**; an issue with nobody
  there counts under *Unassigned* or *No QA owner*. An issue with two assignees counts once for
  each, and the totals count it once.

**Rates.** A measure can also be shown as a rate: of the issues each person opened in the period,
how many are in that measure's statuses now - *5 of 18 · 28%*. It is not the same as the count:
*Rejected* counts the rejections that happened in the period, older issues included, while the
rate follows only the issues that person filed in it. Issues filed in the last day or two may not
have been looked at yet. No rate is highlighted: *1 of 1* says enough next to *5 of 18*.

## Setting up Issue flow

**Project settings → Issue flow** lists the project's measures, up to eight, in the order the
report shows them; drag to reorder. A Project Admin reaches it from the report too: **Issue flow
settings**, beside *Export CSV*, opens the tab for the project in scope, or lists the projects in
scope they manage when there are several. Each measure has:

- a **Name** and a **Colour**;
- **Counts when an issue**: *is created* (at most one measure per project) or *moves into a
  status*;
- **Into**, the statuses that count, and optionally **From**: the move counts only when the issue
  came from one of these. Picking a whole category adds its statuses as they are that day;
- **Credited to**: who moved it, *Created by*, *Assignee*, or any person field of the project;
- **Also show as a rate**, for a measure that counts moves, when the project has a measure that
  counts created issues.

For example, a QA team in Partner Portal that wants to know whose bug reports get rejected, and
how often a fix fails its test, changes Rejected and adds a measure:

- **Rejected**: into *Can't Reproduce* and *Duplicate*, credited to *Created by*, shown as a rate.
  *Won't fix* and *Obsolete* stay out: they are product decisions, not a verdict on the report,
  which is also why the default Rejected is credited to whoever moved it and has no rate.
- **Test failed**: from *Fixed* or *Closed* into *Reopened*, credited to who moved it.

**Reset to defaults** goes back to the categories. Once you save, the measures keep the statuses
they name that day: a status added later counts only once a measure names it. Deleting a status
takes it out of every measure; a measure left with no statuses, or whose every *From* status is
deleted, counts nothing until you fix it, and is marked in settings and on the report. A person
field that a measure credits cannot be deleted - change the measure, or archive the field.

Whoever can manage the project's statuses can change its measures, and the change is recorded in
the audit log. Everyone who can open the project sees the same report. A change applies to past
periods too, because the report reads each issue's history when it runs.

### Several projects

Each issue is counted by its own project's measures. Measures with the same name share a column,
and the ⓘ lists each project's rule where they differ. A report shows at most eight measures;
when the projects picked define more, it says which to drop.

### What Issue flow cannot see

- **Counts come from each issue's history**, which keeps one entry for quick changes: a change
  its author undid within five minutes is not there, and two status changes by the same person
  within five minutes are one move - Fixed → Closed → Reopened reads Fixed → Reopened.
- **A status renamed since** leaves its earlier changes under the old name, which the report no
  longer recognises. They count under no measure, and a note under the table says how many and
  names them. Moves into or out of a deleted status are the same, including the ones made when it
  was deleted and its issues moved elsewhere, so whoever deleted it is not credited with them.
- **Imported issues** count as opened by whoever ran the CSV import, on the day it ran.
- **An issue created straight into a rejected status** was never moved there, so it is not in the
  Rejected count, though it counts towards the rate.

## Colours

Each chart uses up to eight colours, given to the eight largest groups in the field's own order,
so a person or a priority keeps its colour however the numbers move. Anything smaller is added
up as *Other*. A chart by status uses the statuses' own colours. Unassigned, and any other group
of issues with no value such as *No tag*, is always grey: an absence never takes one of the eight
colours.

A chart by project uses **each project's own colour**, the one picked in its settings. When two
projects in the same chart share a colour, the one created later is drawn in a colour no other
project there uses - striped, once a chart has used every colour - and a line under the chart
says which; its settings are not changed, and it gets its own colour back in any chart where the
two do not meet.

A bar chart of people or work types is drawn in grey: the names say who, and colour is kept for
what it means, such as a status or a project. Issue flow draws each measure in the colour chosen
for it in the project's settings.

## Exporting

Every report exports to CSV with the same numbers as the chart: durations read `1w 1d 1h 1m`
with your organisation's working day and week, and totals close the file. Anyone who can see a
report can export it. Issue flow writes a column per measure, and `_count`, `_of` and `_rate`
columns for each rate - *5 of 18 · 28%* is `5`, `18` and `28` - left empty wherever the report
shows *–*.

## Asking an agent

`run_report` takes the report's name and the same choices by name - never an internal number:

- *"How are ACME's open bugs spread over people?"* - `issues-per-assignee` with the query
  `project: ACME type: Bug #Unresolved`.
- *"Show the September 2026 burndown in story points."* - `burndown` with `project: ACME`,
  `sprint: September 2026`.
- *"How much of last week went on testing?"* - `time` with `period: Last week`,
  `group_by: work_type`.
- *"What did Casey log on Tuesday?"* - `timesheet` with `user: Casey Kim` and that day.
- *"What did each tester open and close today?"* - `issue-flow` with `projects: ACME`,
  `period: Today`.
- *"Which bugs did Casey get rejected this sprint?"* - `list_issue_flow_events` with
  `measure: Rejected`, `credited: casey` and the sprint.

`get_issue_flow_setup` reads a project's measures and `set_issue_flow_setup` changes them, or
resets them with `reset: true`.

The agent reads the same table and series the chart is drawn from, and when a report is empty it
is told which filter to drop.

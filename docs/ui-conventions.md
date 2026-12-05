# UI Conventions

Standards that apply across every screen. These are product decisions, not
suggestions — consistency is a large part of "simple and easy to use".

## Date and time

**There are no user preferences for date or time format.** One standard,
everywhere.

| Case        | Format                      | Example                   |
| ----------- | --------------------------- | ------------------------- |
| Date        | `D MMM YYYY`                | `19 Sep 2026`             |
| Time        | `h:mma` lowercase, no space | `8:48pm`                  |
| Date + time |                             | `19 Sep 2026, 8:48pm`     |
| Tooltip     | date + time + timezone      | `19 Sep 2026, 8:48pm IST` |

### Relative vs absolute

Under 7 days old → relative. 7 days or older → absolute.

```
just now
12 minutes ago
5 hours ago
3 days ago
19 Sep 2026          ← 7 days and older
```

**Every relative timestamp carries a tooltip with the full absolute value.**
"2 months ago" is useless when you need the date; the hover always answers it.

### Storage and conversion

- Instants stored as `timestamptz` in UTC, rendered in the viewer's timezone.
- Timezone comes from the user profile, seeded at first login from
  `Intl.DateTimeFormat().resolvedOptions().timeZone` and overridable.
- **Calendar dates — `due_date`, `start_date`, `work_date` — are never
  timezone-converted.** A due date of 19 Sep reads as 19 Sep for every user
  on earth. Stored as `date`, rendered as-is.

### Durations

Input and output use the `1w 1d 1h 1m` format, resolved against the organisation's
workday and workweek settings:

```
1w 1d 1h 1m      3d      1h 30m      45m
```

Stored as integer minutes. Never shown as a decimal. `parseDuration` and
`formatDuration` in `packages/format` are the one implementation, shared by
the API, the MCP server, the query parser and the web app.

## Colour

Two fixed palettes, both token names, never free hex:

- **Label colours** — 40 swatches, 8 families (`gray red orange yellow green teal blue
pink`) × 5 shades from pale (`1`) to deep (`5`), named `green-1` … `pink-5`. Used by
  statuses, priorities, issue types and tags (tags decided 24 Sep 2026, 1d). The picker is the 8 × 5 grid of
  `a` swatches; a person picks a background and the text colour comes with it
  (decided 24 Sep 2026).
- **The 14-hue palette** — project avatars, feedback (danger, warning, success) and
  chart series.

Reasons: free hex produces unreadable combinations in dark mode, makes charts
look arbitrary, and lets two tags end up indistinguishable. A fixed palette
keeps the whole product one visual system and guarantees contrast in both
themes.

**Values live in `design/tokens.css`**, generated and validated by
`design/scripts/palette.mjs`. See `design/DESIGN-SYSTEM.md` for the system and
[frontend.md](./frontend.md) for how it binds to the code. Never restate
colour values elsewhere.

### Compact badges

Priorities, types and statuses each carry a `short_label` of one character
rendered as a square in the value's label colour — `M` on yellow for Major, `B` on
red for Bug. Used in dense contexts: issue lists, board cards, link lists. Work types
have a letter but no colour.

Seeded priority colours are the owner's: Show-stopper `red-3`, Critical `pink-3`,
Major `yellow-2`, Normal `green-1`, Minor `gray-4`.

## Empty values

Every nullable field displays a specific label rather than a blank — its empty
value. The same string is used by the UI and the
MCP, so a human and an agent describe the field identically.

| Field        | Empty label                                                          |
| ------------ | -------------------------------------------------------------------- |
| Assignee     | `Unassigned`                                                         |
| Due Date     | `No due date`                                                        |
| Start Date   | `No start date`                                                      |
| Estimation   | `?`                                                                  |
| Spent time   | `?` (owner, 25 Sep 2026: the same as Estimation)                     |
| Story points | `?` (like Estimation: every empty estimate reads the same)           |
| Sprint       | `Unscheduled`                                                        |
| Custom field | per-field `empty_label`, defaulting to `No <field name>` (see below) |

A custom field or work item attribute with no empty label of its own shows `No` plus its name
lower-cased inside the sentence: `No severity`, `No vendor reference`; an acronym keeps its
capitals (`No SLA tier`). One helper renders it for the API, the MCP, search and the web
(`emptyLabel` in `@nothingleft/format`). Search matches it in any case, so `{No Severity}` in
an old saved view still means empty.

These are the labels of the issue page sidebar, where the field name sits above the
value. In the create dialog's chip row, where it does not, an unset estimate reads
`Estimation` instead of `?` (decided 24 Sep 2026). **In the issue list, every
empty cell renders `--`** — a column of labels is noise where a column of
values is expected (decided 24 Sep 2026). The API returns `null` for every
empty value and never a label; display is the client's concern.

## Issue page

Layout follows the reference screenshots.

**Header:** breadcrumb `Projects / <Project> / Issues / PROJ-123` with a
copy-key button. The page opens on the title: nothing sits above it but the _Subtask of_
line and, in an archived project, the archived notice. Who created the issue and who last
changed it are the last two lines of the field rail (_Created Alex Lee · 12 Sep 2026_,
_Updated Casey Kim · 6 hours ago_; _Updated_ is left out while it only repeats the
creation), because both events are also the first and last entries of Activity (24 Nov 2026).

**Title row:** title, then one group of actions on its first line — attach files, star
(favourite, implies watch), vote with its count once there is one, and an overflow menu
(create subtask, set parent, copy link, watch, delete). Nothing in the row edits the
description, and nothing in it repeats a control that sits where its content is: tags are
added from the `+` after the chips, links from the Links section (24 Nov 2026). A reader who
cannot edit sees a _View only_ chip at the head of that group, with who can give edit access
in its tooltip. For someone who may edit it, the title wears the
sidebar's standing cue — a dotted rule under the text, darker on hover, with _Click to
rename_ in a tooltip. A title past 70 characters steps down to 22 px and breaks after `_`
and `/` before it breaks inside a word; past six lines it is cut with _Show full title_. A
title of three lines or more trades the rule for one small pencil after its last word: a
dotted line under every line of a long title is noise (owner, 24 Nov 2026).

**Description:** its own _Description_ heading with _Edit_ (`e`) at the right end of the
row, so the pencil that edits the description sits on the description. The text itself is
never click-to-edit: people select and copy from it. Its prose (paragraphs, lists, quotes,
headings) keeps a reading measure of 76 characters while code blocks, tables and images use
the whole column; the editor wraps the same way (owner, 24 Nov 2026). In a table, a cell of up to
40 characters keeps to one line, a longer one holds 32 to 60, a column of figures aligns right, and
a table wider than the column scrolls with its cut edge faded. With no description an editor sees
_Add a description_ in its place, and a reader nothing. The description editor spans the
whole main column with a 320 px minimum text area (owner, 25 Sep 2026).

**Parent:** a _Subtask of_ line above the title — type badge, key (struck through when
resolved) and title — with change and remove on hover. The overflow menu offers _Set
parent_ (or _Change parent_) and _Create subtask_; the picker lists only issues in the
same project. _Create subtask_ opens the create dialog with the parent filled in, shown
as a removable _Subtask of PROJ-12_ chip (decided 24 Sep 2026, 1d).

**Tags:** rendered as chips directly beneath the title, each with an inline
`×` to remove and a trailing `+` to add. Not buried in the sidebar — tags are
scanned, so they belong where the eye already is. The `+` (and the tag icon in the
title row) opens a searchable picker of the organisation's tags; selecting one toggles
it. A name that matches no tag offers _Create_, which asks for its colour from the same
8 × 5 label grid statuses and types use before creating it (owner, 24 Sep 2026; the 40
label colours replaced the 14 hues for tags the same day). The chip's `×` appears on hover or
focus, only for people who may remove it. The row is one line: the chips that fit, each at
most 160 px wide with its full name in the tooltip, then `+N` for the rest, which opens them
all in place (_Show fewer_ closes them again). A chip wears its tag's colour at part strength
with the page's ink (DESIGN-SYSTEM.md § Tag), so the colour a person picked is the chip's hue,
not its loudness.

**Links section:** tabbed by link type with counts — `Relates to 1`,
`Subtasks 3` — and an `Add links` action. A tab names the rows under it, so `parent for`
reads `Subtasks`; everywhere a link is named as a relation (the Add links dialog, search,
history, the MCP) it keeps its own name. The parent has no tab: it is the _Subtask of_ line
above the title, and listing it again under Links said the same thing twice. Each linked issue shows its star,
a coloured type badge, its key, and its title. **Keys of resolved issues
render struck through**, so a list of subtasks communicates progress at a
glance. Beside `Add links` sits `Create subtask`. The star toggles in place; a
row's `×` (hover, editors only) removes that link without asking, since it is
one click to add back. `Add links` is a dialog: the link name as a choice with a
one-line meaning under it, then any number of issues found by key or title; each result has a tick box, a picked issue stays ticked in the list, and picking it again unpicks it; a
refusal (a `depends on` cycle, a second parent) is shown inside the dialog and
nothing is linked. With no links, the section is its heading row alone — _Links · No linked
issues_ (_No other linked issues_ on a subtask), with `Create subtask` and `Add links` at its right end; a
reader who cannot edit sees no section at all.

**Attachments section:** count, plus a _Hidden files N_ note for attachments
already shown inline in the description or comments, with a toggle to reveal
them. `Attach files` action. As built in 1f (owner decisions, 25 Sep 2026):

- **The header** reads `Attachments N · Hidden files M  Show`: N counts the files
  listed, M the ones hidden because the description or a live comment already shows
  them (the API's `inline`); _Show_ / _Hide_ toggles them into the list. There is
  no overflow menu — nothing needs it yet.
- At 100 % of the storage quota _Attach files_ and the editor's attach tool are disabled, with the
  reason in their tooltip.
- **No files, no section**, for everyone. _Attach files_ is then the paperclip among the
  title-row actions, which is always there for someone who may upload.
  The section appears as soon as an upload starts, so its progress has somewhere to show.
- **Tiles.** Images (PNG, JPEG, GIF, WebP, AVIF) as thumbnails on a grid that fills the column (about 170–220 px wide) with name and size
  under them; every other file, SVG included, as a download tile — a neutral type square
  (`PDF`, `CSV`), the name and the size. A PDF opens in a new tab; the rest download. The
  tooltip says who attached it, where (_on a comment_, _on spent time_) and when.
- **Clicking an image** — a thumbnail or an image in rendered markdown — opens a
  full-screen lightbox on the dark panel surface, the same in both themes (owner, 25 Sep
  2026): name, size, dimensions and _N of M_ top left; zoom
  `−` / fit % / `+` top centre (`+`, `−`, `0` on the keyboard; fit never enlarges a small
  image); close top right (`Esc`); `‹` `›` and `←` `→` through every image on the issue;
  a thumbnail strip along the bottom; _Copy link_ and _Open in new tab_ bottom left;
  delete bottom right for whoever may, confirmed as below. The image is a plain `<img>`
  and the thumbnail a real link, so right-click → _Open in new tab_ and ⌘-click still
  work.
- **Delete** is a `×` on the tile's corner, on hover or focus, only where `me.can_delete`
  says so (own files for a Contributor, anyone's from Project Admin; never an Observer).
  It always asks first, naming the file — a deleted file cannot be restored, and one shown
  inline stops loading where it is shown.
- **Files can be dropped onto the section** as well as onto an editor; files attached
  there go on the issue without being placed in any text.
- **Storage banners** (limits-and-billing.md § Storage) show here, above the tiles, from
  80%: amber at `warning` and `critical`, red at `full`, which names both ways out (delete
  files; connect your own R2 or S3 bucket) and links organisation settings. They show in
  organisation settings too, and nowhere else — not above every editor. An upload refused
  at 100% says so in the upload's own row.
- **Observers** see the tiles, open and download, and nothing else: no _Attach files_, no
  drop target, no `×`.

**Activity:** tabs for All / Comments / Spent time / History, all reading
`issue_activity` filtered by `kind` — except Spent time, which lists the work items
themselves (`GET …/work-items?include=subtasks`), as Comments lists the comments. The
Spent time tab carries its total in the tab (`Spent time 1d 15m`) and above the rows
(`Total 1d 15m of 2d estimated · 5 records`), then one row per record in date order:
author, date, the subtask's key when the record is on a subtask, _logged by_ when
someone else recorded it, the note, the work type's letter and the duration. Its rows
add up to the total because they include the subtasks' (owner, 25 Sep 2026). Edit and
Delete sit in the row's menu on hover for whoever may use them; Delete asks first, since
a record does not come back. History shows `Spent time: added 2h Development · 21 Sep
2026 · for Casey Kim`, an edit as what moved (`1h 30m → 3h`), a removal struck through. Field changes render as
`Status: Open → In Progress`; links, tags and the parent in the same form —
`Links: added depends on PROJ-3`, `Tags: removed billing`, `Parent: None → PROJ-1`.
Comments carries its count and reads `GET …/comments`; All shows each comment where
it was written, with no separate _edited a comment_ line (the comment's own _edited_
marker says it, with the time in its tooltip); History leaves every comment kind out.
A comment's menu (Edit, Delete) appears on hover for those who may use it; Delete asks
first — the comment disappears for everyone and cannot be restored — and the history
then keeps only _deleted a comment_.

Entries are **grouped by `change_group_id`**, so several changes made in one
save read as one entry rather than a stream of one-liners:

```
Alex Lee · Updated 3 months ago
    Estimation:    ? → 4h
    Story points:  ? → 5
    Priority:      Normal → Major
```

A comment saved alongside a field change renders as a single unit, with the
change shown in a bordered block beneath the comment body. A vertical
connector line joins entries from the same actor in the same session.

Entries are also **coalesced**: the same actor changing the same field again
within five minutes updates the existing entry rather than adding one, and a
change that reverts to its original value removes the entry entirely. An
assignee set wrongly and corrected twenty seconds later leaves one clean
line, or none. See [data-model.md](./data-model.md).

**Fields** (2 Nov 2026): Status, Priority, Type, Assignee, Sprint and Due Date in a strip under
the title; Project, Start date, Story points, Estimation, Spent time (with a `+` to log time),
then any custom fields under a _Custom fields_ heading, Development, Watchers and the two
provenance lines in the sidebar beside the issue (DESIGN-SYSTEM.md § Issue page). The strip
reads as two groups, what the work is and who has it until when, parted by its one inner
hairline; the due date picker names the start date (_Starts 21 Nov 2026_) and the start date
picker the due date, so the pair is seen together where either is changed. A due date that is
today or overdue says so in its label (_Due today_; _Overdue_, in the danger colour with its
date), so the date stays one line. Several assignees show the first person's avatar and first name, then
`+N` for the others, with every name in the tooltip (owner, 24 Nov 2026). Watchers opens
the list of people; it wears a chevron, not the edit cue, because nothing there is edited.
The vote count lives on the vote button only. As built in 1e (25 Sep 2026): Spent time reads `3h of 4h` with a
4px meter under it; past the estimate the meter turns red and `· 1h over` follows in
the danger colour — the one place the field wears colour. With no estimate it shows the
spent time alone; with nothing logged, `?`, as Estimation does. The value is the rollup, so an
epic's includes its subtasks'. When the project's time tracking is off, Estimation and
Spent time leave the sidebar, the Spent time tab and the composer's _Add spent time_
disappear, and the create form drops its Estimation chip; nothing logged is lost. Every field is inline-editable without opening a dialog.
Assignees show avatars; in the sidebar Priority and Type show their coloured letter badge
alongside the name, and in the key-field strip a dot before it, as a board card does (owner, 24 Nov 2026). Tags are not in the sidebar — they sit under the title.

Empty values render as their configured label in the same muted style as a
real value, never as a blank: `No due date`, `Unassigned`, `?` for an
unset duration.

**Deleting an issue** asks first — _Delete PP-123?_, quoting the title and stating that it
will be removed from the project for everyone and that a Project Admin can restore it for 14
days — and then goes at once,
with a toast offering _Undo_. Revised 24 Sep 2026 at the owner's request: a deletion is
still reversible, but it is the one action on the page that removes something other people
are looking at, so it is confirmed like every other action that affects other people
(design § 9). Project Admins find everything still restorable, with its _restorable until_
time, under project settings → _Deleted issues_. Archiving a project is confirmed the same
way, wherever it is offered.

**Archived projects** show a one-line notice above the title; every field is
read-only, while star, vote and watch keep working.

**Sections** follow one rhythm: 20 px from the strip to the description, 24 px between
Description, Links, Attachments and Activity.

## Create-issue dialog

Opened with `c` or _Create issue_ in the top bar (decided 24 Sep 2026):

- Project chip in the header, with a chevron. Preselected: the project the current page is about, else
  the last project the viewer created into, else their first writable project.
- Title, then a tag row that is always there, then the description in the markdown editor
  (§ Comment editor); the title's underline and the editor share one width. The tag row
  starts as a dashed _+ Add tag_ chip, as on the issue page, so the first tag fills the row
  rather than pushing the form down (owner, 5 Dec 2026); a new tag is created with the issue,
  in the colour picked for it.
- On the full page only, a link action on the right of the title line opens an _Add links_
  section under the description — a link name and any number of issues, each shown as
  a row until the issue is created. The quick dialog leaves links to the issue page
  (owner, 24 Sep 2026). Tags and links are sent with the create request, so a refused
  link creates nothing.
- Compact chips in two fixed rows, in the issue page's order — Status, Priority, Type,
  Assignees; then Sprint, Start date, Due date, Estimation, Story points. Priority and Type wear
  the issue strip's dots (a priority at or below the project default is a grey dot); several
  assignees read as one avatar, a first name and `+N`. The type's required custom fields follow
  under _Required for Bug_ (the type's name), each with `*`; the optional ones under _Custom
  fields_, where only filled ones show as chips and the rest wait in one `+N more` menu (`+N
optional fields` while none is filled); picking one adds its chip and opens it. Each chip shows
  the project default or its field name until changed; a field with nothing set is a dashed chip
  with `+`, and a filled one is solid. Filled date chips keep their full label (_Start date 3 Nov
  2026_). Sprint defaults to the project's running sprint (owner, 3 Nov 2026), so new work
  lands on the board; choosing _Unscheduled_ sends it to the backlog instead. With no sprint
  running it starts unscheduled. The API keeps no default: a create without `sprint` stays
  unscheduled.
- An expand button opens the same draft at `/new-issue`, a full page with the text on
  the left, the issue page's field column on the right and the same _Create another_ switch.
  Its first line reads like the dialog's header (_Project / New issue_); the title field is the
  page's heading, at the issue page's title size. The dialog itself is anchored near the top of
  the window, so whatever it gains grows downward. Below 1100 px Cancel and Create issue stay pinned to the bottom of the window.
- Create issue is never disabled for a missing title: pressing it with none focuses the title
  and says _Add a title to create the issue._ under it. A required field left empty is named
  under the _Required_ row, with the alert icon, and focus moves to the first one. A create that
  fails on our side says so above the footer and keeps the draft; the button then reads _Try
  again_.
- `⌘/Ctrl + Enter` creates. A toast names the new key with an _Open_ action; _Create
  another_ keeps the dialog open for the next one.
- Someone who may not create an issue in any project gets a narrow dialog that says so and
  names who can change it, with one _Close_.

## Project value lists

Statuses, priorities, types and work types share one list. Archived values go last, without a drag
handle, dimmed, with the Archived chip in the chip column; every value row's actions are in its ⋯ menu;
lists with more than one column carry a header row. Drag the grip or press
`Alt + ↑/↓` to reorder, click the name to rename, click the badge for colour and
letter, and the row menu for _Make default_, _Archive_ and _Delete_. Deleting a value
issues still use asks where to move them, offering only the values that can receive
them. Renaming a value to a name already in use keeps the editor open with the reason under
it. Anyone who cannot change the lists sees the values and one line saying why, never
disabled controls.

## Comment editor

The same editor component is used for issue descriptions, comments, work-item
notes and project descriptions.

**Toolbar:** block type (`Normal text` / H1–H3), bold, italic, strikethrough,
text colour, quote, inline code, link, bullet list, numbered list, task list,
code block, table, image. As built in 1d (owner, 24 Sep 2026): **text colour is left
out** until markdown has a syntax for it;
inside a table the table button becomes a menu to add or delete rows and columns. As built
in 1f (owner, 25 Sep 2026): the image button is a paperclip, _Insert image or file_, and
takes any file — the composer has no other picker. It is disabled, saying why, when the
server has no file storage (`Organization.storage.configured` false, or a presign answered
`storage.not_configured`). In Markdown mode the same buttons edit
the source text (wrap the selection, prefix the lines).

**Mode toggle:** `Visual | Markdown`. Visual is WYSIWYG; Markdown is the raw
source. Both serialise to the same markdown, and **markdown is the only thing
stored**. The last mode chosen is remembered per viewer, in the browser.

**Actions:** `Add comment`, `Cancel`, and `Add spent time` (opens the
spent-time dialog pre-linked to this issue). `⌘/Ctrl + Enter` saves, `Esc` cancels,
`⌘/Ctrl + K` opens the link box. `Add spent time` opens the dialog below for the
issue; it is absent for anyone who cannot log time there and in a project that does not
track it (1e). `Cancel` appears once there is text to throw away.

**Deliberately omitted:** the per-comment visibility dropdown ("Visible to
same as issue") and the AI assistant button. Comment visibility always
follows issue visibility.

**Uploads:** drag-drop and paste upload straight to R2 via presigned PUT. As built in 1f
(owner decisions, 25 Sep 2026):

- **Drop, paste or pick, in Visual and Markdown mode, several files at once.** A drop in
  Visual lands where the file fell; everything else at the caret. A paste that carries
  text as well as a picture (cells copied from a spreadsheet) pastes the text.
- **The text holds a placeholder while the file travels**: an image shows at once, dimmed,
  from the local file; any other file as the link _Uploading report.pdf…_. In Markdown
  mode that is `![Uploading name…](…)`. When the upload finishes the placeholder becomes
  `![name](url)` for an image the browser can show, `[name](url)` for anything else — the
  permanent URL, never a presigned one.
- **Progress and cancel** sit in a tray under the text, one row per file: _Preparing…_
  (hashing), `96 KB of 250 KB · 38%`, _Finishing…_, and a `×` that cancels (the pending
  upload is deleted, its placeholder removed). A refused file stays in the tray with the
  reason and, where trying again can help (storage lost the bytes, the connection dropped),
  _Retry_; its placeholder leaves the text.
- **Too large** (over 100 MB) is refused before anything is sent, in the same words the
  API uses.
- **Saving waits for uploads.** The save button reads _Uploading…_ and is disabled until
  every file has finished, so no placeholder is ever stored.
- **Where a file attaches.** The description of an existing issue, a comment being edited
  and a time entry being edited attach at once, to the issue, comment or work item — and
  stay attached (listed in the section) if their link is later deleted from the text. The
  create-issue dialog and page, a new comment and a new time entry upload **drafts**, sent
  in `attachment_ids` on save; a draft whose link was deleted from the text before saving
  is deleted rather than claimed (owner, 25 Sep 2026). Cancelling a new comment deletes its
  drafts. The dialog's expand button carries finished drafts to the full page.
- **Rendered images reserve their box**: `<Markdown>` passes the issue's files'
  `width` / `height` to the renderer, which writes them on the `<img>`, so nothing reflows
  as images arrive. Images are bordered blocks at most the prose width; inside the editor
  they are capped at 20rem tall.

**Mentions:** `@` opens a member picker; `PROJ-123` autocompletes to an issue
link. Both render as links. `@username` is extracted into `mentions` at save
time; issue references are resolved when rendered and never stored.

The pickers read (decided 24 Sep 2026, 1d): `@` from
`GET /v1/projects/{key}/assignees` — the live members who can open the issue,
so former members are never offered — while a typed `@name` of any live member
of the organisation is still stored as a mention; `#` from
`GET /v1/issues/refs?q=&project=`, inserting the chosen key. Rendered
`PROJ-123` references take their title and struck-through state from
`GET /v1/issues/refs?keys=`.

Both pickers work in Visual and Markdown mode (owner, 24 Sep 2026), open when `@` or `#`
follows a space or starts a line, and insert plain text — `@username` or the key — so the
stored markdown holds nothing but what a person could have typed. `↑↓` move, `↵` or `⇥`
insert, `Esc` closes. Hovering a rendered key shows a card with its type, key, status and
title (owner, 24 Sep 2026); a key the reader cannot open renders as plain text. A task
checkbox in rendered text is clickable only for someone who may edit that text.

## Spent-time dialog

Matching the reference screenshot:

- **Author** selector (defaults to the current user; a Project Admin may log
  on someone else's behalf)
- **Single dates** / **Date ranges** toggle
- Date picker + duration field with placeholder `1w 1d 1h 1m`
- `+ Add another record` for several entries at once
- **Type** dropdown — Development, Documentation, Implementation,
  Investigation, Testing
- Markdown note: _"Describe what you did during this time"_

Date-range mode expands to one record per working day.

As built in 1e (owner decisions, 25 Sep 2026):

- **Author** is a picker only for a Project Admin, listing
  `GET /v1/projects/{key}/work-authors` (Contributors and above — never Observers);
  everyone else sees their own name, not a control.
- **Single dates | Date ranges** is the segmented control. Each record is a row: the
  date (or the range, picked first day then last on one month grid, with _N working
  days_ beside it) and the time — `Spent time`, or `Per day` in range mode, because a
  range's duration is written on every working day. `×` removes a row once there are
  two; _Add another record_ (up to 20) adds one, and below it the dialog counts the
  records it will write and their total (`7 records · 1d 5h in total`).
- **Type** starts at the project's default work type; _No type_ is the last choice.
- Validation is ours, on Save and then live: a missing date, a range with no working
  day or over 62 days, and a duration that is not `1w 1d 1h 1m` each put a red border on
  the field and one line under its row. An error from the API lands on the row or field
  it names (`records.1.duration`), else in an alert at the top.
- The dialog is as wide as the create-issue dialog (1f), so the note's editor toolbar —
  now with the paperclip — fits on one line; files in a new record's note are drafts,
  claimed by the first record written.
- `⌘/Ctrl + Enter` saves from anywhere in the dialog. Editing a record opens the same
  dialog titled _Edit spent time_: one row, no range mode, no _Add another record_.

## Board

- Header: sprint selector, date range, `Start sprint` / `Finish sprint`
- **Status distribution strip** with hover detail (_"58 cards in status
  Open"_), recomputed against the active filter
- Days-left countdown
- Column headers with live counts that **respect the current filter**, not the
  raw total
- Collapsible columns, optional WIP limits
- Swimlanes, including an _Uncategorized Cards_ lane
- Cards: a coloured left edge for the urgent end of the priority scale, key, title, assignee avatars,
  priority and type dots, due date, subtask progress (`1/3`), inline `+` to
  create in that column

Built in Phase 3 (26 Sep 2026). Decisions taken there:

- **Cards** (revised by the owner, 26 Sep 2026) carry every assignee's avatar (name on
  hover), the priority and type as a dot and the value's name — not letter
  badges, which read as noise on a card — up to three tags
  as neutral chips (as many as fit about 28 characters, the rest as `+N`), the due date in words
  (`Due 4 Dec`, `Due today`, `Overdue · 22 Nov`), story points as
  a neutral mono chip with its unit (`3 pts`; nothing when unpointed) and subtask progress
  when there are subtasks. Rows, top to bottom: key and title; people, priority, type; tags; the
  date and the marks. A row with nothing in it is not drawn: an undated card has no date line
  (owner, 24 Nov 2026), and its _Set due date_ control waits at the end of the values row for the
  pointer. The type's dot wears its colour; the priority's does only above the project's default
  and is grey at or below it. The left edge is kept for the urgent end of the scale (owner, 24 Nov
  2026): a priority two or more steps above the default, or the top one. A card in a column that
  holds several statuses names its own status in words before the priority, unless that is the
  column's name. Points with no date or other mark beside them end the values row instead of
  taking a line. A resolved card
  strikes its key and steps its title down to secondary ink; the title is never struck.
- **On a card**, the avatars open the assignee picker (_Unassigned_, _Me_, then the
  project's people) and the due date opens the calendar with _Apply changes_ / _Cancel_,
  for Contributors and up. The key opens the issue in a new tab; a double-click, or `↵` on
  a focused card, opens it in a modal over the board (`?issue=PP-123`, so Back closes it).
  `Space` picks a focused card up for a keyboard drag.
- **Copy** on an issue (the breadcrumb, the modal) copies the key and the title:
  `PP-123 Title`.
- **No running sprint**: `…/current` shows the planned sprint whose dates hold today, else
  the first planned one, marked _Not started_ with _Start sprint_ for Project Admins; with
  nothing planned, _All open issues_ (`…/open`), which the sprint picker also lists first.
- **A drag stays in its lane.** Moving a card sets the target column's first value of the
  board's column field (status, priority or type) and nothing else; changing lanes would silently change the lane's field, so other lanes
  do not accept the drop.
- **Inline creation** is per cell (_New card_ on hover), not per column header: the new
  issue takes the sprint, the column's first status and the lane's value (assignee,
  priority, type) or parent (issue lanes). On a board with lanes the control is a `+` in the
  lane's band above the cell, so a lane is as tall as its tallest card and no taller.
- **Column width** (owner, 2 Nov 2026): each column is 280–380 px. Columns widen to fill the
  window up to 380 px and never narrow past 280 px; a board with more columns than fit scrolls
  sideways instead of squeezing its cards. A collapsed column is 40 px.
- **More columns than fit**: the columns share the width so a whole number shows, never a cut
  one, and a 40 px rail beside them (an arrow, how many columns are hidden upright as `+2`, then
  their names rotated) scrolls the next one into view. At the last column the rail reads _Back to
  To Do_, so it never leaves and the columns never resize. A column cut mid-scroll fades at the
  edge.
- **Column counts** read `count` alone, or `count of total` when a filter hides cards or the
  board was cut short (`45 of 1,229`); WIP limits show as `min 2 · max 4`, red over the maximum,
  amber under the minimum. A limit is always written `min 2 · max 4`, and a column past one says
  by how much after it (`max 2 · 2 over`, `min 3 · 2 under`); the tooltip is the sentence (_4 cards, 2
  over the maximum of 2; cards can still be moved here_). A collapsed column shows its count
  upright over its rotated name, in red with `max 4` under it when over its maximum.
- **Column headers**: name, a check when the column counts as resolved, WIP limits, the count;
  the collapse control (`«`, as the sidebar's) follows the count and shows on hover or focus; a
  collapsed column opens with `»`.
- **Loading, failed and no running sprint share one shell**: the board's frame with its column
  headers where the loaded board's are, and the filter bar in its place, dimmed and out of reach
  when there is nothing to filter. Loading draws bars and card blocks; the other two write the
  column names and put their message at one spot under the headers. A failed board keeps the
  sprint's dates and days left (from the sprint list) and drops the totals. No running sprint says
  how many are planned and which is next (_2 sprints planned. Next: Sprint 1, 26 Nov – 9 Dec 2026._);
  the next planned sprint is the one primary action (_View Sprint 1_), the backlog a link.
- **The strip follows the column field** (owner, 26 Sep 2026): by status on a status board,
  by priority or type on those boards, so it summarises what the columns show.
- **The sprint row is three two-line groups**: the sprint (picker, dates over days left), where
  the cards are (the strip over its legend, which opens with what it counts: _By status_, _By
  priority_, _By type_), and what is finished, right-aligned (`4 of 15 issues resolved` over `8 of
37 points resolved`, the finished figure in ink). Card counts and points never read as one figure
  in two units.
- **The sprint picker** lists _All open issues_, the active sprint and the planned ones; finished
  sprints, newest first, wait behind one row (_Show 7 finished sprints_) unless one of them is on
  show or the box is being searched.
- **A card's development mark** is its icon and the state in words (_CI failing_, _Approved_,
  _Merged_): an icon alone had to be guessed. A resolved card drops the priority edge.
- **Board settings** are a list beside its editor (24 Nov 2026): the boards on the left with _New
  board_, the chosen board's name, slug, _View board_ and its ⋯ menu heading the right, then
  Columns and Swimlanes. Choosing a board never pushes its editor down the page; below 1024 px the
  list stacks above. The columns table has one track list for its header and rows: order, name,
  the values the column holds, Min and Max WIP (`–` when unset), Collapsed, _Merge with_, and a
  bin that deletes the column (the × belongs to a value chip, which it splits out).
- **Page actions are outlined buttons with an icon** (_Backlog_, _Board settings_, _Board_),
  not bare text, so they read as controls.
- **Days left** turns `--danger-fg` under three days; `0` reads _Ends today_.
- **Backlog**: the filter bar narrows the backlog container only (default `#Unresolved`);
  sprint sections always list every issue. Rows are dragged by a grip, so the title stays
  a link. _New sprint_ leaves _Add N unresolved issues_ unticked: carrying issues out of
  a running sprint is a choice, not a default. Sprint headers keep fixed slots, right-aligned:
  the stats (`4 of 15 resolved · 8 of 37 points`, or _No issues_), a progress bar (none for a
  sprint with no issues; one with no estimates reads `? points`), and, for Project Admins, one
  action with the ⋯ menu (_Edit sprint_, _Open board_, _Delete sprint_): _Finish sprint_ on the
  running sprint, _Start sprint_ on the next planned one only (disabled, with the reason in its
  tooltip, while another runs). Later planned sprints offer _Start sprint_ in their ⋯ menu when
  nothing runs, and _Start sprint_ says when the start moves (_It starts today, 15 Nov, not the
  planned 16 Nov._). The board link lives in the page header only. An archived project opens with
  a one-line archived notice, an Observer's with a read-only line; a row with several assignees
  shows their avatars and `N people`. The page shows one skeleton until the sprints, roles and
  project are known, then every section at once.
  An unestimated row shows `?` in the points chip. A filtered backlog counts `N of M`, and a
  filter that matches nothing offers _Clear filter_. _New sprint_ suggests the next name in the
  series. _Finish sprint_ preselects the next planned sprint (else the backlog) and asks nothing
  when every issue is resolved.

## Knowledge base

Built in 3.5 (27 Sep 2026); these are the decisions taken building it:

- **Layout.** A 272 px rail beside every knowledge base page, on the surface with a hairline, sticky and
  scrolling on its own: _Starred_ (the reader's starred articles in this project), _Articles_ (the tree,
  with `+` for a new article except on the home page, whose header has _New article_), _Deleted articles N_
  under the tree — shown only when there is something the reader may restore, and opening the list in the
  main column (`?view=deleted`) — and _Tags_ (the twelve most-used, then _Show all N_). Below `lg` the rail
  opens as a sheet.
- **The tree.** 28 px rows indented 14 px per level, a chevron on rows with children, the open article in
  `--bg-active` with the 2px accent bar like the navigation. Drafts read in secondary ink with a _Draft_
  mark, never a colour. On hover, for someone who may: `+` (a new article under this one, above
  level 3) and a grip. A drag shows the row beside the pointer; the landing line is the accent, a nest is
  the soft accent with an accent ring, and a place that would pass three levels draws in the danger colour
  and is refused under the row. `Alt` + arrows on a focused title move it without a mouse.
- **The article page.** The title (click to rename, the address stays) with _Publish_ for a draft, then
  edit, star and the `⋯` menu on the right of the same row; tags as chips in their colour under it; then one
  line _Written by Y · updated by X 3 days ago_ (_Written by X · updated 3 days ago_ when it is the same
  person); the body at 15 px in the 72ch column; comments under a hairline. Editing keeps the same column
  and the contents rail. A draft carries a one-line inset notice naming who can see it. The menu holds
  _New article under this_, _Return to draft_, _Change address_, _Copy link_, _Watch_ and _Delete article_.
- **Table of contents.** From the body's headings, pinned beside the article from 1280 px wide and only with
  two or more headings; the heading last past the top quarter of the view is marked with an ink rule.
- **Breadcrumb.** The top bar's crumbs continue into the tree; past four crumbs the middle ones fold into one
  `…` menu: `Projects / Partner Portal / … / Restoring a failed sync`.
- **New article** asks for the title first, because the address is made from it and a rename never moves
  it; then a starter (Runbook, Decision record, Onboarding guide, Blank) and a place. It is always a draft,
  and opens in the editor. The empty knowledge base offers the same four starters; an Observer reads that
  there are no articles yet.
- **Deleting** is a dialog that asks up front, when the article has articles under it, whether to _move them
  up_ (named: under which article, or the top level) or _delete them too_ (the button names how many: _Delete 3 articles_). A refusal shows
  in the dialog in the API's words; the deletion toasts _Undo_.
- **Search** is the issue query bar with the article vocabulary: mono, autocomplete on pause, values
  underlined when wrong with the valid ones one click away. Results are rows with the title, _Draft_, star,
  parent, who · when last updated, a one-line excerpt and neutral tag chips. An empty knowledge base shows
  the starters without a search field. `/articles` is the same list
  in one section per project. An excerpt is the body's prose: headings, tables and code are left out.
- **The global search box** in the top bar searches issues and articles at once and shows them in two groups
  with their totals and _See all N_. A filter only the other group takes is a quiet note in its place
  (_Articles have no assignee, so none are shown._); a query neither group can read is an error in both.
- **Referenced by** sits on the issue page under Links: the articles naming the issue, with _Draft_, parent,
  project key and last update; hidden while there are none.

## Reports

Built in Phase 5 (27 Sep 2026); the owner picked from rendered options.
The full list of decisions is reports.md § As built (web half). The conventions that apply to
every chart:

- **Colour comes from the API.** A mark wears its group's `series` slot (`--chart-N`), its
  status's label colour when grouped by status, or the category colours when grouped by
  category; Other is `--border-strong`. Nothing is recoloured by rank. Labels, values and
  legends are text tokens, never the series colour.
- **Every chart has its table**, with the same numbers, and every label, count, bar, slice and
  cell opens the issue list for exactly what it counts.
- **Never an empty axis.** An empty report shows the API's sentence and a button per filter to
  widen it; a period widens to _This month_ or _This year_.
- **Blank, not `--`, in a grid** (matrix and timesheet cells with nothing in them). `--` stays
  for a missing value in a table column: a Time report's estimate by person.
- **Matrix cells** are _Shade_ (grey steps, ink text at ≥ 4.5:1) or _Length_ (a hairline bar
  under the count), the viewer's choice; **Gantt bars** are neutral with the status category on
  their left edge, red at the end when overdue.
- Display choices sit at the right of the picker row as small segmented toggles as tall as the
  pickers beside them (_Bar | Pie_,
  _Table | Stacked_, _Shade | Length_, _Days | Weeks_, _Story points | Issues | Remaining estimate_); parameters are `Label Value ▾` pickers.
  The chosen option is filled (`--bg-active`, ink text); keyboard focus is the ring, so the two
  never look alike.
- A bar table's name column takes its own width up to 320 px, so bars start after the longest
  name; on phones the bar sits under the name and the figures keep their columns.
- On phones reports are read-only views: the picker row wraps, charts take the full width, and
  the matrix and Gantt scroll sideways; the timesheet lists each person's total, and tapping one
  opens their entries.
- When a period's days do not fit, the timesheet shows a whole number of day columns and scrolls a
  column at a time, with Earlier/Later day buttons in the Person header. It opens on the logged
  days, or on today when today has time.
- Wide grids scroll inside their frame: the header and total row stay, the name and total columns
  stay, with a hairline and a soft fade on the inner edge while content is under them.
- A refused period offers _Use this week_ and _Use this month_ as small outline buttons; a
  suggestion inside an alert is never tinted.

## Issue list

- Columns configurable per saved view
- Group by any field, with **filter-aware counts** on each group header
- Inline edit of status, priority, assignee without leaving the list
- Bulk select → bulk edit
- The search bar drives everything; the URL always reflects the current query,
  so any view is shareable by copying the address

## Notification centre

A dedicated inbox, not just a dropdown.

- Unread count in the app header
- Filters by kind: assigned, mentioned, commented, status changed, linked,
  due soon
- Mark read, mark all read, click through to the issue
- Grouped by issue so ten changes to one issue read as one entry
- Spans every organisation the person belongs to; each entry names its organisation, and
  opening one in another organisation switches to it first (decided 27 Sep 2026)
- The header count is entries with anything unread, not notifications
- The API sends each line's summary sentence, so the page composes no copy of its own

As built in 6a (web half, 27 Sep 2026; the owner's choices marked):

- **Where the count shows** (owner): both the top bar — an Inbox icon beside the theme toggle
  with the count on an accent pill, capped at `99+`, so it stays visible with the sidebar
  collapsed or on a phone — and the sidebar's Inbox item. Both read
  `GET /v1/notifications/unread-count`, polled at 30 s like every list, and drop at once when
  something is marked read.
- **One row per entry**, flat and hairline-separated: dot · key (or article / sprint icon) ·
  title (medium while anything is unread, secondary once read), with the actor's avatar or a
  system mark under the key and the newest summary on the second line · a count-chip column ·
  place · time · tick. On a phone the key column goes and the key starts the second line. Right: the project — prefixed with the organisation only for someone in more
  than one — and the relative time with its absolute tooltip. The chip expands the entry in place to its lines (avatar, or a calendar mark for _Due tomorrow_ / _Overdue_, which have no
  actor; the overdue mark is `--danger-fg`); an open entry's second line reads _N notifications,
  M unread_ and its own dot clears. _Show N more_ (the count not yet shown) pages the rest through
  the subject's own list; Load more adds three skeleton entries while it loads. A former member keeps the _Former member_ chip after the sentence.
- **Opening marks read** (owner): clicking a line marks that notification read; clicking the
  entry's title marks the whole entry. A tick at the row's end (muted until hovered) does the same without leaving. An entry from another organisation switches the session there first.
- **Filters** are the report pickers: _Kind_ (several; the kinds as people say them, grouped
  by area, with sprints and articles one choice each and reactions left out until something
  produces them), _Project_ (grouped by organisation), _Organisation_ (only for someone in more
  than one) and _Show_ all or unread only. The URL holds them (`?kind=mentioned,sprint&org=
&project=&unread=1`). With a kind, project or organisation chosen the button reads _Mark
  matching read_, at the same width, and marks only that. An empty inbox shows no filters and no
  _Mark all read_; the header reads _N unread across M organisations_ when the inbox spans several.
- **States**: skeleton rows; an empty inbox that says what arrives here and links to Settings →
  Notifications; a filter with no result naming it (_No notifications for mentions in Partner
  Portal._) with a button per filter to drop it; _Nothing unread_ under the unread filter; the
  header count reads _N of M unread_ under a filter; an inline error with _Try again_. Filters run
  Organisation, Project, Kind, Show, each reading _All_ by default.
- **Dashboard**: My work's rail shows the newest five entries with _Mark all read_ (owner).
- **No `g` shortcut for the inbox** (owner, 27 Sep 2026).

### Notification settings

`/settings?tab=notifications`. An _Email_ section first: in-app is always on, email is off until
chosen, choices apply in every organisation, digests arrive at 9am in the profile's time zone
(named, with a link to change it) — weekly on Mondays — and only when something unread is
waiting; _Turn every email off_ under that note, with _Undo_ in the toast. Then Issues, Comments,
Agile and Knowledge base from each preference's `area`, one row per kind: its name, when you hear
it, and a picker of Off / Instant / Daily digest / Weekly digest. _Mentioned_ carries a neutral
outlined _Most commonly enabled_ chip; _Reactions_ reads _In-app only_ instead of a picker.
Every change saves at once.

### Unsubscribe page

`/unsubscribe?token=`, in the `(auth)` split. It reads the preview and says what the link turns
off (_email about mentions and comments_, or _your daily digest_), and changes nothing until
_Turn these emails off_ is pressed. Done says what went off and that nothing else changed, with
_Open Settings → Notifications_. A missing or bad token says the link does not work and points
at the same settings.

## Keyboard

| Key                      | Action                                                    |
| ------------------------ | --------------------------------------------------------- |
| `/`                      | Focus search                                              |
| `c`                      | Create issue                                              |
| `g` then `i` / `b` / `r` | Go to issues / board / reports                            |
| `g` then `d` / `p` / `m` | Go to home / projects / my issues                         |
| `Tab`                    | Complete first search suggestion                          |
| `e`                      | Edit description                                          |
| `a`                      | Assign                                                    |
| `s`                      | Change status                                             |
| `⌘/Ctrl + Enter`         | Submit comment                                            |
| `?`                      | Shortcut reference                                        |
| `[`                      | Collapse or expand the sidebar                            |
| `Esc`                    | Clear the list selection                                  |
| `Alt + ↑/↓/→/←`          | Move the focused article in the knowledge base tree (3.5) |

Decided 25 Sep 2026, 1g. `?` opens the reference as a dialog over the current page;
`/shortcuts` renders the same table, from the one list in `apps/web/lib/shortcuts.ts`.
A shortcut appears there only once the thing it drives exists: `g b` arrived with Phase 3
(the current project's board, else the last project visited), `g r` with Phase 5 (the current
project's reports, else `/reports`). After `g`, the second key must follow within a second.
Bare keys are ignored while typing, inside a dialog or menu, and with a modifier.

Controls that appear on hover also appear when they take keyboard focus, and are always shown
on touch screens. Tab strips: ← → move between tabs and select, Home / End jump to the ends.

## Theming

Light and dark, following the system preference with a manual override. Every
palette token is defined for both. Dark mode is a first-class target, not an
inverted afterthought — the reference product is used predominantly in dark
mode.

## Responsive

Full functionality down to tablet width. On phones: issue list, issue detail,
comments and time logging work properly; board and reports are read-only
views. Nothing is hidden behind "please use a desktop".

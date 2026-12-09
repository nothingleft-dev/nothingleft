# Nothing Left — Design System

Everything here is implementable as-is with Tailwind v4 + shadcn/ui (the stack chosen
in `docs/tech-stack.md`).

| File | What |
|---|---|
| `design/DESIGN-SYSTEM.md` | This document: the rules every screen follows. |
| `design/tokens.css` | Every token, both themes. The single source of truth. |
| `design/scripts/palette.mjs` | Generates the 14-token palette from OKLCH targets. Edit this, not the hex. |

Hard product constraints this system implements come from `docs/ui-conventions.md`:
14 colour tokens shared by tags / statuses / priorities / types / charts, one-character
letter badges, `19 Sep 2026` and `8:48pm` formats, empty-value labels, dark mode as a
first-class target, keyboard shortcuts.

---

## 1. Principles

1. **Colour means deviation.** The UI chrome is monochrome (Vercel / X register): ink
   buttons, hairline borders, grey text ramps, neutral avatars and tags. Colour appears
   only where a value departs from its default state: a priority above Normal, a status
   that has started or finished, an overdue date, a quota past its threshold. The 14
   palette tokens carry that meaning; in a typical list row zero or one thing is
   coloured. One interactive accent (`--accent`) marks links, focus, selection and
   unread; it never fills a button and can be turned to grey with one variable.
2. **Dense by default.** 14px base, 36px rows, 32px controls. Teams under 20 people live
   in this tool all day; information per screen beats whitespace.
3. **Identifiers are code.** Issue keys, durations (`1h 30m`) and the query language are
   set in the monospace face. Nothing else is. That is the one typographic accent.
4. **Hairlines, not shadows.** In-page structure is 1px borders and background steps.
   Shadows exist only on popovers and dialogs, because only those float.
5. **Lists, not cards.** Repeated rows are hairline-separated rows. Cards are reserved
   for peer objects that are genuinely independent (project tiles). Stat rows are one
   ruled line of figures, never four boxes.
6. **Empty is an instruction.** Every empty section names the action that fills it.
   Nullable fields show their configured empty label in muted text, never a blank.

---

## 2. Stack decision

**Tailwind v4 + shadcn/ui, tokens as CSS custom properties.**

- `tokens.css` is copied verbatim into `apps/web/app/globals.css` (`bun run tokens:sync`
  in `apps/web`; the file is not imported across packages). Tailwind's
  `@theme inline reference` then maps utilities onto it:
  ```css
  @import "tailwindcss";
  @import "./tokens.css";
  @theme inline {
    --color-bg-app: var(--bg-app);  --color-bg-surface: var(--bg-surface);
    --color-text: var(--text);      --color-text-muted: var(--text-muted);
    --color-accent: var(--accent);  --color-border: var(--border);
    --font-sans: var(--font-sans);  --font-mono: var(--font-mono);
    --radius-sm: var(--radius-sm);  /* …and so on, one line per token */
  }
  ```
- shadcn's own variables (`--background`, `--foreground`, `--primary`, `--muted`,
  `--border`, `--ring`, `--radius`) are aliased to these tokens in `globals.css`, so the
  copied-in primitives restyle themselves with zero component edits.
- Theme switch: `data-theme="light|dark"` on `<html>`; absent means follow the OS.
  Persist the override in `localStorage`; the server renders a no-flash inline script.
- Recharts reads `--chart-1…8` via `getComputedStyle` at mount and on theme change.

### shadcn primitives to copy in (and nothing else until needed)

`button`, `input`, `textarea`, `select`, `checkbox`, `switch`, `dropdown-menu`,
`popover`, `command` (⌘K search and pickers), `dialog`, `sheet` (mobile issue sidebar),
`tooltip`, `tabs`, `toast` (sonner), `avatar`, `separator`, `scroll-area`,
`skeleton`, `calendar` (date picker).

### Custom components (not in shadcn)

`LetterBadge`, `StatusPill`, `IssueKey`, `Tag`, `IssueRow`, `GroupHeader`,
`StatusStrip`, `Meter`, `StatRow`, `Kbd`, `QueryInput` (autocomplete), `SprintLine`,
`ProjectCard`, `EmptyState`, `RelativeTime` (with the absolute tooltip).

---

## 3. Colour

### 3.1 Neutrals

All neutrals are `oklch(L C 260)` with C ≤ 0.01. Only L changes between tokens, so the
whole grey ramp is one dial.

| Token | Light L | Dark L | Use |
|---|---|---|---|
| `--bg-app` | 0.965 | 0.19 | Sidebar, canvas behind panels, group headers |
| `--bg-surface` | 1.00 | 0.225 | Main content, cards, inputs |
| `--bg-raised` | 1.00 | 0.27 | Popovers, menus, dialogs |
| `--bg-inset` | 0.955 | 0.275 | Code, kbd, meter tracks |
| `--bg-hover` / `--bg-active` | ink at 5% / 9% | white at 5% / 9% | Row and nav states |
| `--bg-selected` | accent at 12% | accent at 16% | Selected rows |
| `--border` | 0.91 | 0.31 | Every panel edge and divider |
| `--border-subtle` | 0.94 | 0.275 | Row separators inside a list |
| `--border-strong` | 0.84 | 0.38 | Inputs, hovered cards |
| `--text` | 0.20 | 0.93 | Primary |
| `--text-secondary` | 0.47 | 0.73 | Labels, meta |
| `--text-muted` | 0.63 | 0.56 | Timestamps, empty values, placeholders |
| `--text-disabled` | 0.77 | 0.42 | |
| `--ink` | 0.20 | 0.94 | Primary button fill |

Dark is a **selected** set of steps against surface L 0.225 (≈ `#1a1d21`), not an
inversion. The sidebar is one step darker than the content in both themes so the shell
recedes.

### 3.2 Accent — the brand colour

A warm yellow, hue 83. It is light (L 0.81 / 0.83), so it works as a **fill** and never
as body text on the surface.

```css
--accent-h: 83;      /* hue. The knob to turn. */
--accent-c: 0.16;    /* chroma. 0 = fully monochrome UI. */
--accent-l: 0.81 | 0.83                     /* per theme */
--accent:      oklch(var(--accent-l) var(--accent-c) var(--accent-h));
--accent-soft: color-mix(in oklch, var(--accent) 15%, var(--bg-surface));   /* active nav, selected rows */
--accent-text: oklch(0.52 …) | oklch(0.85 …) /* the same hue at a text-safe lightness: links (≥ 5:1, never near body ink) */
--on-accent:   oklch(0.17 0 0)               /* text on an accent fill: the unread badge */
--focus:       darker step on light, = accent on dark   /* focus ring */
```

Where it appears, and nowhere else: the zero and strike in the wordmark, the last bar
of the mark, the period after page titles (`Projects.`), the 2px active-nav bar and its soft tint, the unread count,
the unread dot in Inbox, selected table rows (soft), starred icon, the focus ring,
a `+1` reaction you made, links (`--accent-text`).
Never: button fills (those are `--ink`), status, priority, charts.

`--accent-h` is the only thing to change if the brand shifts; `--accent-c: 0` turns
the whole UI monochrome.
- **Focus ring: a flat 2px `--focus-soft`**, on every focusable element, always visible
  on `:focus-visible`. Not a surface gap plus a solid accent ring: that reads as a bright
  ring hovering off the control rather than as part of it. `--focus-soft` is the accent
  mixed down — 55% on dark, 80% on light — because the
  accent is light on dark and dark on light, so the same percentage is not the same
  strength. Those two numbers are the *lowest* that clear the 3:1 a focus indicator
  needs (WCAG 1.4.11): 3.92:1 on `--bg-surface` and 3.68:1 on `--bg-raised` in dark,
  3.28:1 in light. 35% was tried first and measured 2.35:1 / 1.71:1 — it looked right
  and failed, which is the whole reason the number is written down here.
- **Declare the ring once.** It lives on `:focus-visible` in `globals.css` and nowhere
  else. A component that adds its own `focus:ring-*` gets a second treatment, and the
  product ends up loud on the controls that forgot and quiet on the ones that did not.

### 3.3 The 14-token palette

Each token has three roles per theme, written as `oklch()`. Values are generated by
`palette.mjs` and verified on their sRGB equivalents: every `fg` on its `bg` ≥ 7:1,
every `solid` on the surface ≥ 3:1, in both themes. Neutrals are also `oklch()` at hue
260 with chroma ≤ 0.01, so the greys share one temperature across themes.

| Role | Where |
|---|---|
| `--palette-{hue}-bg` | Tinted fills: tags, letter badges, banners |
| `--palette-{hue}-fg` | Text on that fill |
| `--palette-{hue}-solid` | Dots, priority edges, distribution strips, meters, chart marks |

Hues: `red orange amber yellow lime green teal cyan blue indigo violet pink brown gray`.

Use via the utility class `.c-{hue}`, which sets `--c-bg / --c-fg / --c-solid` on the
element. Components style against the role, never the hue:

```html
<span class="badge c-amber">M</span>     <!-- Major -->
<span class="tag c-teal">onboarding</span>
<i class="dot c-green"></i>
```

### 3.3a Label colours (statuses, priorities, types)

Statuses, priorities and types are coloured from their own grid, not the 14-token
palette, and none of the three is neutral by default. A 40-swatch grid: 8 families (`gray red orange yellow
green teal blue pink`) × 5 shades, pale `1` to deep `5`, named `green-1` … `pink-5`.
Generated by `palette.mjs --labels --write` into its own block in `tokens.css`:

| Role | Where |
|---|---|
| `--label-{name}-bg` | the swatch; one value in both themes |
| `--label-{name}-fg` | text on it — dark or light, whichever reads better, chosen by the script |
| `--label-{name}-solid` | dots and edges: the nearest shade of the family that clears 3:1 on each theme's surface |

`.l-{name}` sets `--c-bg / --c-fg / --c-solid`, so `LetterBadge` and the status dot
style against roles exactly as `.c-{hue}` does. Five swatches are fixed colours rather
than generated ones, text included (`red-3`, `pink-3`, `yellow-2`, `green-1`, `gray-4`);
`red-3` keeps its fill and has worn dark ink since 24 Nov 2026 (4.75:1; the pale ink it came with
was 3.4:1). Every pair clears 4.5:1.

The picker (`components/label-color-picker.tsx`) is the 8 × 5 grid of `a` swatches in a
popover, families as columns.

### 3.4 Semantic mapping (seeded defaults)

| Concept | Label colour | Letter |
|---|---|---|
| Priority Show-stopper / Critical / Major / Normal / Minor | `red-3` / `pink-3` / `yellow-2` / `green-1` / `gray-4` | `S` `C` `M` `N` `M` |
| Type Bug / Feature / Task / Epic | `red-2` / `blue-2` / `gray-2` / `pink-2` | `B` `F` `T` `E` |
| Status Submitted · Open · In Progress · Reopened | `gray-1` · `blue-2` · `yellow-2` · `orange-2` | |
| Status Fixed · Closed | `green-2` · `green-3` | |
| Status Can't Reproduce · Duplicate · Won't fix · Obsolete | `gray-2` | |
| Status category backlog | hollow dot; 40 %-opacity segment in strips | |
| Status category cancelled | **hatched** in strips and dots; key struck through | |

Backlog, unstarted and cancelled all sit in gray deliberately: they differ by texture
(faded, solid, hatched), so the distinction survives colour-vision deficiency and print,
and a strip only lights up where work is actually moving (amber) or finished (green).
Resolved issue keys (done + cancelled) render struck through everywhere.

**Tags** are neutral outlined chips in lists and board cards. Their palette colour shows
on the issue page (beneath the title), in the tag manager, and in charts.

**Avatars** are DiceBear styles, rendered by the API (`GET /avatars/{kind}`) rather than a hosted service. People use the `initials` style over a **five-colour
pastel set**, picked deterministically from the seed so one person keeps one colour:

```
backgroundColor=ffe3ea,e3edff,e2f5e9,fdf1d4,efe6ff   textColor=151618
```

Person avatars do not carry the theme's neutrals. A wall of identical grey circles is harder to scan
than a wall of faintly different ones, and colour that identifies a person is not the
deviation-signalling colour rule 1 is about — it never competes with a priority badge
or an overdue date for meaning. The set is deliberately pale enough to read on both
themes without swapping, and the fixed dark text clears 15:1 on every one of the five. The
letters are weight 600 in the style's plain `alt` variant, as on project marks below.

**Projects** use the same `initials` style on the project's own `avatar_color`, the hue
picked in project settings, seeded by the project key:

```
/avatars/project?seed=<project key>&color=<avatar_color>
```

The initials are white at weight 600 on every hue, in the style's plain `alt` variant (the
default variant overlays a blended, half-opacity copy of the letters, which washes them out
at sidebar size). The background is the hue's light-theme `solid`, one value for both
themes, deepened until white clears **APCA Lc 75**. WCAG 2 ratios were not enough: they
rated dark text on the mid-tone hues (orange through cyan, pink) at 4.5–6:1, while APCA put
it at Lc 36–46, and at 22 px it read as unreadable. Hues whose `solid` falls short come out a
step deeper; the rest keep it.

`palette.mjs --marks --write` generates the colours twice: as hex in
`apps/api/src/config/project-mark-colors.ts`, and as `--mark-{hue}` / `--mark-text` in
`tokens.css`, which `.c-{hue}` exposes as `--c-mark`. The colour picker in project settings
and the loading stand-in draw from those tokens, so the swatch, the stand-in and the image
are the same colour. Edit the script, never either output.

The API builds the URL (`Project.avatar_url`), so a recolour changes the URL and the
immutable cache never serves the old colour. `avatar_color` and `avatar_initials` draw the
stand-in while the image loads.

The pastel five and the project mark colours are the one place a colour lives outside
`tokens.css`, because the mark is an SVG the API renders and cannot read the stylesheet.
The pastels are restated in exactly one constant — `AVATAR_PASTEL_BACKGROUNDS` and
`AVATAR_INITIALS_TEXT` in `apps/api/src/config/constants.ts`; the project colours are
generated, as above. Nowhere else.

Organisations use the `blobs` style seeded by the org name, and are the more saturated
mark of the two. Initials render underneath as the offline fallback. Real photos
replace the generated one when a user uploads.

**Resolved issues** dim as a whole: key struck and muted, title struck and muted, badges
at 55 % opacity. The row still sits in its group; it just recedes.

### 3.5 Chart series

Fixed order, validated CVD-safe for adjacent pairs in both themes with the dataviz
validator (worst adjacent ΔE 10.8, normal-vision ΔE 20.6):

`blue → orange → teal → amber → pink → green → violet → red`

Rules: never cycle; a ninth series folds into "Other"; colour follows the entity, never
its rank; a filter that changes the series count must not repaint survivors. Series
labels and values wear text tokens, never the series colour. Status-category colours
are used only when the chart *is* grouped by status.

**A project is its own colour** (owner, 5 Nov 2026): a chart grouped by project paints each
project in its `avatar_color`'s `solid`, not a series slot, so the bar matches the mark in the
sidebar. Two projects in one chart that share a colour: the one created first keeps it and the
later one takes a hue no project in the chart wears, said in a line under the chart; once every
hue is taken, the next is striped (45°, so it never reads as the cancelled hatch). The mark
itself never changes. Wherever a project is named as a thing to pick or a group heading (pickers,
the issue's Project field, list and knowledge-base groups), its mark sits beside the name.

**Colour only where it means something.** A bar table of people or work types is neutral ink
(`--text-muted`): the names identify them, and eight hues would only compete. Status, category
and project colours stay, because there the colour is the meaning.

**Magnitude in a grid** (the matrix report) is a neutral ramp, not a hue: `--heat-1…5`
mix the text colour into the surface at 8 / 15 / 23 / 31 / 40 %, so ink text clears 4.5:1 on every
step in both themes (40 % is the cap: at 43 % ink drops to 4.35:1 in dark). The ramp lives in the `--heat-1…5` tokens. The alternative the viewer can pick
is a hairline bar under each count, `--text-muted`, as long as the count's share of the largest
cell. **Timeline bars** (Gantt) are the text colour at 22 % on the surface with a 1 px rim at 34 %, and the status
category as a 4 px left edge that sticks to the timeline's visible start — the board card's dot, stretched — hatched when cancelled, and a
5 px `--palette-red-solid` end cap when an open issue is past its due date.

---

## 4. Typography

| Role | Face | Size / line | Weight | Notes |
|---|---|---|---|---|
| UI body, rows, inputs | Inter | 14 / 20 | 400 | The base. `cv05 cv11 ss01` features on. |
| Secondary meta, tags, timestamps | Inter | 13 / 18 | 400–500 | |
| Micro (legend, kbd, counts) | Inter | 12 / 16 | 500 | Never below 12px. |
| Issue title on detail | Inter | 15 / 22 | 500 | |
| Section heading | Inter | 14 / 20 | 600 | Same size as body; weight carries it. |
| Page title | Inter | 22 / 28 | 600 | `-0.01em` tracking |
| Issue h1 | Inter | 26 / 32 | 600 | `-0.01em` |
| Stat figure | Inter | 22 / 28 | 600 | Tabular figures |
| Hero figure | Inter | 34 / 40 | 600 | At most one per view |
| Issue key, duration, query, PAT | JetBrains Mono | 13 / 18 | 400–500 | The only mono use |

- Tabular figures (`tnum`) on every number that sits in a column or a stat.
- No all-caps labels, no letterspaced eyebrows. Section titles are sentence case.
- A field label is 14/500 in `--text-secondary`, above its control; the text beside a checkbox
  or radio is 14/400 in ink. A group heading inside a section (_Issues_ and _Comments_ in
  notification settings, _Watching_ and _Fields_ in the issue rail) is 14/600 in ink with 24 px
  above it and 8 px below, never lighter than the rows under it.
- Line length ≤ 80 characters in prose (descriptions, comments, KB articles): cap the
  markdown column at 72ch.
- Fonts load from Google Fonts with `display=swap`; the `system-ui` stack is the
  fallback and must look acceptable, since self-hosters may block the request.

---

## 5. Space, size, radius

4px grid. `--space-1…16` = 4, 8, 12, 16, 20, 24, 32, 40, 48, 64.

| Element | Size |
|---|---|
| List row | 36 (`--row`), 32 dense, 40 two-line |
| Control (button, input, select) | 32; small 26; large 36 (search, primary CTA) |
| Icon | 16 (14 in dense rows) |
| Letter badge | 18 × 18, radius 3 |
| Avatar | 26; 22 in rows; 32 in headers. Square for orgs/projects, round for people. |
| Sidebar | 248, collapsed 56 (`[` toggles; state remembered per user). Collapsed, a project's mark opens its sections in a flyout on hover, click or keyboard (1 Nov 2026) |
| Top bar | 48 |
| Right rail | 336 |
| Page padding | 24; 16 on phones |
| Content max width | **none** — pages are fluid and fill the viewport at every sidebar state; only article prose is capped, at 72ch; on the issue page the 960 px column sets the width. `--content-max` is unused by the shell. |

Radius: 3 badge · 4 buttons, inputs, tags, pills · 6 cards, panels · 8 dialogs, popovers.
Radius encodes hierarchy: the bigger the floating surface, the rounder.

**Overlays.** Dialogs sit on `--bg-raised` with `--shadow-dialog` over the `--bg-overlay`
scrim, popovers and menus on `--bg-raised` with `--shadow-popover`; both radius 8, the shadow
carrying the edge. A dialog is anchored 12 % of the viewport from the top, not centred, so its
title stays put while its content grows or shrinks. When it is taller than the viewport, its
header and footer stay in view and only its body scrolls. A popover never runs past the
viewport (8 px gutter) and gives up height from its list, never from its search box. A dialog
keeps a 16 px gutter at any width. Its footer is right-aligned: an outline _Cancel_, then the one
primary (or danger) action, 8 px apart; a destructive secondary action sits alone at the left.
An inline editor (description, comment, article) is the exception: its primary comes first,
left-aligned under the text, then _Cancel_. A list cut
off at its edge fades out over its last 24 px until its end is reached; a list that fits never
fades.

Motion: 120ms for hover/press/focus, 200ms expand/collapse/popover, 320ms dialog and
sidebar. `ease-out` for entering, `ease-in-out` for state changes. Everything collapses
to 0ms under `prefers-reduced-motion`. No page-load animation.

---

## 5a. Brand

- **Mark**: four slanted bars, right-aligned and shortening downward, a burndown on its
  side; the last, shortest bar is accent. At 32 px and below it switches to a drawing
  snapped to a 16 px grid (bars 2 px tall, 2 px apart), because the master's thin bars
  blur at favicon size. Ink follows the theme; the accent bar stays accent everywhere.
- **Wordmark**: `nothing left` in Inter 700, lowercase, outlined. The `o` is an accent
  ring (zero, the count of what is left) and `left` is struck through by an accent bar.
  15 px tall in the sidebar and auth headers. No white-on-accent version: at small sizes
  the ring and strike disappear into the yellow.
- Top-left of the sidebar, above the organisation switcher; collapsed sidebar keeps only
  the mark. The app renders mark and wordmark inline from
  `apps/web/components/shell/brand.tsx` so they follow the in-app theme. The favicon,
  `apps/web/app/icon.svg`, is the small drawing and follows `prefers-color-scheme`.
- **Full-page loader**: the mark at 40 px with its bars burning down one by one, shortest
  first, then returning. Static under `prefers-reduced-motion`. On the page surface; its label
  (_Checking your session_) shows under the mark after one second.
- The same accent period closes every page title (`My work.` `Projects.` `Issues.`),
  implemented as `h1::after`. Never on content titles such as an issue's summary.

## 6. Shell

```
┌──────────┬────────────────────────────────────────────────────────────┐
│ Org ▾    │ Breadcrumb            [ Search or query  ⁄ ]  [Create c] ☼ ◯ │  44
│ Home     ├────────────────────────────────────────────────────────────┤
│ Inbox  4 │                                                            │
│ My issues│  Page title   date                       [tab] [tab]       │
│ Starred  │  ───────────────────────────────────────────────────────   │
│          │  stat │ stat │ stat │ stat                                 │
│ Projects+│  ───────────────────────────────────────────────────────   │
│ ▾ PP     │  ┌ main column ───────────────────┐ ┌ rail 320 ─────────┐ │
│   Issues │  │ section                        │ │ section           │ │
│   Board  │  │   rows…                        │ │   items…          │ │
│   …      │  └────────────────────────────────┘ └───────────────────┘ │
│ ▸ IT     │                                                            │
│ Saved    │                                                            │
│ views    │                                                            │
│ ──────── │                                                            │
│ Settings │                                                            │
│ ? Keys   │                                                            │
└──────────┴────────────────────────────────────────────────────────────┘
   240
```

- **Sidebar** sits on `--bg-app`; content on `--bg-surface`. Top: the **organisation
  switcher** (ink mark, name, "Organisation" caption, ⇅). Active nav item: `--bg-active`
  plus a 2px accent bar at the far left. Projects expand inline to Issues / Board /
  Backlog / Reports / Knowledge base; the project key is its own column so it is never
  confused with the org. Saved views list below with a neutral dot and count.
  A list cut off by the footer fades at its edge with its last pixels clear, and the current page's row scrolls into view; once the list scrolls, a hairline sits under the organisation switcher. The collapsed rail marks unread inbox items with an accent dot on the icon. Footer: Organisation, Settings, Shortcuts (keyboard icon, `?`), the current user (avatar + name + ⇅, opens the account menu), and **Collapse**; every row's label starts on the same line. While a list loads it shows as many skeleton rows as it had last time. With no current organisation the sidebar keeps Home (the organisation chooser), Inbox, Settings, Shortcuts and the account, and says to choose an organisation; the top bar drops search and Create issue. Collapsed = icons only, tooltips on hover.
- **Top bar** holds: breadcrumb, the search/query input (`/`), Create issue (`c`), the Inbox
  icon with the unread count on an accent pill (in the top bar as well as the sidebar, so
  it survives a collapsed sidebar and phones), theme toggle. The theme button shows a sun, a moon, or a sun-and-moon for System. The search shows skeleton rows while it searches and preselects the first result, so ↵ opens it; keys take the width of the longest key shown. The search input is set in mono because it *is* the query language;
  its placeholder shows a real query.
- **Breadcrumb.** Past four crumbs the middle ones fold into one `…` menu, so a trail reads
  `Projects / Partner Portal / … / Restoring a failed sync`. Short labels never shrink; a long name
  gives way first, truncating (full text in its tooltip) to about ten characters, and the current
  crumb is capped at 16rem. A project crumb loading its name is a text skeleton, never the key.
  Below 1024px the trail is the parent and the page; on phones it is the page alone. A top-level page (Home, Inbox, My issues, Settings, New issue, …) shows no trail: its title names it. A missing article ends the trail at Knowledge base; a key that did not load has no copy button.
- **Create issue** is an outline button: it is on every page, so the page's own primary action stays the one filled button. It keeps its place as a skeleton of its exact width while the viewer's roles load, and as an empty slot of that width for someone who may not create an issue and on `/new-issue`, so the search box never moves. The Inbox pill caps at `99+` in the top bar and the sidebar alike. Keycaps (`/`, `c`) show from 1024 px; on a page with its own query bar the box shows no `/`, because `/` goes to that bar. The placeholder's prose is in Inter and only its example query in mono. On phones search is an icon that opens the box over the top bar, and Create issue is a `+` icon, whose 44 px slot is kept for someone who may not create an issue.
- **Placeholders** ellipsize, never clip under a kbd. Below 1024px the search box and the query
  bar show the short form: the example query alone (`Search · tag: rca`, `assignee: me
  #Unresolved`).
- **Create issue** shows only to someone who may create an issue somewhere (Contributor or
  above in at least one unarchived project, or an organisation admin), and never on
  `/new-issue`.
- Below 1200px the rail drops beneath the main column as a 2-up grid. Below 900px (the `shell`
  breakpoint, `--breakpoint-shell` in `globals.css`) the sidebar becomes a sheet behind the top
  bar's menu button, stat rows go 2-up, and rows hide tags / status / assignees.

---

## 7. Components

### Letter badge
18×18, 11px/600. **Filled** in the value's label colour for statuses, priorities and
types; **neutral outlined** for work types, which have no colour. Always with a `title` tooltip naming the value. Used wherever a row must show
priority and type in ≤ 44px: lists, link lists, inbox. Board cards show a dot and the name
instead: a card has the width, and letters there read as noise. In a settings list the badge
(or an option's colour swatch) sits in one 24 px frame with a chevron: the button that opens its
colour and letter.

### Status pill
Dot (8px; gray hollow for backlog, gray solid for unstarted, amber for started, green
for done, gray hatched for cancelled) + name, 13px secondary text, 26px tall, min-width
104px so columns align. Hover reveals a hairline border to
signal inline editability; click opens a `command` picker.

### Issue key
Mono 12px, `--text-secondary`. Struck through and muted when resolved. Copy on click on
detail pages. Never wraps. In a picker or a list of linked issues the key takes a fixed 8ch
column, so the titles after it line up.

### Tag
20px tall, 12px/500, radius 4, at most 160 px wide (the full name in its tooltip). In lists:
neutral outlined chip. On the issue page and in the tag manager: the tag's swatch at part
strength over the surface (`--tag-tone`: 55% light, 30% dark) with the page's ink, so a chip
keeps its hue and its place from pale to deep, a row of chips stays quieter than the title
and the status, and every swatch reads in both themes (24 Nov 2026). Displays `name` as typed. Inline `×` on
hover or keyboard focus only where removal is allowed, laid over the chip's right end so the chip
never grows; always shown, with its own room, on touch screens.

### Issue row (32px)
`[P][T] KEY  Title  sub-progress · tags … · status · due · assignees`
Grid columns: `auto auto minmax(80px,auto) minmax(0,1fr) auto auto auto auto`.
Title truncates; nothing else does. Overdue due-dates use `--danger-fg` + 500; today
uses `--text` + 500; everything else muted. Multiple assignees show as the assignee stack
(below). Unassigned = dashed hollow circle, tooltip "Unassigned".

### Assignee stack
Up to three avatars overlapping 4 px including their 1.5 px surface ring, then the first
person's name and `+N`; the `+N` never truncates. Without the name, more than three people end
in a `+N` chip of the avatar's size. The tooltip lists everyone.

### Person name
Wherever a person is named: avatar (when the place shows one), name, then the state chip:
*Inactive* for a deactivated account (name in muted ink), *Former member* for someone removed.
The chip gives way before the name when space runs out. Compact places that already name the
state in a tooltip (the assignee stack in rows and on cards) leave the chip out.

### Group header (28px)
`--bg-app` band, 12px/500 secondary text, count in muted regular. Counts respect the
active filter. Overdue groups colour the label `--danger-fg`.

### Status distribution strip
6px tall, 2px gaps between segments, radius 3 on the ends only. Segments are
`--c-solid`; cancelled segment hatched. Always followed by a legend (dot + name + bold
count) so identity is never colour-alone. Hover on a segment: "58 cards in status Open".
The same component lives on the board header, project cards, and sprint lines. A strip by category
reads Backlog · Not started · In progress · Done · Cancelled; legend counts are grouped (`30,544`).

### Meter
4px track (`--bg-inset`), fill `--c-solid`. Blue for neutral progress, amber ≥ 80%,
red ≥ 95% for quota meters. Progress past its target (logged time past the work week) keeps the
target's share neutral and ends in an amber cap.

### Stat row
One `border-top`/`border-bottom` band; figures 20px/600 tabular; label 12px secondary
under each; vertical hairlines between. Optional small unit (`of 40h`) and delta
(`+7 vs last week`, green/red by direction × whether up is good). An alert figure
(overdue) is `--danger-fg`. Max 5 per row.

A linked figure makes its whole cell the link, meter included. Hover and keyboard focus
wash the cell in `--bg-hover` from hairline to hairline, brighten the label to `--text`
and fade in a small arrow after it; the figure itself never changes. No underline, no
scale, nothing moves. A row with any link insets its outer cells 12px so the figure
clears the wash's edge.

### Tabs
Page-level tab strips (account, project and organisation settings; the issue's Activity and
Links) are one component: a single row on its own line under the page title, left-aligned,
never in the header's actions and never wrapping. When it does not fit it scrolls sideways,
with a 24 px fade on the side that has more, and the selected tab is scrolled into view.
Selected is ink text at 500 plus a 2 px ink underline sitting on the row's rule; hover is the
plain `--bg-hover` fill, so the two never look alike. A count after the label is
`--text-secondary`. Keyboard: ← → Home End move and select. **Segmented** stays for a toggle
of 2–4 options (dashboard My work | Projects, Active | All, theme); it never wraps either.

### Counts on a selected fill
A count inside a selected or active control (a nav item, a tab, a saved-view pill, "Relates
to 1") is `--text-secondary`. Muted on `--bg-active` falls under 4.5:1.

### Checkbox
A **mixed** checkbox (some rows selected) is the checked ink fill with a minus. A task-list
box the reader cannot tick sits on `--bg-inset` with a `--border` edge (ticked: a
`--text-muted` fill), so it never looks like one they can.

### Tooltip
Opens after 400 ms; moving to a neighbour within 300 ms opens its tooltip at once. Sits 6 px
from its trigger, keeps 8 px from the viewport edge and wraps at 20rem. Keyboard focus opens
it; focus a dialog or sheet moves on its own does not.

### Picker
A search box over a list. It opens with the keyboard highlight on the checked row, so
highlighted and chosen never disagree; typing moves it to the first match. The check sits in
the trailing column in every picker, single or multi.

### Text action
An action inside a sentence ("No linked issues. *Add links* to …", "Choose another file", a
banner's "Cancel deletion"): text with a 1 px underline at 45 % of its colour at rest, a
full-colour 2 px underline and ink text on hover, the focus ring on keyboard focus. Never bare
bold text, never an underline that disappears on hover.

### Load more
Every "Load more", "Show more", "Show later …" and "Show all N" is one small outlined button
whose width holds while it loads ("Loading…"), with what is shown so far beside it when the
count is known ("Showing 100 of 160").

### Kbd
11px/500 muted, `--bg-inset`, 1px border with a 2px bottom. Shown inside the Create issue
button (`c`), the search input (`/`), and the shortcuts nav item (`?`).

### Banner
Full-width, `--warning-bg`/`--warning-fg` (or danger), 12px, icon left, single action
link right. Only rendered when the condition is true (storage ≥ 80%, seats > 20).

### Empty state
Muted 12px sentence inside the section it replaces, naming the action:
*"Internal Tools has no active sprint."* / *"Plan one from the backlog"* as a link.
The first-project empty state (`docs/onboarding.md`) is the one exception that gets
three equal actions.

### Load error
A read that failed with nothing loaded: the inline alert (§ 9, danger tint and icon) with the
sentence _"The members could not be loaded."_, the server's reason under it when there is one,
and an outline small **Try again** button at its end. The alert is as wide as its sentence (at most 48rem), so the button stays beside what it answers on a wide page. Never the empty-state frame,
never an empty list, never `0` (a failed figure is `–`). A failed refresh keeps what loaded
under a one-line warning-ink notice with the same button. A page whose one subject failed to load
(an issue) uses the full-page template, as its 404 does: key in the heading, the reason, Try again
and the way back; under the request limit it drops Try again and says it loads by itself, while the
shell banner keeps the countdown. Code: `components/query-state.tsx` (`LoadError`, `StaleNotice`,
`QueryState`).

### Refreshing
Content kept on screen while a new answer loads steps its ink down one level (`--text` →
`--text-secondary`) and dims its images and avatars; surfaces, borders and backgrounds never
change. Utility: `is-stale` (also as `aria-busy:is-stale`).

---

## 8. The dashboard

Route: `/dashboard` (Home; `/` redirects). Two compositions, tabs, default by role. Contributors and Observers
see only **My work** with no tab bar. Project Admin and above see **My work | Projects**
and land on Projects.

### My work
1. Stat row: Overdue (alert) · Due today · Open assigned to me (with project count) ·
   Logged this week (with meter vs the org workweek, the week's make-up on hover of the
   unit). Logged time is the user's own time on any issue they can read, whoever it is
   assigned to now, and links to their timesheet.
2. **Assigned to me**, grouped Overdue / Today / This week / Later / No due date with
   filter-aware counts. Ten rows in all, never more: every non-empty group first gets an
   equal share (at most three), the rest goes to the earliest groups. Each group fetches
   its own rows (`group_limit`), so a long Overdue never empties the later groups. A group
   with more says _View all 13 overdue_ and opens that group's own query; the header link
   _View all assigned issues_ goes to the issue list with
   `assignee: me #Unresolved sort by: due date asc` grouped by due date.
3. **Starred**, five by due date, *View all N starred*.
4. Rail: **Inbox** (grouped by issue, unread dot, "Mark all read"), **Active sprints**
   the user has issues in (days left, red under 3 days, personal strip), **Recently
   viewed** (this device, one list per account and organisation; an issue that no longer
   opens drops out).
5. Empty states name a destination the user can reach: _Open the Mobile app backlog_
   with one writable project, _Browse projects_ otherwise; _press c to create one_ only
   for someone who can create.

### Projects
1. Org banners when relevant (Org Admin and Owner).
2. Toolbar: _Show_ Active | All, _Sort_ Needs attention | A–Z, the count, and _New
   project_ (outline, small) for those who may create one. **Active** is the default and
   governs the stat row, the cards and every drill-down: the archived projects' keys are
   negated in each list link, since a search reads archived projects too. **All** adds
   archived cards, marked _Archived_, after the active ones. **Needs attention** orders by
   overdue, then unassigned, then open, so an empty project sinks to the end.
3. Stat row: Open · Overdue · Unassigned · Resolved 7d (with delta; no change is neutral
   `±0`) · Created 7d.
4. **Project cards**, at least 600 px wide (one column at 1440, two on wide screens, the same for every
   role): avatar, name, key, lead → active sprint line with dates, days left, strip + legend (or
   *No active sprint · All issues by category* over the category strip, with *Plan one from the
   backlog*) → five figures on one line, in the stat row's order and words → team load
   (avatar + first name + open count; more than 15 open is danger ink with a tooltip that
   says only that) → footer links and "Updated N ago" with the absolute tooltip. The card
   is not a link, so it has no hover state; its links do.
5. Rail, Org Admin and Owner only: **Members and limits** (seat meter, storage meter; a
   sentence appears under a meter only once it passes 80% — pricing lives in settings),
   **Activity** (org-level audit feed; each line names its subject — `@username`, a
   field's name — and links the project key it carries). A Project Admin sees the same
   cards across the full width, without the rail: the audit feed and project creation are
   an Org Admin's.

A section whose data failed to load says so with _Retry_ in its place — never a zero or an
empty list. When every read fails, the page shows one alert with Try again and nothing else. A
refresh that fails keeps what loaded before under one notice under the header (sections carry
no mark of their own); a failed stat row shows `–`, not `0`. Each figure's link wraps the number and its label, so its
name reads _100 Overdue_.

Every number is a link to the filtered list that produced it.

**Project home**: the same stat row words as the organisation dashboard (Open issues · Overdue ·
Unassigned · Resolved 7d · Created 7d). The rail (People, Active sprint) keeps its column in every state;
an empty project shows the ways to start in the main column, as one bordered list. Section bodies are
hairline boxes with a 12 px inset.

## 8a. Issue list

Route: `/projects/PP/issues?q=…` (also `/issues?q=…` across projects). **The query bar drives everything and the URL mirrors it.**

1. **Query bar** (36 px, mono): the live query in the product's search language,
   attributes in secondary ink, values in primary. `/` focuses. Right: `Save view`.
   Autocomplete drops below in groups — Attributes (with plain-language description),
   Values (grouped by source), Saved searches, Recent — footer *⇥ completes the highlighted
   item · ↵ runs the search*. A refused query shows its message and the valid values as one-click
   chips in a popover under the bar, over the page, never pushing it down; the last results stay
   under it, dimmed.
2. **View tabs**: saved views as pills with counts; the active one filled. Tabs that do not fit
   go behind *N more*; the open view always shows. The active view's actions are a ⋯ button after
   the tabs. On a project's list an organisation-wide view shows *4 of 6* (in this project of
   everywhere). Right: `Group by ▾`, `Columns ▾`, export.
3. **Table**: sticky header; columns `☐ P T Key Title(+meta) Tags Status Assignee Due
   Updated`. Meta after the title in muted 12 px: subtasks `4/9`, comments, attachments.
   Group headers carry the status dot, filter-aware count, and `showing N` when
   truncated; resolved groups start collapsed. Checkboxes appear on hover; selecting
   any row shows them all. When the columns are wider than the page the table scrolls sideways
   under a frozen checkbox, P, T, key and title; the header still sticks and the right edge fades
   while columns are hidden.
4. **Bulk bar**: only while a selection exists, it takes the toolbar's place right above the
   checkboxes and sticks to the top as the list scrolls (the table header sticks under it):
   `☐ N selected of M | Status · Assignee · Priority · Type · Due date · Tags · Sprint |
   Edit fields… · More … Delete · Clear Esc`. Raised surface, strong border, icon + label on
   every action. _Edit fields…_ is a side sheet that starts empty: _+ Add field_ adds only the
   fields to change, custom fields included, each with a "Now:" line of what the selection
   holds. Delete shows only for a Project Admin. A floating bottom pill was tried first and
   went unnoticed (owner, 9 Dec 2026).
5. Inline edit: the status pill and assignee open a `command` picker in place.
6. Phones: key + title + status only; the query bar stays.

## 8b. Issue page

Route: `/issue/PP-622/<title-slug>` (routes: `docs/frontend-guide.md#routes`). Two columns: main (max 960 px) and a **sticky field rail**
inside the scrolling page. The page has one scroll: a rail taller than the viewport moves with
the page until its last line is in view and holds there, so every field is reached by ordinary
scrolling and no pane has a scroll of its own (24 Nov 2026). Below 1100 px the rail stacks under the issue.

**Top bar**: breadcrumb `Projects / Partner Portal / Issues / PP-622 ⧉` with a copy-key
button; right: `‹ 12 of 96 ›` pager (j / k), Create issue, theme.

**Main, top to bottom**
1. Title (26 px; 22 px past 70 characters) with one group of actions on its first line: attach
   files, star (accent when on, implies watch), vote with its count, more. A reader who cannot
   edit sees a *View only* chip at the head of the group. Nothing sits above the title but the
   parent line and the archived notice; provenance is in the rail.
2. Tags as removable chips directly under the title, plus `+`: one row, each chip 20 px high and
   at most 160 px wide, the rest behind `+N`. This is the one place
   tags wear their palette colour. The key-field strip follows (below).
3. Description, under its own heading with *Edit* (`e`) at the right end: rendered markdown,
   15 px / 22, in the issue column (max 960 px) with its editor and the key-field strip
   (owner, 2 Nov 2026); prose keeps a 76-character measure while code, tables and images use
   the column (owner, 24 Nov 2026), checkable task lists,
   inline code, images as bordered blocks. A code line longer than its block fades at the edge it
   runs past and scrolls sideways. Never click-to-edit.
4. Links: tabs per link type with counts (`Subtasks 3`), `Add links`. Rows: P, T,
   key (struck when resolved), title, status pill. Empty, it is the heading row alone:
   *Links · No linked issues*.
5. Attachments: count, `Hidden files N · show`, `Attach files`; no overflow menu until
   something needs one. Image thumbnails; file tiles with a neutral type square and size. Image tiles sit on a grid of 2, 4 or 6 columns by the column's width and file rows on 1, 2 or 3, so a file row is two image columns and both lists end on the column's edge. Long names are cut in the middle so the extension stays.
   Hidden entirely while the issue has no files (`docs/ui-conventions.md` § Issue page).
6. Activity: tabs All / Comments / Spent time (total) / History. Entries grouped by
   save (`change_group_id`): one header, several `Field: old → new` lines. A comment
   saved with a change shows the change in a bordered block under the comment body.
   Time entries: mono duration, work type, note. Reactions: the fixed five, yours
   accent-outlined. A hairline joins consecutive entries. MCP actors get the `⌘` mark.
7. Comment editor: block type, B I S A, quote, code, link, lists, task list, code
   block, table, image; `Visual | Markdown` toggle; `Add comment ⌘↵`, `Cancel`,
   `Add spent time` right-aligned. No visibility dropdown, no AI button. The toolbar is one 36 px
   row; tools that do not fit go, from the end, under ⋯ More formatting. It stays at the top of the
   page while a long text is edited. In edit mode the text keeps the x it has when read (the frame
   bleeds by its padding).

The issue, article and create-dialog titles edit in place in a field that wraps like the title
it replaces, so the start of a long title never scrolls out of view. Enter saves (or submits
the create form); it never adds a line, and pasted line breaks become spaces.

**Key-field strip** (option C, owner, 2 Nov 2026): under the tags, one hairline-bordered
row of cells, label above value: Status, Priority, Type, Assignees, Sprint, Due date. It reads as
two groups, what the work is and who has it until when: the only inner hairline falls after
Type (across the strip when it wraps to three a row), and at six a row Assignees and Sprint
have the wider cells, since names are what wraps. Status is in medium weight. Priority
and Type wear a dot in their label colour before the name, as Status does and as a board card
does (owner, 24 Nov 2026); the priority's dot is grey at or below the project's default. The cells are six, three or two to a row
by the column's width, so a wrapped row is never one cell beside an empty remainder and its
dividers line up with the row above. Assignees shows one person as avatar and full name
(wrapping like Sprint), several as the first person's avatar and first name, then `+N` for the others
(owner, 24 Nov 2026), the names in its tooltip and picker. A due date that is today or
overdue says so in its label (*Due today*, *Overdue*), not after the date. Their pickers open below the
cell and stay inside the issue column, so the last cells' never cover the rail. Below 1100 px a *More fields ↓* link under the strip jumps
to the rail.

**Rail** (`--rail-slim`, 280 px, sticky): the remaining fields — Project, Start date, Story
points, Estimation, Spent time (`+` logs time; shows `of 4h`), then **Custom fields** under
that heading, Development, then, after a hairline, Watchers (a chevron: it opens the list, it
edits nothing) and two 12 px provenance lines, *Created* and *Updated*, each a name and a
time with the absolute date in the tooltip. Votes are counted on the vote button only. The issue column (max 960 px) and the rail are centred
together, so at any window width content and fields read as one workspace; below 1100 px the
rail drops under the issue. Label above value, 13 px, value badge or avatar in the right column.
Rail editors open below their row, aligned to its right edge, so they never cover the strip. A
row's action (`+` on Spent time, ⋯ on Development) sits on the label line. A long markdown value
shows four lines, fades and offers Show more. A URL value is a link that opens in a new tab,
with the external-link glyph after it; its label, or a click on the row beside it, opens its editor.

In both, an editable value's words wear a dotted hairline underline (`--border-strong`; the muted ink
in the dark theme, where the strong border is as faint as a divider) as their
standing cue (never its badge, dot, avatar or a bare `?`; a title of three lines or more wears one
pencil after its last word instead), and hover adds the `--bg-hover` surface, darkens the rule and shows a small pencil
beside the label. A surface that only appears on hover leaves people unsure what they
can change. Read-only rows carry none of it. Empty values
render their configured label in muted text: `No severity`, `No customer`.

---

## 8c. Auth pages

**Split, two equal columns.** Someone landing on `/sign-up` from a link has never seen
the product, and a blank column tells them nothing. Form left, product panel right,
each half the viewport.

Below `lg` the panel is removed outright and the form takes the full width. A
decorative half on a phone is just something to scroll past.

**Always light.** The auth pages and the invite landing (`/invite/<token>`) ignore the
visitor's theme: they continue the marketing site, which is light-only, and the dark
panel only reads as a separate surface beside a light form. The account's theme takes over
at `/welcome` (decided 11 Oct 2026).

### The form column

400 px of content, anchored near the top (a fixed offset under the header), so an alert or the two-factor step never moves the title. Wordmark top-left, Docs / Self-host top-right,
licence line in the footer. Order inside: heading (26/600, the same H1 as onboarding) → one-line lede → alert, if
any → fields → primary button, full width → fine print → the swap link.

**No browser-native validation anywhere.** No `required`, no `minLength`, no
`pattern`, and every form carries `noValidate`, so the browser's own bubble can never
appear over ours. Validation runs against the same Zod schema in `packages/types` that
the API validates with, and each message is ours. This is CLAUDE.md rule 10 applied to
validation as well as to controls.

Inputs, pickers and buttons are 44 px (the comfortable form), bordered, on `--bg-surface`, with the label above in 13 px secondary
ink. Password fields carry a show/hide eye. A field in error gets a `--danger-fg`
border and its message directly beneath — never a tooltip.

### The panel column

`--panel-*` tokens: **dark in both themes**, the one inverted surface in the product,
so the page reads the same whichever theme a visitor arrives on. It holds an inline SVG
of the product drawn in those tokens, then a 22 px headline and two lines of body copy
at the bottom.

Two illustrations, so sign-up and the rest do not read as the same picture:

| Panel | Used by | Shows |
|---|---|---|
| `BoardArt` | `/sign-up` | A board filling up — three columns, a few cards, one amber tag. Lighter and airier: a new organisation has nothing in it yet. |
| `ListArt` | everything else | A query bar over an issue list, one row carrying the accent. Denser: a returning user has a backlog. |

The accent appears exactly once per illustration. That is the same rule the app obeys
— colour means deviation — stated in a picture.

### Views

| View | What it says / does |
|---|---|
| Sign in | Email + password, plus provider buttons. Wrong credentials → one inline alert above the fields, both kept, and it names the lockout rule (5 attempts, 15 min) with a link to reset. |
| Create account | Name, work email, password. Panel is `BoardArt`. Below the password: a four-segment **advisory** strength meter the width of the field and one line under it: "At least 8 characters", then "At least 8 characters · 5 to go", then the strength and its tip. The meter stays neutral unless the password is genuinely weak, because the only rules the API refuses on are length and the breach list — a red bar for "no symbols" would be a lie about what happens on submit. |
| Check your inbox | Mail icon, the address in the lede, 24-hour expiry, `Resend email · 42s` cooldown, and a primary button that continues into the app: verifying gates invites, not usage. |
| Verify result | Success and failure are two states of the same route, since the link is what carries the token. |
| Reset | Email → "Send reset link", then a success state on the same route. Copy states single-use, one hour, signs out everywhere, and that the answer is identical whether or not the account exists. |
| New password | Reached with `?token=`. Same strength meter. Copy says the link works once. |
| Two-factor | Six mono cells, auto-advance; error under the cells says codes rotate every 30 s. Link to recovery codes. Password sign-in only. |
| Invite landing (Path A) | The invite card *first*: org mark, org · project, inviter, role chip. Email pre-filled and marked `verified` when the invite was emailed. Primary button names the org: "Join Acme Corporation". **Rendered in the § 8d frame, not this split.** |
| Accept (Path B) | Signed-in user sees the card and two buttons, Accept / Decline; the H1 is "Join your team" / "Review your invitation"; the card carries the organisation's name, and the primary button names it. **§ 8d frame.** |

Provider buttons are outlined ink with the provider glyph in currentColor — no brand
colours. The primary action is the ink button, full width. **The accent never fills a
button**, on these pages or anywhere else.

## 8d. Onboarding and invitations

Route: `/welcome/*` and `/invite/<token>`. These do not use the § 8c auth split. The
auth split's job is to show a stranger what the product is. Somebody halfway through creating an organisation has
already decided; what they want to know is how much further there is to go. So the
decorative panel is replaced by a **step rail** that answers exactly that.

```
┌──────────────────────────────────────────────────────────────────────┐
│ ≡ nothing left                      Signed in as alex@…     Sign out │ 64
├──────────────────────────┬───────────────────────────────────────────┤
│ ╭──────────────────────╮ │  Step 2 of 4                              │ 14
│ │ Four short steps and │ │  Create your organisation                 │ 26/600
│ │ you are in. Nothing  │ │  An organisation holds your projects…     │ 15
│ │ here is configuration│ │                                           │
│ │                      │ │  Organisation name                        │
│ │  ( ✓ ) Your profile  │ │  [ Acme Corporation                ]     │ 32
│ │   ┆    Your name,…   │ │                                           │
│ │  (( )) Organisation  │ │  Web address                              │
│ │   ┆    An organisa…  │ │  [ acme-corporation                ]     │
│ │  ( ▤ ) First project │ │  Lowercase letters, numbers and hyphens…  │
│ │   ┆    A project is… │ │  ───────────────────────────────────────  │
│ │  ( +) Invite people  │ │  ← Back   [ Save and continue ]           │
│ ╰──────────────────────╯ │                                           │
│      --bg-app, 400        │            --bg-surface                  │
└──────────────────────────┴───────────────────────────────────────────┘
        the page itself is --bg-surface; no outer card
```

- **Flat, not a card in a card.** The header is a full-width band with a bottom
  hairline, and the body fills the width beneath it. The rail is the only rounded block
  on the screen. No outer floating card: it puts three edges between the viewport and
  the form and makes a five-field page feel like a modal.
- **Surfaces.** Page and form on `--bg-surface`; the rail an inset `--bg-app` block with
  `6` of margin around it. One step back, the same relationship the shell gives its
  sidebar (§ 6).
- **Markers are icons, not numbers.** A 36px circle per step: done is an `--ink` fill
  with a white check and a solid `--ink` connector above it; current is a surface fill
  with a 2px `--ink` ring; upcoming is `--bg-inset` with the icon in secondary ink and a
  dashed connector. No numbers — the eyebrow already says *Step 2 of 4*, and a digit in
  a circle is the generic treatment. **No accent anywhere in the rail**:
  progress is not a deviation from a default, so it is not what colour is for here.
- **Rail prose is `--text-secondary` at 14px, never `--text-muted`.** Muted measures
  3.97:1 on `--bg-app` in dark and 3.16:1 in light; a paragraph somebody has to read
  before deciding what to type cannot be set in it. Muted is for a timestamp.
- **Heading 26/600**, one lede line at 15 under it, fields at 44, and a footer above a
  hairline: `← Back` as a ghost button, the ink primary beside it, and a skip as a plain
  text link pushed to the far right. On the invite step there is one filled button at a time:
  *Send invitations* while addresses wait, *Finish* once somebody is invited; until then the
  footer offers only *Skip for now*. The step's footer is sticky, with a fade above it.
- **The eyebrow is sentence case.** `Step 2 of 4` at 14px secondary — not
  `STEP 2 OF 4`, because § 4 has no caps-and-tracking eyebrows anywhere in this product.
- **Below `lg`** the rail collapses to one line on `--bg-app` with a bottom hairline, and
  the form takes the full width. The panel's own eyebrow hides, since that line says it.

The step list is built per path and is **not** fixed; the three lists and the rule for
when the verification step appears live in
`docs/frontend-guide.md § Onboarding and invitations`.

## 9. Feedback

Every message body is monochrome; the leading icon carries the meaning in the same
palette tokens the product already uses.

| Kind | Colour | Lifetime | Voice |
|---|---|---|---|
| Success | green | 6 s, paused on hover | past tense, object named: "Moved to Fixed" |
| Info | neutral | 6 s | what happened elsewhere: "Claude (via MCP) created 4 issues" |
| Progress | neutral, spinning | until it becomes success or error | present tense with numbers |
| Warning | amber | until the situation changes | the state + what still works |
| Error | red | until dismissed | object, cause, current truth, way out |

**Toasts** (`.toast`): bottom-right, newest at the bottom, at most three. One optional
action — Undo, Retry, Open — never two. Used only for things that happened *away* from
the pointer; an inline edit you just made needs no toast. `role="status"` for success /
info, `role="alert"` for warning / error. A toast is 320 px wide, its icon on the title's first
line; its one action is a small outline button level with the title, never a filled one.

An error toast's title names the action that failed, in the voice of the button that started
it: "Could not export the issues", "Could not delete Sprint 14". The API's message is the
detail under it. A toast that only repeats the server's sentence ("Something went wrong on our
side.") never says *what* failed.

**Inline alerts** (`.alert`): inside the form or panel they concern, above the first
field, persistent. Error and warning take the palette tint (`-bg`, `-fg`, tinted
border); the title and icon take the `-fg` ink and the body under them reads in plain ink, at most
72ch wide. Success and info stay on the surface with a hairline. Optional actions on the
right, as real buttons (outline, small); a link inside the body text stays a link. A button
is never underlined.

**Field validation** (`.field.invalid` / `.valid`): validate on blur, then on every
keystroke once invalid. Red border and red help text move together; nothing else on the
page changes. Help text says what fails *and* what passes. Green is used only for
availability checks, never as praise. A refusal the API ties to a field lands under that
field when the form shows it, and in the form's alert when it does not, so no refusal is
silent. When the API sends what it would accept instead (a free project key), the field's
error offers it as one click: "Use PP2 instead". Required and too-long are checked in the
browser against the same Zod schema before sending, in the field's own words: "Name is
required.", "Name can be up to 100 characters." The API's generic "The request is invalid."
never reaches a field.

**Pending buttons**: a button whose action is running says so in its own verb, "Saving…",
"Deleting…", "Removing…", never a generic "Working…". It keeps its fill at full contrast (it
is busy, not unavailable), shows a progress cursor and refuses clicks; a disabled filled
button keeps its own fill and ink at 45 % strength, so the primary still reads as the primary, just
not yet available; a disabled outline or ghost button keeps its outline with secondary ink. The two labels share one width, so nothing beside the button moves while
it works.

**Banners**: page-level, rendered only while the condition is true, one sentence and
one link. Warning tint at thresholds, danger tint when blocked, neutral inset for
informational states (Observer role).

**Confirmations** (`.dialog`): for irreversible actions and for ones that affect other
people — which includes deleting an issue and archiving a project, even though both can be
undone. State every consequence with real counts. The
destructive button is the single red fill in the product (`.btn.danger`). A reversible
action that touches only the actor gets a success toast with Undo instead of a dialog.

**Rate limit**: a `429` is never shown as the server being down. While it lasts, one
warning banner tops every page with a countdown from `Retry-After`; reads wait for
it and finish by themselves, so a page keeps what it shows instead of an error; a read with
nothing loaded yet shows its load notice in the warning tone with the countdown and no _Try again_. A refused save
shares one error toast that takes the failed action as its title, with the countdown in its body and
_Try again_ level with the title like any toast action, unlocking at zero; it is never resent
without a click. Every countdown reads _Try again in 0:42_. The
sign-in, sign-up and reset forms show no toast: their inline alert reads _Too many attempts._ with
the countdown, and the submit button stays disabled until it ends.
If the shell itself could not load, a full-page version says the same in the same words, with
_Try again_ locked and counting down until it reloads by itself. While the limit lasts, skeletons
stop pulsing.

**Empty / loading / error**: an empty result names the query that produced it and
offers to widen or clear; loading keeps the layout with skeleton bars shaped like the content
(a table skeleton has the table's header row; a form skeleton has labels over fields); a read
that failed says so with **Try again** and is never shown as empty or as zero. A missing or
denied resource renders the 404 inside the shell: page-width, the `404` eyebrow, one sentence,
one way forward (_Go home_). An unknown address inside the app renders that 404 inside the shell.
The eyebrow carries its 14 px icon (`404` muted, `Error` and `Connection` in danger ink, _Request
limit_ in warning ink with its timer) and the title ends in the accent period. Outside the shell
(render failure, server unreachable, request limit at boot) the block starts at 30 % of the
viewport height, with the 20 px mark top-left linking home. The error page says what happened, that saved work is safe, and
offers _Reload the page_; it never prints the exception. Denied and missing both render `404`.
Every full-page state (404, error, server unreachable, request limit) is one template: a 440 px
column with an eyebrow (`404`, `Error`, `Connection`, or the warning-ink _Request limit_ with its
timer), a 22/600 title, one sentence or two, then one filled action and at most one secondary
link. In-page alerts take an outline _Try again_ in the page's ink.

**Words**: no "Oops", "Sorry", "successfully", or exclamation marks. Title = what
happened. Detail = cause, current truth, way out. Buttons repeat the title's verb.

## 9b. Writing

Sentence case everywhere. Buttons say what happens: "Create issue", "Mark all read",
"Plan one from the backlog". Meta lines are sentences with a subject: *"Alex Lee
mentioned you"*, not `mention · Alex · 12m`. Relative times under 7 days, absolute
after, always with the absolute tooltip. Empty values use the configured label.
Product name never leads a subject or a heading.

Counts are grouped (`1,284`) and agree with their noun: `1 issue`, `2 issues`, never
`1 issues`. Sentences name things the way the screen does: a project's name, not its key ("in
Nimbus Live", not "in NL"); a person's name, not their username. A refusal leads with the
thing it is about ("For status, “Donee” is not a valid value.", "There is no search attribute
called “nosuchfield”.") rather than with the raw value the user typed. A field's generated
empty label lower-cases the field's name inside the sentence: `No severity`, `No vendor
reference` (an acronym keeps its capitals: `No SLA tier`). Quotes and apostrophes are curly:
“Sprint 14”, issue’s.

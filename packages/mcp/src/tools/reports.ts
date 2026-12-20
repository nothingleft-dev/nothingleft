import { z } from 'zod';
import { t } from '@nothingleft/i18n';
import { formatDuration, type WorkCalendar } from '@nothingleft/format';
import {
  BURNDOWN_MEASURES,
  REPORT_NAMES,
  type AverageAgeReport,
  type BurndownReport,
  type DistributionReport,
  type GanttBar,
  type GanttReport,
  type MatrixReport,
  type ReportEmpty,
  type ReportGroup,
  type ReportName,
  type ReportScope,
  type TimeReport,
  type TimesheetReport,
  type IssueFlowCredit,
  type IssueFlowEvent,
  type IssueFlowReport,
  type IssueFlowSetup,
  type TimesheetWorkItem,
  ISSUE_FLOW_CREDIT_KINDS,
  ISSUE_FLOW_INTERVALS,
  ISSUE_FLOW_MEASURE_NAME_MAX,
  ISSUE_FLOW_MEASURES_MAX,
  PALETTE_HUES,
} from '@nothingleft/types';
import * as arg from '../args.ts';
import { path } from '../api.ts';
import { ToolError } from '../errors.ts';
import { resolveOrganization } from '../organizations.ts';
import { resolveUsername } from '../resolve.ts';
import { code, date, handle, instant, join, more, person, table, untrusted } from '../render.ts';
import { defineTool, type ToolContext } from '../tool.ts';
import { fold } from '../validate.ts';

const SCOPE = ['query', 'view', 'projects'] as const;
const PERIOD = ['period', 'from', 'to'] as const;

/** Which arguments each report takes, and which it needs; anything else is refused by name. */
const ARGUMENTS: Record<ReportName, { takes: readonly string[]; needs: readonly string[] }> = {
  'issues-per-assignee': { takes: [...SCOPE, 'include_unassigned'], needs: [] },
  'issues-per-project': { takes: SCOPE, needs: [] },
  'issues-per-field': { takes: [...SCOPE, 'field', 'by_category'], needs: ['field'] },
  matrix: { takes: [...SCOPE, 'row_field', 'column_field'], needs: ['row_field', 'column_field'] },
  burndown: { takes: ['project', 'sprint', 'measure'], needs: ['project'] },
  'average-age': { takes: [...SCOPE, 'group_by', 'unresolved_only'], needs: [] },
  time: { takes: [...SCOPE, ...PERIOD, 'group_by'], needs: [] },
  gantt: { takes: ['project', 'query', 'view', 'group_by'], needs: ['project'] },
  timesheet: { takes: [...SCOPE, ...PERIOD, 'users', 'user', 'limit', 'offset'], needs: [] },
  'issue-flow': { takes: [...SCOPE, ...PERIOD, 'sprint', 'interval', 'users'], needs: [] },
};

const TITLES: Record<ReportName, string> = {
  'issues-per-assignee': 'Issues per assignee',
  'issues-per-project': 'Issues per project',
  'issues-per-field': 'Issues per field',
  matrix: 'Matrix',
  burndown: 'Burndown',
  'average-age': 'Average issue age',
  time: 'Time report',
  gantt: 'Gantt chart',
  timesheet: 'Timesheet',
  'issue-flow': 'Issue flow',
};

const fieldArg = (what: string) => z.string().trim().min(1).max(60).describe(what);

const input = z.strictObject({
  report: z.enum(REPORT_NAMES).describe('Each argument below names the reports it applies to.'),
  query: z.string().max(2000).optional().describe('Scope in the query language, e.g. `type: Bug #Unresolved`.'),
  view: z.string().trim().min(1).max(100).optional().describe('A saved view by name, ANDed with `query`.'),
  projects: z.array(arg.project).max(100).optional().describe('Narrow to these project keys.'),
  project: arg.project.optional().describe('burndown and gantt: the project.'),
  field: fieldArg(
    'issues-per-field: project, status, priority, type, assignee, tag, sprint, due or custom:<slug>.',
  ).optional(),
  by_category: z.boolean().optional().describe('issues-per-field on status: the five status categories instead.'),
  row_field: fieldArg('matrix rows, as for field.').optional(),
  column_field: fieldArg('matrix columns, as for field.').optional(),
  include_unassigned: z.boolean().optional().describe('issues-per-assignee: false leaves Unassigned out.'),
  unresolved_only: z.boolean().optional().describe('average-age: default true; false also measures resolved issues.'),
  group_by: z
    .string()
    .trim()
    .min(1)
    .max(110)
    .optional()
    .describe(
      'average-age: a field or none. time: work_type (default), user, issue, project or attribute:<Name>. gantt: epic, assignee or none.',
    ),
  sprint: arg.sprint
    .optional()
    .describe(
      'burndown: by name or slug; default the active one. issue-flow: its dates as the period, e.g. `PP/Sprint 24`.',
    ),
  measure: z.enum(BURNDOWN_MEASURES).optional().describe('burndown; default story_points.'),
  period: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .optional()
    .describe('`Last week`, `This month`, `2026-09` or `2026-09-01 .. 2026-09-14`. Default This week.'),
  from: arg.calendarDate.optional().describe('time, timesheet, issue-flow: first day, with `to`, instead of `period`.'),
  to: arg.calendarDate.optional(),
  interval: z.enum(ISSUE_FLOW_INTERVALS).optional().describe('issue-flow: trend buckets.'),
  users: arg.people('timesheet, issue-flow: whose rows').optional(),
  user: arg.person.optional().describe('timesheet: this person’s work items instead of the grid.'),
  org: arg.org,
  limit: arg.limit,
  offset: arg.offset,
});
type Args = z.output<typeof input>;

async function username(ctx: ToolContext, args: { org?: string | undefined }, who: string): Promise<string> {
  const trimmed = who.trim();
  if (trimmed.startsWith('@')) return trimmed.slice(1);
  if (trimmed.toLowerCase() === 'me') return 'me';
  return resolveUsername(ctx, await resolveOrganization(ctx, args.org), trimmed);
}

const usernames = async (ctx: ToolContext, args: { org?: string | undefined }, people: readonly string[]) =>
  (await Promise.all(people.map(u => username(ctx, args, u)))).join(',');

function checkArguments(args: Args) {
  const { takes, needs } = ARGUMENTS[args.report];
  const given = Object.entries(args)
    .filter(([name, value]) => value !== undefined && name !== 'report' && name !== 'org')
    .map(([name]) => name);
  const stray = given.filter(name => !takes.includes(name));
  const missing = needs.filter(name => args[name as keyof Args] === undefined);
  if (stray.length === 0 && missing.length === 0) return;
  throw ToolError.local(
    'mcp.invalid_arguments',
    { tool: 'run_report' },
    {
      hints: [
        ...(stray.length
          ? [t('mcp.hint.unknown_arguments', { names: stray.join(', '), valid: [...takes, 'org'].join(', ') })]
          : []),
        ...missing.map(name => t('mcp.hint.required', { name })),
      ],
    },
  );
}

const calendarOf = (c: { workday_minutes: number; workweek_days: number }): WorkCalendar => ({
  workdayMinutes: c.workday_minutes,
  workweekDays: c.workweek_days,
});
const signed = (minutes: number | null, calendar: WorkCalendar) =>
  minutes === null ? '—' : minutes < 0 ? `-${formatDuration(-minutes, calendar)}` : formatDuration(minutes, calendar);
const series = (slot: number | null, other = false) => (other || slot === null ? 'Other' : String(slot));
const percent = (share: number) => `${share}%`;
const issues = (n: number) => `${n} ${n === 1 ? 'issue' : 'issues'}`;

function scopeLine(title: string, scope: ReportScope, lead: string | null): string {
  const parts = [
    lead,
    scope.projects.length ? `in ${scope.projects.map(p => p.key).join(', ')}` : null,
    scope.view ? `view ${code(scope.view)}` : null,
    scope.query ? `for ${code(scope.query)}` : null,
    scope.period ? `${date(scope.period.from)} – ${date(scope.period.to)}` : null,
  ].filter(Boolean);
  return `**${title}**${parts.length ? ` — ${parts.join(', ')}` : ''}`;
}

function emptyBlock(empty: ReportEmpty | null): string | null {
  if (!empty) return null;
  const widen = empty.filters.map(f =>
    f.widen_query === null
      ? `- drop ${code(f.label)}`
      : `- drop ${code(f.label)}: query ${code(f.widen_query || '(none)')}`,
  );
  return join(`**Nothing to report.** ${empty.message}`, widen.length ? `To widen:\n${widen.join('\n')}` : null);
}

function seriesNote(groups: readonly Pick<ReportGroup, 'series' | 'other'>[], unit: string, folded: number | null) {
  const drawn = groups.filter(g => g.series !== null && !g.other).length;
  if (drawn === 0) return null;
  const drawnText = drawn === 1 ? 'one series' : `series 1–${drawn}, the ${drawn} largest in their own order`;
  return `Chart: ${drawnText}${folded ? `; the rest fold into Other (${folded} ${unit})` : ''}. The table is the series.`;
}

function renderDistribution(r: DistributionReport): string {
  const multi =
    r.total_counted !== r.total_issues
      ? `${issues(r.total_issues)}; ${r.multi_valued_issues} ${r.multi_valued_issues === 1 ? 'has' : 'have'} more than one value, so the groups add up to ${r.total_counted}.`
      : `${issues(r.total_issues)}.`;
  return join(
    scopeLine(TITLES[r.report], r.scope, r.report === 'issues-per-field' ? `by ${r.field}` : null),
    emptyBlock(r.empty),
    r.groups.length
      ? table(
          ['Group', 'Issues', 'Share', 'Series', 'Search with'],
          r.groups.map(g => [
            g.label,
            String(g.count),
            percent(g.share),
            series(g.series),
            g.query ? code(g.query) : '—',
          ]),
        )
      : null,
    r.groups.length ? multi : null,
    seriesNote(r.groups, 'issues', r.other?.count ?? null),
    r.by_category_available && !r.by_category
      ? 'These projects name their statuses differently: pass `by_category: true` to add them up by category.'
      : null,
    r.truncated ? 'Only the 500 largest groups are listed.' : null,
  );
}

function renderMatrix(r: MatrixReport): string {
  const counts = new Map(r.cells.map(c => [`${c.row}:${c.column}`, c.count]));
  const rowTotal = (i: number) => r.columns.groups.reduce((sum, _, c) => sum + (counts.get(`${i}:${c}`) ?? 0), 0);
  return join(
    scopeLine('Matrix', r.scope, `${r.rows.field} × ${r.columns.field}`),
    emptyBlock(r.empty),
    r.rows.groups.length
      ? table(
          [r.rows.field, ...r.columns.groups.map(g => g.label), 'Total'],
          [
            ...r.rows.groups.map((g, i) => [
              g.label,
              ...r.columns.groups.map((_, c) => String(counts.get(`${i}:${c}`) ?? 0)),
              String(rowTotal(i)),
            ]),
            ['Total', ...r.columns.groups.map(g => String(g.count)), String(r.total_issues)],
          ],
        )
      : null,
    r.rows.groups.length
      ? `Stacked bar series by ${r.columns.field}: ${r.columns.groups
          .map(g => `${series(g.series, g.other)} ${g.label}`)
          .join(
            ', ',
          )}. Totals count distinct issues${r.multi_valued ? '; a multi-valued field counts an issue in each of its values' : ''}.`
      : null,
  );
}

function renderBurndown(r: BurndownReport): string {
  const calendar = calendarOf(r.calendar);
  const value = (n: number | null) =>
    n === null ? '—' : r.unit === 'minutes' ? formatDuration(n, calendar) : String(n);
  const s = r.summary;
  return join(
    scopeLine(`Burndown of ${r.sprint.name}`, r.scope, `${r.measure.replace('_', ' ')}, ${r.sprint.state}`),
    emptyBlock(r.empty),
    r.days.length
      ? table(
          ['Date', 'Remaining', 'Ideal', 'Scope', 'Scope added', 'Completed'],
          r.days.map(d => [
            `${date(d.date)}${d.live ? ' (now)' : ''}${d.working_day ? '' : ' ·'}`,
            value(d.remaining),
            value(d.ideal),
            value(d.scope),
            d.scope_added === null ? '—' : `${d.scope_added > 0 ? '+' : ''}${value(d.scope_added)}`,
            value(d.completed),
          ]),
        )
      : null,
    r.days.length
      ? `Started with ${value(s.start_scope)}; scope is now ${value(s.scope)} (${
          (s.scope_added ?? 0) >= 0 ? '+' : ''
        }${value(s.scope_added)} since the start), ${value(s.completed)} completed, ${value(s.remaining)} remaining. Series: remaining, ideal, scope and scope added; days marked · are not working days, "—" is no figure.`
      : null,
  );
}

function renderAge(r: AverageAgeReport): string {
  const days = (n: number) => `${n} days`;
  return join(
    scopeLine(
      'Average issue age',
      r.scope,
      [r.group_by ? `by ${r.group_by}` : null, r.unresolved_only ? 'unresolved issues' : 'all issues']
        .filter(Boolean)
        .join(', '),
    ),
    emptyBlock(r.empty),
    r.overall.count
      ? `Across ${r.overall.count} issues: average ${days(r.overall.average_days)}, oldest ${r.overall.oldest ?? '—'} at ${days(r.overall.oldest_days)}.`
      : null,
    r.groups.length
      ? table(
          ['Group', 'Issues', 'Average age', 'Oldest', 'Series'],
          r.groups.map(g => [
            g.label,
            String(g.count),
            days(g.average_days),
            g.oldest ? `${g.oldest} (${days(g.oldest_days)})` : '—',
            series(g.series),
          ]),
        )
      : null,
  );
}

function renderTime(r: TimeReport): string {
  const calendar = calendarOf(r.calendar);
  const withEstimate = r.totals.estimate_minutes !== null;
  const headers = ['Group', 'Spent', ...(withEstimate ? ['Estimate', 'Difference'] : []), 'Share', 'Series'];
  const custom = r.estimate_sources.filter(s => s.field);
  return join(
    scopeLine('Time report', r.scope, `by ${r.group_by}`),
    emptyBlock(r.empty),
    r.rows.length
      ? table(headers, [
          ...r.rows.map(row => [
            row.value && row.value !== row.label ? `${row.value} ${row.label}` : row.label,
            signed(row.spent_minutes, calendar),
            ...(withEstimate ? [signed(row.estimate_minutes, calendar), signed(row.difference_minutes, calendar)] : []),
            percent(row.share),
            series(row.series),
          ]),
          [
            'Total',
            signed(r.totals.spent_minutes, calendar),
            ...(withEstimate
              ? [signed(r.totals.estimate_minutes, calendar), signed(r.totals.difference_minutes, calendar)]
              : []),
            '100%',
            '',
          ],
        ])
      : null,
    withEstimate ? 'Difference is estimate − spent: negative is over the estimate.' : null,
    custom.length
      ? `Estimates read ${custom.map(s => `${s.project.key}'s ${code(s.field!)} field`).join(', ')}.`
      : null,
    r.other
      ? `Chart: ${r.other.groups} smaller groups fold into Other (${signed(r.other.spent_minutes, calendar)}).`
      : null,
  );
}

function renderGantt(r: GanttReport): string {
  const row = (b: GanttBar, withGroup: boolean) => [
    b.key,
    b.title,
    date(b.start_date),
    date(b.due_date),
    `${b.status.name}${b.resolved ? ' (resolved)' : ''}`,
    b.assignees.length ? b.assignees.map(person).join(', ') : 'Unassigned',
    b.depends_on.join(', ') || '—',
    ...(withGroup ? [b.group ?? '—'] : []),
  ];
  const headers = ['Key', 'Title', 'Start', 'Due', 'Status', 'Assignees', 'Depends on'];
  return join(
    scopeLine(`Gantt chart of ${r.project.key}`, r.scope, r.group_by === 'none' ? null : `by ${r.group_by}`),
    emptyBlock(r.empty),
    r.range ? `${r.bar_count} bars from ${date(r.range.start)} to ${date(r.range.end)}.` : null,
    ...r.groups.map(g =>
      join(
        `### ${g.label} — ${date(g.start_date)} to ${date(g.due_date)}`,
        table(
          headers,
          g.bars.map(b => row(b, false)),
        ),
      ),
    ),
    r.dependencies.length ? `Dependency arrows: ${r.dependencies.map(d => `${d.from} → ${d.to}`).join(', ')}.` : null,
    r.missing.count
      ? join(
          `### Missing dates — ${r.missing.count} ${r.missing.count === 1 ? 'issue' : 'issues'} without a start or due date`,
          table(
            [...headers, 'Group'],
            r.missing.issues.map(b => row(b, true)),
          ),
          r.missing.truncated ? `Only the first ${r.missing.issues.length} are listed.` : null,
        )
      : null,
  );
}

function renderTimesheet(r: TimesheetReport): string {
  const calendar = calendarOf(r.calendar);
  const cell = (m: number) => (m === 0 ? '' : formatDuration(m, calendar));
  const day = (d: string) => date(d).replace(/ \d{4}$/, '');
  return join(
    scopeLine('Timesheet', r.scope, null),
    emptyBlock(r.empty),
    r.rows.length
      ? table(
          ['Person', ...r.days.map(d => `${day(d.date)}${d.working_day ? '' : ' ·'}`), 'Total'],
          [
            ...r.rows.map(row => [person(row.member), ...row.minutes.map(cell), cell(row.total) || '0m']),
            ['Total', ...r.day_totals.map(cell), cell(r.total) || '0m'],
          ],
        )
      : null,
    r.rows.length ? 'Days marked · are not working days. Pass `user` for one person’s work items in the period.' : null,
  );
}

const either = (names: readonly string[]) =>
  names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`;

function creditText(event: 'created' | 'status', credit: IssueFlowCredit): string {
  switch (credit.kind) {
    case 'actor':
      return event === 'created' ? 'who created it' : 'who moved it';
    case 'created_by':
      return event === 'created' ? 'who created it' : 'who created the issue';
    case 'assignee':
      return 'the assignee';
    case 'field':
      return `the person in ${credit.field?.name ?? 'a person field'}`;
  }
}

interface FlowRule {
  projects: readonly string[];
  into: readonly string[];
  from: readonly string[] | null;
  credit: IssueFlowCredit;
}

function ruleText(event: 'created' | 'status', rule: FlowRule): [string, string] {
  const what =
    event === 'created'
      ? 'issues created'
      : rule.into.length === 0
        ? 'no statuses chosen, so it counts nothing'
        : `moves ${rule.from?.length ? `from ${either(rule.from)} ` : ''}into ${either(rule.into)}`;
  return [what, `credited to ${creditText(event, rule.credit)}`];
}

function measureLine(
  m: {
    name: string;
    event: 'created' | 'status';
    show_rate: boolean;
    multi_valued?: boolean;
    total?: number;
    distinct_issues?: number;
    rules: FlowRule[];
  },
  color?: string,
): string {
  const parts =
    m.rules.length === 1
      ? ruleText(m.event, m.rules[0]!)
      : m.rules.map(r => `in ${r.projects.join(', ')}: ${ruleText(m.event, r).join(', ')}`);
  return `- **${m.name}**${color ? ` (${color})` : ''} — ${[
    ...parts,
    `counts ${m.event === 'created' ? 'issues' : 'moves'}`,
    m.event === 'status' && m.distinct_issues !== undefined && m.distinct_issues !== m.total
      ? `on ${issues(m.distinct_issues)}`
      : null,
    m.multi_valued ? 'an issue credited to several people counts in each of their rows' : null,
    m.show_rate ? 'rate: of the issues each person opened in the period, how many are in these statuses now' : null,
  ]
    .filter(Boolean)
    .join('; ')}`;
}

type FlowRate = IssueFlowReport['totals']['rates'][number];
const rateCell = (rate: FlowRate | undefined) =>
  !rate || rate.of === 0 ? '—' : `${rate.count} of ${rate.of} · ${rate.share}%`;

const BUCKET_HEADER = { day: 'Day', week: 'Week from', month: 'Month from' } as const;

function renderIssueFlow(r: IssueFlowReport): string {
  const rated = r.measures.flatMap((m, i) => (m.show_rate ? [i] : []));
  const cells = (counts: number[], rates: FlowRate[]) => [...counts.map(String), ...rated.map(i => rateCell(rates[i]))];
  const none = r.rows.find(row => row.kind === 'none');
  const trend = r.buckets.length > 1 && r.rows.length > 0;
  return join(
    scopeLine('Issue flow', r.scope, null),
    emptyBlock(r.empty),
    r.measures.map(m => measureLine(m)).join('\n'),
    r.rows.length
      ? table(
          ['Person', ...r.measures.map(m => m.name), ...rated.map(i => `${r.measures[i]!.name} rate`)],
          [
            ...r.rows.map(row => [
              row.kind === 'person' ? person(row.member) : row.label,
              ...cells(row.counts, row.rates),
            ]),
            ['Total', ...cells(r.totals.counts, r.totals.rates)],
          ],
        )
      : null,
    r.rows.some(row => row.kind === 'system')
      ? '**System** is changes no person made, such as automations and git closing keywords.'
      : null,
    none ? `**${none.label}** is issues whose credited field was empty.` : null,
    r.measures.some(m => m.multi_valued)
      ? 'Total counts each issue or move once, so it can be less than the rows added up.'
      : null,
    r.unrecognised.count
      ? `${r.unrecognised.count} status ${r.unrecognised.count === 1 ? 'change names a status' : 'changes name statuses'} these projects no longer have, so ${r.unrecognised.count === 1 ? 'it is' : 'they are'} not counted: ${r.unrecognised.statuses.map(code).join(', ')}.`
      : null,
    r.truncated ? `Only the ${r.rows.length} rows with the most activity are listed; Total counts everyone.` : null,
    trend
      ? join(
          `Chart: one bar per measure for each ${r.interval}; this is the series.`,
          table(
            [BUCKET_HEADER[r.interval], ...r.measures.map(m => m.name)],
            r.buckets.map((b, i) => [date(b.from), ...r.measures.map(m => String(m.series[i] ?? 0))]),
          ),
        )
      : r.rows.length
        ? 'Chart: none, as the period is a single bucket.'
        : null,
    r.rows.length
      ? 'list_issue_flow_events lists the issues behind a count: pass `measure`, and `credited` or `bucket` for one cell.'
      : null,
  );
}

const RENDER: { [N in ReportName]: (report: never) => string } = {
  'issues-per-assignee': renderDistribution,
  'issues-per-project': renderDistribution,
  'issues-per-field': renderDistribution,
  matrix: renderMatrix,
  burndown: renderBurndown,
  'average-age': renderAge,
  time: renderTime,
  gantt: renderGantt,
  timesheet: renderTimesheet,
  'issue-flow': renderIssueFlow,
};

export const runReport = defineTool({
  name: 'run_report',
  title: 'Run a report',
  description:
    "Runs one of ten reports and returns its table with the chart's series, the same numbers as the web chart. Issue reports are scoped by `query` and/or a saved `view`. An empty report says which filter produced nothing.",
  input,
  kind: 'read',
  endpoints: [
    'GET /v1/reports/issues-per-assignee',
    'GET /v1/reports/issues-per-project',
    'GET /v1/reports/issues-per-field',
    'GET /v1/reports/matrix',
    'GET /v1/reports/burndown',
    'GET /v1/reports/average-age',
    'GET /v1/reports/time',
    'GET /v1/reports/gantt',
    'GET /v1/reports/timesheet',
    'GET /v1/reports/timesheet/work-items',
    'GET /v1/reports/issue-flow',
  ],
  async run(ctx, args) {
    checkArguments(args);
    const scope = args.org ? { org: args.org } : {};
    const query: Record<string, string | number | boolean | undefined> = {
      q: args.query,
      view: args.view,
      projects: args.projects?.map(p => p.toUpperCase()).join(','),
      project: args.project?.toUpperCase(),
      field: args.field?.toLowerCase(),
      by_category: args.by_category,
      row_field: args.row_field?.toLowerCase(),
      column_field: args.column_field?.toLowerCase(),
      include_unassigned: args.include_unassigned,
      unresolved_only: args.unresolved_only,
      group_by: args.group_by,
      sprint: args.sprint,
      measure: args.measure,
      period: args.period,
      from: args.from,
      to: args.to,
      interval: args.interval,
    };
    if (args.report === 'timesheet' && args.user) {
      const user = await username(ctx, args, args.user);
      const res = await ctx.api.get<TimesheetWorkItem[]>('/v1/reports/timesheet/work-items', {
        ...scope,
        query: {
          ...query,
          user,
          limit: args.limit ?? arg.DEFAULT_LIMIT,
          offset: args.offset ?? 0,
        },
      });
      const total = res.pagination?.total ?? res.data.length;
      return {
        markdown: join(
          `**Work items of ${args.user}** — ${total} ${total === 1 ? 'entry' : 'entries'}`,
          res.data.length
            ? untrusted(
                { author: user === 'me' ? 'you' : handle(user), place: 'the timesheet' },
                table(
                  ['Item', 'Issue', 'Date', 'Time', 'Work type and attributes', 'Note'],
                  res.data.map(w => [
                    `#${w.id}`,
                    `${w.issue} ${w.issue_title}`,
                    date(w.work_date),
                    formatDuration(w.duration_minutes),
                    [w.work_type?.name, ...w.attributes.map(a => `${a.attribute}: ${a.value.name}`)]
                      .filter(Boolean)
                      .join(', ') || '—',
                    w.description_md,
                  ]),
                ),
              )
            : 'No time logged in the period.',
          more(res.pagination, res.data.length),
        ),
      };
    }
    if (args.users?.length) query['users'] = await usernames(ctx, args, args.users);
    const res = await ctx.api.get<{ report: ReportName }>(`/v1/reports/${args.report}`, { ...scope, query });
    return { markdown: RENDER[args.report](res.data as never) };
  },
});

const scopeOf = (org: string | undefined) => (org ? { org } : {});

function renderSetup(s: IssueFlowSetup): string {
  return join(
    `**Issue flow setup of ${s.project.key}** — ${
      s.is_default ? 'the defaults, which follow the status categories, so a new Done status counts as Closed' : 'saved'
    }`,
    s.measures
      .map(m =>
        measureLine(
          { ...m, rules: [{ projects: [s.project.key], into: m.into, from: m.from, credit: m.credit }] },
          m.color,
        ),
      )
      .join('\n'),
    `Statuses: ${s.statuses.map(x => `${x.name} (${x.category})`).join(', ')}.`,
    s.person_fields.length
      ? `Person fields a measure can credit: ${s.person_fields.map(f => `${code(f.slug)} ${f.name}`).join(', ')}.`
      : 'No person fields: a measure credits who moved it, who created the issue, or the assignee.',
    s.can_edit ? null : 'You can read this setup; changing it needs a Project Admin and a token with admin:project.',
  );
}

export const getIssueFlowSetup = defineTool({
  name: 'get_issue_flow_setup',
  title: 'Get the issue flow setup',
  description:
    "A project's issue flow measures and their rules, with the statuses and person fields a measure can name.",
  input: z.strictObject({ project: arg.project, org: arg.org }),
  kind: 'read',
  endpoints: ['GET /v1/projects/{key}/issue-flow'],
  async run(ctx, args) {
    const key = args.project.toUpperCase();
    const { data } = await ctx.api.get<IssueFlowSetup>(path`/v1/projects/${key}/issue-flow`, scopeOf(args.org));
    return { markdown: renderSetup(data) };
  },
});

const statusNames = z.array(z.string().trim().min(1).max(100)).max(100);
const CREDITS = ISSUE_FLOW_CREDIT_KINDS.filter(k => k !== 'field');

const measureInput = z.strictObject({
  name: z.string().trim().min(1).max(ISSUE_FLOW_MEASURE_NAME_MAX),
  color: z.enum(PALETTE_HUES),
  event: z
    .enum(['created', 'status'])
    .describe('created: at most one; the base of rates. status: a move into `into`, by status name.'),
  into: statusNames.optional(),
  from: statusNames.optional().describe('status: only moves out of these.'),
  credit: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .describe('`actor` (who moved it), `created_by`, `assignee`, or a person field’s slug.'),
  show_rate: z.boolean().optional().describe('status: share of the issues each person opened that are in `into` now.'),
});

function creditBody(credit: string) {
  const kind = CREDITS.find(k => fold(k) === fold(credit));
  return kind ? { kind } : { kind: 'field', field: credit };
}

export const setIssueFlowSetup = defineTool({
  name: 'set_issue_flow_setup',
  title: 'Set the issue flow setup',
  description:
    "Replaces a project's issue flow measures, in order, or `reset: true` restores the defaults. Project Admin, admin:project.",
  input: z.strictObject({
    project: arg.project,
    measures: z.array(measureInput).min(1).max(ISSUE_FLOW_MEASURES_MAX).optional(),
    reset: z.literal(true).optional(),
    org: arg.org,
  }),
  kind: 'write',
  scopes: ['issues:read', 'admin:project'],
  endpoints: ['PUT /v1/projects/{key}/issue-flow', 'DELETE /v1/projects/{key}/issue-flow'],
  async run(ctx, args) {
    if ((args.measures === undefined) === (args.reset === undefined)) {
      throw ToolError.local(
        'mcp.invalid_arguments',
        { tool: 'set_issue_flow_setup' },
        {
          hints: ['Pass `measures` to replace the setup, or `reset: true` to go back to the defaults; one of the two.'],
        },
      );
    }
    const key = args.project.toUpperCase();
    const url = path`/v1/projects/${key}/issue-flow`;
    if (args.reset) {
      const { data } = await ctx.api.send<IssueFlowSetup>('DELETE', url, scopeOf(args.org));
      return { markdown: join(`Reset ${key} to the defaults.`, renderSetup(data)) };
    }
    const measures = args.measures!.map(m => ({
      name: m.name,
      color: m.color,
      event: m.event,
      ...(m.into ? { into: m.into } : {}),
      ...(m.from ? { from: m.from } : {}),
      credit: creditBody(m.credit),
      ...(m.show_rate === undefined ? {} : { show_rate: m.show_rate }),
    }));
    const { data } = await ctx.api.send<IssueFlowSetup>('PUT', url, { body: { measures }, ...scopeOf(args.org) });
    return {
      markdown: join(
        `Saved ${data.measures.length} ${data.measures.length === 1 ? 'measure' : 'measures'} for ${key}.`,
        renderSetup(data),
      ),
    };
  },
});

const changeOf = (e: IssueFlowEvent) =>
  e.from === null && e.to === null ? 'created' : `${e.from ?? '—'} → ${e.to ?? '—'}`;

export const listIssueFlowEvents = defineTool({
  name: 'list_issue_flow_events',
  title: 'List issue flow events',
  description:
    "The issues behind an issue flow count, newest first: one `measure`, optionally one row (`credited`) and trend `bucket`. Other arguments as run_report's.",
  input: z.strictObject({
    measure: z.string().trim().min(1).max(ISSUE_FLOW_MEASURE_NAME_MAX).describe('By name.'),
    credited: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .optional()
      .describe('A person (`@name` always means a person), `system` or `none`.'),
    bucket: arg.calendarDate.optional().describe('Its first day.'),
    query: z.string().max(2000).optional(),
    view: z.string().trim().min(1).max(100).optional(),
    projects: z.array(z.string().trim().min(1).max(20)).max(100).optional(),
    period: z.string().trim().min(1).max(100).optional(),
    from: arg.calendarDate.optional(),
    to: arg.calendarDate.optional(),
    sprint: z.string().trim().min(1).max(100).optional(),
    interval: z.enum(ISSUE_FLOW_INTERVALS).optional(),
    users: z.array(arg.person).max(50).optional(),
    limit: z.number().int().min(1).max(100).optional().describe('1–100, default 50.'),
    offset: arg.offset,
    org: arg.org,
  }),
  kind: 'read',
  endpoints: ['GET /v1/reports/issue-flow/events'],
  async run(ctx, args) {
    const sentinel = ['system', 'none'].find(word => word === args.credited?.toLowerCase());
    const member = args.credited === undefined || sentinel ? undefined : await username(ctx, args, args.credited);
    const credited = sentinel ?? (member === undefined || member === 'me' ? member : `@${member}`);
    const res = await ctx.api.get<IssueFlowEvent[]>('/v1/reports/issue-flow/events', {
      ...scopeOf(args.org),
      query: {
        measure: args.measure,
        credited,
        bucket: args.bucket,
        q: args.query,
        view: args.view,
        projects: args.projects?.map(p => p.toUpperCase()).join(','),
        period: args.period,
        from: args.from,
        to: args.to,
        sprint: args.sprint,
        interval: args.interval,
        users: args.users?.length ? await usernames(ctx, args, args.users) : undefined,
        limit: args.limit ?? 50,
        offset: args.offset ?? 0,
      },
    });
    const zone = await ctx.timeZone();
    const total = res.pagination?.total ?? res.data.length;
    const who =
      sentinel === 'system'
        ? 'System'
        : sentinel === 'none'
          ? 'the no-value row'
          : member === undefined
            ? null
            : member === 'me'
              ? 'you'
              : handle(member);
    return {
      markdown: join(
        `**${args.measure}** — ${total} ${total === 1 ? 'event' : 'events'}${who ? `, credited to ${who}` : ''}${
          args.bucket ? `, in the bucket from ${date(args.bucket)}` : ''
        }, newest first`,
        res.data.length
          ? table(
              ['Issue', 'Title', 'When', 'Change', 'By', 'Credited'],
              res.data.map(e => [
                `${e.issue.key}${e.issue.resolved ? ' (resolved)' : ''}`,
                e.issue.title,
                instant(e.at, zone),
                changeOf(e),
                e.actor ? person(e.actor) : 'System',
                e.credited ? person(e.credited) : '—',
              ]),
            )
          : 'No events match.',
        more(res.pagination, res.data.length),
      ),
    };
  },
});

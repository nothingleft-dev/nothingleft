'use client';

import { Fragment, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import Link from 'next/link';
import type { Route } from 'next';
import { ArrowDown, ArrowUp, Bot, ChevronDown, Info, Settings, TriangleAlert } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts';
import type { IssueFlowCredit, IssueFlowReport as IssueFlow, MemberRef, PaletteHue, Sprint } from '@nothingleft/types';
import { StatRow, type Stat } from '@components/dashboard/stat-row';
import { RetryButton } from '@components/query-state';
import { Button } from '@components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@components/ui/dropdown-menu';
import { Skeleton } from '@components/ui/skeleton';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@components/popover';
import { IssueKey } from '@components/issue-key';
import { PersonName } from '@components/former-member-chip';
import { ProjectMark } from '@components/projects/project-mark';
import { RelativeTime } from '@components/relative-time';
import { LoadMore } from '@components/text-button';
import { PeriodSegment, type SprintChoice, type SprintPeriodValue } from '@components/reports/period-picker';
import { ReportFrame } from '@components/reports/report-frame';
import { formatCount, PersonMark, plural, scopeText, ToggleGroup } from '@components/reports/report-bits';
import { useReportState, type ReportState } from '@components/reports/report-state';
import { SUGGESTION } from '@components/reports/report-states';
import { PeoplePicker } from '@components/reports/scope-pickers';
import {
  AXIS_TICK,
  ChartLegend,
  ChartTooltipBody,
  HatchDefs,
  niceTicks,
  Swatch,
  svgFill,
} from '@components/reports/chart/chart-parts';
import { useIssueFlowEvents, useReport } from '@hooks/use-reports';
import { useProjectRoles } from '@hooks/use-project-roles';
import { useScopeProjects } from '@hooks/use-report-scope';
import { useSprints } from '@hooks/use-sprints';
import { ISSUE_FLOW_EVENTS_PAGE, type ReportQuery } from '@lib/api/reports';
import {
  formatCalendarDate,
  formatCalendarDateShort,
  formatCalendarMonth,
  formatCalendarRange,
  formatCalendarWeekday,
} from '@lib/datetime';
import type { MarkPaint } from '@lib/reports/colors';
import { EVERYONE } from '@lib/reports/url';
import { cn } from '@lib/utils';

type Measure = IssueFlow['measures'][number];
type Row = IssueFlow['rows'][number];
type Rate = Row['rates'][number];

const INTERVALS = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
] as const;

const SPRINT_GROUP: Record<Sprint['state'], string> = { active: 'Active', planned: 'Planned', completed: 'Completed' };
const SPRINT_ORDER: readonly Sprint['state'][] = ['active', 'planned', 'completed'];
const STATS_PER_ROW = 5;

/** A measure's colour is a palette hue; gray wears the cancelled hatch, so a neutral measure never reads as a hue. */
const paintOf = (color: PaletteHue): MarkPaint => ({
  fill: `var(--palette-${color}-solid)`,
  hatched: color === 'gray',
  faded: false,
});

const creditShort = (credit: IssueFlowCredit, event: Measure['event']) =>
  credit.kind === 'field'
    ? (credit.field?.name ?? 'a removed field')
    : credit.kind === 'assignee'
      ? 'assignee'
      : credit.kind === 'created_by' || event === 'created'
        ? 'created by'
        : 'who moved it';

const creditWho = (credit: IssueFlowCredit, event: Measure['event']) =>
  credit.kind === 'field'
    ? `whoever is in ${credit.field?.name ?? 'a removed field'} now`
    : credit.kind === 'assignee'
      ? 'the assignee now'
      : credit.kind === 'created_by' || event === 'created'
        ? 'whoever created the issue'
        : 'whoever moved it';

/** One credit for the whole column, or null when projects in scope credit it differently. */
function measureCredit(m: Measure): { short: string; who: string } | null {
  const first = m.rules[0];
  if (!first) return null;
  const short = creditShort(first.credit, m.event);
  if (m.rules.some(r => creditShort(r.credit, m.event) !== short)) return null;
  return { short, who: creditWho(first.credit, m.event) };
}

const listed = (names: readonly string[]) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

const rateLabel = (m: Measure) => `${m.name} rate`;

const shareText = (rate: Rate) => (rate && rate.of > 0 ? `${rate.share}%` : '–');

function bucketTick(interval: IssueFlow['interval'], from: string) {
  if (interval === 'month') return formatCalendarMonth(from);
  if (interval === 'week') return formatCalendarDateShort(from);
  return `${formatCalendarWeekday(from)} ${Number(from.slice(8))}`;
}

const bucketTitle = (b: { from: string; to: string }) =>
  b.from === b.to
    ? `${formatCalendarWeekday(b.from)} ${formatCalendarDate(b.from)}`
    : formatCalendarRange(b.from, b.to);

/** The project whose sprints the period can name: the sprint's own, else the one project in scope. */
function useSprintChoices(state: ReportState) {
  const chosen = state.get('projects').split(',').filter(Boolean);
  const scope = useScopeProjects(chosen);
  const sprint = state.query.sprint ?? null;
  const slash = sprint ? sprint.indexOf('/') : -1;
  const prefixed = sprint && slash > 0 ? sprint.slice(0, slash).toUpperCase() : null;
  const single = scope.keys.length === 1 ? scope.keys[0]! : null;
  const project = prefixed ?? single;
  const sprints = useSprints(project);
  const list = sprints.data ?? [];
  const options: SprintChoice[] = list
    .map((s, i) => ({ s, i }))
    // A planned sprint with no start date has no period yet.
    .filter(({ s }) => s.state !== 'planned' || s.start_date !== null)
    .toSorted(
      (a, b) =>
        SPRINT_ORDER.indexOf(a.s.state) - SPRINT_ORDER.indexOf(b.s.state) ||
        (a.s.state === 'completed' ? b.i - a.i : a.i - b.i),
    )
    .map(({ s }) => ({ value: `${s.project.key}/${s.slug}`, label: s.name, group: SPRINT_GROUP[s.state] }));
  const named = sprint ? sprint.slice(slash + 1).toLowerCase() : null;
  const name = named ? (list.find(s => s.slug === named || s.name.toLowerCase() === named)?.name ?? null) : null;
  return {
    choices: single || prefixed ? { options, loading: sprints.isPending, project: project! } : null,
    name,
    project,
  };
}

const issueFlowSettings = (key: string) => `/projects/${key}/settings?tab=issue-flow` as Route;

/** The Issue flow tab of each project in scope the viewer can change; a menu when there is more than one. */
function IssueFlowSettingsLink({ picked }: { picked: string }) {
  const roles = useProjectRoles();
  const chosen = picked.split(',').filter(Boolean);
  const inScope = chosen.length ? chosen.flatMap(key => roles.projects.filter(p => p.key === key)) : roles.projects;
  const targets = inScope.filter(p => roles.canAdmin(p.key));
  if (targets.length === 0) return null;

  const label = <span className="max-sm:sr-only">Issue flow settings</span>;
  if (targets.length === 1)
    return (
      <Button variant="outline" size="xs" asChild>
        <Link href={issueFlowSettings(targets[0]!.key)}>
          <Settings className="size-3.5" />
          {label}
        </Link>
      </Button>
    );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="xs">
          <Settings className="size-3.5" />
          {label}
          <ChevronDown className="size-3.5 text-text-muted" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {targets.map(p => (
          <DropdownMenuItem key={p.key} asChild>
            <Link href={issueFlowSettings(p.key)}>
              <ProjectMark project={p} size="xs" />
              <span className="min-w-0 flex-1 truncate">{p.name}</span>
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function IssueFlowReport() {
  const state = useReportState('issue-flow');
  const result = useReport('issue-flow', state.query);
  const sprint = useSprintChoices(state);
  const raw = state.params.get('users');
  const people = raw && raw !== EVERYONE ? raw.split(',').filter(Boolean) : [];

  const period: SprintPeriodValue = {
    period: state.params.get('period'),
    from: state.params.get('from'),
    to: state.params.get('to'),
    sprint: state.params.get('sprint'),
  };

  return (
    <ReportFrame
      state={state}
      result={result}
      scope={{ query: true, projects: true }}
      actions={<IssueFlowSettingsLink picked={state.get('projects')} />}
      controls={
        <>
          <PeoplePicker values={people} onChange={next => state.set({ users: next.length ? next.join(',') : null })} />
          <PeriodSegment
            value={period}
            sprints={sprint.choices}
            sprintName={sprint.name}
            onChange={v => state.set({ ...v, interval: null })}
          />
        </>
      }
      skeleton="flow"
      pickValue={(field, value) =>
        state.set(
          field === 'sprint' && !value.includes('/') && sprint.project
            ? { sprint: `${sprint.project}/${value}`, period: null, from: null, to: null }
            : { [field]: value },
        )
      }
      problemFixes={({ code }) =>
        code === 'report.issue_flow.sprint_and_period' ? (
          <>
            <Button
              variant="outline"
              size="xs"
              className={SUGGESTION}
              onClick={() => state.set({ period: null, from: null, to: null })}
            >
              Keep the sprint
            </Button>
            <Button variant="outline" size="xs" className={SUGGESTION} onClick={() => state.set({ sprint: null })}>
              Keep the period
            </Button>
          </>
        ) : code.includes('sprint') ? (
          <Button variant="outline" size="xs" className={SUGGESTION} onClick={() => state.set({ sprint: null })}>
            Use this week
          </Button>
        ) : null
      }
      summary={d => (
        <FlowSummary data={d} sprintName={sprint.name} named={people.length} picked={state.get('projects')} />
      )}
    >
      {d => (
        <IssueFlowBody
          data={d}
          scope={state.query}
          stale={result.isPlaceholderData}
          onInterval={interval => state.set({ interval })}
        />
      )}
    </ReportFrame>
  );
}

function FlowSummary({
  data,
  sprintName,
  named,
  picked,
}: {
  data: IssueFlow;
  sprintName: string | null;
  named: number;
  picked: string;
}) {
  const range = data.scope.period;
  const when = !range
    ? ''
    : sprintName
      ? ` during ${sprintName} (${formatCalendarRange(range.from, range.to)})`
      : range.from === range.to
        ? ` on ${bucketTitle(range)}`
        : `, ${formatCalendarRange(range.from, range.to)}`;
  const who =
    named === 0
      ? ''
      : named === 1
        ? `, for ${data.rows.find(r => r.kind === 'person')?.label ?? 'the person picked'}`
        : `, for the ${formatCount(named)} people picked`;

  const byCredit = new Map<string, string[]>();
  for (const m of data.measures) {
    const credit = measureCredit(m);
    const key = credit?.who ?? 'whoever each project names, as its ⓘ says';
    byCredit.set(key, [...(byCredit.get(key) ?? []), m.name]);
  }
  const credits = [...byCredit.entries()].map(
    ([who, names]) => `${listed(names)} ${names.length === 1 ? 'goes' : 'go'} to ${who}`,
  );

  return (
    <p className="max-w-[110ch]">
      Issues {scopeText(data.scope, Boolean(picked))}
      {when}
      {who}. Each column credits its own person, set in the project’s settings: {credits.join('; ')}.
      {named > 0 ? ' Someone picked with nothing recorded still gets a row.' : ''}
      {range && range.from === range.to ? ' A single day has no trend, so the chart is left out.' : ''}
    </p>
  );
}

interface Drill {
  measure: Measure;
  /** `@username`, `system` or `none`; absent for a column's total. */
  credited?: string;
  bucket?: { from: string; to: string };
  who: string;
  count: number;
}

function IssueFlowBody({
  data,
  scope,
  stale,
  onInterval,
}: {
  data: IssueFlow;
  scope: ReportQuery;
  stale: boolean;
  onInterval: (interval: string) => void;
}) {
  const stats: Stat[] = [
    ...data.measures.map((m): Stat => {
      const credit = measureCredit(m);
      const spread = m.counts === 'moves' && m.distinct_issues !== m.total;
      return {
        label: m.name,
        mark: <Swatch paint={paintOf(m.color)} />,
        value: formatCount(m.total),
        below: m.empty_rule ? (
          <span className="text-xs">
            <NoStatuses>No statuses left, so it counts nothing</NoStatuses>
          </span>
        ) : (
          <span className="text-xs text-text-secondary">
            {[credit?.short ?? 'credit differs by project', spread ? `on ${plural(m.distinct_issues, 'issue')}` : null]
              .filter(Boolean)
              .join(' · ')}
          </span>
        ),
      };
    }),
    ...data.measures.flatMap((m, i): Stat[] => {
      if (!m.show_rate) return [];
      const rate = data.totals.rates[i] ?? null;
      return [
        {
          label: rateLabel(m),
          value: shareText(rate),
          below: (
            <span className="text-xs text-text-secondary">
              {rate && rate.of > 0
                ? `${formatCount(rate.count)} of the ${formatCount(rate.of)} opened ${rate.count === 1 ? 'is' : 'are'} in a ${m.name} status now`
                : 'No issue was opened in the period'}
            </span>
          ),
        },
      ];
    }),
  ];
  // Past five a band splits into even ones: six cards read as two rows of three, not five and a stray.
  const bands = Math.ceil(stats.length / STATS_PER_ROW);
  const perBand = Math.ceil(stats.length / bands);
  const statRows = Array.from({ length: bands }, (_, i) => stats.slice(i * perBand, (i + 1) * perBand));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col [&>*+*]:-mt-px">
        {statRows.map((row, i) => (
          <StatRow key={i} stats={row} />
        ))}
      </div>
      {data.scope.period && data.scope.period.from !== data.scope.period.to ? (
        <TrendChart data={data} scope={scope} stale={stale} onInterval={onInterval} />
      ) : null}
      <FlowTable data={data} scope={scope} stale={stale} />
      <FlowNotes data={data} />
    </div>
  );
}

function TrendChart({
  data,
  scope,
  stale,
  onInterval,
}: {
  data: IssueFlow;
  scope: ReportQuery;
  stale: boolean;
  onInterval: (interval: string) => void;
}) {
  const wrapper = useRef<HTMLDivElement>(null);
  const single = data.buckets.length === 1;
  const [drill, setDrill] = useState<(Drill & { x: number; y: number }) | null>(null);
  const rows = data.buckets.map((b, i) => ({
    key: b.from,
    bucket: b,
    label: bucketTick(data.interval, b.from),
    ...Object.fromEntries(data.measures.map((m, j) => [`m${j}`, m.series[i] ?? 0])),
  }));
  const max = Math.max(1, ...data.measures.flatMap(m => m.series));
  const ticks = niceTicks(Math.max(max, 4), [1, 2, 5, 10], { minStep: 1 });

  const open = (j: number, index: number, event: MouseEvent) => {
    const measure = data.measures[j];
    const bucket = data.buckets[index];
    const count = measure?.series[index] ?? 0;
    const box = wrapper.current?.getBoundingClientRect();
    if (!measure || !bucket || count === 0 || !box || stale) return;
    setDrill({
      measure,
      bucket,
      who: bucketTitle(bucket),
      count,
      x: event.clientX - box.left,
      y: event.clientY - box.top,
    });
  };

  return (
    <section aria-label="Trend" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 className="text-sm font-semibold">Trend</h2>
        {single ? null : (
          <ChartLegend items={data.measures.map(m => ({ key: m.name, label: m.name, paint: paintOf(m.color) }))} />
        )}
        <div className="ml-auto">
          <ToggleGroup label="Interval" value={data.interval} options={INTERVALS} onChange={onInterval} />
        </div>
      </div>
      {single ? (
        <p className="border-y py-3 text-xs text-text-secondary">
          At this scale the period is a single {data.interval}, so there is no trend to draw. Pick{' '}
          {data.interval === 'month' ? 'Week or Day' : 'Day'} for one.
        </p>
      ) : (
        <div ref={wrapper} className="relative">
          <BarChart
            data={rows}
            responsive
            style={{ width: '100%', height: 260 }}
            margin={{ top: 8, right: 0, bottom: 0, left: 0 }}
            barCategoryGap="18%"
            barGap={2}
            accessibilityLayer
          >
            <HatchDefs />
            <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
            <XAxis
              dataKey="label"
              tick={AXIS_TICK}
              axisLine={{ stroke: 'var(--border)' }}
              tickLine={false}
              interval="preserveStartEnd"
              minTickGap={12}
            />
            <YAxis
              tick={AXIS_TICK}
              axisLine={false}
              tickLine={false}
              width={36}
              ticks={ticks}
              domain={[0, ticks.at(-1)!]}
              allowDecimals={false}
            />
            <Tooltip
              cursor={{ fill: 'var(--bg-hover)' }}
              isAnimationActive={false}
              {...(drill ? { active: false } : {})}
              content={({ active, payload }) => {
                const row = active ? (payload?.[0]?.payload as (typeof rows)[number] | undefined) : undefined;
                if (!row) return null;
                return (
                  <ChartTooltipBody
                    title={bucketTitle(row.bucket)}
                    rows={data.measures.map((m, j) => ({
                      key: m.name,
                      paint: paintOf(m.color),
                      value: formatCount(Number((row as Record<string, unknown>)[`m${j}`] ?? 0)),
                      label: m.name,
                    }))}
                    note="Click a bar for its issues."
                  />
                );
              }}
            />
            {data.measures.map((m, j) => {
              const paint = paintOf(m.color);
              return (
                <Bar
                  key={m.name}
                  dataKey={`m${j}`}
                  name={m.name}
                  fill={svgFill(paint)}
                  stroke={paint.hatched ? 'var(--palette-gray-solid)' : undefined}
                  strokeWidth={paint.hatched ? 1 : 0}
                  maxBarSize={20}
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                  cursor={stale ? 'default' : 'pointer'}
                  onClick={(_entry, index, event) => open(j, index, event as MouseEvent)}
                />
              );
            })}
          </BarChart>
          <Popover open={drill !== null} onOpenChange={next => !next && setDrill(null)}>
            <PopoverAnchor asChild>
              <span
                aria-hidden
                className="pointer-events-none absolute size-px"
                style={{ left: drill?.x ?? 0, top: drill?.y ?? 0 }}
              />
            </PopoverAnchor>
            <PopoverContent align="center" collisionPadding={16} className="w-[480px] max-w-[calc(100vw-32px)] p-0">
              {drill ? <FlowEvents drill={drill} scope={scope} /> : null}
            </PopoverContent>
          </Popover>
        </div>
      )}
    </section>
  );
}

type SortKey = 'person' | `m${number}` | `r${number}`;
interface Sort {
  key: SortKey;
  dir: 'asc' | 'desc';
}

const DEFAULT_SORT: Sort = { key: 'm0', dir: 'desc' };

function sortValue(row: Row, key: SortKey): number | string | null {
  if (key === 'person') return row.label;
  const i = Number(key.slice(1));
  if (key.startsWith('m')) return row.counts[i] ?? 0;
  const rate = row.rates[i];
  return rate && rate.of > 0 ? rate.count / rate.of : null;
}

/** People sort; System, the no-value row and Total keep their places at the foot. */
function sortRows(rows: readonly Row[], sort: Sort): Row[] {
  const people = rows.filter(r => r.kind === 'person');
  const rest = rows.filter(r => r.kind !== 'person');
  const sorted = people.toSorted((a, b) => {
    const x = sortValue(a, sort.key);
    const y = sortValue(b, sort.key);
    if (x === null || y === null) {
      return x === y ? a.label.localeCompare(b.label) : x === null ? 1 : -1;
    }
    const order = typeof x === 'string' ? x.localeCompare(String(y)) : x - Number(y);
    return (sort.dir === 'asc' ? order : -order) || a.label.localeCompare(b.label);
  });
  return [...sorted, ...rest];
}

function FlowTable({ data, scope, stale }: { data: IssueFlow; scope: ReportQuery; stale: boolean }) {
  const [chosen, setSort] = useState<Sort>(DEFAULT_SORT);
  const valid = (key: SortKey) =>
    key === 'person' ||
    (key.startsWith('m')
      ? Number(key.slice(1)) < data.measures.length
      : data.measures[Number(key.slice(1))]?.show_rate);
  const sort = valid(chosen.key) ? chosen : DEFAULT_SORT;
  const rows = useMemo(() => sortRows(data.rows, sort), [data.rows, sort]);
  const rated = data.measures.flatMap((m, i) => (m.show_rate ? [{ m, i }] : []));

  const toggle = (key: SortKey) =>
    setSort(
      sort.key === key
        ? { key, dir: sort.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: key === 'person' ? 'asc' : 'desc' },
    );

  const heading = (
    key: SortKey,
    title: ReactNode,
    sub: ReactNode,
    info?: ReactNode,
    align: 'left' | 'right' = 'right',
  ) => {
    const on = sort.key === key;
    const Arrow = sort.dir === 'asc' ? ArrowUp : ArrowDown;
    return (
      <th
        key={key}
        scope="col"
        aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
        className={cn(
          'h-12 px-3 pb-2 align-bottom font-normal first:pl-0',
          align === 'right' ? 'text-right' : 'text-left',
        )}
      >
        <span className={cn('inline-flex items-end gap-1', align === 'right' && 'flex-row-reverse')}>
          {info}
          <button
            type="button"
            onClick={() => toggle(key)}
            className={cn(
              'group/sort inline-flex flex-col rounded-xs text-xs text-text-secondary hover:text-text',
              align === 'right' ? 'items-end' : 'items-start',
            )}
          >
            <span className={cn('inline-flex items-center gap-1.5 font-medium', on && 'text-text')}>
              {align === 'right' ? (
                <Arrow
                  aria-hidden
                  className={cn('size-3', !on && 'invisible group-hover/sort:visible group-hover/sort:opacity-50')}
                />
              ) : null}
              {title}
              {align === 'left' ? (
                <Arrow
                  aria-hidden
                  className={cn('size-3', !on && 'invisible group-hover/sort:visible group-hover/sort:opacity-50')}
                />
              ) : null}
            </span>
            {sub ? <span className="text-2xs text-text-secondary">{sub}</span> : null}
          </button>
        </span>
      </th>
    );
  };

  const countCell = (
    row: { label: string; credited?: string },
    m: Measure,
    count: number,
    key: string,
    strong = false,
  ) => (
    <td key={key} className={cn('h-10 px-1 text-right', strong && 'font-semibold')}>
      {count > 0 ? (
        <FlowCount
          drill={{ measure: m, ...(row.credited ? { credited: row.credited } : {}), who: row.label, count }}
          scope={scope}
          disabled={stale}
        />
      ) : (
        <span className="px-2 text-text-muted">0</span>
      )}
    </td>
  );

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] border-collapse text-sm tabular">
        <thead>
          <tr className="border-b">
            {heading('person', 'Person', null, undefined, 'left')}
            {data.measures.map((m, i) =>
              heading(
                `m${i}`,
                <>
                  <Swatch paint={paintOf(m.color)} />
                  {m.name}
                </>,
                m.empty_rule ? <NoStatuses>no statuses</NoStatuses> : (measureCredit(m)?.short ?? 'differs by project'),
                <MeasureInfo measure={m} />,
              ),
            )}
            {rated.map(({ m, i }) => heading(`r${i}`, rateLabel(m), 'of issues they opened'))}
          </tr>
        </thead>
        <tbody>
          {rows.map(row => {
            const credited = row.kind === 'person' ? `@${row.member?.username ?? row.label}` : row.kind;
            const idle = row.counts.every(c => c === 0);
            return (
              <tr key={`${row.kind}-${credited}`} className="border-b border-border-subtle">
                <th scope="row" className="h-10 max-w-64 pr-3 text-left font-normal">
                  <RowLabel row={row} idle={idle} />
                </th>
                {data.measures.map((m, i) => countCell({ label: row.label, credited }, m, row.counts[i] ?? 0, m.name))}
                {rated.map(({ m, i }) => (
                  <td key={`rate-${m.name}`} className="h-10 px-3 text-right">
                    {row.kind === 'person' ? (
                      <RateCell rate={row.rates[i] ?? null} />
                    ) : (
                      <span className="text-text-muted">–</span>
                    )}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr className="border-t">
            <th scope="row" className="h-10 pr-3 text-left font-semibold">
              Total
            </th>
            {data.measures.map((m, i) => countCell({ label: 'Total' }, m, data.totals.counts[i] ?? 0, m.name, true))}
            {rated.map(({ m, i }) => (
              <td key={`rate-${m.name}`} className="h-10 px-3 text-right font-semibold">
                <RateCell rate={data.totals.rates[i] ?? null} />
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
      {data.truncated ? (
        <p className="mt-2 text-xs text-text-secondary">
          Only the {formatCount(data.rows.length)} rows with the most activity are listed; the totals count everyone.
        </p>
      ) : null}
    </div>
  );
}

function NoStatuses({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 text-warning-fg">
      <TriangleAlert aria-hidden className="size-3 flex-none" />
      {children}
    </span>
  );
}

function RowLabel({ row, idle }: { row: Row; idle: boolean }) {
  if (row.kind === 'person' && row.member) {
    return (
      <span className="flex min-w-0 items-center gap-2.5">
        <PersonMark name={row.member.name} avatarUrl={row.member.avatar_url} nobody={false} />
        <PersonName person={row.member} className={cn('min-w-0', idle && 'text-text-secondary')} />
        {idle ? <span className="flex-none text-xs text-text-secondary">nothing recorded</span> : null}
      </span>
    );
  }
  return (
    <span className="flex min-w-0 items-center gap-2.5 text-text-secondary">
      {row.kind === 'system' ? (
        <span
          aria-hidden
          className="grid size-6 flex-none place-items-center rounded-full border border-dashed border-border-strong"
        >
          <Bot className="size-3.5" />
        </span>
      ) : (
        <PersonMark name={row.label} avatarUrl={null} nobody />
      )}
      <span className="truncate">{row.label}</span>
    </span>
  );
}

function RateCell({ rate }: { rate: Rate }) {
  if (!rate || rate.of === 0) return <span className="text-text-muted">–</span>;
  return (
    <span className="inline-flex items-center justify-end gap-2 whitespace-nowrap">
      <span aria-hidden className="relative h-1 w-14 flex-none overflow-hidden rounded-full bg-inset">
        <span className="absolute inset-y-0 left-0 rounded-full bg-text-muted" style={{ width: `${rate.share}%` }} />
      </span>
      <span>
        {formatCount(rate.count)} of {formatCount(rate.of)} <span className="text-text-muted">·</span> {rate.share}%
      </span>
    </span>
  );
}

function StatusList({ names }: { names: readonly string[] }) {
  return (
    <>
      {names.map((name, i) => (
        <Fragment key={name}>
          {i > 0 ? ' ' : null}
          <span className="inline-flex h-5 items-center rounded-full border border-border-subtle bg-inset px-2 align-middle text-2xs text-text">
            {name}
          </span>
        </Fragment>
      ))}
    </>
  );
}

function MeasureInfo({ measure }: { measure: Measure }) {
  const several = measure.rules.length > 1;
  const projects = [...new Set(measure.rules.flatMap(r => r.projects))];
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`What ${measure.name} counts`}
          className="mb-px grid size-5 flex-none place-items-center rounded-full text-text-muted hover:bg-hover hover:text-text data-[state=open]:bg-active data-[state=open]:text-text"
        >
          <Info className="size-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-[340px] max-w-[calc(100vw-32px)] p-3 text-left text-sm text-text-secondary"
      >
        <div className="flex flex-col gap-2.5">
          {measure.rules.map(rule => (
            <div key={rule.projects.join(',')} className="flex flex-col gap-1.5">
              {several ? <p className="text-xs font-medium text-text">In {listed(rule.projects)}</p> : null}
              <p className="leading-6">
                <span className="font-semibold text-text">{measure.name}</span> counts when an issue{' '}
                {measure.event === 'created' ? (
                  'is created'
                ) : rule.into.length === 0 ? (
                  'moves into a status this project no longer lists, so it counts nothing here'
                ) : rule.from?.length ? (
                  <>
                    moves from <StatusList names={rule.from} /> into <StatusList names={rule.into} />
                  </>
                ) : (
                  <>
                    moves into <StatusList names={rule.into} />
                  </>
                )}
                , credited to <span className="text-text">{creditWho(rule.credit, measure.event)}</span>.
              </p>
            </div>
          ))}
          <div className="flex flex-col gap-1.5 border-t border-border-subtle pt-2.5 text-xs">
            <p>
              {measure.counts === 'issues'
                ? 'Each issue once, on the day it was created. An import counts as opened by whoever ran it, on that day.'
                : 'Every move counts: an issue that moves in twice in the period counts twice. A move between two of these statuses is not a new one.'}
            </p>
            {measure.multi_valued ? (
              <p>
                An issue with several people in the credited field counts once for each, so the Total counts it once and
                can be less than the column’s sum.
              </p>
            ) : null}
            <p>
              Set in{' '}
              {projects.slice(0, 3).map((key, i) => (
                <Fragment key={key}>
                  {i > 0 ? (i === Math.min(projects.length, 3) - 1 ? ' and ' : ', ') : null}
                  <Link href={`/projects/${key}/settings?tab=issue-flow` as Route} className="text-link">
                    {key}
                  </Link>
                </Fragment>
              ))}
              {projects.length > 3 ? ` and ${projects.length - 3} more` : ''}’s Issue flow settings.
            </p>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function FlowCount({ drill, scope, disabled }: { drill: Drill; scope: ReportQuery; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={`${drill.who}, ${drill.measure.name}: ${drill.count}. Show them`}
          className={cn(
            'inline-flex h-8 min-w-10 items-center justify-end rounded-xs px-2 hover:bg-hover hover:underline',
            open && 'bg-active',
          )}
        >
          {formatCount(drill.count)}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" collisionPadding={16} className="w-[480px] max-w-[calc(100vw-32px)] p-0">
        {open ? <FlowEvents drill={drill} scope={scope} /> : null}
      </PopoverContent>
    </Popover>
  );
}

const EVENT_GRID = 'grid grid-cols-[max-content_minmax(0,1fr)_auto] gap-x-2';
const EVENT_ROW = 'col-span-full grid grid-cols-subgrid items-center gap-y-0.5 px-3 py-2';

const personText = (member: MemberRef | null) => member?.name ?? 'System';

function FlowEvents({ drill, scope }: { drill: Drill; scope: ReportQuery }) {
  const query: ReportQuery = {
    ...scope,
    measure: drill.measure.name,
    ...(drill.credited ? { credited: drill.credited } : {}),
    ...(drill.bucket ? { bucket: drill.bucket.from } : {}),
  };
  const events = useIssueFlowEvents(query);
  const rows = events.data?.pages.flatMap(p => p.data) ?? [];
  const total = events.data?.pages.at(-1)?.meta.pagination?.total ?? rows.length;
  const creditedByOthers = drill.measure.rules.some(r => r.credit.kind !== 'actor');

  return (
    <div className="flex max-h-[min(60vh,460px)] flex-col">
      <div className="flex items-baseline gap-2 border-b px-3 py-2.5">
        <span className="flex min-w-0 flex-1 items-center gap-1.5 truncate font-medium">
          <Swatch paint={paintOf(drill.measure.color)} />
          <span className="truncate">
            {drill.measure.name} · {drill.who}
          </span>
        </span>
        <span className="font-semibold tabular">{formatCount(drill.count)}</span>
      </div>
      <div className="scroll-fade min-h-0 flex-1 overflow-y-auto">
        {events.isPending ? (
          <div className={EVENT_GRID} aria-hidden>
            {[64, 80, 52].map((w, i) => (
              <div key={i} className={cn(EVENT_ROW, 'min-h-[3.625rem]')}>
                <Skeleton className="h-3 w-12" />
                <Skeleton className="h-3" style={{ width: `${w}%` }} />
                <Skeleton className="h-3 w-10" />
                <Skeleton className="col-start-2 h-3 w-28" />
              </div>
            ))}
          </div>
        ) : events.isError && !events.data ? (
          <div className="flex items-center gap-3 px-3 py-3">
            <p className="min-w-0 flex-1 text-xs text-danger-fg">
              Could not load what {drill.measure.name} counted here.
            </p>
            <RetryButton onRetry={() => void events.refetch()} size="xs" />
          </div>
        ) : (
          <ul className={cn(EVENT_GRID, 'divide-y divide-border-subtle')}>
            {rows.map((event, i) => (
              <li key={`${event.issue.key}-${event.at}-${i}`} className={EVENT_ROW}>
                <Link
                  href={`/issue/${event.issue.key}` as Route}
                  className="group col-span-2 grid grid-cols-subgrid items-center"
                >
                  <IssueKey issueKey={event.issue.key} resolved={event.issue.resolved} />
                  <span className="min-w-0 truncate group-hover:underline">{event.issue.title}</span>
                </Link>
                <RelativeTime value={event.at} className="text-right text-xs" />
                <span className="col-span-2 col-start-2 min-w-0 truncate text-xs text-text-secondary">
                  {event.to === null ? 'Created' : `${event.from ?? 'No status'} → ${event.to}`}
                  {` by ${personText(event.actor)}`}
                  {creditedByOthers &&
                  !drill.credited &&
                  event.credited &&
                  event.credited.username !== event.actor?.username
                    ? ` · credited to ${event.credited.name}`
                    : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {events.hasNextPage ? (
        <div className="border-t p-2">
          <LoadMore size="xs" pending={events.isFetchingNextPage} onClick={() => void events.fetchNextPage()}>
            Show {Math.min(ISSUE_FLOW_EVENTS_PAGE, total - rows.length)} more
          </LoadMore>
        </div>
      ) : null}
    </div>
  );
}

function FlowNotes({ data }: { data: IssueFlow }) {
  const rated = data.measures.filter(m => m.show_rate);
  const opened = data.measures.find(m => m.event === 'created');
  const system = data.rows.some(r => r.kind === 'system');
  const { count, statuses } = data.unrecognised;
  const notes: ReactNode[] = [
    rated.length > 0 ? (
      <>
        {rated.map((m, i) => (
          <Fragment key={m.name}>
            {i > 0 ? (i === rated.length - 1 ? ' and ' : ', ') : null}
            <b className="font-medium text-text">{rateLabel(m)}</b>
          </Fragment>
        ))}{' '}
        {rated.length === 1 ? 'follows' : 'follow'} the issues each person opened in the period: how many of them are in{' '}
        {rated.length === 1 ? `a ${rated[0]!.name}` : 'that measure’s'} status now.{' '}
        {rated.length === 1 ? <i>{rated[0]!.name}</i> : 'Each measure'} counts the moves made in the period, older
        issues included, so the two can differ. Issues opened lately may not have been triaged yet.
      </>
    ) : null,
    system ? (
      <>
        <b className="font-medium text-text">System</b> is changes with no person behind them: a git closing word, an
        automation.
      </>
    ) : null,
    count > 0 ? (
      <>
        {plural(count, 'status change')} {count === 1 ? 'involves' : 'involve'}{' '}
        {statuses.length > 0 ? <b className="font-medium text-text">{listed(statuses)}</b> : 'statuses'},{' '}
        {statuses.length === 1 ? 'a status these projects no longer have' : 'statuses these projects no longer have'},
        so {count === 1 ? 'it is' : 'they are'} counted under no measure.
      </>
    ) : null,
    'Click a heading to sort; the ⓘ beside a measure says exactly what it counts.',
    'Counts come from each issue’s history. A change its author undid within 5 minutes is not in the history, so it is not counted.',
    opened
      ? `An imported issue counts as ${opened.name} by whoever ran the import, on the day it ran.${
          rated.length > 0
            ? ' An issue created straight into a final status makes no move, so it counts in a rate but not in that measure.'
            : ''
        }`
      : null,
  ].filter(Boolean);

  return (
    <ul className="flex max-w-[110ch] flex-col gap-1 text-xs text-text-secondary">
      {notes.map((note, i) => (
        <li key={i} className="relative pl-3 before:absolute before:left-0 before:content-['·']">
          {note}
        </li>
      ))}
    </ul>
  );
}

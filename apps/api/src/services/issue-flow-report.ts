import { REPORT_MAX_GROUPS, type IssueFlowInterval, type IssueFlowReport, type MemberRef } from '@nothingleft/types';
import { FLOW_NONE, FLOW_SYSTEM, type FlowCountRow, type FlowDistinctRow, type FlowRates } from '@nothingleft/db';
import { addCalendarDays, calendarDaysBetween } from '@nothingleft/format';

type Measure = IssueFlowReport['measures'][number];
type Row = IssueFlowReport['rows'][number];
type Rate = NonNullable<Row['rates'][number]>;
type Bucket = { from: string; to: string };

export type FlowMeasureHead = Omit<Measure, 'total' | 'distinct_issues' | 'series'>;

export interface FlowAssembly {
  measures: FlowMeasureHead[];
  buckets: Bucket[];
  counts: FlowCountRow[];
  distinct: FlowDistinctRow[];
  rates: FlowRates;
  /** By lowercased username. */
  people: Map<string, MemberRef>;
  /** Lowercased usernames of the people filter; null shows everyone with a count. */
  named: string[] | null;
  labels: { system: string; none: string };
  maxRows?: number;
}

const DAY_MAX = 31;
const WEEK_MAX = 183;

export function defaultFlowInterval(from: string, to: string): IssueFlowInterval {
  const days = calendarDaysBetween(from, to);
  return days <= DAY_MAX ? 'day' : days <= WEEK_MAX ? 'week' : 'month';
}

const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

function nextStart(date: string, interval: IssueFlowInterval, weekStartsOn: number): string {
  if (interval === 'day') return addCalendarDays(date, 1);
  if (interval === 'week') return addCalendarDays(date, 7 - ((weekday(date) - weekStartsOn + 7) % 7));
  const [year, month] = date.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
}

/** Calendar ranges covering the period, the first and last clipped to it. */
export function flowBuckets(from: string, to: string, interval: IssueFlowInterval, weekStartsOn: number): Bucket[] {
  const buckets: Bucket[] = [];
  for (let start = from; start <= to;) {
    const next = nextStart(start, interval, weekStartsOn);
    const end = addCalendarDays(next, -1);
    buckets.push({ from: start, to: end < to ? end : to });
    start = next;
  }
  return buckets;
}

const rate = (of: number, count: number): Rate => ({ of, count, share: of > 0 ? Math.round((count / of) * 100) : 0 });

const formerMember = (username: string): MemberRef => ({
  username,
  name: '',
  avatar_url: null,
  former_member: true,
  deactivated: false,
});

const KIND_ORDER = { person: 0, system: 1, none: 2 } as const;

export function assembleFlow(input: FlowAssembly): Pick<IssueFlowReport, 'measures' | 'rows' | 'totals' | 'truncated'> {
  const { measures, buckets, counts, distinct, rates, people, named, labels } = input;
  const bucketIndex = new Map(buckets.map((b, i) => [b.from, i]));

  const perCredit = new Map<string, number[]>();
  const tally = (credit: string) => {
    let row = perCredit.get(credit);
    if (!row) perCredit.set(credit, (row = measures.map(() => 0)));
    return row;
  };
  for (const c of counts) tally(c.credit)[c.measure]! += c.moves;
  for (const r of rates.rows) if (r.of > 0) tally(r.credit);

  const credits = named
    ? named
    : [...perCredit.entries()].filter(([, row]) => row.some(n => n > 0)).map(([credit]) => credit);
  for (const c of credits) tally(c);

  const rateOf = (credit: string) =>
    measures.map((m, i) => {
      if (!m.show_rate) return null;
      const found = rates.rows.find(r => r.measure === i && r.credit === credit);
      return rate(found?.of ?? 0, found?.count ?? 0);
    });

  const max = input.maxRows ?? REPORT_MAX_GROUPS;
  const weight = (credit: string) => perCredit.get(credit)!.reduce((a, b) => a + b, 0);
  const kept =
    credits.length > max
      ? credits
          .map((credit, i) => ({ credit, i }))
          .sort((a, b) => weight(b.credit) - weight(a.credit) || a.i - b.i)
          .slice(0, max)
          .map(x => x.credit)
      : credits;

  const rows: Row[] = kept
    .map((credit): Row => {
      const base = { counts: perCredit.get(credit)!, rates: rateOf(credit) };
      if (credit === FLOW_SYSTEM) return { kind: 'system', member: null, label: labels.system, ...base };
      if (credit === FLOW_NONE) return { kind: 'none', member: null, label: labels.none, ...base };
      const member = people.get(credit) ?? formerMember(credit);
      return { kind: 'person', member, label: member.name || member.username, ...base };
    })
    .sort(
      (a, b) =>
        KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
        a.label.localeCompare(b.label) ||
        (a.member?.username ?? '').localeCompare(b.member?.username ?? ''),
    );

  const whole = (i: number) => distinct.find(d => d.measure === i && d.bucket === null);
  const out: Measure[] = measures.map((m, i) => {
    const series = buckets.map(() => 0);
    for (const d of distinct) {
      if (d.measure !== i || d.bucket === null) continue;
      const at = bucketIndex.get(d.bucket);
      if (at !== undefined) series[at] = d.events;
    }
    return { ...m, total: whole(i)?.events ?? 0, distinct_issues: whole(i)?.issues ?? 0, series };
  });

  return {
    measures: out,
    rows,
    totals: {
      counts: out.map(m => m.total),
      rates: measures.map((m, i) => {
        if (!m.show_rate) return null;
        const t = rates.totals.find(r => r.measure === i);
        return rate(t?.of ?? 0, t?.count ?? 0);
      }),
    },
    truncated: kept.length < credits.length,
  };
}

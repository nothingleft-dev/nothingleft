'use client';

import type { ReactNode } from 'react';
import type { Route } from 'next';
import type { ReportEmpty, ReportFilter } from '@nothingleft/types';
import { Button } from '@components/ui/button';
import { Skeleton } from '@components/ui/skeleton';
import { FormAlert } from '@components/auth/form-alert';
import { EmptyState } from '@components/empty-state';
import { LoadError } from '@components/query-state';
import { StatRow } from '@components/dashboard/stat-row';
import { MemberAvatar } from '@components/issues/member-avatar';
import { useMembers } from '@hooks/use-members';
import { useSession } from '@hooks/use-session';
import type { ReportChanges } from '@lib/reports/url';
import { EVERYONE } from '@lib/reports/url';
import { cn } from '@lib/utils';

interface Widening {
  label: string;
  changes: ReportChanges;
}

// A period is widened by a longer one, not dropped: dropping it means This week again. A sprint is a period too.
export const WIDER_PERIODS: readonly string[] = ['This month', 'This year'];

function wideningsOf(filter: ReportFilter, period: string | null, wider: readonly string[]): Widening[] {
  switch (filter.kind) {
    case 'clause':
      return [{ label: `Drop ${filter.label}`, changes: { q: filter.widen_query } }];
    case 'view':
      return [{ label: `Drop ${filter.label}`, changes: { view: null } }];
    case 'projects':
      return [{ label: 'Every project', changes: { projects: null } }];
    case 'users':
      return [{ label: 'Everyone', changes: { users: EVERYONE } }];
    case 'unresolved_only':
      return [{ label: 'Include resolved issues', changes: { unresolved_only: 'false' } }];
    case 'include_unassigned':
      return [{ label: 'Include unassigned issues', changes: { include_unassigned: null } }];
    case 'period':
      return wider
        .filter(p => p !== period)
        .map(p => ({
          label: p,
          changes: { period: p, from: null, to: null, sprint: null },
        }));
  }
}

/** The API's sentence, verbatim unless the report has a plainer one, and one way out per filter that produced it. */
export function ReportEmptyState({
  empty,
  period,
  onChange,
  action,
  title,
  description,
  widerPeriods = WIDER_PERIODS,
  className,
}: {
  empty: ReportEmpty;
  period: string | null;
  onChange: (changes: ReportChanges) => void;
  action?: ReactNode;
  title?: string;
  description?: string;
  widerPeriods?: readonly string[];
  className?: string;
}) {
  const widenings = empty.filters.flatMap(f => wideningsOf(f, period, widerPeriods));
  return (
    <EmptyState
      title={title ?? empty.message}
      description={description}
      className={className}
      action={
        action || widenings.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            {action}
            {widenings.length > 0 ? (
              <>
                <span className="text-xs text-text-secondary">Widen it:</span>
                {widenings.map(w => (
                  <Button key={w.label} variant="outline" size="sm" onClick={() => onChange(w.changes)}>
                    {w.label}
                  </Button>
                ))}
              </>
            ) : null}
          </div>
        ) : undefined
      }
    />
  );
}

// Inside a tinted alert a suggestion keeps the page's own ink and surface, like the ones outside it.
export const SUGGESTION = 'bg-surface text-text hover:bg-hover';

/** `Sentence one. The rest.`: the first sentence as the title, any hint after it underneath. */
function splitMessage(message: string) {
  const end = message.search(/[.!?]\s/);
  return end === -1
    ? { title: message, hint: null }
    : { title: message.slice(0, end + 1), hint: message.slice(end + 2) };
}

export function ReportProblem({
  message,
  validValues,
  onPick,
  formatValue = v => v,
  people = false,
  fixes,
}: {
  message: string;
  validValues: readonly string[];
  onPick?: (value: string) => void;
  formatValue?: (value: string) => string;
  /** The values are usernames: each suggestion is the person, picture and name, with the handle on hover. */
  people?: boolean;
  /** One-click ways out that are not a value of the field at fault, such as a shorter period. */
  fixes?: ReactNode;
}) {
  const { title, hint } = splitMessage(message);
  const chips = validValues.length > 0 && onPick;
  return (
    <FormAlert title={title}>
      {hint || chips || fixes ? (
        <div className="flex flex-col gap-2">
          {hint ? <p>{hint}</p> : null}
          {chips || fixes ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {chips && people ? <span className="mr-0.5">Pick one:</span> : null}
              {chips
                ? validValues.slice(0, 24).map(value =>
                    people ? (
                      <PersonSuggestion key={value} username={value} onPick={() => onPick(value)} />
                    ) : (
                      <Button
                        key={value}
                        variant="outline"
                        size="xs"
                        className={cn(SUGGESTION, 'max-w-full')}
                        title={formatValue(value)}
                        onClick={() => onPick(value)}
                      >
                        <span className="truncate">{formatValue(value)}</span>
                      </Button>
                    ),
                  )
                : null}
              {fixes}
            </div>
          ) : null}
        </div>
      ) : null}
    </FormAlert>
  );
}

function PersonSuggestion({ username, onPick }: { username: string; onPick: () => void }) {
  const session = useSession();
  const slug = session.status === 'signed-in' ? session.user.current_organization_slug : null;
  const members = useMembers(slug, { limit: 200 });
  const member = members.data?.find(m => m.username === username);
  return (
    <Button
      variant="outline"
      size="xs"
      className={cn(SUGGESTION, 'max-w-full gap-1.5 pl-1')}
      title={`@${username}`}
      onClick={onPick}
    >
      {member ? (
        <MemberAvatar member={member} className="size-4 flex-none" initialsClassName="text-[7px]" />
      ) : (
        <Skeleton className="size-4 flex-none rounded-full" />
      )}
      <span className="truncate">{member?.name ?? `@${username}`}</span>
    </Button>
  );
}

export function ReportFailure({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <LoadError onRetry={onRetry} detail={message}>
      The report could not be loaded.
    </LoadError>
  );
}

export type SkeletonShape = 'bars' | 'grid' | 'line' | 'gantt' | 'sheet' | 'flow';

const BAR_WIDTHS = [78, 64, 52, 41, 33, 22, 15, 9];

/** The bar table's own template: name, bar, figure and share, unboxed, with its header and total rows. */
function BarTableSkeleton() {
  const row = (
    label: ReactNode,
    width: number | null,
    key: number | string,
    className = 'border-b border-border-subtle',
  ) => (
    <div key={key} className={cn('flex h-row items-center', className)}>
      <div className="flex w-56 flex-none flex-col gap-1 pr-6 max-sm:min-w-0 max-sm:flex-1 max-sm:pr-3">
        <div className="flex items-center gap-2">{label}</div>
        {width === null ? null : <Skeleton className="h-1 rounded-l-none sm:hidden" style={{ width: `${width}%` }} />}
      </div>
      <div className="flex min-w-0 flex-1 items-center px-2 max-sm:hidden">
        {width === null ? null : <Skeleton className="h-3 rounded-l-none" style={{ width: `${width}%` }} />}
      </div>
      <div className="flex w-20 flex-none justify-end pl-3">
        <Skeleton className="h-3 w-8" />
      </div>
      <div className="flex w-20 flex-none justify-end pl-3">
        <Skeleton className="h-3 w-10" />
      </div>
    </div>
  );
  return (
    <div className="flex flex-col">
      <div className="flex h-8 items-center border-b">
        <Skeleton className="h-3 w-16" />
      </div>
      {BAR_WIDTHS.map((w, i) =>
        row(
          <>
            <Skeleton className="size-6 flex-none rounded-full" />
            <Skeleton className="h-3 w-28" />
          </>,
          w,
          i,
        ),
      )}
      {row(<Skeleton className="h-3 w-10" />, null, 'total', '')}
    </div>
  );
}

/** A line falling across the plot, the shape a burndown draws. */
function LineSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-4">
        {[72, 128, 56].map(w => (
          <Skeleton key={w} className="h-3" style={{ width: w }} />
        ))}
      </div>
      <div className="relative h-80 border-b border-l">
        {[0.25, 0.5, 0.75].map(y => (
          <div key={y} className="absolute inset-x-0 border-t border-border-subtle" style={{ top: `${y * 100}%` }} />
        ))}
        <svg className="absolute inset-0 size-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <polyline
            points="0,12 18,22 36,30 54,44 72,58 100,96"
            fill="none"
            stroke="var(--bg-hover)"
            strokeWidth={3}
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
            className="animate-pulse"
          />
        </svg>
      </div>
    </div>
  );
}

/** Shaped like the report it stands in for, so nothing moves when the figures arrive. */
/** A stat row's cell while it loads: its label, and whether the loaded cell is a link (which insets the row). */
export type SkeletonStat = string | { label: string; linked: true };

export function ReportSkeleton({ shape, stats }: { shape: SkeletonShape; stats?: readonly SkeletonStat[] }) {
  return (
    <div className="flex flex-col gap-4" role="status" aria-label="Loading the report">
      <div className="flex h-4 items-center">
        <Skeleton className="h-3 w-72" />
      </div>
      {stats?.length ? (
        <StatRow
          state="loading"
          stats={stats.map(stat =>
            typeof stat === 'string'
              ? { label: stat, value: null }
              : { label: stat.label, value: null, href: '/' as Route },
          )}
        />
      ) : null}
      {shape === 'flow' ? (
        <FlowSkeleton />
      ) : shape === 'sheet' ? (
        <SheetSkeleton />
      ) : shape === 'bars' ? (
        <BarTableSkeleton />
      ) : shape === 'line' ? (
        <LineSkeleton />
      ) : shape === 'gantt' ? (
        <div className="flex flex-col gap-3">
          <div className="flex gap-4">
            {[72, 56, 44, 64, 96].map(w => (
              <Skeleton key={w} className="h-3" style={{ width: w }} />
            ))}
          </div>
          <div className="grid grid-cols-[minmax(220px,320px)_minmax(0,1fr)] overflow-hidden rounded-md border max-sm:grid-cols-[132px_minmax(0,1fr)]">
            <div className="border-r">
              <div className="h-11 border-b" />
              {Array.from({ length: 9 }, (_, i) => (
                <div
                  key={i}
                  className="flex h-8 items-center gap-2.5 border-b border-border-subtle px-3 last:border-b-0"
                >
                  <Skeleton className="h-3 w-12 flex-none" />
                  <Skeleton className="h-3 w-32" />
                </div>
              ))}
            </div>
            <div>
              <div className="h-11 border-b" />
              {Array.from({ length: 9 }, (_, i) => (
                <div key={i} className="flex h-8 items-center border-b border-border-subtle last:border-b-0">
                  <Skeleton
                    className="h-4"
                    style={{ marginLeft: `${(i * 7) % 40}%`, width: `${18 + ((i * 11) % 24)}%` }}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col divide-y divide-border-subtle overflow-hidden rounded-md border">
          {Array.from({ length: 7 }, (_, i) => (
            <div key={i} className="flex h-9 items-center">
              <div className="w-56 flex-none px-3 max-sm:w-36">
                <Skeleton className="h-3 w-28" />
              </div>
              {Array.from({ length: 6 }, (_, j) => (
                <div key={j} className="flex w-28 flex-none justify-center">
                  <Skeleton className="h-3 w-6" />
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const FLOW_BARS = [
  [58, 30, 8, 0],
  [74, 46, 0, 12],
  [66, 52, 14, 8],
  [50, 58, 8, 14],
  [82, 50, 0, 8],
  [62, 40, 14, 0],
  [70, 64, 8, 12],
];

/** Issue flow's measures are only known once it loads, so its stat row and columns hold places without names. */
function FlowSkeleton() {
  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-4 border-y max-sm:grid-cols-2">
        {[0, 1, 2, 3].map(i => (
          <div key={i} className="flex flex-col gap-1.5 border-r py-3 pr-4 pl-4 first:pl-0 last:border-r-0">
            <Skeleton className="my-1 h-5 w-12" />
            <Skeleton className="h-3 w-20" />
          </div>
        ))}
      </div>
      <div className="flex h-56 items-end gap-[4%] border-b px-8">
        {FLOW_BARS.map((group, i) => (
          <div key={i} className="flex flex-1 items-end justify-center gap-1">
            {group.map((h, j) => (
              <Skeleton key={j} className="w-2.5 rounded-b-none" style={{ height: `${h}%` }} />
            ))}
          </div>
        ))}
      </div>
      <div className="flex flex-col">
        <div className="flex h-12 items-end border-b pb-2">
          <Skeleton className="h-3 w-16" />
        </div>
        {[0, 1, 2, 3, 4].map(i => (
          <div key={i} className="flex h-10 items-center gap-2 border-b border-border-subtle">
            <Skeleton className="size-6 flex-none rounded-full" />
            <Skeleton className="h-3 w-32" />
            <span className="flex-1" />
            {[0, 1, 2, 3].map(j => (
              <span key={j} className="flex w-28 justify-end max-sm:hidden">
                <Skeleton className="h-3 w-8" />
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

// The timesheet's own column template: a person column, a week of days and a total.
const SHEET_DAYS = 7;
const SHEET_ROWS = [
  [1, 1, 1, 1, 0, 0, 0],
  [1, 0, 1, 1, 1, 0, 0],
  [0, 1, 1, 0, 1, 0, 0],
];

function SheetSkeleton() {
  const day = (filled: boolean, weekend: boolean, key: number, height = 'h-row') => (
    <div
      key={key}
      className={cn('flex flex-1 items-center justify-end px-2.5 max-sm:hidden', height, weekend && 'bg-app')}
    >
      {filled ? <Skeleton className="h-3 w-12" /> : null}
    </div>
  );
  const weekend = (i: number) => i >= 5;
  return (
    <div className="overflow-hidden rounded-md border">
      <div className="flex border-b">
        <div className="flex h-11 w-64 flex-none items-center border-r px-3 max-sm:h-9 max-sm:flex-1 max-sm:border-r-0">
          <Skeleton className="h-3 w-12" />
        </div>
        {Array.from({ length: SHEET_DAYS }, (_, i) => day(true, weekend(i), i, 'h-11'))}
        <div className="flex h-11 w-32 flex-none items-center justify-end border-l px-2.5 max-sm:h-9 max-sm:border-l-0">
          <Skeleton className="h-3 w-10" />
        </div>
      </div>
      {SHEET_ROWS.map((row, r) => (
        <div key={r} className="flex border-b border-border-subtle">
          <div className="flex h-row w-64 flex-none items-center gap-2 border-r px-3 max-sm:h-11 max-sm:flex-1 max-sm:border-r-0">
            <Skeleton className="size-5 flex-none rounded-full" />
            <Skeleton className="h-3 w-28" />
          </div>
          {row.map((filled, i) => day(Boolean(filled), weekend(i), i))}
          <div className="flex h-row w-32 flex-none items-center justify-end border-l px-2.5 max-sm:h-11 max-sm:border-l-0">
            <Skeleton className="h-3 w-16" />
          </div>
        </div>
      ))}
      <div className="flex">
        <div className="flex h-row w-64 flex-none items-center border-r px-3 max-sm:flex-1 max-sm:border-r-0">
          <Skeleton className="h-3 w-10" />
        </div>
        {Array.from({ length: SHEET_DAYS }, (_, i) => day(i < 5, weekend(i), i))}
        <div className="flex h-row w-32 flex-none items-center justify-end border-l px-2.5 max-sm:border-l-0">
          <Skeleton className="h-3 w-16" />
        </div>
      </div>
    </div>
  );
}

/** The route's loading state: the report page's header, scope controls and body, before its code arrives. */
export function ReportPageSkeleton({ shape = 'bars', controls = 3 }: { shape?: SkeletonShape; controls?: number }) {
  return (
    <div className="flex flex-col gap-4" role="status" aria-label="Loading">
      <div className="flex min-h-10 items-center gap-4">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="ml-auto h-7 w-[136px]" />
      </div>
      <Skeleton className="h-control w-full" />
      <div className="flex flex-wrap gap-2">
        {[140, 158, 244, 120, 152].slice(0, controls).map(w => (
          <Skeleton key={w} className="h-7" style={{ width: w }} />
        ))}
      </div>
      <ReportSkeleton shape={shape} />
    </div>
  );
}

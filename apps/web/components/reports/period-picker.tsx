'use client';

import { useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { Button } from '@components/ui/button';
import { Skeleton } from '@components/ui/skeleton';
import { Popover, PopoverContent, PopoverTrigger } from '@components/popover';
import { MonthGrid } from '@components/date-picker';
import { formatCalendarRange } from '@lib/datetime';
import { cn } from '@lib/utils';

// The query language's own period words (search-query-language.md), so the URL reads as typed.
export const PERIOD_PRESETS = ['This week', 'Last week', 'This month', 'Last month', 'This year'] as const;
export const DEFAULT_PERIOD = 'This week';

export interface PeriodValue {
  period: string | null;
  from: string | null;
  to: string | null;
}

interface Range {
  from: string;
  to: string;
}

interface PeriodPickerProps {
  value: PeriodValue;
  /** The dates the API resolved this exact period to; null while a response for it is still on its way. */
  resolved: Range | null;
  /** True while the figures for the chosen period are loading. */
  pending?: boolean;
  /** The presets this report accepts: one with a day limit leaves out the ones that always exceed it. */
  presets?: readonly string[];
  onChange: (value: PeriodValue) => void;
}

export function PeriodPicker({
  value,
  resolved,
  pending = false,
  presets = PERIOD_PRESETS,
  onChange,
}: PeriodPickerProps) {
  const [open, setOpen] = useState(false);
  const custom = value.from !== null && value.to !== null;
  const name = custom ? null : (value.period ?? DEFAULT_PERIOD);
  // A preset's dates only come back from the API, so ones already seen are kept to show while the next loads.
  const [seen, setSeen] = useState<Record<string, Range>>(() => (name && resolved ? { [name]: resolved } : {}));
  if (name && resolved && (seen[name]?.from !== resolved.from || seen[name]?.to !== resolved.to)) {
    setSeen({ ...seen, [name]: resolved });
  }
  const active: Range | null = custom ? { from: value.from!, to: value.to! } : name ? (seen[name] ?? resolved) : null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="xs" className="max-w-full gap-1.5 font-normal text-text-secondary">
          Period <span className="font-medium text-text">{name ?? 'Custom'}</span>
          {active ? (
            <span className="truncate tabular text-text-secondary">{formatCalendarRange(active.from, active.to)}</span>
          ) : pending ? (
            <Skeleton className="h-3 w-[88px] rounded-xs" />
          ) : null}
          <ChevronDown className="size-3 text-text-muted" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[276px] max-w-[calc(100vw-32px)] p-1">
        <PeriodPanel
          presets={presets}
          chosen={name}
          active={active}
          custom={custom}
          onChange={next => {
            onChange(next);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/** Presets, then a month grid for a custom range: the body of every period popover. */
function PeriodPanel({
  presets,
  chosen,
  active,
  custom,
  onChange,
}: {
  presets: readonly string[];
  /** The preset in use, matched without regard to case. */
  chosen: string | null;
  active: Range | null;
  custom: boolean;
  onChange: (value: PeriodValue) => void;
}) {
  const [range, setRange] = useState<{ from: string | null; to: string | null }>(() =>
    custom && active ? active : { from: null, to: null },
  );

  const pickDay = (day: string) => {
    if (!range.from || range.to) return setRange({ from: day, to: null });
    const [from, to] = day < range.from ? [day, range.from] : [range.from, day];
    setRange({ from, to });
  };

  return (
    <>
      {presets.length > 0 ? (
        <ul role="listbox" aria-label="Period" className="mb-1 flex flex-col">
          {presets.map(preset => {
            const selected = chosen?.toLowerCase() === preset.toLowerCase();
            return (
              <li key={preset}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => onChange({ period: preset === DEFAULT_PERIOD ? null : preset, from: null, to: null })}
                  className="flex h-8 w-full items-center gap-2 rounded-sm px-2 text-left hover:bg-hover"
                >
                  {preset}
                  <Check className={cn('ml-auto size-icon-sm', !selected && 'invisible')} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      <div className={cn('px-2 pt-3 pb-2', presets.length > 0 && 'border-t')}>
        <p className="mb-2 text-xs font-medium text-text-secondary">Custom range</p>
        <MonthGrid value={null} range={range.from ? range : (active ?? range)} onSelect={pickDay} />
        <div className="mt-2 flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-xs tabular text-text-secondary">
            {range.from && range.to
              ? formatCalendarRange(range.from, range.to)
              : range.from
                ? 'Pick the last day'
                : active
                  ? formatCalendarRange(active.from, active.to)
                  : 'Pick a first day'}
          </span>
          <Button
            size="xs"
            disabled={!range.from || !range.to}
            onClick={() => onChange({ period: null, from: range.from, to: range.to })}
          >
            Apply
          </Button>
        </div>
      </div>
    </>
  );
}

export interface SprintPeriodValue extends PeriodValue {
  /** `PROJ/<sprint>`, which the API reads as the sprint's own dates. */
  sprint: string | null;
}

export interface SprintChoice {
  value: string;
  label: string;
  group: string;
}

// The segment's own words; any other period word in the address shows on the custom segment.
const SEGMENT_BEFORE_SPRINT = ['Today', 'This week'] as const;
const SEGMENT_AFTER_SPRINT = ['This month'] as const;
const MORE_PRESETS = ['Last week', 'Last month', 'This year'] as const;
const SEGMENT_WORDS = new Set([...SEGMENT_BEFORE_SPRINT, ...SEGMENT_AFTER_SPRINT].map(p => p.toLowerCase()));

const SEGMENT_BUTTON =
  'inline-flex items-center gap-1 rounded-[5px] px-2 text-xs font-medium whitespace-nowrap text-text-secondary hover:bg-hover hover:text-text';
const SEGMENT_ON = 'bg-active text-text hover:bg-active';

/**
 * Today · This week · Sprint · This month · Custom range in one row, for a report read day to day.
 * Sprint is offered only when one project is in scope, since a sprint belongs to one project.
 */
export function PeriodSegment({
  value,
  sprints,
  sprintName,
  onChange,
}: {
  value: SprintPeriodValue;
  /** One project's sprints, or null when the scope has no single project to take them from. */
  sprints: { options: readonly SprintChoice[]; loading: boolean; project: string } | null;
  sprintName: string | null;
  onChange: (value: SprintPeriodValue) => void;
}) {
  const [open, setOpen] = useState<'sprint' | 'custom' | null>(null);
  const custom = value.from !== null && value.to !== null;
  const word = value.sprint || custom ? null : (value.period ?? DEFAULT_PERIOD);
  const onSegment = word !== null && SEGMENT_WORDS.has(word.toLowerCase());
  const customOn = custom || (word !== null && !onSegment);
  const set = (next: Partial<SprintPeriodValue>) => {
    onChange({ period: null, from: null, to: null, sprint: null, ...next });
    setOpen(null);
  };

  const plain = (preset: string) => {
    const on = word?.toLowerCase() === preset.toLowerCase();
    return (
      <button
        key={preset}
        type="button"
        aria-pressed={on}
        onClick={() => set({ period: preset === DEFAULT_PERIOD ? null : preset })}
        className={cn(SEGMENT_BUTTON, on && SEGMENT_ON)}
      >
        {preset}
      </button>
    );
  };

  const sprintLabel = value.sprint ? (sprintName ?? value.sprint.slice(value.sprint.indexOf('/') + 1)) : 'Sprint';

  return (
    <div
      role="group"
      aria-label="Period"
      className="flex h-6 max-w-full flex-none items-stretch gap-px overflow-x-auto rounded-md border border-border-strong bg-background p-px shadow-xs dark:bg-inset"
    >
      {SEGMENT_BEFORE_SPRINT.map(plain)}
      {sprints || value.sprint ? (
        <Popover open={open === 'sprint'} onOpenChange={next => setOpen(next ? 'sprint' : null)}>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-pressed={Boolean(value.sprint)}
              className={cn(SEGMENT_BUTTON, value.sprint && SEGMENT_ON)}
            >
              <span className="max-w-40 truncate">{sprintLabel}</span>
              <ChevronDown aria-hidden className="size-3 text-text-muted" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-[260px] max-w-[calc(100vw-32px)] p-1">
            <SprintList sprints={sprints} chosen={value.sprint} onPick={sprint => set({ sprint })} />
          </PopoverContent>
        </Popover>
      ) : null}
      {SEGMENT_AFTER_SPRINT.map(plain)}
      <Popover open={open === 'custom'} onOpenChange={next => setOpen(next ? 'custom' : null)}>
        <PopoverTrigger asChild>
          <button type="button" aria-pressed={customOn} className={cn(SEGMENT_BUTTON, customOn && SEGMENT_ON)}>
            <span className="tabular">
              {custom ? formatCalendarRange(value.from!, value.to!) : customOn ? word : 'Custom range'}
            </span>
            <ChevronDown aria-hidden className="size-3 text-text-muted" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-[276px] max-w-[calc(100vw-32px)] p-1">
          <PeriodPanel
            presets={MORE_PRESETS}
            chosen={customOn && !custom ? word : null}
            active={custom ? { from: value.from!, to: value.to! } : null}
            custom={custom}
            onChange={next => set(next)}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}

function SprintList({
  sprints,
  chosen,
  onPick,
}: {
  sprints: { options: readonly SprintChoice[]; loading: boolean; project: string } | null;
  chosen: string | null;
  onPick: (sprint: string) => void;
}) {
  if (!sprints) {
    return <p className="px-2 py-2 text-xs text-text-secondary">Pick one project to choose another of its sprints.</p>;
  }
  if (sprints.loading) {
    return (
      <div className="flex flex-col gap-2 p-2" aria-hidden>
        {[96, 72, 112].map(w => (
          <Skeleton key={w} className="h-3" style={{ width: w }} />
        ))}
      </div>
    );
  }
  if (sprints.options.length === 0) {
    return <p className="px-2 py-2 text-xs text-text-secondary">This project has no started sprints yet.</p>;
  }
  const groups = [...new Set(sprints.options.map(o => o.group))];
  return (
    <div role="listbox" aria-label="Sprint" className="flex flex-col">
      {groups.map(group => (
        <div key={group} role="group" aria-label={group} className="flex flex-col">
          <p className="px-2 pt-1.5 pb-1 text-2xs font-medium text-text-secondary">{group}</p>
          {sprints.options
            .filter(o => o.group === group)
            .map(o => {
              const selected = chosen?.toLowerCase() === o.value.toLowerCase();
              return (
                <button
                  key={o.value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => onPick(o.value)}
                  className="flex h-8 w-full items-center gap-2 rounded-sm px-2 text-left hover:bg-hover"
                >
                  <span className="min-w-0 truncate">{o.label}</span>
                  <Check className={cn('ml-auto size-icon-sm flex-none', !selected && 'invisible')} />
                </button>
              );
            })}
        </div>
      ))}
    </div>
  );
}

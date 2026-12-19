'use client';

import { useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import { MoreHorizontal, Plus, TriangleAlert, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  ISSUE_FLOW_MEASURE_NAME_MAX,
  ISSUE_FLOW_MEASURES_MAX,
  PALETTE_HUES,
  type IssueFlowCredit,
  type IssueFlowMeasure,
  type IssueFlowSetup,
  type LabelColor,
  type PaletteHue,
  type PutIssueFlowSetup,
  type StatusCategory,
} from '@nothingleft/types';
import { emptyLabel } from '@nothingleft/format';
import { Button } from '@components/ui/button';
import { Switch } from '@components/ui/switch';
import { CommandGroup, CommandInput, CommandList, CommandEmpty } from '@components/ui/command';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@components/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@components/tooltip';
import { PickerCommand, PickerItem } from '@components/picker';
import { ChoiceSelect, type ChoiceOption } from '@components/choice-select';
import { Segmented } from '@components/segmented';
import { PaletteSwatches } from '@components/palette-swatches';
import { ConfirmDialog } from '@components/confirm-dialog';
import { FormAlert } from '@components/auth/form-alert';
import { PendingButton } from '@components/pending-button';
import { LoadError, errorDetail } from '@components/query-state';
import { RowsSkeleton } from '@components/skeletons';
import { SettingsSection } from '@components/settings/section';
import { StatusDot } from '@components/issues/value-marks';
import { ReadOnlyNotice } from '@components/projects/read-only-notice';
import { ReorderGrip, RowChip } from '@components/projects/value-row';
import { useIssueFlowSetup, useResetIssueFlowSetup, useSaveIssueFlowSetup } from '@hooks/use-issue-flow-setup';
import { useSchemaValues } from '@hooks/use-project-schema';
import { isApiError } from '@lib/api/errors';
import { cn } from '@lib/utils';

type MeasureInput = PutIssueFlowSetup['measures'][number];
type Event = IssueFlowMeasure['event'];
type CreditValue = 'actor' | 'created_by' | 'assignee' | `field:${string}`;
type SetupStatus = IssueFlowSetup['statuses'][number];

interface Draft {
  name: string;
  color: PaletteHue;
  event: Event;
  into: string[];
  from: string[];
  credit: CreditValue;
  show_rate: boolean;
}

interface StatusLook {
  category: StatusCategory;
  color: LabelColor | null;
}

const CATEGORY_LABELS: Record<StatusCategory, string> = {
  backlog: 'Backlog',
  unstarted: 'Unstarted',
  started: 'Started',
  done: 'Done',
  cancelled: 'Cancelled',
};

const SHORTCUT_CATEGORIES: readonly StatusCategory[] = ['done', 'cancelled', 'started', 'unstarted', 'backlog'];

const EVENT_OPTIONS = [
  { value: 'created', label: 'is created' },
  { value: 'status', label: 'moves into a status' },
] as const satisfies readonly { value: Event; label: string }[];

const DEFAULTS_SENTENCE =
  'The defaults are Opened (created · created by), Closed (into any Done status · who moved it), Rejected (into any Cancelled status · who moved it) and Reopened (from any Done or Cancelled status into any other · who moved it). They follow the status categories live, so a new Done status counts as Closed with no setup.';

// On a created measure the one who moved it is the creator.
function creditValue(credit: IssueFlowCredit, event: Event): CreditValue {
  if (credit.kind === 'field') return `field:${credit.field?.slug ?? ''}`;
  return credit.kind === 'actor' && event === 'created' ? 'created_by' : credit.kind;
}

const creditInput = (value: CreditValue): MeasureInput['credit'] =>
  value.startsWith('field:') ? { kind: 'field', field: value.slice('field:'.length) } : { kind: value as 'actor' };

function toInput(m: IssueFlowMeasure): MeasureInput {
  const credit =
    m.credit.kind === 'field' && m.credit.field
      ? { kind: 'field' as const, field: m.credit.field.slug }
      : { kind: m.credit.kind };
  if (m.event === 'created')
    return { name: m.name, color: m.color, event: 'created', into: [], credit, show_rate: false };
  return {
    name: m.name,
    color: m.color,
    event: 'status',
    into: m.into,
    ...(m.from && m.from.length > 0 ? { from: m.from } : {}),
    credit,
    show_rate: m.show_rate,
  };
}

function draftInput(d: Draft): MeasureInput {
  const base = { name: d.name.trim(), color: d.color, credit: creditInput(d.credit) };
  if (d.event === 'created') return { ...base, event: 'created', into: [], show_rate: false };
  return {
    ...base,
    event: 'status',
    into: d.into,
    ...(d.from.length > 0 ? { from: d.from } : {}),
    show_rate: d.show_rate,
  };
}

/** The first refusal the API would give the whole list, said before it is sent. */
function listProblem(list: readonly MeasureInput[]): string | null {
  const seen = new Set<string>();
  for (const m of list) {
    const key = m.name.toLowerCase();
    if (seen.has(key)) return `Two measures are named ${m.name}. Names must differ, ignoring case.`;
    seen.add(key);
  }
  if (list.filter(m => m.event === 'created').length > 1)
    return 'A project can have only one measure that counts created issues.';
  const hasCreated = list.some(m => m.event === 'created');
  for (const m of list) {
    if (m.event === 'status' && m.into.length === 0)
      return `${m.name} counts no status. Pick at least one, or delete the measure.`;
    if (m.show_rate && !hasCreated) return `${m.name} shows a rate, which needs a measure that counts created issues.`;
  }
  return null;
}

const byStatusOrder = (statuses: readonly SetupStatus[], names: readonly string[]) => {
  const at = (n: string) => {
    const i = statuses.findIndex(s => s.name.toLowerCase() === n.toLowerCase());
    return i < 0 ? statuses.length : i;
  };
  return names.toSorted((a, b) => at(a) - at(b));
};

function unusedHue(measures: readonly { color: PaletteHue }[]): PaletteHue {
  const used = new Set(measures.map(m => m.color));
  return (
    (['blue', 'green', 'orange', 'red', 'violet', 'teal', 'pink', 'amber'] as const).find(h => !used.has(h)) ??
    PALETTE_HUES[0]
  );
}

interface IssueFlowSettingsProps {
  projectKey: string;
  /** Why a reader cannot change anything, when the setup says they cannot. */
  readOnlyReason: string;
}

export function IssueFlowSettings({ projectKey, readOnlyReason }: IssueFlowSettingsProps) {
  const setup = useIssueFlowSetup(projectKey);
  const schemaStatuses = useSchemaValues(projectKey, 'statuses');
  const save = useSaveIssueFlowSetup(projectKey);
  const saveFromEditor = useSaveIssueFlowSetup(projectKey, { drawEarly: false });
  const reset = useResetIssueFlowSetup(projectKey);
  const [editing, setEditing] = useState<{ name: string | null } | null>(null);
  const [failure, setFailure] = useState<{ where: 'list' | 'editor'; error: unknown } | null>(null);
  const [resetting, setResetting] = useState(false);
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);

  const description =
    'What the Issue flow report counts for this project. Each measure is a moment in an issue’s life and the person it is credited to.';

  if (setup.isPending)
    return (
      <SettingsSection title="Issue flow" description={description}>
        <RowsSkeleton rows={4} bordered columns={['icon', 'lines', 'chip', 'meta']} />
      </SettingsSection>
    );
  if (!setup.data)
    return (
      <SettingsSection title="Issue flow" description={description}>
        <LoadError onRetry={() => void setup.refetch()} detail={errorDetail(setup.error)}>
          The issue flow setup could not be loaded.
        </LoadError>
      </SettingsSection>
    );

  const data = setup.data;
  const canEdit = data.can_edit;
  const measures = data.measures;
  const atCap = measures.length >= ISSUE_FLOW_MEASURES_MAX;
  const colourOf = new Map((schemaStatuses.data ?? []).map(s => [s.name.toLowerCase(), s.color]));
  const look = (name: string): StatusLook | null => {
    const status = data.statuses.find(s => s.name.toLowerCase() === name.toLowerCase());
    return status ? { category: status.category, color: colourOf.get(name.toLowerCase()) ?? null } : null;
  };

  const send = (
    list: MeasureInput[],
    { onDone, where = 'list' }: { onDone?: () => void; where?: 'list' | 'editor' } = {},
  ) => {
    const problem = listProblem(list);
    if (problem) {
      setFailure({ where, error: problem });
      return;
    }
    setFailure(null);
    (where === 'editor' ? saveFromEditor : save).mutate(
      { measures: list },
      {
        onSuccess: () => {
          setFailure(null);
          onDone?.();
        },
        onError: error => setFailure({ where, error }),
      },
    );
  };

  const inputs = measures.map(toInput);

  const move = (from: number, to: number) => {
    if (to < 0 || to >= inputs.length || from === to) return;
    const next = [...inputs];
    const [moving] = next.splice(from, 1);
    if (!moving) return;
    next.splice(to, 0, moving);
    send(next);
  };

  const onRowKey = (event: KeyboardEvent, index: number) => {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    move(index, index + (event.key === 'ArrowUp' ? -1 : 1));
  };

  const remove = (index: number) => {
    const target = measures[index];
    if (!target) return;
    const before = inputs;
    send(
      inputs.filter((_, i) => i !== index),
      {
        onDone: () =>
          toast.success(`Deleted ${target.name}.`, {
            action: { label: 'Undo', onClick: () => send(before) },
          }),
      },
    );
  };

  const setCredit = (index: number, value: CreditValue) =>
    send(inputs.map((m, i) => (i === index ? { ...m, credit: creditInput(value) } : m)));

  const editor = (name: string | null) => {
    const index = name === null ? -1 : measures.findIndex(m => m.name === name);
    const current = index >= 0 ? measures[index] : undefined;
    const others = inputs.filter((_, i) => i !== index);
    return (
      <MeasureEditor
        key={name ?? '\u0000new'}
        initial={
          current
            ? {
                name: current.name,
                color: current.color,
                event: current.event,
                into: current.into,
                from: current.from ?? [],
                credit: creditValue(current.credit, current.event),
                show_rate: current.show_rate,
              }
            : {
                name: '',
                color: unusedHue(measures),
                event: 'status',
                into: [],
                from: [],
                credit: 'actor',
                show_rate: false,
              }
        }
        others={others}
        statuses={data.statuses}
        look={look}
        personFields={data.person_fields}
        pending={saveFromEditor.isPending}
        failure={failure?.where === 'editor' ? failure.error : null}
        onCancel={() => {
          setEditing(null);
          setFailure(null);
        }}
        onSave={draft => {
          const measure = draftInput(draft);
          const next = index >= 0 ? inputs.map((m, i) => (i === index ? measure : m)) : [...inputs, measure];
          send(next, { where: 'editor', onDone: () => setEditing(null) });
        }}
      />
    );
  };

  const addButton = (
    <Button
      size="sm"
      variant="outline"
      disabled={atCap || editing !== null}
      onClick={() => {
        setFailure(null);
        setEditing({ name: null });
      }}
    >
      <Plus /> Add measure
    </Button>
  );

  return (
    <SettingsSection title="Issue flow" description={description}>
      {canEdit ? null : <ReadOnlyNotice>{readOnlyReason}</ReadOnlyNotice>}

      {failure?.where === 'list' ? <SaveFailure error={failure.error} /> : null}

      <div className="flex flex-col rounded-md border">
        <div
          aria-hidden
          className={cn(
            'grid h-row-dense items-center gap-x-3 border-b px-2 text-2xs font-medium text-text-secondary max-sm:hidden',
            canEdit ? EDIT_COLUMNS : READ_COLUMNS,
          )}
        >
          {canEdit ? <span /> : null}
          <span />
          <span>Measure</span>
          <span>Counts when an issue…</span>
          <span>Credited to</span>
          {canEdit ? <span /> : null}
        </div>
        <ol className="flex flex-col divide-y divide-border-subtle" aria-label="Measures">
          {measures.map((measure, index) =>
            editing?.name === measure.name ? (
              <li key={measure.name} className="bg-app px-4 py-4">
                {editor(measure.name)}
              </li>
            ) : (
              <li
                key={measure.name}
                onKeyDown={canEdit ? e => onRowKey(e, index) : undefined}
                onDragOver={
                  canEdit && dragging !== null
                    ? e => {
                        e.preventDefault();
                        setOver(index);
                      }
                    : undefined
                }
                onDrop={
                  canEdit && dragging !== null
                    ? e => {
                        e.preventDefault();
                        move(dragging, index);
                        setDragging(null);
                        setOver(null);
                      }
                    : undefined
                }
                className={cn(
                  'group/measure grid min-h-row items-center gap-x-3 gap-y-1.5 px-2 py-2',
                  canEdit ? EDIT_COLUMNS : READ_COLUMNS,
                  dragging === index && 'bg-inset',
                  over === index && dragging !== index && 'bg-selected',
                )}
              >
                {canEdit ? (
                  <ReorderGrip
                    name={measure.name}
                    onDragStart={() => setDragging(index)}
                    onDragEnd={() => {
                      setDragging(null);
                      setOver(null);
                    }}
                  />
                ) : null}
                <MeasureSwatch color={measure.color} />
                {canEdit ? (
                  <button
                    type="button"
                    title={`Edit ${measure.name}`}
                    disabled={editing !== null}
                    onClick={() => {
                      setFailure(null);
                      setEditing({ name: measure.name });
                    }}
                    className="min-w-0 justify-self-start truncate rounded-sm px-1 text-left text-sm font-medium enabled:hover:bg-hover"
                  >
                    {measure.name}
                  </button>
                ) : (
                  <span className="min-w-0 truncate px-1 text-sm font-medium">{measure.name}</span>
                )}
                <span className={cn('min-w-0', canEdit ? 'max-sm:[grid-column:3/-1]' : 'max-sm:[grid-column:2/-1]')}>
                  <MeasureRule measure={measure} look={look} />
                </span>
                <span className={cn('min-w-0', canEdit ? 'max-sm:[grid-column:3/-1]' : 'max-sm:[grid-column:2/-1]')}>
                  {canEdit ? (
                    <ChoiceSelect
                      label={`${measure.name} is credited to`}
                      hideLabel
                      align="end"
                      value={creditValue(measure.credit, measure.event)}
                      options={creditOptions(measure.event, data.person_fields, measure.credit)}
                      onChange={value => setCredit(index, value)}
                      disabled={editing !== null}
                    />
                  ) : (
                    <span className="truncate text-sm text-text-secondary">
                      {creditLabel(measure.credit, measure.event)}
                    </span>
                  )}
                </span>
                {canEdit ? (
                  <span className="max-sm:col-start-4 max-sm:row-start-1">
                    <MeasureMenu
                      name={measure.name}
                      first={index === 0}
                      last={index === measures.length - 1}
                      only={measures.length === 1}
                      disabled={editing !== null}
                      onEdit={() => {
                        setFailure(null);
                        setEditing({ name: measure.name });
                      }}
                      onMove={by => move(index, index + by)}
                      onDelete={() => remove(index)}
                    />
                  </span>
                ) : null}
              </li>
            ),
          )}
          {editing?.name === null ? <li className="bg-app px-4 py-4">{editor(null)}</li> : null}
        </ol>
      </div>

      {canEdit ? (
        <div className="flex flex-wrap items-center gap-3">
          {atCap ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <span>{addButton}</span>
              </TooltipTrigger>
              <TooltipContent>
                {ISSUE_FLOW_MEASURES_MAX} measures is the limit. Delete one to add another.
              </TooltipContent>
            </Tooltip>
          ) : (
            addButton
          )}
          <span className={cn('text-xs tabular', atCap ? 'font-medium text-warning-fg' : 'text-text-secondary')}>
            {measures.length} of {ISSUE_FLOW_MEASURES_MAX}
          </span>
          {data.is_default ? null : (
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto text-text-secondary"
              disabled={editing !== null}
              onClick={() => setResetting(true)}
            >
              Reset to defaults
            </Button>
          )}
        </div>
      ) : null}

      <div className="flex max-w-[72ch] flex-col gap-2 text-xs text-text-secondary">
        {data.is_default ? (
          <p>
            <span className="font-medium text-text">This project uses the defaults.</span> They follow the status
            categories live, so a new Done status counts as Closed with no setup. Saving any change here keeps the
            measures with the statuses they name today; a status added after that counts only once a measure names it.
          </p>
        ) : (
          <p>
            <span className="font-medium text-text">This project has its own measures</span>, saved with the statuses
            they name. A status added later counts only once a measure names it. {DEFAULTS_SENTENCE}
          </p>
        )}
        <p>
          Whoever can manage this project’s statuses can change these. Everyone who can open the project sees the same
          report.
        </p>
      </div>

      <ConfirmDialog
        open={resetting}
        onOpenChange={setResetting}
        title="Reset to the defaults?"
        confirmLabel="Reset to defaults"
        pendingLabel="Resetting…"
        pending={reset.isPending}
        onConfirm={() =>
          reset.mutate(undefined, {
            onSuccess: () => {
              setResetting(false);
              setFailure(null);
              toast.success('Issue flow is back to the defaults.');
            },
            onError: error => {
              setResetting(false);
              setFailure({ where: 'list', error });
            },
          })
        }
      >
        <p>
          This project’s {measures.length === 1 ? 'measure is' : `${measures.length} measures are`} deleted, and the
          report goes back to Opened, Closed, Rejected and Reopened, which follow the status categories.
        </p>
        <p>Everyone’s Issue flow report for this project changes.</p>
      </ConfirmDialog>
    </SettingsSection>
  );
}

const EDIT_COLUMNS =
  'grid-cols-[24px_10px_minmax(0,1fr)_24px] sm:grid-cols-[24px_10px_minmax(0,10rem)_minmax(0,1fr)_12rem_24px]';
const READ_COLUMNS = 'grid-cols-[10px_minmax(0,1fr)] sm:grid-cols-[10px_minmax(0,10rem)_minmax(0,1fr)_12rem]';

/** A measure's colour, as the report draws it: gray is hatched, the way a cancelled status is. */
function MeasureSwatch({ color }: { color: PaletteHue }) {
  return (
    <i
      aria-hidden
      className={cn(
        `c-${color} inline-block size-2.5 flex-none rounded-xs`,
        color === 'gray'
          ? 'bg-[repeating-linear-gradient(135deg,var(--c-solid)_0_1.5px,transparent_1.5px_3.5px)] shadow-[inset_0_0_0_1px_var(--c-solid)]'
          : 'bg-c-solid',
      )}
    />
  );
}

function StatusChip({ name, look, onRemove }: { name: string; look: StatusLook | null; onRemove?: () => void }) {
  return (
    <span
      title={look ? undefined : `No status named ${name} in this project`}
      className={cn(
        'inline-flex h-5.5 max-w-full items-center gap-1.5 rounded-full border border-border-subtle bg-inset pr-2 pl-1.5 text-2xs text-text',
        onRemove && 'pr-0.5',
        !look && 'border-danger-fg/40 text-danger-fg',
      )}
    >
      {look?.color ? <StatusDot category={look.category} color={look.color} /> : null}
      <span className="truncate">{name}</span>
      {onRemove ? (
        <button
          type="button"
          aria-label={`Remove ${name}`}
          onClick={onRemove}
          className="grid size-4.5 flex-none place-items-center rounded-full text-text-muted hover:bg-hover hover:text-text"
        >
          <X className="size-3" />
        </button>
      ) : null}
    </span>
  );
}

function MeasureRule({ measure, look }: { measure: IssueFlowMeasure; look: (name: string) => StatusLook | null }) {
  if (measure.event === 'created') return <span className="text-sm text-text-secondary">is created</span>;
  const chips = (names: readonly string[]) => names.map(n => <StatusChip key={n} name={n} look={look(n)} />);
  return (
    <span className="flex flex-wrap items-center gap-1.5 text-sm text-text-secondary">
      {measure.from && measure.from.length > 0 ? <>moves from {chips(measure.from)} into</> : 'moves into'}
      {measure.into.length > 0 ? (
        chips(measure.into)
      ) : (
        <RowChip className="inline-flex items-center gap-1 border-warning-fg/40 text-warning-fg">
          <TriangleAlert aria-hidden className="size-3" />
          No statuses, so it counts nothing
        </RowChip>
      )}
      {measure.show_rate ? (
        <span className="basis-full text-2xs text-text-secondary">
          Also shown as a rate: of the issues each person opened, how many are in these statuses now.
        </span>
      ) : null}
    </span>
  );
}

function creditOptions(
  event: Event,
  fields: IssueFlowSetup['person_fields'],
  current?: IssueFlowCredit,
): ChoiceOption<CreditValue>[] {
  const known = [...fields];
  if (current?.kind === 'field' && current.field && !known.some(f => f.slug === current.field?.slug))
    known.push({ ...current.field, type: 'user' });
  return [
    ...(event === 'status'
      ? [{ value: 'actor' as const, label: 'Who moved it', hint: 'Whoever changed the status, at the time.' }]
      : []),
    { value: 'created_by', label: 'Created by', hint: 'Whoever created the issue.' },
    { value: 'assignee', label: 'Assignee', hint: 'Whoever is assigned now; Unassigned when nobody is.' },
    ...known.map(f => ({
      value: `field:${f.slug}` as const,
      label: f.name,
      hint:
        f.type === 'multi_user'
          ? `Each person in ${f.name} now, once each; ${emptyLabel(f.name)} when empty.`
          : `Whoever is in ${f.name} now; ${emptyLabel(f.name)} when empty.`,
    })),
  ];
}

function creditLabel(credit: IssueFlowCredit, event: Event) {
  if (credit.kind === 'field') return credit.field?.name ?? 'A removed field';
  if (credit.kind === 'actor') return event === 'created' ? 'Created by' : 'Who moved it';
  return credit.kind === 'created_by' ? 'Created by' : 'Assignee';
}

function MeasureMenu({
  name,
  first,
  last,
  only,
  disabled,
  onEdit,
  onMove,
  onDelete,
}: {
  name: string;
  first: boolean;
  last: boolean;
  only: boolean;
  disabled: boolean;
  onEdit: () => void;
  onMove: (by: number) => void;
  onDelete: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          disabled={disabled}
          aria-label={`Actions for ${name}`}
          className="text-text-secondary"
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem onSelect={onEdit}>Edit</DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Move</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuItem disabled={first} onSelect={() => onMove(-1)}>
              Up <span className="ml-auto text-2xs text-text-secondary">Alt ↑</span>
            </DropdownMenuItem>
            <DropdownMenuItem disabled={last} onSelect={() => onMove(1)}>
              Down <span className="ml-auto text-2xs text-text-secondary">Alt ↓</span>
            </DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" disabled={only} onSelect={onDelete}>
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A refusal, the API's own sentence, with what it would accept instead when it says. */
function SaveFailure({ error }: { error: unknown }) {
  if (typeof error === 'string') return <FormAlert title={error} />;
  const message = error instanceof Error ? error.message : 'Not saved.';
  const valid = isApiError(error) ? (error.validValues ?? []) : [];
  return (
    <FormAlert title={message}>
      {valid.length > 0 ? (
        <p>
          Valid values: <span className="font-medium">{valid.join(', ')}</span>
        </p>
      ) : null}
    </FormAlert>
  );
}

interface MeasureEditorProps {
  initial: Draft;
  others: readonly MeasureInput[];
  statuses: readonly SetupStatus[];
  look: (name: string) => StatusLook | null;
  personFields: IssueFlowSetup['person_fields'];
  pending: boolean;
  failure: unknown;
  onCancel: () => void;
  onSave: (draft: Draft) => void;
}

function MeasureEditor({
  initial,
  others,
  statuses,
  look,
  personFields,
  pending,
  failure,
  onCancel,
  onSave,
}: MeasureEditorProps) {
  const id = useId();
  const [draft, setDraft] = useState<Draft>(initial);
  const [tried, setTried] = useState(false);
  const set = (patch: Partial<Draft>) => setDraft(d => ({ ...d, ...patch }));

  const createdElsewhere = others.find(m => m.event === 'created');
  const name = draft.name.trim();
  const nameProblem = !name
    ? 'Name the measure.'
    : name.length > ISSUE_FLOW_MEASURE_NAME_MAX
      ? `At most ${ISSUE_FLOW_MEASURE_NAME_MAX} characters.`
      : others.some(m => m.name.toLowerCase() === name.toLowerCase())
        ? `Another measure is named ${name}.`
        : null;
  const eventProblem =
    draft.event === 'created' && createdElsewhere
      ? `${createdElsewhere.name} already counts created issues, and a project has one such measure.`
      : null;
  const intoProblem = draft.event === 'status' && draft.into.length === 0 ? 'Pick at least one status.' : null;
  const rateBlocked = !createdElsewhere;

  return (
    <form
      noValidate
      aria-label={initial.name ? `Edit ${initial.name}` : 'New measure'}
      className="flex max-w-2xl flex-col gap-4"
      onSubmit={e => {
        e.preventDefault();
        setTried(true);
        if (nameProblem || eventProblem || intoProblem) return;
        onSave({ ...draft, show_rate: draft.event === 'status' && !rateBlocked && draft.show_rate });
      }}
      onKeyDown={e => {
        // A picker's popover is portalled but its keys still bubble here; its Escape only closes the popover.
        if (e.key === 'Escape' && e.currentTarget.contains(e.target as Node)) onCancel();
      }}
    >
      {failure ? <SaveFailure error={failure} /> : null}

      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-name`} className="text-sm font-medium text-text-secondary">
          Name
        </label>
        <input
          id={`${id}-name`}
          autoFocus
          value={draft.name}
          onChange={e => set({ name: e.target.value })}
          placeholder="Test failed"
          aria-invalid={tried && nameProblem ? true : undefined}
          aria-describedby={tried && nameProblem ? `${id}-name-error` : undefined}
          className="h-control w-full max-w-xs rounded-md border border-border-strong bg-surface px-3 text-sm text-text placeholder:text-text-muted aria-invalid:border-danger-fg"
        />
        {tried && nameProblem ? (
          <p id={`${id}-name-error`} role="alert" className="text-xs text-danger-fg">
            {nameProblem}
          </p>
        ) : null}
      </div>

      <PaletteSwatches value={draft.color} onChange={color => set({ color })} />

      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium text-text-secondary">Counts when an issue</span>
        <Segmented
          ariaLabel="Counts when an issue"
          value={draft.event}
          options={EVENT_OPTIONS}
          onChange={event =>
            set({
              event,
              credit: event === 'created' && draft.credit === 'actor' ? 'created_by' : draft.credit,
            })
          }
        />
        {eventProblem ? (
          <p role="alert" className="text-xs text-danger-fg">
            {eventProblem}
          </p>
        ) : draft.event === 'created' ? (
          <p className="text-xs text-text-secondary">
            Counts each issue once, on the day it was created. The rates of other measures are out of this one.
          </p>
        ) : (
          <p className="text-xs text-text-secondary">
            Counts every move: an issue closed, reopened and closed again counts twice.
          </p>
        )}
      </div>

      {draft.event === 'status' ? (
        <>
          <StatusesField
            label="Into"
            value={draft.into}
            onChange={into => set({ into })}
            statuses={statuses}
            look={look}
            error={tried ? intoProblem : null}
          />
          <StatusesField
            label="From"
            optional
            value={draft.from}
            onChange={from => set({ from })}
            statuses={statuses}
            look={look}
            hint="Empty counts a move from any status. A move between two statuses that are both in Into counts nothing. Picking a whole category adds its statuses as they are today."
          />
        </>
      ) : null}

      <ChoiceSelect
        label="Credited to"
        className="max-w-xs"
        value={draft.credit}
        options={creditOptions(draft.event, personFields)}
        onChange={credit => set({ credit })}
        showHint
      />

      {draft.event === 'status' ? (
        <div className="flex items-start gap-3">
          <Switch
            id={`${id}-rate`}
            checked={draft.show_rate && !rateBlocked}
            disabled={rateBlocked}
            onCheckedChange={show_rate => set({ show_rate })}
            className="mt-0.5"
          />
          <div className="flex flex-col gap-0.5">
            <label htmlFor={`${id}-rate`} className={cn('text-sm font-medium', rateBlocked && 'text-text-secondary')}>
              Also show as a rate
            </label>
            <p className="text-xs text-text-secondary">
              {rateBlocked
                ? 'Needs a measure that counts created issues: the rate is out of the issues each person opened.'
                : 'Of the issues each person opened in the period, how many are in these statuses now, such as 5 of 18 · 28%.'}
            </p>
          </div>
        </div>
      ) : null}

      <div className="flex items-center gap-2">
        <PendingButton type="submit" size="sm" pending={pending} pendingLabel="Saving…">
          Save measure
        </PendingButton>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function StatusesField({
  label,
  optional = false,
  value,
  onChange,
  statuses,
  look,
  hint,
  error,
}: {
  label: string;
  optional?: boolean;
  value: string[];
  onChange: (next: string[]) => void;
  statuses: readonly SetupStatus[];
  look: (name: string) => StatusLook | null;
  hint?: ReactNode;
  error?: string | null;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const has = (name: string) => value.some(v => v.toLowerCase() === name.toLowerCase());
  const toggle = (name: string) =>
    onChange(
      has(name) ? value.filter(v => v.toLowerCase() !== name.toLowerCase()) : byStatusOrder(statuses, [...value, name]),
    );
  const categories = SHORTCUT_CATEGORIES.map(category => ({
    category,
    names: statuses.filter(s => s.category === category).map(s => s.name),
  })).filter(c => c.names.length > 0);
  const toggleCategory = (names: readonly string[]) =>
    onChange(
      names.every(has)
        ? value.filter(v => !names.some(n => n.toLowerCase() === v.toLowerCase()))
        : byStatusOrder(statuses, [...value, ...names.filter(n => !has(n))]),
    );

  return (
    <div className="flex flex-col gap-1.5">
      <span id={`${id}-label`} className="text-sm font-medium text-text-secondary">
        {label} {optional ? <span className="font-normal">(optional)</span> : null}
      </span>
      <div
        role="group"
        aria-labelledby={`${id}-label`}
        aria-describedby={error || hint ? `${id}-note` : undefined}
        className={cn(
          'flex min-h-control flex-wrap items-center gap-1.5 rounded-md border border-border-strong bg-surface px-1.5 py-1',
          error && 'border-danger-fg',
        )}
      >
        {value.map(name => (
          <StatusChip key={name} name={name} look={look(name)} onRemove={() => toggle(name)} />
        ))}
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-label={`Add a status to ${label}`}
              className="font-normal text-text-secondary"
            >
              <Plus /> Add a status
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-64 p-0">
            <PickerCommand>
              <CommandInput placeholder="Find a status" />
              <CommandList>
                <CommandEmpty>No status matches.</CommandEmpty>
                {categories.length > 0 ? (
                  <CommandGroup heading="A whole category">
                    {categories.map(({ category, names }) => (
                      <PickerItem
                        key={category}
                        value={`all ${CATEGORY_LABELS[category]}`}
                        checked={names.every(has)}
                        onSelect={() => toggleCategory(names)}
                      >
                        <span className="min-w-0 flex-1 truncate">All {CATEGORY_LABELS[category]}</span>
                        <span className="text-2xs text-text-secondary tabular">{names.length}</span>
                      </PickerItem>
                    ))}
                  </CommandGroup>
                ) : null}
                <CommandGroup heading="Statuses">
                  {statuses.map(status => {
                    const mark = look(status.name);
                    return (
                      <PickerItem
                        key={status.name}
                        value={status.name}
                        checked={has(status.name)}
                        onSelect={() => toggle(status.name)}
                      >
                        {mark?.color ? <StatusDot category={mark.category} color={mark.color} /> : null}
                        <span className="min-w-0 flex-1 truncate">{status.name}</span>
                      </PickerItem>
                    );
                  })}
                </CommandGroup>
              </CommandList>
            </PickerCommand>
          </PopoverContent>
        </Popover>
      </div>
      {error ? (
        <p id={`${id}-note`} role="alert" className="text-xs text-danger-fg">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-note`} className="text-xs text-text-secondary">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

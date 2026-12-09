'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { Plus, X } from 'lucide-react';
import { formatDuration, parseDuration, type WorkCalendar } from '@nothingleft/format';
import type {
  BulkUpdateIssues,
  CustomField,
  CustomFieldValueInput,
  IssueCustomFieldValue,
  IssueListItem,
  TagRef,
} from '@nothingleft/types';
import { Button } from '@components/ui/button';
import { CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@components/ui/command';
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@components/ui/sheet';
import { Popover, PopoverContent, PopoverTrigger } from '@components/popover';
import { PickerCommand } from '@components/picker';
import { Segmented } from '@components/segmented';
import { IssueKey } from '@components/issue-key';
import { DateEditor, EstimateEditor } from '@components/issues/pickers';
import { FieldValue } from '@components/custom-fields/field-value';
import { FieldEditor, editorWidth, entryWith, savesOnClose } from '@components/custom-fields/field-editors';
import {
  AssignPicker,
  SprintPicker,
  StatusPicker,
  TagsPicker,
  ValuePicker,
  type AssignMode,
  type TagMode,
} from '@components/issues/list/bulk-pickers';
import { useCustomFields } from '@hooks/use-custom-fields';
import { useProjectAssignees } from '@hooks/use-projects';
import { useSession } from '@hooks/use-session';
import { useWorkCalendar } from '@hooks/use-work-calendar';
import { formatCalendarDate, formatDateTime } from '@lib/datetime';
import { summarize } from '@lib/issue-list/bulk';
import { plural } from '@lib/numbers';
import { cn } from '@lib/utils';

type Changes = BulkUpdateIssues['changes'];
type Builtin =
  'status' | 'assignees' | 'priority' | 'type' | 'due_date' | 'start_date' | 'sprint' | 'estimate' | 'tags';
type FieldId = Builtin | `custom:${string}`;

type Draft =
  | { kind: 'name'; value: string }
  | { kind: 'people'; mode: AssignMode; people: string[] }
  | { kind: 'date'; value: string | null }
  | { kind: 'sprint'; value: string | null }
  | { kind: 'minutes'; value: number | null }
  | { kind: 'tags'; mode: TagMode; tags: TagRef[] }
  | { kind: 'custom'; value: CustomFieldValueInput };

const BUILTINS: readonly { id: Builtin; label: string }[] = [
  { id: 'status', label: 'Status' },
  { id: 'assignees', label: 'Assignee' },
  { id: 'priority', label: 'Priority' },
  { id: 'type', label: 'Type' },
  { id: 'due_date', label: 'Due date' },
  { id: 'start_date', label: 'Start date' },
  { id: 'sprint', label: 'Sprint' },
  { id: 'estimate', label: 'Estimation' },
  { id: 'tags', label: 'Tags' },
];

interface BulkEditSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selected: readonly IssueListItem[];
  pending: boolean;
  onApply: (changes: Changes, summary: string) => void;
}

/**
 * Several fields in one change. It starts empty: a project may have many custom fields, so
 * only the fields someone adds are shown, each with what the selection holds today.
 */
export function BulkEditSheet({ open, onOpenChange, selected, pending, onApply }: BulkEditSheetProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full gap-0 sm:max-w-[460px]">
        {open ? (
          <EditBody selected={selected} pending={pending} onApply={onApply} onCancel={() => onOpenChange(false)} />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function EditBody({
  selected,
  pending,
  onApply,
  onCancel,
}: Omit<BulkEditSheetProps, 'open' | 'onOpenChange'> & { onCancel: () => void }) {
  const projects = useMemo(() => [...new Set(selected.map(i => i.project.key))], [selected]);
  const project = projects.length === 1 ? projects[0]! : null;
  const fields = useCustomFields(project);
  const calendar = useWorkCalendar();
  const session = useSession();
  const timeZone = session.status === 'signed-in' ? session.user.timezone : undefined;
  const [rows, setRows] = useState<FieldId[]>([]);
  const [drafts, setDrafts] = useState<Partial<Record<FieldId, Draft>>>({});

  // Only fields some selected issue carries: one that applies to other types would be refused.
  const customFields = useMemo(() => {
    const carried = new Set(selected.flatMap(i => i.custom_fields.map(e => e.slug)));
    return (fields.data ?? [])
      .filter(f => !f.is_archived && f.time_role === null && carried.has(f.slug))
      .toSorted((a, b) => a.position - b.position);
  }, [fields.data, selected]);
  const fieldBySlug = new Map(customFields.map(f => [f.slug, f]));

  const setDraft = (id: FieldId, draft: Draft | undefined) =>
    setDrafts(current => {
      const next = { ...current };
      if (draft) next[id] = draft;
      else delete next[id];
      return next;
    });
  const removeRow = (id: FieldId) => {
    setRows(current => current.filter(r => r !== id));
    setDraft(id, undefined);
  };

  const labelOf = (id: FieldId) =>
    id.startsWith('custom:')
      ? (fieldBySlug.get(id.slice('custom:'.length))?.name ?? id.slice('custom:'.length))
      : BUILTINS.find(b => b.id === id)!.label;

  const changed = rows.filter(id => drafts[id] !== undefined);
  const apply = () => {
    const changes: Changes = {};
    const customs: Record<string, CustomFieldValueInput> = {};
    for (const id of changed) {
      const d = drafts[id]!;
      if (d.kind === 'custom') customs[id.slice('custom:'.length)] = d.value;
      else if (d.kind === 'people') {
        if (d.mode === 'add') changes.add_assignees = d.people;
        else if (d.mode === 'remove') changes.remove_assignees = d.people;
        else changes.assignees = d.people;
      } else if (d.kind === 'tags') {
        if (d.mode === 'add') changes.add_tags = d.tags.map(t => ({ name: t.name, color: t.color }));
        else changes.remove_tags = d.tags.map(t => t.slug);
      } else if (id === 'status' || id === 'priority' || id === 'type') changes[id] = (d as { value: string }).value;
      else if (id === 'due_date' || id === 'start_date') changes[id] = (d as { value: string | null }).value;
      else if (id === 'sprint') changes.sprint = (d as { value: string | null }).value;
      else if (id === 'estimate') changes.estimate = (d as { value: number | null }).value;
    }
    if (Object.keys(customs).length) changes.custom_fields = customs;
    // Built-in names read as words in the sentence; a custom field keeps its own capitals.
    const names = changed.map(id => (id.startsWith('custom:') ? labelOf(id) : labelOf(id).toLowerCase()));
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]!;
    onApply(changes, `Changed ${list}`);
  };

  const builtinsLeft = BUILTINS.filter(b => !rows.includes(b.id) && (b.id !== 'sprint' || project !== null));
  const customLeft = customFields.filter(f => !rows.includes(`custom:${f.slug}`));

  return (
    <div className="flex h-full min-h-0 flex-col">
      <SheetHeader className="border-b px-5 py-4">
        <SheetTitle>Edit {plural(selected.length, 'issue')}</SheetTitle>
        <SheetDescription>Add the fields to change. Every other field keeps each issue’s own value.</SheetDescription>
        <div className="mt-2 flex max-h-16 flex-wrap gap-1 overflow-y-auto">
          {selected.slice(0, 40).map(i => (
            <span key={i.key} className="rounded-xs bg-active px-1.5">
              <IssueKey issueKey={i.key} />
            </span>
          ))}
          {selected.length > 40 ? <span className="text-2xs text-text-muted">+{selected.length - 40} more</span> : null}
        </div>
      </SheetHeader>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 py-3">
        {rows.length === 0 ? (
          <p className="py-2 text-xs text-text-secondary">Nothing to change yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border-subtle">
            {rows.map(id => (
              <li key={id} className="grid grid-cols-[112px_minmax(0,1fr)_24px] items-start gap-3 py-2.5">
                <span className="pt-1.5 text-xs text-text-secondary">{labelOf(id)}</span>
                <FieldRow
                  id={id}
                  draft={drafts[id]}
                  onDraft={d => setDraft(id, d)}
                  selected={selected}
                  projects={projects}
                  field={id.startsWith('custom:') ? fieldBySlug.get(id.slice('custom:'.length)) : undefined}
                  calendar={calendar}
                  timeZone={timeZone}
                />
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Leave ${labelOf(id)} as it is`}
                  className="mt-0.5 text-text-muted"
                  onClick={() => removeRow(id)}
                >
                  <X />
                </Button>
              </li>
            ))}
          </ul>
        )}

        <AddField
          builtins={builtinsLeft}
          customs={customLeft}
          customNote={
            project === null
              ? 'Sprint and custom fields need issues from one project.'
              : fields.isPending
                ? null
                : customFields.length === 0
                  ? 'This project has no custom fields for these issues.'
                  : null
          }
          onAdd={id => setRows(current => [...current, id])}
        />
      </div>

      <SheetFooter className="flex-row items-center gap-2 border-t px-5 py-3">
        <span className="mr-auto text-xs text-text-secondary tabular">
          {changed.length === 0
            ? 'No changes'
            : `${plural(changed.length, 'change')} · ${plural(selected.length, 'issue')}`}
        </span>
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button onClick={apply} disabled={changed.length === 0 || pending}>
          {pending ? 'Applying…' : `Apply to ${plural(selected.length, 'issue')}`}
        </Button>
      </SheetFooter>
    </div>
  );
}

function AddField({
  builtins,
  customs,
  customNote,
  onAdd,
}: {
  builtins: readonly { id: Builtin; label: string }[];
  customs: readonly CustomField[];
  customNote: string | null;
  onAdd: (id: FieldId) => void;
}) {
  const [open, setOpen] = useState(false);
  const add = (id: FieldId) => {
    onAdd(id);
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="mt-2 w-max gap-1.5 text-text-secondary">
          <Plus /> Add field
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-0">
        <PickerCommand>
          <CommandInput placeholder="Find a field" />
          <CommandList>
            <CommandEmpty>No field matches.</CommandEmpty>
            {builtins.length > 0 ? (
              <CommandGroup heading="Fields">
                {builtins.map(b => (
                  <CommandItem key={b.id} value={b.label} onSelect={() => add(b.id)}>
                    {b.label}
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}
            {customs.length > 0 ? (
              <CommandGroup heading="Custom fields">
                {customs.map(f => (
                  <CommandItem key={f.slug} value={`custom ${f.name}`} onSelect={() => add(`custom:${f.slug}`)}>
                    {f.name}
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}
          </CommandList>
          {customNote ? <p className="border-t px-3 py-2 text-2xs text-text-muted">{customNote}</p> : null}
        </PickerCommand>
      </PopoverContent>
    </Popover>
  );
}

interface FieldRowProps {
  id: FieldId;
  draft: Draft | undefined;
  onDraft: (draft: Draft | undefined) => void;
  selected: readonly IssueListItem[];
  projects: string[];
  field: CustomField | undefined;
  calendar: WorkCalendar;
  timeZone: string | undefined;
}

/** The row's button shows the new value once chosen, else what the selection holds now. */
function FieldRow({ id, draft, onDraft, selected, projects, field, calendar, timeZone }: FieldRowProps) {
  const [open, setOpen] = useState(false);
  const slug = id.startsWith('custom:') ? id.slice('custom:'.length) : null;
  const template = slug ? selected.flatMap(i => i.custom_fields).find(e => e.slug === slug) : undefined;
  const people = useProjectAssignees(
    field && (field.type === 'user' || field.type === 'multi_user') ? projects[0]! : null,
  );
  const [multiDraft, setMultiDraft] = useState<string[]>([]);

  const current = summarize(selected.map(issue => currentText(id, issue, calendar, timeZone)));
  const close = () => setOpen(false);
  const set = (d: Draft) => {
    onDraft(d);
    close();
  };

  if (field?.type === 'checkbox') {
    const value = draft?.kind === 'custom' ? (draft.value ? 'yes' : 'no') : null;
    return (
      <div className="flex flex-col gap-1">
        <Segmented
          ariaLabel={field.name}
          value={(value ?? '') as 'yes' | 'no'}
          options={[
            { value: 'yes', label: 'Yes' },
            { value: 'no', label: 'No' },
          ]}
          onChange={v => onDraft({ kind: 'custom', value: v === 'yes' })}
        />
        <Was text={current} />
      </div>
    );
  }

  let editor: ReactNode = null;
  let width = 'w-[280px]';
  switch (id) {
    case 'status':
      editor = <StatusPicker projects={projects} onPick={value => set({ kind: 'name', value })} />;
      break;
    case 'priority':
    case 'type':
      editor = (
        <ValuePicker
          projects={projects}
          table={id === 'priority' ? 'priorities' : 'types'}
          onPick={value => set({ kind: 'name', value })}
        />
      );
      break;
    case 'assignees':
      width = 'w-[300px]';
      editor = (
        <AssignPicker
          projects={projects}
          applyLabel="Done"
          onApply={(mode, ppl) => set({ kind: 'people', mode, people: ppl })}
        />
      );
      break;
    case 'due_date':
    case 'start_date':
      width = 'w-[284px]';
      editor = <DateEditor value={null} timeZone={timeZone} onChange={value => set({ kind: 'date', value })} />;
      break;
    case 'sprint':
      editor = <SprintPicker project={projects[0]!} onPick={value => set({ kind: 'sprint', value })} />;
      break;
    case 'estimate':
      editor = (
        <EstimateEditor
          value={null}
          calendar={calendar}
          onSave={typed => {
            const minutes = typed === null ? null : parseDuration(typed, calendar);
            if (typed === null || minutes !== null) set({ kind: 'minutes', value: minutes });
          }}
        />
      );
      break;
    case 'tags':
      width = 'w-[300px]';
      editor = (
        <TagsPicker selected={selected} applyLabel="Done" onApply={(mode, tags) => set({ kind: 'tags', mode, tags })} />
      );
      break;
    default:
      if (field) {
        width = editorWidth(field) ?? 'w-[280px]';
        editor = (
          <FieldEditor
            field={field}
            value={draft?.kind === 'custom' ? draft.value : savesOnClose(field) ? multiDraft : null}
            people={people.data ?? []}
            peopleLoading={people.isPending}
            calendar={calendar}
            projectKey={projects[0]!}
            timeZone={timeZone}
            onSave={value => set({ kind: 'custom', value })}
            onToggle={setMultiDraft}
            onCancel={close}
          />
        );
      }
  }

  const onOpenChange = (next: boolean) => {
    if (next && field && savesOnClose(field)) {
      setMultiDraft(draft?.kind === 'custom' && Array.isArray(draft.value) ? (draft.value as string[]) : []);
    }
    if (!next && field && savesOnClose(field) && open) onDraft({ kind: 'custom', value: multiDraft });
    setOpen(next);
  };

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={cn(
              'flex min-h-control w-full min-w-0 items-center gap-2 rounded-sm border px-2.5 text-left text-xs hover:border-border-strong',
              draft ? 'border-brand bg-brand-soft text-text' : 'text-text-muted',
            )}
          >
            <span className="min-w-0 truncate">
              {draft ? (
                <DraftText
                  draft={draft}
                  field={field}
                  template={template}
                  people={people.data ?? []}
                  calendar={calendar}
                  timeZone={timeZone}
                />
              ) : (
                'Choose a new value'
              )}
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className={cn('p-0', width)}>
          {open ? editor : null}
        </PopoverContent>
      </Popover>
      <Was text={current} />
    </div>
  );
}

function Was({ text }: { text: string }) {
  return <span className="truncate text-2xs text-text-muted">Now: {text}</span>;
}

function DraftText({
  draft,
  field,
  template,
  people,
  calendar,
  timeZone,
}: {
  draft: Draft;
  field: CustomField | undefined;
  template: IssueCustomFieldValue | undefined;
  people: Parameters<typeof entryWith>[3];
  calendar: WorkCalendar;
  timeZone: string | undefined;
}) {
  switch (draft.kind) {
    case 'name':
      return <>{draft.value}</>;
    case 'people': {
      const verb = draft.mode === 'add' ? 'Add' : draft.mode === 'remove' ? 'Remove' : 'Only';
      if (draft.people.length === 0) return <>Unassign everyone</>;
      return <>{`${verb} ${draft.people.map(u => `@${u}`).join(', ')}`}</>;
    }
    case 'date':
      return <>{draft.value ? formatCalendarDate(draft.value) : 'Clear the date'}</>;
    case 'sprint':
      return <>{draft.value ?? 'No sprint (backlog)'}</>;
    case 'minutes':
      return <>{draft.value === null ? 'Clear the estimate' : formatDuration(draft.value, calendar)}</>;
    case 'tags':
      return <>{`${draft.mode === 'add' ? 'Add' : 'Remove'} ${draft.tags.map(t => t.name).join(', ')}`}</>;
    case 'custom':
      if (!template) return <>{String(draft.value ?? '')}</>;
      return (
        <FieldValue
          entry={entryWith(template, draft.value, field, people)}
          variant="cell"
          calendar={calendar}
          timeZone={timeZone}
        />
      );
  }
}

/** One issue's value of a field, as words, for the "Now:" line. */
function currentText(id: FieldId, issue: IssueListItem, calendar: WorkCalendar, timeZone: string | undefined): string {
  switch (id) {
    case 'status':
      return issue.status.name;
    case 'priority':
      return issue.priority.name;
    case 'type':
      return issue.type.name;
    case 'assignees':
      return issue.assignees.length ? issue.assignees.map(a => a.name).join(', ') : 'Unassigned';
    case 'due_date':
    case 'start_date':
      return issue[id] ? formatCalendarDate(issue[id]) : 'None';
    case 'sprint':
      return issue.sprint?.name ?? 'No sprint';
    case 'estimate':
      return issue.estimate_minutes === null ? 'None' : formatDuration(issue.estimate_minutes, calendar);
    case 'tags':
      return issue.tags.length ? issue.tags.map(t => t.name).join(', ') : 'None';
    default: {
      const entry = issue.custom_fields.find(e => e.slug === id.slice('custom:'.length));
      return entry ? entryText(entry, calendar, timeZone) : 'Not on this type';
    }
  }
}

function entryText(entry: IssueCustomFieldValue, calendar: WorkCalendar, timeZone: string | undefined): string {
  switch (entry.type) {
    case 'checkbox':
      return entry.value ? 'Yes' : 'No';
    case 'select':
      return entry.value?.name ?? entry.empty_label;
    case 'multi_select':
      return entry.value.length ? entry.value.map(o => o.name).join(', ') : entry.empty_label;
    case 'user':
      return entry.value?.name ?? entry.empty_label;
    case 'multi_user':
      return entry.value.length ? entry.value.map(p => p.name).join(', ') : entry.empty_label;
    case 'duration':
      return entry.value === null ? entry.empty_label : formatDuration(entry.value, calendar);
    case 'date':
      return entry.value ? formatCalendarDate(entry.value) : entry.empty_label;
    case 'datetime':
      return entry.value ? formatDateTime(entry.value, timeZone) : entry.empty_label;
    case 'number':
    case 'integer':
      return entry.value === null ? entry.empty_label : String(entry.value);
    default:
      return entry.value ? entry.value.slice(0, 40) : entry.empty_label;
  }
}

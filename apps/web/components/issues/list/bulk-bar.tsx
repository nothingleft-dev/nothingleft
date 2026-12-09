'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import {
  CalendarDays,
  CircleDot,
  Copy,
  Download,
  Flag,
  IterationCw,
  MoreHorizontal,
  Shapes,
  SlidersHorizontal,
  Tag,
  Trash2,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import { BULK_UPDATE_MAX_ISSUES, type BulkError, type BulkUpdateIssues, type IssueListItem } from '@nothingleft/types';
import { Button } from '@components/ui/button';
import { Checkbox } from '@components/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@components/ui/dropdown-menu';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@components/dialog';
import { ConfirmDialog } from '@components/confirm-dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@components/popover';
import { Tooltip, TooltipContent, TooltipTrigger } from '@components/tooltip';
import { Kbd } from '@components/kbd';
import { IssueKey } from '@components/issue-key';
import { BulkEditSheet } from '@components/issues/list/bulk-edit-sheet';
import {
  AssignPicker,
  SprintPicker,
  StatusPicker,
  TagsPicker,
  ValuePicker,
} from '@components/issues/list/bulk-pickers';
import { DateEditor } from '@components/issues/pickers';
import { useBulkDeleteIssues, useBulkRestoreIssues, useBulkUpdateIssues } from '@hooks/use-issue-search';
import { useProjectRoles } from '@hooks/use-project-roles';
import { useShortcut } from '@hooks/use-shortcut';
import { undoRequests } from '@lib/issue-list/bulk';
import { cn } from '@lib/utils';
import { toastError } from '@components/toast-error';
import { plural } from '@lib/numbers';

interface BulkBarProps {
  selected: readonly IssueListItem[];
  /** Issues the list holds, so the count reads "4 of 103". */
  total: number | null;
  /** Ticks every loaded issue, or none: the bar's checkbox mirrors the table's. */
  onSelectAll: (all: boolean) => void;
  allSelected: boolean;
  onClear: () => void;
  /** Keys that failed stay selected so the person can retry or inspect them. */
  onKeepFailed: (keys: string[]) => void;
  /** Downloads the CSV of just these keys, in the list's columns. */
  onExport: (keys: string[]) => void;
}

type Picker = 'status' | 'priority' | 'type' | 'assign' | 'due' | 'tags' | 'sprint' | null;
type Retry = Exclude<Picker, null> | 'edit';
type Failure = { key: string; error?: BulkError | undefined };
type Failures = { results: Failure[]; title: string; summary: string | null; retry: Retry | null };

const PICK_AGAIN: Record<Retry, string> = {
  status: 'Choose another status',
  priority: 'Choose another priority',
  type: 'Choose another type',
  assign: 'Choose other people',
  due: 'Choose another date',
  tags: 'Choose other tags',
  sprint: 'Choose another sprint',
  edit: 'Edit the fields again',
};
// A key list longer than the query bar accepts cannot be exported as "just these".
const EXPORT_QUERY_MAX = 2000;

/** One line per reason: the same refusal on five issues is said once, with their keys. */
const failureGroups = (results: readonly Failure[]) => {
  const groups = new Map<string, { reason: string; message: string; valid: string[]; keys: string[] }>();
  for (const r of results) {
    const message = r.error?.message ?? 'Refused.';
    const valid = r.error?.valid_values ?? [];
    const reason = `${message}\u0000${valid.join('\u0001')}`;
    const group = groups.get(reason) ?? { reason, message, valid: [...valid], keys: [] };
    group.keys.push(r.key);
    groups.set(reason, group);
  }
  return [...groups.values()];
};

export const selectionQuery = (keys: readonly string[]) => `key: ${keys.join(', ')}`;

/**
 * DESIGN-SYSTEM § 8a: takes the toolbar's place, right above the checkboxes, while a selection
 * exists, and sticks to the top of the page as the list scrolls.
 */
export function BulkBar({ selected, total, onSelectAll, allSelected, onClear, onKeepFailed, onExport }: BulkBarProps) {
  const [picker, setPicker] = useState<Picker>(null);
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [failures, setFailures] = useState<Failures | null>(null);
  const bulk = useBulkUpdateIssues();
  const remove = useBulkDeleteIssues();
  const restore = useBulkRestoreIssues();
  const roles = useProjectRoles();
  const quiet = picker === null && !editing && !confirmingDelete && failures === null;
  useShortcut('Escape', onClear, selected.length > 0 && quiet);

  const projects = useMemo(() => [...new Set(selected.map(i => i.project.key))], [selected]);
  const deletable = useMemo(() => selected.filter(i => roles.canAdmin(i.project.key)), [selected, roles]);
  const overCap = selected.length > BULK_UPDATE_MAX_ISSUES;
  const busy = bulk.isPending || remove.isPending || overCap;
  const keys = selected.map(i => i.key);
  const exportable = selectionQuery(keys).length <= EXPORT_QUERY_MAX;

  const run = (changes: BulkUpdateIssues['changes'], summary: string, from: Retry) => {
    const snapshot = [...selected];
    setPicker(null);
    bulk.mutate(
      { issues: snapshot.map(i => i.key), changes },
      {
        onSuccess: results => {
          const failed = results.filter(r => r.result === 'failed');
          const updated = results.filter(r => r.result === 'updated').length;
          const undo = undoRequests(snapshot, changes, results);
          if (failed.length === 0) {
            setEditing(false);
            onClear();
            if (updated === 0) {
              toast.success(`Nothing changed: the ${plural(snapshot.length, 'issue')} already had that.`);
              return;
            }
            toast.success(`${summary} on ${plural(updated, 'issue')}.`, {
              duration: 10_000,
              action: undo.length
                ? {
                    label: 'Undo',
                    // The bar has unmounted by now, so per-call mutate callbacks would never fire.
                    onClick: () =>
                      undo
                        .reduce<Promise<unknown>>(
                          (done, body) => done.then(() => bulk.mutateAsync(body)),
                          Promise.resolve(),
                        )
                        .then(
                          () => toast.success(`Undone on ${plural(updated, 'issue')}.`),
                          (error: Error) => toastError('Could not undo the change', error),
                        ),
                  }
                : undefined,
            });
            return;
          }
          setEditing(false);
          setFailures({
            results: failed,
            title: `${plural(failed.length, 'issue was', 'issues were')} not changed`,
            summary: updated > 0 ? `${summary} on ${plural(updated, 'issue')}.` : null,
            retry: from,
          });
          onKeepFailed(failed.map(f => f.key));
        },
        onError: error =>
          toastError('Could not change the selected issues', error, { retry: () => run(changes, summary, from) }),
      },
    );
  };

  const deleteSelected = () => {
    const targets = deletable.map(i => i.key);
    remove.mutate(
      { issues: targets },
      {
        onSuccess: results => {
          setConfirmingDelete(false);
          const deleted = results.filter(r => r.result === 'deleted').map(r => r.key);
          const failed = results.filter(r => r.result === 'failed');
          if (failed.length > 0) {
            setFailures({
              results: failed,
              title: `${plural(failed.length, 'issue was', 'issues were')} not deleted`,
              summary: deleted.length ? `Deleted ${plural(deleted.length, 'issue')}.` : null,
              retry: null,
            });
            onKeepFailed(failed.map(f => f.key));
          } else {
            onClear();
          }
          if (deleted.length === 0) return;
          toast.success(`Deleted ${plural(deleted.length, 'issue')}.`, {
            duration: 10_000,
            action: {
              label: 'Undo',
              onClick: () =>
                restore.mutateAsync({ issues: deleted }).then(
                  back => {
                    const restored = back.filter(r => r.result === 'restored').length;
                    toast.success(`Restored ${plural(restored, 'issue')}.`);
                  },
                  (error: Error) => toastError('Could not restore the issues', error),
                ),
            },
          });
        },
        onError: error => toastError('Could not delete the selected issues', error, { retry: deleteSelected }),
      },
    );
  };

  const copyKeys = () =>
    navigator.clipboard.writeText(keys.join(', ')).then(
      () => toast.success(`Copied ${plural(keys.length, 'key')}.`),
      () => toast.error('Could not copy the keys.'),
    );

  if (selected.length === 0) return null;

  const pop = (key: Exclude<Picker, null>, icon: LucideIcon, label: string, body: ReactNode, width = 'w-[260px]') => {
    const Icon = icon;
    return (
      <Popover open={picker === key} onOpenChange={open => setPicker(open ? key : null)}>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="xs" className="shrink-0 gap-1.5 text-text-secondary" disabled={busy}>
            <Icon aria-hidden />
            {label}
          </Button>
        </PopoverTrigger>
        <PopoverContent side="bottom" align="start" sideOffset={6} className={cn('p-0', width)}>
          {picker === key ? body : null}
        </PopoverContent>
      </Popover>
    );
  };

  const sprintBody =
    projects.length === 1 ? (
      <SprintPicker
        project={projects[0]!}
        onPick={sprint => run({ sprint }, sprint ? `Moved to ${sprint}` : 'Moved to the backlog', 'sprint')}
      />
    ) : null;

  return (
    <>
      <div
        role="toolbar"
        aria-label="Bulk actions"
        className="flex h-9 items-center gap-0.5 overflow-x-auto rounded-md border border-border-strong bg-raised pr-1 pl-2 shadow-popover [scrollbar-width:none]"
      >
        <Checkbox
          aria-label={allSelected ? 'Clear selection' : 'Select all loaded issues'}
          checked={allSelected ? true : 'indeterminate'}
          onCheckedChange={checked => onSelectAll(checked === true)}
          className="mr-1.5 shrink-0"
        />
        <span className="mr-1 shrink-0 text-xs font-semibold tabular" aria-live="polite">
          {selected.length} selected
        </span>
        {total !== null ? <span className="mr-1 shrink-0 text-2xs tabular text-text-muted">of {total}</span> : null}
        {overCap ? (
          <span className="mr-1 shrink-0 text-2xs text-danger-fg">· at most {BULK_UPDATE_MAX_ISSUES}</span>
        ) : null}
        <span aria-hidden className="mx-1.5 h-[18px] w-px shrink-0 bg-border" />

        {pop(
          'status',
          CircleDot,
          'Status',
          <StatusPicker
            projects={projects}
            onPick={name => run({ status: name }, `Status set to ${name}`, 'status')}
          />,
        )}
        {pop(
          'assign',
          UserRound,
          'Assignee',
          <AssignPicker
            projects={projects}
            onApply={(mode, people) =>
              run(
                mode === 'add'
                  ? { add_assignees: people }
                  : mode === 'remove'
                    ? { remove_assignees: people }
                    : { assignees: people },
                mode === 'add' ? 'Assigned' : mode === 'remove' ? 'Unassigned' : 'Assignees replaced',
                'assign',
              )
            }
          />,
          'w-[300px]',
        )}
        {pop(
          'priority',
          Flag,
          'Priority',
          <ValuePicker
            projects={projects}
            table="priorities"
            onPick={name => run({ priority: name }, `Priority set to ${name}`, 'priority')}
          />,
        )}
        {pop(
          'type',
          Shapes,
          'Type',
          <ValuePicker
            projects={projects}
            table="types"
            onPick={name => run({ type: name }, `Type set to ${name}`, 'type')}
          />,
        )}
        {pop(
          'due',
          CalendarDays,
          'Due date',
          <DateEditor
            value={null}
            onChange={value => run({ due_date: value }, value ? 'Due date set' : 'Due date cleared', 'due')}
          />,
          'w-[284px]',
        )}
        {pop(
          'tags',
          Tag,
          'Tags',
          <TagsPicker
            selected={selected}
            onApply={(mode, tags) =>
              run(
                mode === 'add'
                  ? { add_tags: tags.map(t => ({ name: t.name, color: t.color })) }
                  : { remove_tags: tags.map(t => t.slug) },
                mode === 'add'
                  ? `Tagged ${tags.map(t => t.name).join(', ')}`
                  : `Removed ${tags.map(t => t.name).join(', ')}`,
                'tags',
              )
            }
          />,
          'w-[300px]',
        )}
        {sprintBody ? (
          pop('sprint', IterationCw, 'Sprint', sprintBody)
        ) : (
          <Tooltip>
            <TooltipTrigger asChild>
              {/* A disabled button fires no pointer events, so the wrapper carries the tooltip. */}
              <span tabIndex={0} className="inline-flex shrink-0 rounded-sm">
                <Button variant="ghost" size="xs" disabled className="gap-1.5 text-text-muted!">
                  <IterationCw aria-hidden />
                  Sprint
                </Button>
              </span>
            </TooltipTrigger>
            <TooltipContent className="max-w-64">
              Sprints belong to one project: select issues from one project.
            </TooltipContent>
          </Tooltip>
        )}

        <span aria-hidden className="mx-1.5 h-[18px] w-px shrink-0 bg-border" />
        <Button
          variant="ghost"
          size="xs"
          className="shrink-0 gap-1.5 text-text-secondary"
          disabled={busy}
          onClick={() => setEditing(true)}
        >
          <SlidersHorizontal aria-hidden />
          Edit fields…
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="xs"
              className="shrink-0 gap-1.5 text-text-secondary"
              aria-label="More actions"
            >
              <MoreHorizontal aria-hidden />
              More
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuItem onSelect={() => void copyKeys()}>
              <Copy /> Copy keys
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!exportable} onSelect={() => onExport(keys)}>
              <Download /> {exportable ? 'Export these to CSV' : 'Too many to export as a list'}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <span className="ml-auto flex shrink-0 items-center gap-0.5 pl-2">
          {deletable.length > 0 ? (
            <Button
              variant="ghost"
              size="xs"
              className="gap-1.5 text-danger-fg hover:text-danger-fg"
              disabled={busy}
              onClick={() => setConfirmingDelete(true)}
            >
              <Trash2 aria-hidden />
              Delete
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="xs"
            className="gap-1.5 text-text-secondary"
            onClick={onClear}
            disabled={bulk.isPending || remove.isPending}
          >
            Clear <Kbd className="h-4 text-[10px]">Esc</Kbd>
          </Button>
        </span>
      </div>

      <BulkEditSheet
        open={editing}
        onOpenChange={setEditing}
        selected={selected}
        pending={bulk.isPending}
        onApply={(changes, summary) => run(changes, summary, 'edit')}
      />

      <ConfirmDialog
        open={confirmingDelete}
        onOpenChange={setConfirmingDelete}
        title={`Delete ${plural(deletable.length, 'issue')}?`}
        confirmLabel={`Delete ${plural(deletable.length, 'issue')}`}
        pendingLabel="Deleting…"
        pending={remove.isPending}
        destructive
        onConfirm={deleteSelected}
      >
        <p>
          They leave every list, board and report. You can restore them for 14 days from <em>Undo</em> or the project’s
          deleted issues.
        </p>
        <ul className="mt-3 flex max-h-[40vh] flex-col divide-y divide-border-subtle overflow-y-auto rounded-md border">
          {deletable.map(issue => (
            <li key={issue.key} className="flex min-h-row items-center gap-2.5 px-3 text-xs">
              <IssueKey issueKey={issue.key} className="shrink-0" />
              <span className="min-w-0 truncate text-text">{issue.title}</span>
            </li>
          ))}
        </ul>
        {deletable.length < selected.length ? (
          <p className="mt-3 text-xs text-text-secondary">
            {plural(selected.length - deletable.length, 'other issue stays', 'other issues stay')}: only a Project Admin
            can delete in {selected.length - deletable.length === 1 ? 'its project' : 'their projects'}.
          </p>
        ) : null}
      </ConfirmDialog>

      <Dialog open={failures !== null} onOpenChange={open => (open ? null : setFailures(null))}>
        <DialogContent onCloseAutoFocus={event => event.preventDefault()}>
          <DialogHeader>
            <DialogTitle>{failures?.title}</DialogTitle>
            <DialogDescription>
              {failures?.summary ? `${failures.summary} ` : ''}
              {failures?.results.length === 1 ? 'This one stays' : 'These stay'} selected, so you can try again.
            </DialogDescription>
          </DialogHeader>
          <ul className="flex max-h-[50vh] flex-col divide-y divide-border-subtle overflow-y-auto rounded-md border">
            {failureGroups(failures?.results ?? []).map(group => (
              <li key={group.reason} className="flex flex-col gap-1 px-3 py-2">
                <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  {group.keys.map((key, i) => (
                    <span key={key} className="inline-flex items-center">
                      <IssueKey issueKey={key} />
                      {i < group.keys.length - 1 ? <span className="text-text-muted">,</span> : null}
                    </span>
                  ))}
                </span>
                <span className="text-xs text-text">{group.message}</span>
                {group.valid.length > 0 ? (
                  <span className="text-2xs text-text-secondary">Valid: {group.valid.join(', ')}</span>
                ) : null}
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFailures(null)}>
              Close
            </Button>
            {failures?.retry ? (
              <Button
                onClick={() => {
                  const again = failures.retry;
                  setFailures(null);
                  if (again === 'edit') setEditing(true);
                  else setPicker(again);
                }}
              >
                {PICK_AGAIN[failures.retry]}
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

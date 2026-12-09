'use client';

import { useMemo, useState } from 'react';
import type { IssueListItem, TagRef } from '@nothingleft/types';
import { Button } from '@components/ui/button';
import { CommandEmpty, CommandList } from '@components/ui/command';
import { PickerCommand, PickerItem } from '@components/picker';
import { Segmented } from '@components/segmented';
import { AssigneeCommand, ValueCommand } from '@components/issues/pickers';
import { PriorityBadge, StatusDot, TypeBadge } from '@components/issues/value-marks';
import { TagChip, TagPickerBody } from '@components/issues/issue-tags';
import { useProjectAssigneesMany } from '@hooks/use-projects';
import { useSchemaValuesMany } from '@hooks/use-project-schema';
import { useSprints } from '@hooks/use-sprints';
import { plural } from '@lib/numbers';

export type AssignMode = 'add' | 'remove' | 'replace';
export type TagMode = 'add' | 'remove';
const ASSIGN_MODES = [
  { value: 'add', label: 'Add' },
  { value: 'remove', label: 'Remove' },
  { value: 'replace', label: 'Replace' },
] as const;
const TAG_MODES = [
  { value: 'add', label: 'Add' },
  { value: 'remove', label: 'Remove' },
] as const;
export const NO_SPRINT = 'No sprint';

const dedupeByName = <T extends { name: string }>(values: readonly T[]) => {
  const seen = new Set<string>();
  return values.filter(v => (seen.has(v.name.toLowerCase()) ? false : (seen.add(v.name.toLowerCase()), true)));
};

export function StatusPicker({ projects, onPick }: { projects: string[]; onPick: (name: string) => void }) {
  const statuses = useSchemaValuesMany(projects, 'statuses');
  return (
    <ValueCommand
      placeholder="Set status"
      loading={statuses.isPending}
      selected={null}
      options={dedupeByName(statuses.values.filter(s => !s.is_archived)).map(s => ({
        name: s.name,
        mark: <StatusDot category={s.category} color={s.color} />,
      }))}
      onSelect={onPick}
    />
  );
}

export function ValuePicker({
  projects,
  table,
  onPick,
}: {
  projects: string[];
  table: 'priorities' | 'types';
  onPick: (name: string) => void;
}) {
  const values = useSchemaValuesMany(projects, table);
  return (
    <ValueCommand
      placeholder={table === 'priorities' ? 'Set priority' : 'Set type'}
      loading={values.isPending}
      selected={null}
      options={dedupeByName(values.values).map(v => ({
        name: v.name,
        mark: table === 'priorities' ? <PriorityBadge priority={v} /> : <TypeBadge type={v} />,
      }))}
      onSelect={onPick}
    />
  );
}

export function SprintPicker({ project, onPick }: { project: string; onPick: (sprint: string | null) => void }) {
  const sprints = useSprints(project);
  const open = (sprints.data ?? []).filter(s => s.state !== 'completed');
  return (
    <ValueCommand
      placeholder="Move to sprint"
      loading={sprints.isPending}
      selected={null}
      options={[
        { name: NO_SPRINT, hint: 'backlog' },
        ...open.map(s => ({ name: s.name, hint: s.state === 'active' ? 'active' : undefined })),
      ]}
      onSelect={name => onPick(name === NO_SPRINT ? null : name)}
    />
  );
}

export function AssignPicker({
  projects,
  onApply,
  applyLabel = 'Apply',
}: {
  projects: string[];
  onApply: (mode: AssignMode, people: string[]) => void;
  applyLabel?: string;
}) {
  const [mode, setMode] = useState<AssignMode>('add');
  const [draft, setDraft] = useState<string[]>([]);
  const assignees = useProjectAssigneesMany(projects);
  const people = useMemo(() => {
    const seen = new Set<string>();
    return assignees.people.filter(p => (seen.has(p.username) ? false : (seen.add(p.username), true)));
  }, [assignees.people]);

  return (
    <div>
      <div className="border-b p-2">
        <Segmented ariaLabel="Assignment mode" value={mode} options={ASSIGN_MODES} onChange={setMode} />
      </div>
      <AssigneeCommand
        people={people}
        loading={assignees.isPending}
        selected={draft}
        onToggle={username =>
          setDraft(draft.includes(username) ? draft.filter(u => u !== username) : [...draft, username])
        }
      />
      <div className="flex items-center justify-between border-t px-3 py-2 text-2xs text-text-muted">
        <span>
          {draft.length === 0
            ? mode === 'replace'
              ? 'Everyone will be unassigned'
              : mode === 'add'
                ? 'Pick people to add'
                : 'Pick people to remove'
            : mode === 'replace'
              ? `Only ${plural(draft.length, 'person', 'people')} will be assigned`
              : `${plural(draft.length, 'person', 'people')} to ${mode}`}
        </span>
        <Button size="xs" onClick={() => onApply(mode, draft)} disabled={mode !== 'replace' && draft.length === 0}>
          {applyLabel}
        </Button>
      </div>
    </div>
  );
}

/** Add offers every tag (and a new one); Remove offers only the tags the selection carries. */
export function TagsPicker({
  selected,
  onApply,
  applyLabel = 'Apply',
}: {
  selected: readonly IssueListItem[];
  onApply: (mode: TagMode, tags: TagRef[]) => void;
  applyLabel?: string;
}) {
  const [mode, setMode] = useState<TagMode>('add');
  const [draft, setDraft] = useState<TagRef[]>([]);
  const carried = useMemo(() => {
    const counts = new Map<string, { tag: TagRef; count: number }>();
    for (const issue of selected)
      for (const tag of issue.tags) {
        const entry = counts.get(tag.slug) ?? { tag, count: 0 };
        entry.count += 1;
        counts.set(tag.slug, entry);
      }
    return [...counts.values()].sort((a, b) => b.count - a.count || a.tag.name.localeCompare(b.tag.name));
  }, [selected]);
  const toggle = (tag: TagRef, on: boolean) =>
    setDraft(current =>
      on ? [...current.filter(t => t.slug !== tag.slug), tag] : current.filter(t => t.slug !== tag.slug),
    );

  return (
    <div>
      <div className="border-b p-2">
        <Segmented
          ariaLabel="Tag mode"
          value={mode}
          options={TAG_MODES}
          onChange={next => {
            setMode(next);
            setDraft([]);
          }}
        />
      </div>
      {mode === 'add' ? (
        <TagPickerBody applied={draft} onChange={toggle} context="issue" />
      ) : (
        <PickerCommand>
          <CommandList>
            <CommandEmpty>None of these issues has a tag.</CommandEmpty>
            {carried.map(({ tag, count }) => {
              const on = draft.some(t => t.slug === tag.slug);
              return (
                <PickerItem key={tag.slug} value={tag.slug} checked={on} onSelect={() => toggle(tag, !on)}>
                  <TagChip tag={tag} />
                  <span className="ml-auto text-2xs tabular text-text-muted">{count}</span>
                </PickerItem>
              );
            })}
          </CommandList>
        </PickerCommand>
      )}
      <div className="flex items-center justify-between gap-2 border-t px-3 py-2 text-2xs text-text-muted">
        <span className="min-w-0 truncate">
          {draft.length === 0
            ? mode === 'add'
              ? 'Pick tags to add'
              : 'Pick tags to remove'
            : `${plural(draft.length, 'tag')} to ${mode}`}
        </span>
        <Button size="xs" onClick={() => onApply(mode, draft)} disabled={draft.length === 0}>
          {applyLabel}
        </Button>
      </div>
    </div>
  );
}

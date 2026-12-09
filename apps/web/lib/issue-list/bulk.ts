import { slugify } from '@nothingleft/format';
import type { BulkUpdateIssues, BulkUpdateResult, IssueListItem, TagInput } from '@nothingleft/types';
import { inputOf } from '@components/custom-fields/field-editors';

type Changes = BulkUpdateIssues['changes'];

const tagSlug = (tag: TagInput) => slugify(typeof tag === 'string' ? tag : tag.name);

/** What puts one issue back as it was before `changes`; empty when nothing it held was touched. */
function revertFor(issue: IssueListItem, changes: Changes): Changes {
  const back: Changes = {};
  if (changes.status !== undefined) back.status = issue.status.name;
  if (changes.priority !== undefined) back.priority = issue.priority.name;
  if (changes.type !== undefined) back.type = issue.type.name;
  if (changes.assignees !== undefined || changes.add_assignees || changes.remove_assignees) {
    back.assignees = issue.assignees.map(a => a.username);
  }
  if (changes.due_date !== undefined) back.due_date = issue.due_date;
  if (changes.start_date !== undefined) back.start_date = issue.start_date;
  if (changes.sprint !== undefined) back.sprint = issue.sprint?.slug ?? null;
  if (changes.estimate !== undefined) back.estimate = issue.estimate_minutes;
  if (changes.story_points !== undefined) back.story_points = issue.story_points;
  if (changes.custom_fields) {
    back.custom_fields = Object.fromEntries(
      Object.keys(changes.custom_fields).map(slug => {
        const entry = issue.custom_fields.find(e => e.slug === slug);
        return [slug, entry ? inputOf(entry) : null];
      }),
    );
  }
  const had = new Set(issue.tags.map(t => t.slug));
  const added = (changes.add_tags ?? []).map(tagSlug).filter(slug => !had.has(slug));
  const removed = (changes.remove_tags ?? []).map(slugify).filter(slug => had.has(slug));
  if (added.length) back.remove_tags = added;
  if (removed.length) back.add_tags = removed;
  return back;
}

/** The bulk requests that undo `changes` on the issues it updated: one per distinct earlier state. */
export function undoRequests(
  rows: readonly IssueListItem[],
  changes: Changes,
  results: readonly BulkUpdateResult[],
): BulkUpdateIssues[] {
  const updated = new Set(results.filter(r => r.result === 'updated').map(r => r.key));
  const groups = new Map<string, BulkUpdateIssues>();
  for (const row of rows) {
    if (!updated.has(row.key)) continue;
    const back = revertFor(row, changes);
    if (Object.keys(back).length === 0) continue;
    const id = JSON.stringify(back);
    const group = groups.get(id) ?? { issues: [], changes: back };
    group.issues.push(row.key);
    groups.set(id, group);
  }
  return [...groups.values()];
}

/** "Open", or "Mixed · Open 3, Done 1" when the selection differs; the commonest first, at most three named. */
export function summarize(values: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  if (counts.size <= 1) return values[0] ?? '';
  const ranked = [...counts].sort((a, b) => b[1] - a[1]);
  const named = ranked
    .slice(0, 3)
    .map(([v, n]) => `${v} ${n}`)
    .join(', ');
  return `Mixed · ${named}${ranked.length > 3 ? ', …' : ''}`;
}

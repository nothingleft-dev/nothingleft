import {
  ISSUE_FLOW_MEASURES_MAX,
  type IssueFlowCredit,
  type IssueFlowCreditKind,
  type PaletteHue,
  type StatusCategory,
} from '@nothingleft/types';
import type { IssueFlowMeasureRow, IssueFlowMeasureStatusRow } from '@nothingleft/db';
import { t } from '@nothingleft/i18n';
import { AppError } from '@lib/errors';

export type ProjectStatus = { id: number; project_id: number; name: string; category: StatusCategory };

export type CreditField = { id: number; slug: string; name: string };

export type ResolvedMeasure = {
  name: string;
  color: PaletteHue;
  event: 'created' | 'status';
  /** Status names, lowercased, in the project's status order. */
  into: string[];
  from: string[] | null;
  credit: IssueFlowCredit;
  show_rate: boolean;
  empty_rule: boolean;
};

export type MergedRule = { projects: string[]; into: string[]; from: string[] | null; credit: IssueFlowCredit };

export type MergedMeasure = {
  name: string;
  color: PaletteHue;
  event: 'created' | 'status';
  show_rate: boolean;
  empty_rule: boolean;
  rules: MergedRule[];
};

/** A measure with its statuses as rows, before lowercasing: what the setup DTO shows. */
export type MeasureStatuses = Omit<ResolvedMeasure, 'into' | 'from'> & {
  into: ProjectStatus[];
  from: ProjectStatus[] | null;
};

const credit = (kind: IssueFlowCreditKind, field: CreditField | null = null): IssueFlowCredit => ({
  kind,
  field: field ? { slug: field.slug, name: field.name } : null,
});

const inCategories = (statuses: readonly ProjectStatus[], categories: readonly StatusCategory[]) =>
  statuses.filter(s => categories.includes(s.category));

const lowered = (statuses: readonly ProjectStatus[]) => statuses.map(s => s.name.toLowerCase());

export function lowerMeasure(m: MeasureStatuses): ResolvedMeasure {
  return { ...m, into: lowered(m.into), from: m.from ? lowered(m.from) : null };
}

const statusMeasure = (
  name: string,
  color: PaletteHue,
  into: ProjectStatus[],
  from: ProjectStatus[] | null = null,
): MeasureStatuses => ({
  name,
  color,
  event: 'status',
  into,
  from,
  credit: credit('actor'),
  show_rate: false,
  empty_rule: into.length === 0,
});

export function defaultMeasureStatuses(statuses: readonly ProjectStatus[]): MeasureStatuses[] {
  return [
    {
      name: t('issue_flow.measure.opened'),
      color: 'blue',
      event: 'created',
      into: [],
      from: null,
      credit: credit('created_by'),
      show_rate: false,
      empty_rule: false,
    },
    statusMeasure(t('issue_flow.measure.closed'), 'green', inCategories(statuses, ['done'])),
    statusMeasure(t('issue_flow.measure.rejected'), 'gray', inCategories(statuses, ['cancelled'])),
    statusMeasure(
      t('issue_flow.measure.reopened'),
      'orange',
      inCategories(statuses, ['backlog', 'unstarted', 'started']),
      inCategories(statuses, ['done', 'cancelled']),
    ),
  ];
}

export function defaultMeasures(statuses: readonly ProjectStatus[]): ResolvedMeasure[] {
  return defaultMeasureStatuses(statuses).map(lowerMeasure);
}

/** One project's saved measures with their statuses; `rows` null means the project keeps the defaults. */
export function resolveMeasureStatuses(
  rows: readonly IssueFlowMeasureRow[] | null,
  statusRows: readonly IssueFlowMeasureStatusRow[],
  statuses: readonly ProjectStatus[],
  fields: readonly CreditField[],
): MeasureStatuses[] {
  if (rows === null) return defaultMeasureStatuses(statuses);
  const linked = (measureId: number, side: 'into' | 'from') => {
    const ids = new Set(statusRows.filter(r => r.measure_id === measureId && r.side === side).map(r => r.status_id));
    return statuses.filter(s => ids.has(s.id));
  };
  return [...rows]
    .sort((a, b) => a.position - b.position)
    .map(row => {
      const into = linked(row.id, 'into');
      const from = linked(row.id, 'from');
      const event = row.event as ResolvedMeasure['event'];
      return {
        name: row.name,
        color: row.color as PaletteHue,
        event,
        into,
        from: from.length > 0 ? from : null,
        credit: credit(
          row.credit as IssueFlowCreditKind,
          fields.find(f => f.id === row.credit_field_id),
        ),
        show_rate: row.show_rate,
        empty_rule: event === 'status' && into.length === 0,
      };
    });
}

export function resolveProject(
  rows: readonly IssueFlowMeasureRow[] | null,
  statusRows: readonly IssueFlowMeasureStatusRow[],
  statuses: readonly ProjectStatus[],
  fields: readonly CreditField[],
): ResolvedMeasure[] {
  return resolveMeasureStatuses(rows, statusRows, statuses, fields).map(lowerMeasure);
}

const sameRule = (a: MergedRule, m: ResolvedMeasure) =>
  a.credit.kind === m.credit.kind &&
  a.credit.field?.slug === m.credit.field?.slug &&
  a.into.join('\n') === m.into.join('\n') &&
  (a.from ?? []).join('\n') === (m.from ?? []).join('\n') &&
  (a.from === null) === (m.from === null);

/**
 * Merges by name, case-insensitively; place and colour come from the first project by key.
 * `byProject` maps each project's own measure positions to merged indexes.
 */
export function mergeMeasures(perProject: readonly { key: string; measures: readonly ResolvedMeasure[] }[]): {
  measures: MergedMeasure[];
  byProject: Map<string, number[]>;
} {
  const merged: MergedMeasure[] = [];
  const index = new Map<string, number>();
  const empties: boolean[][] = [];
  const byProject = new Map<string, number[]>();

  const byKey = [...perProject].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  for (const { key, measures } of byKey) {
    const positions: number[] = [];
    for (const m of measures) {
      const name = m.name.toLowerCase();
      let at = index.get(name);
      if (at === undefined) {
        at = merged.length;
        index.set(name, at);
        merged.push({ name: m.name, color: m.color, event: m.event, show_rate: false, empty_rule: false, rules: [] });
        empties.push([]);
      }
      const target = merged[at]!;
      target.show_rate ||= m.show_rate;
      empties[at]!.push(m.empty_rule);
      const rule = target.rules.find(r => sameRule(r, m));
      if (rule) rule.projects.push(key);
      else target.rules.push({ projects: [key], into: m.into, from: m.from, credit: m.credit });
      positions.push(at);
    }
    byProject.set(key, positions);
  }

  if (merged.length > ISSUE_FLOW_MEASURES_MAX) {
    const keys = byKey.map(p => p.key);
    throw new AppError(
      'report.issue_flow.too_many_measures',
      400,
      { count: merged.length, max: ISSUE_FLOW_MEASURES_MAX, projects: keys.join(', ') },
      'projects',
      keys,
    );
  }
  merged.forEach((m, i) => (m.empty_rule = empties[i]!.every(Boolean)));
  return { measures: merged, byProject };
}

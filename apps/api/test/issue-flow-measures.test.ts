import { describe, expect, test } from 'bun:test';
import { SEED_STATUSES } from '@nothingleft/types';
import type { IssueFlowMeasureRow, IssueFlowMeasureStatusRow } from '@nothingleft/db';
import { AppError } from '@lib/errors';
import {
  defaultMeasures,
  mergeMeasures,
  resolveProject,
  type ProjectStatus,
  type ResolvedMeasure,
} from '@services/issue-flow-measures';

const seeded = (projectId: number, offset = 0): ProjectStatus[] =>
  SEED_STATUSES.map((s, i) => ({ id: offset + i + 1, project_id: projectId, name: s.name, category: s.category }));

const status = (measure: Partial<ResolvedMeasure> & Pick<ResolvedMeasure, 'name'>): ResolvedMeasure => ({
  color: 'gray',
  event: 'status',
  into: [],
  from: null,
  credit: { kind: 'actor', field: null },
  show_rate: false,
  empty_rule: false,
  ...measure,
});

describe('defaultMeasures', () => {
  test('resolve from the seeded categories', () => {
    const [opened, closed, rejected, reopened] = defaultMeasures(seeded(1));
    expect(opened).toEqual({
      name: 'Opened',
      color: 'blue',
      event: 'created',
      into: [],
      from: null,
      credit: { kind: 'created_by', field: null },
      show_rate: false,
      empty_rule: false,
    });
    expect(closed).toMatchObject({ name: 'Closed', color: 'green', into: ['fixed', 'closed'], from: null });
    expect(closed!.credit).toEqual({ kind: 'actor', field: null });
    expect(rejected).toMatchObject({
      name: 'Rejected',
      color: 'gray',
      into: ["can't reproduce", 'duplicate', "won't fix", 'obsolete'],
      show_rate: false,
    });
    expect(reopened).toMatchObject({
      name: 'Reopened',
      color: 'orange',
      from: ["can't reproduce", 'duplicate', 'fixed', "won't fix", 'obsolete', 'closed'],
      into: ['submitted', 'open', 'in progress', 'reopened'],
    });
  });

  test('a new done status counts as Closed with no rows', () => {
    const statuses = [...seeded(1), { id: 99, project_id: 1, name: 'Done', category: 'done' as const }];
    expect(defaultMeasures(statuses)[1]!.into).toEqual(['fixed', 'closed', 'done']);
    expect(resolveProject(null, [], statuses, [])[1]!.into).toEqual(['fixed', 'closed', 'done']);
  });

  test('a category with no status leaves an empty rule', () => {
    const statuses = seeded(1).filter(s => s.category !== 'cancelled');
    expect(defaultMeasures(statuses)[2]).toMatchObject({ name: 'Rejected', into: [], empty_rule: true });
  });
});

describe('resolveProject', () => {
  const statuses = seeded(1);
  const id = (name: string) => statuses.find(s => s.name === name)!.id;
  const row = (over: Partial<IssueFlowMeasureRow> & Pick<IssueFlowMeasureRow, 'id' | 'name'>): IssueFlowMeasureRow => ({
    org_id: 1,
    project_id: 1,
    position: 0,
    color: 'gray',
    event: 'status',
    credit: 'actor',
    credit_field_id: null,
    show_rate: false,
    created_by: 1,
    updated_by: 1,
    created_at: new Date(),
    updated_at: new Date(),
    ...over,
  });
  const link = (measure_id: number, side: 'into' | 'from', name: string): IssueFlowMeasureStatusRow => ({
    measure_id,
    status_id: id(name),
    side,
    project_id: 1,
    org_id: 1,
  });

  test('saved rows give their statuses in status order, credits and rates', () => {
    const rows = [
      row({ id: 10, name: 'Filed', position: 0, event: 'created', credit: 'created_by', color: 'blue' }),
      row({ id: 11, name: 'Rejected', position: 1, credit: 'created_by', show_rate: true }),
      row({ id: 12, name: 'Test failed', position: 2, credit: 'field', credit_field_id: 5, color: 'red' }),
    ];
    const links = [
      link(11, 'into', 'Duplicate'),
      link(11, 'into', "Can't Reproduce"),
      link(12, 'from', 'Fixed'),
      link(12, 'into', 'Reopened'),
    ];
    const measures = resolveProject(rows, links, statuses, [{ id: 5, slug: 'qa', name: 'QA' }]);
    expect(measures.map(m => m.name)).toEqual(['Filed', 'Rejected', 'Test failed']);
    expect(measures[0]).toMatchObject({ event: 'created', into: [], from: null, credit: { kind: 'created_by' } });
    expect(measures[1]).toMatchObject({ into: ["can't reproduce", 'duplicate'], from: null, show_rate: true });
    expect(measures[2]).toMatchObject({
      into: ['reopened'],
      from: ['fixed'],
      credit: { kind: 'field', field: { slug: 'qa', name: 'QA' } },
      empty_rule: false,
    });
  });

  test('a status measure whose statuses were all deleted has an empty rule', () => {
    expect(resolveProject([row({ id: 1, name: 'Gone' })], [], statuses, [])[0]).toMatchObject({
      into: [],
      empty_rule: true,
    });
  });
});

describe('mergeMeasures', () => {
  const pp = defaultMeasures(seeded(1));
  const ppOwn: ResolvedMeasure[] = [
    pp[0]!,
    { ...pp[1]!, into: ['closed'] },
    status({ name: 'Rejected', into: ['duplicate'], credit: { kind: 'created_by', field: null }, show_rate: true }),
    status({ name: 'Test failed', color: 'red', into: ['reopened'], from: ['fixed', 'closed'] }),
  ];
  const mob = defaultMeasures(seeded(2, 100));

  test('merge by name in the given order; a differing rule adds a rule', () => {
    const { measures, byProject } = mergeMeasures([
      { key: 'PP', measures: ppOwn },
      { key: 'MOB', measures: mob },
    ]);
    expect(measures.map(m => m.name)).toEqual(['Opened', 'Closed', 'Rejected', 'Test failed', 'Reopened']);
    expect(measures[1]!.rules).toEqual([
      { projects: ['PP'], into: ['closed'], from: null, credit: { kind: 'actor', field: null } },
      { projects: ['MOB'], into: ['fixed', 'closed'], from: null, credit: { kind: 'actor', field: null } },
    ]);
    expect(measures[0]!.rules).toEqual([
      { projects: ['PP', 'MOB'], into: [], from: null, credit: { kind: 'created_by', field: null } },
    ]);
    expect(measures[2]).toMatchObject({ show_rate: true });
    expect(measures[2]!.rules).toHaveLength(2);
    expect(byProject.get('PP')).toEqual([0, 1, 2, 3]);
    expect(byProject.get('MOB')).toEqual([0, 1, 2, 4]);
  });

  test('name and colour come from the first project that has the name, matched case-insensitively', () => {
    const { measures } = mergeMeasures([
      { key: 'ABC', measures: [status({ name: 'closed', color: 'teal', into: ['closed'] })] },
      { key: 'ZED', measures: [status({ name: 'CLOSED', color: 'red', into: ['closed'] })] },
    ]);
    expect(measures).toHaveLength(1);
    expect(measures[0]).toMatchObject({ name: 'closed', color: 'teal' });
    expect(measures[0]!.rules).toEqual([
      { projects: ['ABC', 'ZED'], into: ['closed'], from: null, credit: { kind: 'actor', field: null } },
    ]);
  });

  test('a measure is an empty rule only when every project leaves it empty', () => {
    const { measures } = mergeMeasures([
      { key: 'A', measures: [status({ name: 'X', empty_rule: true })] },
      { key: 'B', measures: [status({ name: 'X', into: ['done'] })] },
      { key: 'C', measures: [status({ name: 'Y', empty_rule: true })] },
    ]);
    expect(measures.map(m => m.empty_rule)).toEqual([false, true]);
  });

  test('more than eight merged names is too_many_measures', () => {
    const names = (prefix: string, n: number) =>
      Array.from({ length: n }, (_, i) => status({ name: `${prefix}${i}`, into: ['done'] }));
    expect(() =>
      mergeMeasures([
        { key: 'A', measures: names('a', 8) },
        { key: 'B', measures: names('a', 8) },
      ]),
    ).not.toThrow();
    let caught: unknown;
    try {
      mergeMeasures([
        { key: 'A', measures: names('a', 5) },
        { key: 'B', measures: names('b', 4) },
      ]);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(AppError);
    expect(caught).toMatchObject({
      code: 'report.issue_flow.too_many_measures',
      status: 400,
      validValues: ['A', 'B'],
    });
  });
});

import { describe, expect, test } from 'bun:test';
import { sql } from 'drizzle-orm';
import { issueRegistry, parse, type Query } from '@nothingleft/query';
import { customFieldsRepository } from '../src/repositories/custom-fields.repository.ts';
import {
  FLOW_NONE,
  FLOW_SYSTEM,
  issueFlowRepository,
  type FlowMatcher,
  type FlowWindow,
  type IssueFlowMeasureInsert,
} from '../src/repositories/issue-flow.repository.ts';
import { issueActivityRepository } from '../src/repositories/issue-activity.repository.ts';
import type { SearchScope } from '../src/repositories/issue-search.repository.ts';
import { issuesRepository } from '../src/repositories/issues.repository.ts';
import { organizationsRepository } from '../src/repositories/organizations.repository.ts';
import { projectsRepository } from '../src/repositories/projects.repository.ts';
import { usersRepository } from '../src/repositories/users.repository.ts';
import { projectSchemaRepository } from '../src/repositories/project-schema.repository.ts';
import type { Queryable } from '../src/client.ts';
import type { TenantContext } from '../src/tenant-context.ts';
import { failsInSavepoint, inRolledBackTx, seedIssueWorld, seedTwoOrgs, sys } from './fixtures.ts';

async function statusIds(tx: Queryable, ctx: TenantContext, projectId: number) {
  const rows = await projectSchemaRepository(tx).list(ctx, 'statuses', projectId);
  return (name: string) => rows.find(r => r.name === name)!.id;
}

const measure = (over: Partial<IssueFlowMeasureInsert> & Pick<IssueFlowMeasureInsert, 'name'>) => ({
  color: 'gray',
  event: 'status' as const,
  credit: 'actor' as const,
  credit_field_id: null,
  show_rate: false,
  into: [],
  from: [],
  ...over,
});

describe('issueFlowRepository', () => {
  test("measures are read and written only in the caller's organisation", async () => {
    await inRolledBackTx(async tx => {
      const repo = issueFlowRepository(tx);
      const { ctxA, ctxB, projectA, projectB, alice, bob } = await seedIssueWorld(tx);
      const a = await statusIds(tx, ctxA, projectA);
      const b = await statusIds(tx, ctxB, projectB);
      await repo.replace(ctxA, projectA, alice, [measure({ name: 'Closed', into: [a('Closed')] })]);
      await repo.replace(ctxB, projectB, bob, [measure({ name: 'Done', into: [b('Fixed')] })]);

      const mine = await repo.listMeasures(ctxA, [projectA, projectB]);
      expect(mine.map(m => m.name)).toEqual(['Closed']);
      expect(await repo.listMeasureStatuses(ctxB, [mine[0]!.id])).toEqual([]);
      expect((await repo.listMeasureStatuses(ctxA, [mine[0]!.id])).map(s => s.status_id)).toEqual([a('Closed')]);

      expect(await repo.reset(ctxB, projectA)).toBe(0);
      expect(await repo.listMeasures(ctxA, [projectA])).toHaveLength(1);
      expect(
        await failsInSavepoint(tx, sp =>
          issueFlowRepository(sp).replace(ctxB, projectA, bob, [measure({ name: 'X' })]),
        ),
      ).toBe(true);
    });
  });

  test('replace swaps the whole list in order, and reset empties it', async () => {
    await inRolledBackTx(async tx => {
      const repo = issueFlowRepository(tx);
      const { ctxA, projectA, alice } = await seedIssueWorld(tx);
      const a = await statusIds(tx, ctxA, projectA);
      await repo.replace(ctxA, projectA, alice, [
        measure({ name: 'Opened', event: 'created', credit: 'created_by' }),
        measure({ name: 'Closed', into: [a('Fixed'), a('Closed'), a('Fixed')] }),
      ]);
      await repo.replace(ctxA, projectA, alice, [
        measure({ name: 'Test failed', into: [a('Reopened')], from: [a('Fixed'), a('Closed')] }),
        measure({ name: 'Filed', event: 'created', credit: 'created_by' }),
      ]);
      const rows = await repo.listMeasures(ctxA, [projectA]);
      expect(rows.map(r => [r.name, r.position, r.created_by])).toEqual([
        ['Test failed', 0, alice],
        ['Filed', 1, alice],
      ]);
      const links = await repo.listMeasureStatuses(
        ctxA,
        rows.map(r => r.id),
      );
      expect(links.map(l => [l.side, l.status_id]).sort()).toEqual(
        [
          ['from', a('Closed')],
          ['from', a('Fixed')],
          ['into', a('Reopened')],
        ].sort(),
      );

      expect(await repo.reset(ctxA, projectA)).toBe(2);
      expect(await repo.listMeasures(ctxA, [projectA])).toEqual([]);
    });
  });

  test('deleting a status drops it from measures', async () => {
    await inRolledBackTx(async tx => {
      const repo = issueFlowRepository(tx);
      const { ctxA, projectA, alice } = await seedIssueWorld(tx);
      const a = await statusIds(tx, ctxA, projectA);
      await repo.replace(ctxA, projectA, alice, [measure({ name: 'Closed', into: [a('Fixed'), a('Closed')] })]);
      await projectSchemaRepository(tx).remove(ctxA, 'statuses', a('Fixed'));
      const [row] = await repo.listMeasures(ctxA, [projectA]);
      expect((await repo.listMeasureStatuses(ctxA, [row!.id])).map(l => l.status_id)).toEqual([a('Closed')]);
    });
  });

  test('a measure losing its last from status loses its into too; others keep theirs', async () => {
    await inRolledBackTx(async tx => {
      const repo = issueFlowRepository(tx);
      const { ctxA, ctxB, projectA, alice } = await seedIssueWorld(tx);
      const a = await statusIds(tx, ctxA, projectA);
      await repo.replace(ctxA, projectA, alice, [
        measure({ name: 'Only fixed', into: [a('Reopened')], from: [a('Fixed')] }),
        measure({ name: 'Fixed or closed', into: [a('Reopened')], from: [a('Fixed'), a('Closed')] }),
        measure({ name: 'Any origin', into: [a('Reopened')] }),
      ]);
      expect(await repo.emptyMeasuresLosingLastFrom(ctxB, a('Fixed'))).toBe(0);
      expect(await repo.emptyMeasuresLosingLastFrom(ctxA, a('Fixed'))).toBe(1);
      await projectSchemaRepository(tx).remove(ctxA, 'statuses', a('Fixed'));
      const rows = await repo.listMeasures(ctxA, [projectA]);
      const links = await repo.listMeasureStatuses(
        ctxA,
        rows.map(r => r.id),
      );
      const of = (name: string) =>
        links
          .filter(l => l.measure_id === rows.find(r => r.name === name)!.id)
          .map(l => [l.side, l.status_id])
          .sort();
      expect(of('Only fixed')).toEqual([]);
      expect(of('Fixed or closed')).toEqual(
        [
          ['from', a('Closed')],
          ['into', a('Reopened')],
        ].sort(),
      );
      expect(of('Any origin')).toEqual([['into', a('Reopened')]]);
    });
  });

  test('measureCreditingField names the measure crediting a field, in the caller organisation only', async () => {
    await inRolledBackTx(async tx => {
      const repo = issueFlowRepository(tx);
      const { ctxA, ctxB, projectA, alice } = await seedIssueWorld(tx);
      const field = await customFieldsRepository(tx).insert(ctxA, projectA, {
        name: 'QA',
        slug: 'qa',
        type: 'user',
        config: {},
        position: 0,
        created_by: alice,
      });
      expect(await repo.measureCreditingField(ctxA, field.id)).toBeNull();
      await repo.replace(ctxA, projectA, alice, [
        measure({ name: 'Verified', into: [], credit: 'field', credit_field_id: field.id }),
      ]);
      expect(await repo.measureCreditingField(ctxA, field.id)).toEqual({ name: 'Verified' });
      expect(await repo.measureCreditingField(ctxB, field.id)).toBeNull();
    });
  });
});

const ME = 'Asia/Kolkata';
const PERIOD = { from: '2026-12-07', to: '2026-12-18' };
const window = (over: Partial<FlowWindow> = {}): FlowWindow => ({
  ...PERIOD,
  timezone: ME,
  interval: 'day',
  weekStartsOn: 1,
  ...over,
});
const everything: Query = parse('', issueRegistry()).query;
const PAGE = { limit: 50, offset: 0 };

async function flowWorld(tx: Queryable) {
  const orgs = await seedTwoOrgs(tx);
  const { ctxA, alice } = orgs;
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const people = usersRepository(tx);
  const members = organizationsRepository(tx);
  const [casey, ravi] = await Promise.all([
    people.create(sys, { email: `casey-${stamp}@test.local`, name: 'Casey' }),
    people.create(sys, { email: `ravi-${stamp}@test.local`, name: 'Ravi' }),
  ]);
  await members.addMember(ctxA, { user_id: casey.id, username: 'Casey', role: 'member' });
  await members.addMember(ctxA, { user_id: ravi.id, username: 'ravi', role: 'member' });

  const projects = projectsRepository(tx);
  const configs = projectSchemaRepository(tx);
  const project = async (key: string) => {
    const row = await projects.create(ctxA, {
      key,
      name: key,
      slug: key.toLowerCase(),
      avatar_color: 'amber',
      avatar_initials: key,
      created_by: alice,
    });
    await configs.seed(ctxA, row.id);
    return row.id;
  };
  const pp = await project('PP');
  const mob = await project('MOB');
  await tx.execute(sql`delete from workflow_statuses where project_id = ${pp}`);
  const owner = ['New', 'In Progress', 'Fixed', 'Closed', 'Rejected', 'Duplicate', 'Reopen'];
  const categories = ['unstarted', 'started', 'done', 'done', 'cancelled', 'cancelled', 'unstarted'];
  for (const [i, name] of owner.entries()) {
    await tx.execute(sql`insert into workflow_statuses (project_id, org_id, name, category, color, short_label, position)
      values (${pp}, ${ctxA.orgId}, ${name}, ${categories[i]}, 'gray-1', ${name[0]}, ${i})`);
  }
  const ppStatuses = await configs.list(ctxA, 'statuses', pp);
  const mobStatuses = await configs.list(ctxA, 'statuses', mob);
  const status = (name: string) => ppStatuses.find(s => s.name === name)!.id;
  const [priority] = await configs.list(ctxA, 'priorities', pp);
  const [type] = await configs.list(ctxA, 'types', pp);
  const [mobPriority] = await configs.list(ctxA, 'priorities', mob);
  const [mobType] = await configs.list(ctxA, 'types', mob);

  const issues = issuesRepository(tx);
  const file = async (by: number, at: string, statusName = 'New', projectId = pp) =>
    issues.insert(ctxA, {
      project_id: projectId,
      key_number: await projects.claimIssueNumber(ctxA, projectId),
      title: `Bug filed ${at}`,
      status_id: projectId === pp ? status(statusName) : mobStatuses[0]!.id,
      priority_id: projectId === pp ? priority!.id : mobPriority!.id,
      type_id: projectId === pp ? type!.id : mobType!.id,
      created_by: by,
      updated_by: by,
      created_at: new Date(at),
    });
  const activity = issueActivityRepository(tx);
  const move = (issueId: number, actor: number | null, from: string, to: string, at: string) =>
    activity.record(ctxA, {
      issue_id: issueId,
      actor_id: actor,
      change_group_id: crypto.randomUUID(),
      kind: 'field_changed',
      field: 'status',
      old_value: { name: from },
      new_value: { name: to },
      created_at: new Date(at),
    });
  const known = [
    { projectId: pp, names: owner.map(n => n.toLowerCase()) },
    { projectId: mob, names: mobStatuses.map(s => s.name.toLowerCase()) },
  ];
  const scope = (projectIds: number[] = [pp, mob]): SearchScope => ({
    projectIds,
    timezone: ME,
    today: '2026-12-19',
    weekStartsOn: 1,
    now: new Date('2026-12-19T06:00:00Z'),
    calendar: { workdayMinutes: 480, workweekDays: 5 },
  });
  return { ...orgs, casey: casey.id, ravi: ravi.id, pp, mob, mobStatuses, file, move, known, scope };
}

const statusMatcher = (
  measure: number,
  projectId: number,
  into: string[],
  over: Partial<FlowMatcher> = {},
): FlowMatcher => ({ measure, projectId, event: 'status', into, from: null, credit: { kind: 'actor' }, ...over });
const opened = (projectId: number): FlowMatcher => ({
  measure: 0,
  projectId,
  event: 'created',
  into: [],
  from: null,
  credit: { kind: 'created_by' },
});

describe('issueFlowRepository — the report', () => {
  test('counts a close for whoever moved it', () =>
    inRolledBackTx(async tx => {
      const w = await flowWorld(tx);
      const repo = issueFlowRepository(tx);
      const bug = await w.file(w.casey, '2026-12-10T05:00:00Z', 'Fixed');
      await w.move(bug.id, w.ravi, 'Fixed', 'Closed', '2026-12-18T04:30:00Z');
      const matchers = [opened(w.pp), statusMatcher(1, w.pp, ['closed'])];
      const counts = await repo.flowCounts(w.ctxA, w.scope(), everything, window(), matchers, w.known);
      expect(counts.sort((a, b) => a.measure - b.measure)).toEqual([
        { measure: 0, credit: 'casey', bucket: '2026-12-10', moves: 1 },
        { measure: 1, credit: 'ravi', bucket: '2026-12-18', moves: 1 },
      ]);
    }));

  test('Fixed to Closed counts nothing when both are in into', () =>
    inRolledBackTx(async tx => {
      const w = await flowWorld(tx);
      const repo = issueFlowRepository(tx);
      const bug = await w.file(w.casey, '2026-12-01T05:00:00Z');
      await w.move(bug.id, w.ravi, 'In Progress', 'Fixed', '2026-12-17T05:00:00Z');
      await w.move(bug.id, w.ravi, 'Fixed', 'Closed', '2026-12-18T05:00:00Z');
      const matchers = [statusMatcher(1, w.pp, ['fixed', 'closed'])];
      const counts = await repo.flowCounts(w.ctxA, w.scope(), everything, window(), matchers, w.known);
      expect(counts).toEqual([{ measure: 1, credit: 'ravi', bucket: '2026-12-17', moves: 1 }]);
    }));

  test('from restricts', () =>
    inRolledBackTx(async tx => {
      const w = await flowWorld(tx);
      const repo = issueFlowRepository(tx);
      const a = await w.file(w.casey, '2026-12-01T05:00:00Z');
      const b = await w.file(w.casey, '2026-12-01T05:00:00Z');
      await w.move(a.id, w.casey, 'Closed', 'Reopen', '2026-12-15T05:00:00Z');
      await w.move(b.id, w.casey, 'New', 'Reopen', '2026-12-15T05:00:00Z');
      const testFailed = statusMatcher(3, w.pp, ['reopen'], { from: ['fixed', 'closed'] });
      const counts = await repo.flowCounts(w.ctxA, w.scope(), everything, window(), [testFailed], w.known);
      expect(counts).toEqual([{ measure: 3, credit: 'casey', bucket: '2026-12-15', moves: 1 }]);
    }));

  test('a status measure with no into counts nothing', () =>
    inRolledBackTx(async tx => {
      const w = await flowWorld(tx);
      const repo = issueFlowRepository(tx);
      const bug = await w.file(w.casey, '2026-12-01T05:00:00Z');
      await w.move(bug.id, w.ravi, 'Fixed', 'Closed', '2026-12-15T05:00:00Z');
      const empty = statusMatcher(1, w.pp, []);
      expect(await repo.flowCounts(w.ctxA, w.scope(), everything, window(), [empty], w.known)).toEqual([]);
      expect(await repo.flowDistinct(w.ctxA, w.scope(), everything, window(), [empty], w.known)).toEqual([]);
    }));

  test('created_by credit', () =>
    inRolledBackTx(async tx => {
      const w = await flowWorld(tx);
      const repo = issueFlowRepository(tx);
      const bug = await w.file(w.casey, '2026-12-01T05:00:00Z');
      await w.move(bug.id, w.ravi, 'New', 'Rejected', '2026-12-16T05:00:00Z');
      const rejected = statusMatcher(2, w.pp, ['rejected', 'duplicate'], { credit: { kind: 'created_by' } });
      const counts = await repo.flowCounts(w.ctxA, w.scope(), everything, window(), [rejected], w.known);
      expect(counts).toEqual([{ measure: 2, credit: 'casey', bucket: '2026-12-16', moves: 1 }]);
    }));

  test("buckets by the caller's timezone", () =>
    inRolledBackTx(async tx => {
      const w = await flowWorld(tx);
      const repo = issueFlowRepository(tx);
      const bug = await w.file(w.casey, '2026-12-01T05:00:00Z');
      await w.move(bug.id, w.ravi, 'Fixed', 'Closed', '2026-12-18T18:30:00Z');
      const matchers = [statusMatcher(1, w.pp, ['closed'])];
      const to = '2026-12-19';
      const ist = await repo.flowCounts(w.ctxA, w.scope(), everything, window({ to }), matchers, w.known);
      const utc = await repo.flowCounts(
        w.ctxA,
        w.scope(),
        everything,
        window({ to, timezone: 'UTC' }),
        matchers,
        w.known,
      );
      expect(ist.map(c => c.bucket)).toEqual(['2026-12-19']);
      expect(utc.map(c => c.bucket)).toEqual(['2026-12-18']);
      const week = await repo.flowCounts(
        w.ctxA,
        w.scope(),
        everything,
        window({ to, interval: 'week' }),
        matchers,
        w.known,
      );
      expect(week.map(c => c.bucket)).toEqual(['2026-12-14']);
      const month = await repo.flowCounts(
        w.ctxA,
        w.scope(),
        everything,
        window({ to, interval: 'month' }),
        matchers,
        w.known,
      );
      expect(month.map(c => c.bucket)).toEqual(['2026-12-07']);
    }));

  test('old name unknown is unrecognised', () =>
    inRolledBackTx(async tx => {
      const w = await flowWorld(tx);
      const repo = issueFlowRepository(tx);
      const bug = await w.file(w.casey, '2026-12-01T05:00:00Z');
      await w.move(bug.id, w.ravi, 'Verified', 'Closed', '2026-12-15T05:00:00Z');
      const matchers = [statusMatcher(1, w.pp, ['closed'])];
      expect(await repo.flowCounts(w.ctxA, w.scope(), everything, window(), matchers, w.known)).toEqual([]);
      expect(await repo.flowUnrecognised(w.ctxA, w.scope(), everything, window(), w.known)).toEqual({
        count: 1,
        names: ['Verified'],
      });
    }));

  test('multi-valued credit counts once in totals', () =>
    inRolledBackTx(async tx => {
      const w = await flowWorld(tx);
      const repo = issueFlowRepository(tx);
      const bug = await w.file(w.casey, '2026-12-01T05:00:00Z');
      const unassigned = await w.file(w.casey, '2026-12-01T05:00:00Z');
      await issuesRepository(tx).addAssignees(w.ctxA, bug.id, [w.casey, w.ravi]);
      await w.move(bug.id, w.alice, 'Fixed', 'Closed', '2026-12-15T05:00:00Z');
      await w.move(unassigned.id, w.alice, 'Fixed', 'Closed', '2026-12-16T05:00:00Z');
      const matchers = [statusMatcher(1, w.pp, ['closed'], { credit: { kind: 'group', field: 'assignee' } })];
      const counts = await repo.flowCounts(w.ctxA, w.scope(), everything, window(), matchers, w.known);
      expect(counts.map(c => [c.credit, c.moves]).sort()).toEqual([
        ['', 1],
        ['casey', 1],
        ['ravi', 1],
      ]);
      const distinct = await repo.flowDistinct(w.ctxA, w.scope(), everything, window(), matchers, w.known);
      expect(distinct.find(d => d.bucket === null)).toEqual({ measure: 1, bucket: null, issues: 2, events: 2 });
      expect(distinct.find(d => d.bucket === '2026-12-15')).toEqual({
        measure: 1,
        bucket: '2026-12-15',
        issues: 1,
        events: 1,
      });
      const named = await repo.flowDistinct(w.ctxA, w.scope(), everything, window(), matchers, w.known, ['ravi']);
      expect(named.find(d => d.bucket === null)).toEqual({ measure: 1, bucket: null, issues: 1, events: 1 });
    }));

  test('a person field credits its current value, and No value when empty', () =>
    inRolledBackTx(async tx => {
      const w = await flowWorld(tx);
      const repo = issueFlowRepository(tx);
      const qa = await customFieldsRepository(tx).insert(w.ctxA, w.pp, {
        name: 'QA',
        slug: 'qa',
        type: 'user',
        config: {},
        position: 0,
        created_by: w.alice,
      });
      const tested = await w.file(w.casey, '2026-12-01T05:00:00Z');
      const untested = await w.file(w.casey, '2026-12-01T05:00:00Z');
      await tx.execute(sql`insert into issue_field_values (org_id, project_id, issue_id, field_id, user_id)
        values (${w.ctxA.orgId}, ${w.pp}, ${tested.id}, ${qa.id}, ${w.ravi})`);
      await w.move(tested.id, w.alice, 'Fixed', 'Closed', '2026-12-15T05:00:00Z');
      await w.move(untested.id, w.alice, 'Fixed', 'Closed', '2026-12-15T05:00:00Z');
      const scope = { ...w.scope(), customFields: [{ slug: 'qa', kind: 'person' as const, spentTimeProjectIds: [] }] };
      const matchers = [statusMatcher(1, w.pp, ['closed'], { credit: { kind: 'group', field: 'custom:qa' } })];
      const counts = await repo.flowCounts(w.ctxA, scope, everything, window(), matchers, w.known);
      expect(counts.map(c => [c.credit, c.moves]).sort()).toEqual([
        [FLOW_NONE, 1],
        ['ravi', 1],
      ]);
    }));

  test('a drill-down lists each event once, and only the named people’s', () =>
    inRolledBackTx(async tx => {
      const w = await flowWorld(tx);
      const repo = issueFlowRepository(tx);
      const shared = await w.file(w.casey, '2026-12-01T05:00:00Z');
      const own = await w.file(w.casey, '2026-12-01T05:00:00Z');
      await issuesRepository(tx).addAssignees(w.ctxA, shared.id, [w.casey, w.ravi]);
      await issuesRepository(tx).addAssignees(w.ctxA, own.id, [w.casey]);
      await w.move(shared.id, w.alice, 'Fixed', 'Closed', '2026-12-15T05:00:00Z');
      await w.move(own.id, w.alice, 'Fixed', 'Closed', '2026-12-16T05:00:00Z');
      const matchers = [statusMatcher(1, w.pp, ['closed'], { credit: { kind: 'group', field: 'assignee' } })];
      const list = (filter: { credit?: string; bucket?: string }, credits: string[] | null = null) =>
        repo.flowEvents(
          w.ctxA,
          w.scope(),
          everything,
          window(),
          matchers,
          w.known,
          { measure: 1, ...filter },
          PAGE,
          credits,
        );

      const column = await list({});
      const distinct = await repo.flowDistinct(w.ctxA, w.scope(), everything, window(), matchers, w.known);
      expect(column.total).toBe(distinct.find(d => d.bucket === null)!.events);
      expect(column.rows.map(e => [e.key, e.credit])).toEqual([
        ['PP-2', 'casey'],
        ['PP-1', null],
      ]);
      const day = await list({ bucket: '2026-12-15' });
      expect([day.total, day.rows.map(e => e.key)]).toEqual([1, ['PP-1']]);
      const cell = await list({ credit: 'ravi' });
      expect(cell.rows.map(e => [e.key, e.credit])).toEqual([['PP-1', 'ravi']]);

      const named = await list({}, ['ravi']);
      expect([named.total, named.rows.map(e => [e.key, e.credit])]).toEqual([1, [['PP-1', 'ravi']]]);
    }));

  test('system actor', () =>
    inRolledBackTx(async tx => {
      const w = await flowWorld(tx);
      const repo = issueFlowRepository(tx);
      const bug = await w.file(w.casey, '2026-12-01T05:00:00Z');
      await w.move(bug.id, null, 'Fixed', 'Closed', '2026-12-15T05:00:00Z');
      const matchers = [statusMatcher(1, w.pp, ['closed'])];
      const counts = await repo.flowCounts(w.ctxA, w.scope(), everything, window(), matchers, w.known);
      expect(counts).toEqual([{ measure: 1, credit: FLOW_SYSTEM, bucket: '2026-12-15', moves: 1 }]);
      const events = await repo.flowEvents(
        w.ctxA,
        w.scope(),
        everything,
        window(),
        matchers,
        w.known,
        {
          measure: 1,
          credit: FLOW_SYSTEM,
        },
        PAGE,
      );
      expect(events.rows.map(e => [e.key, e.actor_id, e.credit])).toEqual([['PP-1', null, FLOW_SYSTEM]]);
    }));

  test('rate cohort', () =>
    inRolledBackTx(async tx => {
      const w = await flowWorld(tx);
      const repo = issueFlowRepository(tx);
      await w.file(w.casey, '2026-12-08T05:00:00Z', 'New');
      await w.file(w.casey, '2026-12-09T05:00:00Z', 'Rejected');
      const reopened = await w.file(w.casey, '2026-12-10T05:00:00Z', 'Reopen');
      await w.move(reopened.id, w.ravi, 'New', 'Rejected', '2026-12-11T05:00:00Z');
      await w.move(reopened.id, w.casey, 'Rejected', 'Reopen', '2026-12-12T05:00:00Z');
      await w.file(w.casey, '2026-12-11T05:00:00Z', 'Closed');
      await w.file(w.casey, '2026-12-01T05:00:00Z', 'Rejected');
      await w.file(w.ravi, '2026-12-12T05:00:00Z', 'Duplicate');
      const rated = [statusMatcher(2, w.pp, ['rejected', 'duplicate'], { credit: { kind: 'created_by' } })];
      const rates = await repo.flowRates(w.ctxA, w.scope(), everything, window(), [opened(w.pp)], rated);
      expect(rates.rows.sort((a, b) => a.credit!.localeCompare(b.credit!))).toEqual([
        { measure: 2, credit: 'casey', of: 4, count: 1 },
        { measure: 2, credit: 'ravi', of: 1, count: 1 },
      ]);
      expect(rates.totals).toEqual([{ measure: 2, of: 5, count: 2 }]);
    }));

  test('events list what a cell counted, newest first', () =>
    inRolledBackTx(async tx => {
      const w = await flowWorld(tx);
      const repo = issueFlowRepository(tx);
      const bug = await w.file(w.casey, '2026-12-10T05:00:00Z', 'Closed');
      await w.move(bug.id, w.ravi, 'Fixed', 'Closed', '2026-12-18T04:30:00Z');
      await w.move(bug.id, w.casey, 'Closed', 'Reopen', '2026-12-16T04:30:00Z');
      await w.move(bug.id, w.ravi, 'New', 'Closed', '2026-12-12T04:30:00Z');
      const matchers = [opened(w.pp), statusMatcher(1, w.pp, ['closed'])];
      const all = await repo.flowEvents(
        w.ctxA,
        w.scope(),
        everything,
        window(),
        matchers,
        w.known,
        { measure: 1 },
        PAGE,
      );
      expect(all.total).toBe(2);
      expect(all.rows.map(e => [e.key, e.from, e.to, e.credit, e.resolved])).toEqual([
        ['PP-1', 'Fixed', 'Closed', 'ravi', true],
        ['PP-1', 'New', 'Closed', 'ravi', true],
      ]);
      expect(all.rows[0]!.at.toISOString()).toBe('2026-12-18T04:30:00.000Z');
      const day = await repo.flowEvents(
        w.ctxA,
        w.scope(),
        everything,
        window(),
        matchers,
        w.known,
        { measure: 1, credit: 'ravi', bucket: '2026-12-12' },
        PAGE,
      );
      expect(day.rows.map(e => e.from)).toEqual(['New']);
      const created = await repo.flowEvents(
        w.ctxA,
        w.scope(),
        everything,
        window(),
        matchers,
        w.known,
        {
          measure: 0,
          credit: 'casey',
        },
        PAGE,
      );
      expect(created.rows.map(e => [e.key, e.from, e.to, e.actor_id])).toEqual([['PP-1', null, null, w.casey]]);
      const page = await repo.flowEvents(
        w.ctxA,
        w.scope(),
        everything,
        window(),
        matchers,
        w.known,
        { measure: 1 },
        {
          limit: 1,
          offset: 1,
        },
      );
      expect([page.total, page.rows.map(e => e.from)]).toEqual([2, ['New']]);
    }));

  test('tenant isolation and events respect readable projects', () =>
    inRolledBackTx(async tx => {
      const w = await flowWorld(tx);
      const repo = issueFlowRepository(tx);
      const [mobOpen, mobDone] = [
        w.mobStatuses.find(s => s.category === 'unstarted')!,
        w.mobStatuses.find(s => s.category === 'done')!,
      ];
      const bug = await w.file(w.casey, '2026-12-10T05:00:00Z', 'New', w.mob);
      await w.move(bug.id, w.ravi, mobOpen.name, mobDone.name, '2026-12-15T05:00:00Z');
      await w.move(bug.id, w.ravi, 'Gone', mobDone.name, '2026-12-15T06:00:00Z');
      const matchers = [opened(w.mob), statusMatcher(1, w.mob, [mobDone.name.toLowerCase()])];
      const rated = [statusMatcher(1, w.mob, [mobDone.name.toLowerCase()])];
      const run = async (ctx: TenantContext, scope: SearchScope) => ({
        counts: await repo.flowCounts(ctx, scope, everything, window(), matchers, w.known),
        distinct: await repo.flowDistinct(ctx, scope, everything, window(), matchers, w.known),
        unrecognised: await repo.flowUnrecognised(ctx, scope, everything, window(), w.known),
        rates: await repo.flowRates(ctx, scope, everything, window(), [opened(w.mob)], rated),
        events: await repo.flowEvents(ctx, scope, everything, window(), matchers, w.known, { measure: 1 }, PAGE),
      });
      const seen = await run(w.ctxA, w.scope());
      expect(seen.counts).toHaveLength(2);
      expect(seen.unrecognised.count).toBe(1);
      expect(seen.events.total).toBe(1);
      const nothing = {
        counts: [],
        distinct: [],
        unrecognised: { count: 0, names: [] },
        rates: { rows: [], totals: [] },
        events: { rows: [], total: 0 },
      };
      expect(await run(w.ctxA, w.scope([w.pp]))).toEqual(nothing);
      expect(await run(w.ctxB, w.scope())).toEqual(nothing);
    }));
});

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import { addCalendarDays } from '@nothingleft/format';
import { IssueFlowEventSchema, IssueFlowReportSchema, type PatScope } from '@nothingleft/types';
import { z } from 'zod';
import { issueWorld, type IssueWorld } from './issue-world.ts';
import type { Person } from './people.ts';

setDefaultTimeout(180_000);

let w: IssueWorld;
const KEY = 'RP';
const OTHER = 'RQ';

const create = async (body: object, who: Person = w.admin) => {
  const res = await w.call(who, 'POST', '/v1/issues', { project: KEY, ...body });
  if (res.statusCode !== 201) throw new Error(`create failed: ${res.body}`);
  return res.json().data.key as string;
};
const log = async (key: string, work_date: string, duration: string, work_type?: string, who: Person = w.admin) => {
  const res = await w.call(who, 'POST', `/v1/issues/${key}/work-items`, {
    records: [{ work_date, duration }],
    ...(work_type ? { work_type } : {}),
  });
  if (res.statusCode !== 201) throw new Error(`log failed: ${res.body}`);
};
async function token(who: Person, scopes: PatScope[], project_keys?: string[]): Promise<Person> {
  const res = await w.call(who, 'POST', '/v1/me/tokens', {
    name: `t-${scopes.join('-')}-${project_keys?.join('-') ?? 'all'}`,
    scopes,
    ...(project_keys ? { project_keys } : {}),
  });
  if (res.statusCode !== 201) throw new Error(`token failed: ${res.body}`);
  return { email: who.email, sid: '', headers: { authorization: `Bearer ${res.json().data.token}` } };
}
const get = async (who: Person, path: string, params: Record<string, string> = {}) => {
  const res = await w.call(who, 'GET', `/v1/reports/${path}?${new URLSearchParams(params)}`);
  return res;
};
const report = async (who: Person, path: string, params: Record<string, string> = {}) => {
  const res = await get(who, path, params);
  if (res.statusCode !== 200) throw new Error(`${path} ${res.statusCode}: ${res.body}`);
  return res.json().data;
};
const csv = async (who: Person, path: string, params: Record<string, string> = {}) => {
  const res = await w.call(who, 'GET', `/v1/reports/${path}/export.csv?${new URLSearchParams(params)}`);
  if (res.statusCode !== 200) throw new Error(`${path} csv ${res.statusCode}: ${res.body}`);
  expect(res.headers['content-type']).toContain('text/csv');
  return res.body
    .trim()
    .split('\r\n')
    .map(line => line.split(','));
};
const issueCount = async (who: Person, q: string) =>
  (await w.call(who, 'GET', `/v1/issues?limit=1&q=${encodeURIComponent(q)}`)).json().meta.pagination.total as number;
const countOf = (groups: { label: string; count: number }[], label: string) =>
  groups.find(g => g.label === label)?.count ?? 0;

let outsiderToken: Person;
let restricted: Person;
const PERIOD = { from: '2026-09-07', to: '2026-09-08' };

beforeAll(async () => {
  w = await issueWorld(KEY);
  const a = w.admin.username;
  const c = w.contributor.username;
  await w.call(w.admin, 'POST', '/v1/projects', { name: 'Other Work', key: OTHER });

  const severity = await w.call(w.admin, 'POST', `/v1/projects/${KEY}/custom-fields`, {
    name: 'Severity',
    type: 'select',
    options: [{ name: 'Low' }, { name: 'High' }],
  });
  if (severity.statusCode !== 201) throw new Error(severity.body);
  await w.call(w.admin, 'POST', `/v1/projects/${KEY}/custom-fields`, {
    name: 'Area',
    type: 'select',
    applies_to: ['Bug'],
    options: [{ name: 'Web' }],
  });

  // RP-1
  await create({
    title: 'Login fails',
    type: 'Bug',
    status: 'Open',
    assignees: [a, c],
    tags: ['auth'],
    start_date: '2026-09-01',
    due_date: '2026-09-10',
    estimate: '4h',
    custom_fields: { severity: 'High' },
  });
  // RP-2
  await create({
    title: 'Crash on save',
    type: 'Bug',
    status: 'In Progress',
    assignees: [c],
    start_date: '2026-09-05',
    due_date: '2026-09-20',
    custom_fields: { severity: 'Low' },
    links: [{ link: 'depends on', issues: [`${KEY}-1`] }],
  });
  // RP-3: resolved, due date only
  await create({ title: 'Write docs', type: 'Task', status: 'Fixed', tags: ['docs'], due_date: '2026-09-15' });
  // RP-4: deleted below, after time is logged on it
  await create({ title: 'Gone', type: 'Bug', assignees: [a], start_date: '2026-09-02', due_date: '2026-09-03' });
  // RP-5: a Bug with an Area that stops applying when it becomes a Task
  await create({ title: 'Moved area', type: 'Bug', custom_fields: { area: 'Web' } });
  await w.call(w.admin, 'PATCH', `/v1/issues/${KEY}-5`, { type: 'Task' });

  const other = await w.call(w.admin, 'POST', '/v1/issues', {
    project: OTHER,
    title: 'Other project bug',
    type: 'Bug',
    assignees: [a],
    start_date: '2026-09-01',
    due_date: '2026-09-02',
  });
  if (other.statusCode !== 201) throw new Error(other.body);

  await log(`${KEY}-1`, '2026-09-07', '2h', 'Development', w.contributor);
  await log(`${KEY}-2`, '2026-09-08', '1h', 'Testing');
  await log(`${OTHER}-1`, '2026-09-07', '3h');
  await log(`${KEY}-4`, '2026-09-07', '5h', 'Development');
  expect((await w.call(w.admin, 'DELETE', `/v1/issues/${KEY}-4`)).statusCode).toBe(200);

  // Another organisation with its own issue and time.
  const project = await w.call(w.outsider, 'POST', '/v1/projects', { name: 'Elsewhere', key: 'OX' });
  if (project.statusCode !== 201) throw new Error(project.body);
  await w.call(w.outsider, 'POST', '/v1/issues', {
    project: 'OX',
    title: 'Not yours',
    type: 'Bug',
    assignees: [],
    start_date: '2026-09-01',
    due_date: '2026-09-09',
  });
  const ox = await w.call(w.outsider, 'POST', '/v1/issues/OX-1/work-items', {
    records: [{ work_date: '2026-09-07', duration: '8h' }],
  });
  if (ox.statusCode !== 201) throw new Error(ox.body);

  await w.call(w.admin, 'POST', '/v1/saved-views', { name: 'Bugs', query: 'type: Bug', visibility: 'private' });

  outsiderToken = await token(w.outsider, ['issues:read']);
  restricted = await token(w.admin, ['issues:read'], [KEY]);
});

afterAll(() => w.close());

describe('issues per assignee', () => {
  test('counts an issue once per assignee and states the distinct total', async () => {
    const data = await report(w.admin, 'issues-per-assignee');
    expect(data.total_issues).toBe(5);
    expect(data.total_counted).toBe(6);
    expect(data.multi_valued_issues).toBe(1);
    const byUser = (username: string) => data.groups.find((g: { value: string }) => g.value === username)?.count;
    expect(byUser(w.admin.username)).toBe(2);
    expect(byUser(w.contributor.username)).toBe(2);
    expect(countOf(data.groups, 'Unassigned')).toBe(2);
    expect(data.groups.every((g: { series: number | null }) => g.series !== null)).toBe(true);

    const without = await report(w.admin, 'issues-per-assignee', { include_unassigned: 'false' });
    expect(without.total_issues).toBe(3);
    expect(countOf(without.groups, 'Unassigned')).toBe(0);
  });

  test('an empty result names leaving out unassigned issues among the filters to widen', async () => {
    const data = await report(w.admin, 'issues-per-assignee', {
      include_unassigned: 'false',
      q: 'assignee: Unassigned',
    });
    expect(data.total_issues).toBe(0);
    expect(data.empty.filters.map((f: { kind: string }) => f.kind)).toContain('include_unassigned');
  });

  test('a person carries their picture, as everywhere else; other groups never do', async () => {
    const pictureOf = async (username: string) =>
      (await w.call(w.admin, 'GET', `/v1/organizations/${w.slug}/members/${username}`)).json().data.avatar_url;
    const data = await report(w.admin, 'issues-per-assignee');
    for (const g of data.groups) {
      expect(g.avatar_url).toBe(g.value === null ? null : await pictureOf(g.value));
    }
    expect(data.groups.some((g: { avatar_url: string | null }) => g.avatar_url !== null)).toBe(true);
    const byProject = await report(w.admin, 'issues-per-project');
    expect(byProject.groups.every((g: { avatar_url: string | null }) => g.avatar_url === null)).toBe(true);
    const byUser = await report(w.admin, 'time', { ...PERIOD, group_by: 'user' });
    for (const r of byUser.rows) expect(r.avatar_url).toBe(await pictureOf(r.value));
    const byIssue = await report(w.admin, 'time', { ...PERIOD, group_by: 'issue' });
    expect(byIssue.rows.every((r: { avatar_url: string | null }) => r.avatar_url === null)).toBe(true);
  });

  test('each group’s query lists exactly the issues it counts', async () => {
    const data = await report(w.admin, 'issues-per-assignee');
    for (const g of data.groups) expect(await issueCount(w.admin, g.query)).toBe(g.count);
  });
});

describe('project colours', () => {
  const colour = async (key: string, avatar_color: string) => {
    const res = await w.call(w.admin, 'PATCH', `/v1/projects/${key}`, { avatar_color });
    if (res.statusCode !== 200) throw new Error(res.body);
  };
  const huesOf = (groups: { value: string | null; hue: string | null; hue_adjusted: boolean }[]) =>
    Object.fromEntries(groups.map(g => [g.value, [g.hue, g.hue_adjusted]]));

  test('a project wears its own colour; a later one sharing it takes a free hue, and only while both show', async () => {
    await colour(KEY, 'green');
    await colour(OTHER, 'red');
    const apart = await report(w.admin, 'issues-per-project');
    expect(apart.palette).toBe('project');
    expect(huesOf(apart.groups)).toEqual({ [KEY]: ['green', false], [OTHER]: ['red', false] });

    await colour(OTHER, 'green');
    const shared = await report(w.admin, 'issues-per-project');
    // RP was created first, so it keeps green whatever the counts; RQ takes the first hue neither uses.
    expect(huesOf(shared.groups)).toEqual({ [KEY]: ['green', false], [OTHER]: ['red', true] });
    const byTime = await report(w.admin, 'time', { ...PERIOD, group_by: 'project' });
    expect(huesOf(byTime.rows)[OTHER]).toEqual(['red', true]);

    const alone = await report(w.admin, 'issues-per-project', { projects: OTHER });
    expect(huesOf(alone.groups)).toEqual({ [OTHER]: ['green', false] });

    const byAssignee = await report(w.admin, 'issues-per-assignee');
    expect(byAssignee.groups.every((g: { hue: string | null }) => g.hue === null)).toBe(true);
  });
});

describe('never counts an issue the caller cannot open', () => {
  // RP-4 is soft-deleted, RQ is not the contributor's, OX is another organisation, the token is RP only.
  type Figures = { total_issues: number; total: number; overall: { count: number }; totals: { spent_minutes: number } };
  const cases: [string, Record<string, string>, (d: Figures) => number][] = [
    ['issues-per-assignee', {}, d => d.total_issues],
    ['issues-per-project', {}, d => d.total_issues],
    ['issues-per-field', { field: 'status' }, d => d.total_issues],
    ['matrix', { row_field: 'status', column_field: 'type' }, d => d.total_issues],
    ['average-age', { unresolved_only: 'false' }, d => d.overall.count],
    ['time', PERIOD, d => d.totals.spent_minutes],
    ['timesheet', PERIOD, d => d.total],
  ];
  const expected: Record<string, [admin: number, contributor: number, restricted: number, outsider: number]> = {
    'issues-per-assignee': [5, 4, 4, 1],
    'issues-per-project': [5, 4, 4, 1],
    'issues-per-field': [5, 4, 4, 1],
    matrix: [5, 4, 4, 1],
    'average-age': [5, 4, 4, 1],
    time: [360, 180, 180, 480],
    timesheet: [360, 180, 180, 480],
  };
  for (const [name, params, pick] of cases) {
    test(`${name}, JSON and CSV`, async () => {
      const callers = [w.admin, w.contributor, restricted, outsiderToken];
      for (const [i, who] of callers.entries()) {
        expect(pick(await report(who, name, params))).toBe(expected[name]![i]!);
        const rows = await csv(who, name, params);
        expect(rows.length).toBeGreaterThan(0);
      }
    });
  }

  test('the CSV carries the JSON’s numbers', async () => {
    const json = await report(w.contributor, 'issues-per-project');
    const rows = await csv(w.contributor, 'issues-per-project');
    expect(rows[0]).toEqual(['label', 'value', 'issues', 'share']);
    expect(rows.at(-1)).toEqual(['Total', '', String(json.total_issues), '']);
    expect(rows.find(r => r[1] === OTHER)).toBeUndefined();

    const time = await report(w.admin, 'time', { ...PERIOD, group_by: 'project' });
    const timeRows = await csv(w.admin, 'time', { ...PERIOD, group_by: 'project' });
    expect(timeRows.at(-1)![3]).toBe(String(time.totals.spent_minutes));
  });

  test('gantt, burndown and the timesheet drill-down stay inside the scope', async () => {
    const gantt = await report(w.admin, 'gantt', { project: KEY });
    const keys = [
      ...gantt.groups.flatMap((g: { bars: { key: string }[] }) => g.bars.map(b => b.key)),
      ...gantt.missing.issues.map((b: { key: string }) => b.key),
    ];
    expect(keys).not.toContain(`${KEY}-4`);
    expect(keys.every((k: string) => k.startsWith(`${KEY}-`))).toBe(true);
    expect((await get(w.contributor, 'gantt', { project: OTHER })).statusCode).toBe(404);
    expect((await get(restricted, 'gantt', { project: OTHER })).statusCode).toBe(404);
    expect((await get(outsiderToken, 'gantt', { project: KEY })).statusCode).toBe(404);
    expect((await get(w.outsider, 'burndown', { project: KEY })).statusCode).toBe(404);

    const items = await w.call(
      w.admin,
      'GET',
      `/v1/reports/timesheet/work-items?user=${w.admin.username}&from=2026-09-07&to=2026-09-07`,
    );
    expect(items.statusCode).toBe(200);
    expect(items.json().data.map((i: { issue: string }) => i.issue)).toEqual([`${OTHER}-1`]);
    const theirs = await w.call(
      restricted,
      'GET',
      `/v1/reports/timesheet/work-items?user=${w.admin.username}&from=2026-09-07&to=2026-09-07`,
    );
    expect(theirs.json().data).toEqual([]);
  });
});

describe('issues per field', () => {
  test('a custom field groups with its empty label, and only where it applies', async () => {
    const data = await report(w.admin, 'issues-per-field', { field: 'custom:severity' });
    expect(countOf(data.groups, 'High')).toBe(1);
    expect(countOf(data.groups, 'Low')).toBe(1);
    expect(countOf(data.groups, 'No severity')).toBe(3);
    const high = data.groups.find((g: { label: string }) => g.label === 'High');
    expect(high.query).toContain('severity: High');
    expect(await issueCount(w.admin, high.query)).toBe(1);

    const area = await report(w.admin, 'issues-per-field', { field: 'custom:area', projects: KEY });
    expect(countOf(area.groups, 'Web')).toBe(0);
    expect(countOf(area.groups, 'No area')).toBe(4);
  });

  test('status by category merges renamed statuses and links each category to its statuses', async () => {
    const data = await report(w.admin, 'issues-per-field', { field: 'status', by_category: 'true' });
    expect(data.palette).toBe('category');
    const unstarted = data.groups.find((g: { category: string }) => g.category === 'unstarted');
    expect(unstarted.count).toBe(3);
    expect(await issueCount(w.admin, unstarted.query)).toBe(3);
    const refused = await get(w.admin, 'issues-per-field', { field: 'priority', by_category: 'true' });
    expect(refused.json().error.code).toBe('report.by_category_status_only');
  });

  test('a field that cannot group answers with the ones that can', async () => {
    const res = await get(w.admin, 'issues-per-field', { field: 'custom:nothing' });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.valid_values).toContain('custom:severity');
  });
});

describe('scope', () => {
  test('a saved view scopes by name; an unknown one lists the visible views', async () => {
    const data = await report(w.admin, 'issues-per-project', { view: 'Bugs' });
    expect(data.scope.view).toBe('Bugs');
    expect(countOf(data.groups, 'Acme Web')).toBe(2);
    expect(countOf(data.groups, 'Other Work')).toBe(1);
    const missing = await get(w.admin, 'issues-per-project', { view: 'Nope' });
    expect(missing.statusCode).toBe(400);
    expect(missing.json().error.code).toBe('report.unknown_view');
    expect(missing.json().error.valid_values).toContain('Bugs');
    expect(missing.json().error.field).toBe('view');
  });

  test('a bad value in the query answers with the valid ones', async () => {
    const res = await get(w.admin, 'issues-per-assignee', { q: 'priority: Urgent' });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('query.invalid_value');
    expect(res.json().error.valid_values).toContain('Critical');
  });

  test('an empty report names the filter that produced nothing and how to widen it', async () => {
    const data = await report(w.admin, 'issues-per-assignee', { q: 'priority: Critical', projects: KEY });
    expect(data.total_issues).toBe(0);
    expect(data.empty.reason).toBe('no_issues');
    expect(data.empty.message).toBe('No issues match priority: Critical, in Acme Web.');
    expect(data.empty.filters[0]).toEqual({ kind: 'clause', label: 'priority: Critical', widen_query: '' });
    expect(data.empty.filters[1].kind).toBe('projects');

    const onlyProjects = await report(w.admin, 'time', { period: '2026-01', projects: KEY });
    expect(onlyProjects.empty.message).toBe(
      'No time was logged between 1 Jan 2026 and 31 Jan 2026 on issues in Acme Web.',
    );
    const both = await report(w.admin, 'time', { period: '2026-01', projects: KEY, q: 'type: Bug' });
    expect(both.empty.message).toBe(
      'No time was logged between 1 Jan 2026 and 31 Jan 2026 on issues matching type: Bug, in Acme Web.',
    );
    const nobody = await report(w.admin, 'issues-per-assignee', { projects: KEY, q: 'created: 2001-01-01' });
    expect(nobody.empty.message).toBe('No issues match created: 2001-01-01, in Acme Web.');
    const unresolved = await report(w.admin, 'average-age', { projects: KEY, q: '#Resolved' });
    expect(unresolved.empty.message).toBe('No issues match #Resolved, in Acme Web, unresolved issues only.');
    const time = await report(w.admin, 'time', { period: '2026-01' });
    expect(time.empty.reason).toBe('no_time');
    expect(time.empty.message).toBe('No time was logged between 1 Jan 2026 and 31 Jan 2026.');
  });

  test('a write invalidates cached results through the data version', async () => {
    const before = await report(w.admin, 'issues-per-project', { projects: KEY });
    const again = await report(w.admin, 'issues-per-project', { projects: KEY });
    expect(again.generated_at).toBe(before.generated_at);
    const key = await create({ title: 'Fresh' });
    const after = await report(w.admin, 'issues-per-project', { projects: KEY });
    expect(after.total_issues).toBe(before.total_issues + 1);
    await w.call(w.admin, 'DELETE', `/v1/issues/${key}`);
    expect((await report(w.admin, 'issues-per-project', { projects: KEY })).total_issues).toBe(before.total_issues);
  });

  test('a write refused after it resolved the organisation still moves the data version', async () => {
    const versionKey = `report:v:${w.repos.ctx.orgId}`;
    const before = Number((await w.app.redis.get(versionKey)) ?? 0);
    const res = await w.call(w.admin, 'POST', '/v1/issues', { project: KEY, title: 'Nope', status: 'No Such Status' });
    expect(res.statusCode).toBe(400);
    expect(Number(await w.app.redis.get(versionKey))).toBe(before + 1);
    expect(await w.app.redis.ttl(versionKey)).toBeGreaterThan(0);
  });
});

describe('matrix', () => {
  test('cells count intersections and link to them', async () => {
    const data = await report(w.admin, 'matrix', { row_field: 'status', column_field: 'custom:severity' });
    const open = data.rows.groups.findIndex((g: { label: string }) => g.label === 'Open');
    const high = data.columns.groups.findIndex((g: { label: string }) => g.label === 'High');
    const cell = data.cells.find((c: { row: number; column: number }) => c.row === open && c.column === high);
    expect(cell.count).toBe(1);
    expect(await issueCount(w.admin, cell.query)).toBe(1);
    const rows = await csv(w.admin, 'matrix', { row_field: 'status', column_field: 'custom:severity' });
    expect(rows[0]![0]).toBe('status');
    expect(rows.at(-1)!.at(-1)).toBe(String(data.total_issues));
  });
});

describe('average age', () => {
  test('open issues by default, resolved ones to their resolution when asked', async () => {
    const open = await report(w.admin, 'average-age', { group_by: 'type' });
    expect(open.overall.count).toBe(4);
    expect(countOf(open.groups, 'Bug')).toBe(3);
    const all = await report(w.admin, 'average-age', { unresolved_only: 'false' });
    expect(all.overall.count).toBe(5);
    expect(all.overall.average_days).toBeGreaterThanOrEqual(0);
  });
});

describe('time', () => {
  test('sums work items by work type, never the deleted issue’s time', async () => {
    const data = await report(w.admin, 'time', { ...PERIOD, group_by: 'work_type' });
    const row = (label: string) => data.rows.find((r: { label: string }) => r.label === label);
    expect(row('Development').spent_minutes).toBe(300);
    expect(row('Testing').spent_minutes).toBe(60);
    expect(row('Development').estimate_minutes).toBeNull();
    expect(data.totals.spent_minutes).toBe(360);
    expect(data.scope.period).toEqual({ from: PERIOD.from, to: PERIOD.to });
  });

  test('by project with the estimate, difference and share', async () => {
    const data = await report(w.admin, 'time', { ...PERIOD, group_by: 'project' });
    const rp = data.rows.find((r: { value: string }) => r.value === KEY);
    expect(rp.spent_minutes).toBe(180);
    expect(rp.estimate_minutes).toBe(240);
    expect(rp.difference_minutes).toBe(60);
    expect(rp.share).toBe(50);
    expect(data.estimate_sources.map((s: { field: string | null }) => s.field)).toEqual([null, null]);
  });

  test('by user and by issue; periods are checked', async () => {
    const byUser = await report(w.admin, 'time', { ...PERIOD, group_by: 'user' });
    expect(byUser.rows.find((r: { value: string }) => r.value === w.contributor.username).spent_minutes).toBe(120);
    const byIssue = await report(w.admin, 'time', { ...PERIOD, group_by: 'issue' });
    expect(byIssue.rows.map((r: { value: string }) => r.value).sort()).toEqual([`${KEY}-1`, `${KEY}-2`, `${OTHER}-1`]);
    const long = await get(w.admin, 'time', { from: '2025-01-01', to: '2026-09-01' });
    expect(long.json().error.code).toBe('report.period_too_long');
    const half = await get(w.admin, 'time', { from: '2026-09-01' });
    expect(half.json().error.code).toBe('report.period_incomplete');
    const nonsense = await get(w.admin, 'time', { period: 'soonish' });
    expect(nonsense.json().error.code).toBe('report.invalid_period');
    const attribute = await get(w.admin, 'time', { group_by: 'attribute:Billable' });
    expect(attribute.json().error.code).toBe('report.unknown_attribute');
  });
});

describe('timesheet', () => {
  test('users by days with totals both ways', async () => {
    const data = await report(w.admin, 'timesheet', {
      ...PERIOD,
      users: `${w.admin.username},${w.contributor.username},${w.observer.username}`,
    });
    expect(data.days.map((d: { date: string }) => d.date)).toEqual([PERIOD.from, PERIOD.to]);
    const row = (username: string) =>
      data.rows.find((r: { member: { username: string } }) => r.member.username === username);
    expect(row(w.admin.username).minutes).toEqual([180, 60]);
    expect(row(w.contributor.username).minutes).toEqual([120, 0]);
    expect(row(w.observer.username).total).toBe(0);
    expect(data.day_totals).toEqual([300, 60]);
    expect(data.total).toBe(360);
    const unknown = await get(w.admin, 'timesheet', { users: 'nobody' });
    expect(unknown.json().error.code).toBe('report.unknown_user');
    expect(unknown.json().error.valid_values).toContain(w.admin.username);
  });
});

describe('gantt', () => {
  test('bars, dependency arrows and the separate missing-dates list', async () => {
    const data = await report(w.admin, 'gantt', { project: KEY, group_by: 'assignee' });
    expect(data.bar_count).toBe(2);
    expect(data.dependencies).toEqual([{ from: `${KEY}-1`, to: `${KEY}-2` }]);
    expect(data.missing.count).toBe(2);
    expect(data.missing.issues.map((b: { key: string }) => b.key).sort()).toEqual([`${KEY}-3`, `${KEY}-5`]);
    expect(data.range).toEqual({ start: '2026-09-01', end: '2026-09-20' });
    const empty = await report(w.admin, 'gantt', { project: KEY, q: '#Resolved' });
    expect(empty.empty.reason).toBe('no_dates');
  });
});

describe('burndown', () => {
  test('reads snapshots, adds a live point and shows added scope as its own series', async () => {
    const end = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
    await w.call(w.admin, 'POST', `/v1/projects/${KEY}/sprints`, { name: 'Sprint 1', end_date: end });
    const planned = await report(w.admin, 'burndown', { project: KEY, sprint: 'Sprint 1' });
    expect(planned.empty.reason).toBe('no_snapshots');
    await w.call(w.admin, 'PATCH', `/v1/issues/${KEY}-1`, { sprint: 'Sprint 1', story_points: 3 });
    await w.call(w.admin, 'PATCH', `/v1/issues/${KEY}-2`, { sprint: 'Sprint 1', story_points: 5 });
    expect((await w.call(w.admin, 'POST', `/v1/projects/${KEY}/sprints/sprint-1/start`)).statusCode).toBe(200);
    await w.call(w.admin, 'PATCH', `/v1/issues/${KEY}-5`, { sprint: 'Sprint 1', story_points: 2 });

    const data = await report(w.admin, 'burndown', { project: KEY });
    expect(data.sprint.name).toBe('Sprint 1');
    const today = data.days.find((d: { live: boolean }) => d.live);
    expect(today.remaining).toBe(10);
    expect(today.scope).toBe(10);
    expect(today.scope_added).toBe(2);
    expect(data.summary.start_scope).toBe(8);

    const issues = await report(w.admin, 'burndown', { project: KEY, measure: 'issue_count' });
    expect(issues.summary.start_scope).toBe(2);
    expect(issues.days.find((d: { live: boolean }) => d.live).scope).toBe(3);
    expect(issues.days.at(-1).date).toBe(end);
    expect(issues.days.at(-1).ideal).toBe(0);
    const estimate = await report(w.admin, 'burndown', { project: KEY, measure: 'remaining_estimate' });
    expect(estimate.unit).toBe('minutes');
    expect(estimate.days.find((d: { live: boolean }) => d.live).remaining).toBe(240);
    expect(estimate.summary.start_scope).toBe(240);
    const unknown = await get(w.admin, 'burndown', { project: KEY, sprint: 'Nope' });
    expect(unknown.json().error.valid_values).toContain('Sprint 1');
    const rows = await csv(w.admin, 'burndown', { project: KEY });
    expect(rows[0]).toEqual(['date', 'remaining', 'ideal', 'scope', 'scope_added', 'completed', 'live']);
  });
});

describe('burndown axis', () => {
  test('a sprint started on an earlier named day runs from that day', async () => {
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    await w.call(w.admin, 'POST', `/v1/projects/${OTHER}/sprints`, { name: 'Backdated', end_date: day(7) });
    await w.call(w.admin, 'PATCH', `/v1/issues/${OTHER}-1`, { sprint: 'Backdated', story_points: 4 });
    const started = await w.call(w.admin, 'POST', `/v1/projects/${OTHER}/sprints/backdated/start`, {
      start_date: day(-3),
    });
    expect(started.statusCode).toBe(200);
    const data = await report(w.admin, 'burndown', { project: OTHER });
    expect(data.days[0].date).toBe(day(-3));
    expect(data.summary.start_scope).toBe(4);
    expect(data.days.find((d: { live: boolean }) => d.live).scope_added).toBe(0);
  });
});

describe('permissions', () => {
  test('every role reads and exports; a token without issues:read is told the scope', async () => {
    expect((await get(w.observer, 'issues-per-project')).statusCode).toBe(200);
    expect((await w.call(w.observer, 'GET', '/v1/reports/issues-per-project/export.csv')).statusCode).toBe(200);
    const timeOnly = await token(w.admin, ['time:write']);
    const res = await get(timeOnly, 'issues-per-project');
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('token.scope_missing');
    expect(res.json().error.scope).toBe('issues:read');
    const csvRes = await w.call(timeOnly, 'GET', '/v1/reports/timesheet/export.csv');
    expect(csvRes.statusCode).toBe(403);
    expect((await w.call({ email: '', sid: '', headers: {} }, 'GET', '/v1/reports/time')).statusCode).toBe(401);
  });

  test('a project the caller cannot read is absent, not forbidden', async () => {
    const res = await get(w.contributor, 'issues-per-assignee', { projects: OTHER });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('project.not_found');
  });

  test('one unreadable key among several fails exactly as that key alone does', async () => {
    const outcome = async (who: Person, projects: string) => {
      const res = await get(who, 'issues-per-assignee', { projects });
      const error = res.json().error;
      delete error.request_id;
      return { status: res.statusCode, error };
    };
    const cases: [Person, string, string[]][] = [
      [w.contributor, OTHER, [`${KEY},${OTHER}`, `${OTHER},${KEY}`]],
      [restricted, OTHER, [`${KEY},${OTHER}`, `${OTHER},${KEY}`]],
      [w.admin, 'NOPE', [`${KEY},NOPE`, `NOPE,${OTHER}`]],
      [outsiderToken, KEY, [`OX,${KEY}`]],
    ];
    for (const [who, alone, mixes] of cases) {
      const single = await outcome(who, alone);
      expect(single.status).toBe(404);
      expect(single.error.code).toBe('project.not_found');
      for (const mixed of mixes) expect(await outcome(who, mixed)).toEqual(single);
    }
    expect((await get(w.admin, 'issues-per-assignee', { projects: `${KEY},${OTHER}` })).statusCode).toBe(200);
  });
});

describe('issue flow', () => {
  const PP = 'PP';
  const flow = (who: Person, params: Record<string, string>) => report(who, 'issue-flow', params);
  const backdate = async (n: number, created: string, moved: string) => {
    const issue = `(select i.id from issues i join projects p on p.id = i.project_id
      where p.org_id = ${w.repos.ctx.orgId} and p.key = '${PP}' and i.key_number = ${n})`;
    await w.db.execute(`update issues set created_at = '${created}' where id = ${issue}`);
    await w.db.execute(
      `update issue_activity set created_at = '${moved}' where issue_id = ${issue} and field = 'status'`,
    );
  };

  beforeAll(async () => {
    const project = await w.call(w.admin, 'POST', '/v1/projects', { name: 'Partner Portal', key: PP });
    if (project.statusCode !== 201) throw new Error(project.body);
    await w.call(w.admin, 'POST', `/v1/projects/${PP}/members`, {
      username: w.contributor.username,
      role: 'contributor',
    });
    const file = async (who: Person, title: string) => {
      const res = await w.call(who, 'POST', '/v1/issues', { project: PP, title, type: 'Bug' });
      if (res.statusCode !== 201) throw new Error(res.body);
    };
    const move = async (who: Person, n: number, status: string) => {
      const res = await w.call(who, 'PATCH', `/v1/issues/${PP}-${n}`, { status });
      if (res.statusCode !== 200) throw new Error(res.body);
    };
    await file(w.contributor, 'Login loops');
    await move(w.admin, 1, 'Fixed');
    await backdate(1, '2026-12-10T05:00:00Z', '2026-12-18T04:30:00Z');
    await file(w.contributor, 'Typo on the invoice');
    await move(w.contributor, 2, "Won't fix");
    await backdate(2, '2026-12-11T05:00:00Z', '2026-12-12T05:00:00Z');
    const sprint = await w.call(w.admin, 'POST', `/v1/projects/${PP}/sprints`, {
      name: 'Sprint 24',
      start_date: '2026-12-07',
      end_date: '2026-12-18',
    });
    if (sprint.statusCode !== 201) throw new Error(sprint.body);
  });

  test('counts each measure per person and period, in the report envelope', async () => {
    const data = await flow(w.admin, { projects: PP, from: '2026-12-07', to: '2026-12-18' });
    expect(() => IssueFlowReportSchema.parse(data)).not.toThrow();
    expect(data.interval).toBe('day');
    expect(data.buckets).toHaveLength(12);
    expect(data.measures.map((m: { name: string }) => m.name)).toEqual(['Opened', 'Closed', 'Rejected', 'Reopened']);
    expect(data.measures[1].rules[0]).toMatchObject({ projects: [PP], into: ['Fixed', 'Closed'], from: null });
    expect(
      data.rows.map((r: { member: { username: string }; counts: number[] }) => [r.member.username, r.counts]),
    ).toEqual([
      [w.admin.username, [0, 1, 0, 0]],
      [w.contributor.username, [2, 0, 1, 0]],
    ]);
    expect(data.totals.counts).toEqual([2, 1, 1, 0]);
    expect(data.measures[1].series[11]).toBe(1);
    expect(data.empty).toBeNull();
    expect(data.unrecognised).toEqual({ count: 0, statuses: [] });
  });

  test('each project counts under its own measure when the merged order differs from its own', async () => {
    const created = await w.call(w.admin, 'POST', '/v1/projects', { name: 'Alpha Apps', key: 'AA' });
    if (created.statusCode !== 201) throw new Error(created.body);
    const setup = await w.call(w.admin, 'PUT', '/v1/projects/AA/issue-flow', {
      measures: [
        { name: 'Closed', color: 'green', event: 'status', into: ['Closed'], credit: { kind: 'actor' } },
        { name: 'Opened', color: 'blue', event: 'created', credit: { kind: 'created_by' } },
      ],
    });
    if (setup.statusCode !== 200) throw new Error(setup.body);
    const data = await flow(w.admin, { projects: `${PP},AA`, from: '2026-12-07', to: '2026-12-18' });
    expect(data.measures.map((m: { name: string }) => m.name)).toEqual(['Closed', 'Opened', 'Rejected', 'Reopened']);
    expect(data.measures[0].rules.map((r: { projects: string[] }) => r.projects)).toEqual([['AA'], [PP]]);
    expect(data.totals.counts).toEqual([1, 2, 1, 0]);
    expect(
      data.rows.map((r: { member: { username: string }; counts: number[] }) => [r.member.username, r.counts]),
    ).toEqual([
      [w.admin.username, [1, 0, 0, 0]],
      [w.contributor.username, [0, 2, 1, 0]],
    ]);
  });

  test('a sprint gives the period', async () => {
    const prefixed = await flow(w.admin, { sprint: `${PP}/Sprint 24` });
    expect(prefixed.scope.period).toEqual({ from: '2026-12-07', to: '2026-12-18' });
    const named = await flow(w.admin, { projects: PP, sprint: 'Sprint 24' });
    expect(named.totals.counts).toEqual([2, 1, 1, 0]);
    const both = await get(w.admin, 'issue-flow', { projects: PP, sprint: 'Sprint 24', period: 'This week' });
    expect(both.statusCode).toBe(400);
    expect(both.json().error.code).toBe('report.issue_flow.sprint_and_period');
    const unknown = await get(w.admin, 'issue-flow', { sprint: 'Sprint 24' });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json().error.valid_values).toContain(`${PP}/Sprint 24`);
  });

  test('refuses a period past 366 days and an unknown person', async () => {
    const long = await get(w.admin, 'issue-flow', { projects: PP, from: '2026-01-01', to: '2027-01-02' });
    expect(long.statusCode).toBe(400);
    expect(long.json().error.code).toBe('report.period_too_long');
    const ghost = await get(w.admin, 'issue-flow', { projects: PP, users: `${w.contributor.username},ghost` });
    expect(ghost.statusCode).toBe(400);
    expect(ghost.json().error.code).toBe('report.unknown_user');
  });

  test('named people get a row even with nothing recorded', async () => {
    const data = await flow(w.admin, {
      projects: PP,
      from: '2026-12-07',
      to: '2026-12-18',
      users: `${w.observer.username},${w.contributor.username}`,
    });
    expect(
      data.rows.map((r: { member: { username: string }; counts: number[] }) => [r.member.username, r.counts]),
    ).toEqual([
      [w.contributor.username, [2, 0, 1, 0]],
      [w.observer.username, [0, 0, 0, 0]],
    ]);
    expect(data.totals.counts).toEqual([2, 0, 1, 0]);
  });

  test('a period with nothing says so', async () => {
    const data = await flow(w.admin, { projects: PP, period: '2026-01' });
    expect(data.empty.reason).toBe('no_flow');
    expect(data.empty.message).toContain('between');
    expect(data.rows).toEqual([]);
    const day = await flow(w.admin, { projects: PP, from: '2026-01-05', to: '2026-01-05' });
    expect(day.empty.message).toContain('on 5 Jan 2026');
    expect(day.empty.message).not.toContain('between');
  });

  test('named people keep their rows of zeros when nothing happened', async () => {
    const data = await flow(w.admin, {
      projects: PP,
      period: '2026-01',
      users: `${w.observer.username},${w.contributor.username}`,
    });
    expect(data.empty).toBeNull();
    expect(
      data.rows.map((r: { member: { username: string }; counts: number[] }) => [r.member.username, r.counts]),
    ).toEqual([
      [w.contributor.username, [0, 0, 0, 0]],
      [w.observer.username, [0, 0, 0, 0]],
    ]);
  });

  test('a period whose every move is unrecognised is not empty, so the note can name them', async () => {
    const created = await w.call(w.admin, 'POST', '/v1/projects', { name: 'Unknown Units', key: 'UN' });
    if (created.statusCode !== 201) throw new Error(created.body);
    const issue = await w.call(w.admin, 'POST', '/v1/issues', { project: 'UN', title: 'Renamed away', type: 'Bug' });
    if (issue.statusCode !== 201) throw new Error(issue.body);
    expect((await w.call(w.admin, 'PATCH', '/v1/issues/UN-1', { status: 'Fixed' })).statusCode).toBe(200);
    const row = `(select i.id from issues i join projects p on p.id = i.project_id
      where p.org_id = ${w.repos.ctx.orgId} and p.key = 'UN' and i.key_number = 1)`;
    await w.db.execute(`update issues set created_at = '2026-10-01T05:00:00Z' where id = ${row}`);
    await w.db.execute(
      `update issue_activity set created_at = '2026-11-10T05:00:00Z' where issue_id = ${row} and field = 'status'`,
    );
    const renamed = await w.call(w.admin, 'PATCH', '/v1/projects/UN/statuses/Fixed', { name: 'Mended' });
    expect(renamed.statusCode).toBe(200);
    const data = await flow(w.admin, { projects: 'UN', period: '2026-11' });
    expect(data.totals.counts.every((n: number) => n === 0)).toBe(true);
    expect(data.unrecognised).toEqual({ count: 1, statuses: ['Fixed'] });
    expect(data.empty).toBeNull();
  });

  test('an active sprint started ahead of its start date runs from the day it started', async () => {
    const created = await w.call(w.admin, 'POST', '/v1/projects', { name: 'Sprint Forward', key: 'SF' });
    if (created.statusCode !== 201) throw new Error(created.body);
    const today: string = (await flow(w.admin, { projects: 'SF', period: 'today' })).scope.period.from;
    const planned = addCalendarDays(today, 10);
    const sprint = await w.call(w.admin, 'POST', '/v1/projects/SF/sprints', {
      name: 'Early',
      start_date: planned,
      end_date: addCalendarDays(today, 20),
    });
    if (sprint.statusCode !== 201) throw new Error(sprint.body);
    const started = await w.call(w.admin, 'POST', '/v1/projects/SF/sprints/Early/start', { start_date: planned });
    expect(started.statusCode).toBe(200);
    const data = await flow(w.admin, { sprint: 'SF/Early' });
    expect(data.scope.period).toEqual({ from: today, to: today });
  });

  test('results are cached until a status change moves the data version', async () => {
    const created = await w.call(w.admin, 'POST', '/v1/issues', { project: PP, title: 'Fresh', type: 'Bug' });
    const key = created.json().data.key as string;
    const before = await flow(w.admin, { projects: PP, period: 'today' });
    const again = await flow(w.admin, { projects: PP, period: 'today' });
    expect(again.generated_at).toBe(before.generated_at);
    expect((await w.call(w.admin, 'PATCH', `/v1/issues/${key}`, { status: 'Closed' })).statusCode).toBe(200);
    const after = await flow(w.admin, { projects: PP, period: 'today' });
    expect(after.totals.counts[1]).toBe(before.totals.counts[1] + 1);
  });

  describe('drill-down and CSV', () => {
    const WINDOW = { projects: PP, from: '2026-12-07', to: '2026-12-18' };
    const events = (who: Person, params: Record<string, string>) =>
      w.call(who, 'GET', `/v1/reports/issue-flow/events?${new URLSearchParams({ ...WINDOW, ...params })}`);

    test('lists the events behind a cell, newest first, in the envelope', async () => {
      const res = await events(w.admin, { measure: 'Closed', credited: w.admin.username });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(() => z.array(IssueFlowEventSchema).parse(body.data)).not.toThrow();
      expect(body.data).toHaveLength(1);
      expect(body.data[0]).toMatchObject({
        issue: { key: `${PP}-1`, title: 'Login loops' },
        measure: 'Closed',
        from: 'Open',
        to: 'Fixed',
      });
      expect(body.meta.pagination).toMatchObject({ total: 1, limit: 50, offset: 0, has_more: false });
      const opened = (await events(w.admin, { measure: 'Opened' })).json().data;
      expect(opened.map((e: { issue: { key: string } }) => e.issue.key)).toEqual([`${PP}-2`, `${PP}-1`]);
    });

    test('system and none are credited rows, and a bucket narrows', async () => {
      const system = await events(w.admin, { measure: 'Opened', credited: 'system' });
      expect(system.statusCode).toBe(200);
      expect(system.json().data).toEqual([]);
      const member = await events(w.admin, { measure: 'Opened', credited: '@system' });
      expect(member.statusCode).toBe(400);
      expect(member.json().error.code).toBe('report.unknown_user');
      const handle = await events(w.admin, { measure: 'Closed', credited: `@${w.admin.username}` });
      expect(handle.json().data).toHaveLength(1);
      const none = await events(w.admin, { measure: 'Closed', credited: 'none' });
      expect(none.statusCode).toBe(200);
      expect(none.json().data).toEqual([]);
      const day = await events(w.admin, { measure: 'Closed', bucket: '2026-12-18' });
      expect(day.json().data).toHaveLength(1);
      const other = await events(w.admin, { measure: 'Closed', bucket: '2026-12-17' });
      expect(other.json().data).toEqual([]);
    });

    test('an unknown measure or person is a 400 with the valid values', async () => {
      const measure = await events(w.admin, { measure: 'Shipped' });
      expect(measure.statusCode).toBe(400);
      expect(measure.json().error.code).toBe('report.issue_flow.unknown_measure');
      expect(measure.json().error.valid_values).toEqual(['Opened', 'Closed', 'Rejected', 'Reopened']);
      const person = await events(w.admin, { measure: 'Closed', credited: 'ghost' });
      expect(person.statusCode).toBe(400);
      expect(person.json().error.code).toBe('report.unknown_user');
    });

    test('a people filter keeps the drill-down to those people', async () => {
      const mine = await events(w.admin, { measure: 'Opened', users: w.contributor.username });
      expect(mine.json().data).toHaveLength(2);
      const theirs = await events(w.admin, { measure: 'Opened', users: w.admin.username });
      expect(theirs.json().data).toEqual([]);
      expect(theirs.json().meta.pagination.total).toBe(0);
    });

    test('a caller cannot see events in a project they cannot read', async () => {
      expect((await events(restricted, { measure: 'Opened' })).statusCode).toBe(404);
      const unscoped = await events(restricted, { measure: 'Opened', projects: KEY });
      expect(unscoped.statusCode).toBe(200);
      expect(unscoped.json().data.every((e: { issue: { key: string } }) => !e.issue.key.startsWith(`${PP}-`))).toBe(
        true,
      );
      expect((await events(w.outsider, { measure: 'Opened' })).statusCode).toBe(404);
    });

    test('the CSV has a column per measure, rate columns, and a Total row', async () => {
      const rows = await csv(w.admin, 'issue-flow', WINDOW);
      expect(rows[0]).toEqual(['user', 'username', 'opened', 'closed', 'rejected', 'reopened']);
      expect(rows.slice(1).map(r => r.slice(1))).toEqual([
        [w.admin.username, '0', '1', '0', '0'],
        [w.contributor.username, '2', '0', '1', '0'],
        ['', '2', '1', '1', '0'],
      ]);
      expect(rows.at(-1)![0]).toBe('Total');
    });

    test('a rated measure adds its _count, _of and _rate, and a formula-leading name is not left leading', async () => {
      const created = await w.call(w.admin, 'POST', '/v1/projects', { name: 'Rate Room', key: 'RR' });
      if (created.statusCode !== 201) throw new Error(created.body);
      await w.call(w.admin, 'POST', '/v1/projects/RR/members', {
        username: w.contributor.username,
        role: 'contributor',
      });
      const setup = await w.call(w.admin, 'PUT', '/v1/projects/RR/issue-flow', {
        measures: [
          { name: 'Opened', color: 'blue', event: 'created', credit: { kind: 'created_by' } },
          {
            name: '=Rejected',
            color: 'red',
            event: 'status',
            into: ["Won't fix"],
            credit: { kind: 'actor' },
            show_rate: true,
          },
        ],
      });
      if (setup.statusCode !== 200) throw new Error(setup.body);
      for (const title of ['Crash on save', 'Slow search']) {
        const res = await w.call(w.admin, 'POST', '/v1/issues', { project: 'RR', title, type: 'Bug' });
        if (res.statusCode !== 201) throw new Error(res.body);
      }
      expect((await w.call(w.contributor, 'PATCH', '/v1/issues/RR-1', { status: "Won't fix" })).statusCode).toBe(200);
      const rows = await csv(w.admin, 'issue-flow', { projects: 'RR', period: 'today' });
      expect(rows[0]).toEqual([
        'user',
        'username',
        'opened',
        'rejected',
        'rejected_count',
        'rejected_of',
        'rejected_rate',
      ]);
      const byUser = new Map(rows.slice(1).map(r => [r[1] || r[0], r.slice(2)]));
      expect(byUser.get(w.admin.username)).toEqual(['2', '0', '1', '2', '50']);
      expect(byUser.get(w.contributor.username)).toEqual(['0', '1', '', '', '']);
      expect(byUser.get('Total')).toEqual(['2', '1', '1', '2', '50']);
      expect(rows.flat().every(cell => !/^[=+\-@]/.test(cell))).toBe(true);
    });
  });
});

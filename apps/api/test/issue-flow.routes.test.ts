import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import type { Analytics } from '@nothingleft/analytics';
import { issueWorld, type IssueWorld } from './issue-world.ts';

setDefaultTimeout(120_000);

const captured: { name: string; props: Record<string, unknown> }[] = [];
const analytics: Analytics = {
  capture: (name, props) => void captured.push({ name, props: props as Record<string, unknown> }),
  captureException: () => {},
  shutdown: async () => {},
};

let w: IssueWorld;
const KEY = 'FLW';
const url = `/v1/projects/${KEY}/issue-flow`;

const ownerSetup = {
  measures: [
    { name: 'Opened', color: 'blue', event: 'created', credit: { kind: 'created_by' } },
    { name: 'Closed', color: 'green', event: 'status', into: ['Fixed', 'Closed'], credit: { kind: 'actor' } },
    {
      name: 'Rejected',
      color: 'gray',
      event: 'status',
      into: ['Duplicate', "Can't Reproduce"],
      credit: { kind: 'created_by' },
      show_rate: true,
    },
    {
      name: 'Test failed',
      color: 'red',
      event: 'status',
      into: ['Reopen'],
      from: ['Fixed', 'Closed'],
      credit: { kind: 'actor' },
    },
  ],
};

beforeAll(async () => {
  w = await issueWorld(KEY, { analytics });
  await w.call(w.admin, 'POST', `/v1/projects/${KEY}/statuses`, { name: 'Reopen', category: 'unstarted' });
  await w.call(w.admin, 'POST', `/v1/projects/${KEY}/statuses`, { name: 'Rejected', category: 'cancelled' });
  for (const field of [
    { name: 'QA', type: 'user' },
    { name: 'Notes', type: 'text' },
  ]) {
    const res = await w.call(w.admin, 'POST', `/v1/projects/${KEY}/custom-fields`, field);
    if (res.statusCode !== 201) throw new Error(res.body);
  }
});

afterAll(async () => {
  await w.close();
});

describe('reading the setup', () => {
  test('an untouched project answers the four defaults, readable by every member', async () => {
    const res = await w.call(w.observer, 'GET', url);
    expect(res.statusCode).toBe(200);
    const setup = res.json().data;
    expect(setup).toMatchObject({ project: { key: KEY, name: 'Acme Web' }, is_default: true, can_edit: false });
    expect(setup.measures.map((m: { name: string }) => m.name)).toEqual(['Opened', 'Closed', 'Rejected', 'Reopened']);
    expect(setup.measures[1]).toEqual({
      name: 'Closed',
      color: 'green',
      event: 'status',
      into: ['Fixed', 'Closed'],
      from: null,
      credit: { kind: 'actor', field: null },
      show_rate: false,
    });
    expect(setup.statuses[0]).toEqual({ name: 'Submitted', category: 'backlog', color: 'gray-1' });
    expect(setup.person_fields).toEqual([{ slug: 'qa', name: 'QA', type: 'user' }]);

    expect((await w.call(w.contributor, 'GET', url)).statusCode).toBe(200);
    expect((await w.call(w.admin, 'GET', url)).json().data.can_edit).toBe(true);
    expect((await w.call(w.outsider, 'GET', url)).statusCode).toBe(404);
  });
});

describe('saving the setup', () => {
  test("the owner's setup round-trips, logs a schema change and is captured", async () => {
    captured.length = 0;
    const res = await w.call(w.projectAdmin, 'PUT', url, {
      measures: ownerSetup.measures.map(m =>
        m.name === 'Rejected' ? { ...m, into: ['Rejected', 'Duplicate', "Can't Reproduce"] } : m,
      ),
    });
    expect(res.statusCode).toBe(200);
    const setup = res.json().data;
    expect(setup.is_default).toBe(false);
    expect(setup.measures.map((m: { name: string }) => m.name)).toEqual([
      'Opened',
      'Closed',
      'Rejected',
      'Test failed',
    ]);
    expect(setup.measures[2]).toEqual({
      name: 'Rejected',
      color: 'gray',
      event: 'status',
      into: ["Can't Reproduce", 'Duplicate', 'Rejected'],
      from: null,
      credit: { kind: 'created_by', field: null },
      show_rate: true,
    });
    expect(setup.measures[3]).toMatchObject({ into: ['Reopen'], from: ['Fixed', 'Closed'] });
    expect((await w.call(w.observer, 'GET', url)).json().data).toEqual({ ...setup, can_edit: false });

    expect(captured.filter(c => c.name === 'issue_flow_setup_saved').map(c => c.props)).toEqual([
      { via: 'session', measure_count: 4, reset: false },
    ]);
    const activity = (await w.call(w.admin, 'GET', `/v1/organizations/${w.slug}/activity`)).json().data as {
      kind: string;
      new_value: { table?: string; action?: string; measures?: unknown[] } | null;
    }[];
    const row = activity.find(a => a.kind === 'schema_changed' && a.new_value?.table === 'issue_flow_measures');
    expect(row?.new_value).toMatchObject({ project_key: KEY, action: 'updated' });
    expect(row?.new_value?.measures).toHaveLength(4);
  });

  test('a person field credits; a field holding no people does not', async () => {
    const qa = {
      measures: [
        { name: 'Verified', color: 'teal', event: 'status', into: ['Closed'], credit: { kind: 'field', field: 'qa' } },
      ],
    };
    const ok = await w.call(w.admin, 'PUT', url, qa);
    expect(ok.statusCode).toBe(200);
    expect(ok.json().data.measures[0].credit).toEqual({ kind: 'field', field: { slug: 'qa', name: 'QA' } });

    const text = await w.call(w.admin, 'PUT', url, {
      measures: [{ ...qa.measures[0], credit: { kind: 'field', field: 'notes' } }],
    });
    expect(text.statusCode).toBe(400);
    expect(text.json().error).toMatchObject({
      code: 'issue_flow.field_not_person',
      field: 'measures.0.credit.field',
      valid_values: ['qa'],
    });

    const missing = await w.call(w.admin, 'PUT', url, {
      measures: [{ ...qa.measures[0], credit: { kind: 'field', field: 'nobody' } }],
    });
    expect(missing.json().error).toMatchObject({ code: 'issue_flow.unknown_field', valid_values: ['qa'] });
  });

  test('deleting the credited field is refused until the measure changes', async () => {
    await w.call(w.admin, 'PUT', url, {
      measures: [
        { name: 'Verified', color: 'teal', event: 'status', into: ['Closed'], credit: { kind: 'field', field: 'qa' } },
      ],
    });
    const refused = await w.call(w.admin, 'DELETE', `/v1/projects/${KEY}/custom-fields/qa`);
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error).toMatchObject({ code: 'custom_field.used_by_issue_flow' });
    expect(refused.json().error.message).toContain('Verified');
  });

  test('an unknown status lists the valid ones', async () => {
    const res = await w.call(w.admin, 'PUT', url, {
      measures: [{ name: 'Closed', color: 'green', event: 'status', into: ['Shipped'], credit: { kind: 'actor' } }],
    });
    expect(res.statusCode).toBe(400);
    const error = res.json().error;
    expect(error).toMatchObject({ code: 'issue_flow.unknown_status', field: 'measures.0.into' });
    expect(error.valid_values).toContain('Fixed');
    expect(error.valid_values).toContain('Reopen');
  });

  test('list-wide rules answer their own codes', async () => {
    const closed = { name: 'Closed', color: 'green', event: 'status', into: ['Closed'], credit: { kind: 'actor' } };
    const opened = { name: 'Opened', color: 'blue', event: 'created', credit: { kind: 'created_by' } };
    const cases: [object[], string, string][] = [
      [[closed, { ...closed, name: 'CLOSED' }], 'issue_flow.name_taken', 'measures.1.name'],
      [[opened, { ...opened, name: 'Filed' }], 'issue_flow.two_created', 'measures.1.event'],
      [[closed, { ...closed, name: 'Rate', show_rate: true }], 'issue_flow.rate_needs_created', 'measures.1.show_rate'],
    ];
    for (const [measures, code, field] of cases) {
      const res = await w.call(w.admin, 'PUT', url, { measures });
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toMatchObject({ code, field });
    }
    const shape = await w.call(w.admin, 'PUT', url, { measures: [{ ...closed, into: [] }] });
    expect(shape.json().error).toMatchObject({ code: 'validation_failed' });
  });

  test('DELETE resets to the defaults', async () => {
    captured.length = 0;
    await w.call(w.admin, 'PUT', url, ownerSetup);
    const res = await w.call(w.admin, 'DELETE', url);
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toMatchObject({ is_default: true });
    expect(res.json().data.measures.map((m: { name: string }) => m.name)).toEqual([
      'Opened',
      'Closed',
      'Rejected',
      'Reopened',
    ]);
    expect(res.json().data.measures[2].into).toEqual([
      "Can't Reproduce",
      'Duplicate',
      "Won't fix",
      'Obsolete',
      'Rejected',
    ]);
    expect(captured.filter(c => c.name === 'issue_flow_setup_saved').at(-1)?.props).toEqual({
      via: 'session',
      measure_count: 4,
      reset: true,
    });
    expect((await w.call(w.admin, 'DELETE', `/v1/projects/${KEY}/custom-fields/qa`)).statusCode).toBe(200);
  });

  test('a contributor or observer may read but not change it', async () => {
    for (const who of [w.contributor, w.observer]) {
      expect((await w.call(who, 'PUT', url, ownerSetup)).statusCode).toBe(403);
      expect((await w.call(who, 'DELETE', url)).statusCode).toBe(403);
      expect((await w.call(who, 'GET', url)).statusCode).toBe(200);
    }
  });

  test('deleting the last from status of a measure leaves it counting nothing', async () => {
    await w.call(w.admin, 'POST', `/v1/projects/${KEY}/statuses`, { name: 'Verified', category: 'done' });
    const saved = await w.call(w.admin, 'PUT', url, {
      measures: [
        {
          name: 'Verify failed',
          color: 'red',
          event: 'status',
          into: ['Reopen'],
          from: ['Verified'],
          credit: { kind: 'actor' },
        },
        {
          name: 'Test failed',
          color: 'orange',
          event: 'status',
          into: ['Reopen'],
          from: ['Fixed', 'Verified'],
          credit: { kind: 'actor' },
        },
      ],
    });
    expect(saved.statusCode).toBe(200);
    expect((await w.call(w.admin, 'DELETE', `/v1/projects/${KEY}/statuses/Verified`)).statusCode).toBe(200);
    const measures = (await w.call(w.admin, 'GET', url)).json().data.measures;
    expect(measures[0]).toMatchObject({ name: 'Verify failed', into: [], from: null });
    expect(measures[1]).toMatchObject({ name: 'Test failed', into: ['Reopen'], from: ['Fixed'] });
  });

  test('an archived project is read-only', async () => {
    expect((await w.call(w.admin, 'POST', `/v1/projects/${KEY}/archive`)).statusCode).toBe(200);
    const put = await w.call(w.admin, 'PUT', url, ownerSetup);
    expect(put.statusCode).toBe(409);
    expect(put.json().error.code).toBe('project.archived');
    expect((await w.call(w.admin, 'DELETE', url)).json().error.code).toBe('project.archived');
    expect((await w.call(w.admin, 'GET', url)).json().data.can_edit).toBe(false);
    await w.call(w.admin, 'POST', `/v1/projects/${KEY}/unarchive`);
  });
});

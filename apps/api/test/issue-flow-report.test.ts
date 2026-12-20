import { describe, expect, test } from 'bun:test';
import type { MemberRef } from '@nothingleft/types';
import { FLOW_NONE, FLOW_SYSTEM } from '@nothingleft/db';
import {
  assembleFlow,
  defaultFlowInterval,
  flowBuckets,
  type FlowAssembly,
  type FlowMeasureHead,
} from '@services/issue-flow-report';

const member = (username: string, name: string): MemberRef => ({
  username,
  name,
  avatar_url: null,
  former_member: false,
  deactivated: false,
});

const head = (over: Partial<FlowMeasureHead> & Pick<FlowMeasureHead, 'name'>): FlowMeasureHead => ({
  color: 'green',
  event: 'status',
  counts: 'moves',
  multi_valued: false,
  rules: [],
  show_rate: false,
  empty_rule: false,
  ...over,
});

const DAYS = flowBuckets('2026-12-07', '2026-12-18', 'day', 1);

const input = (over: Partial<FlowAssembly> = {}): FlowAssembly => ({
  measures: [
    head({ name: 'Opened', color: 'blue', event: 'created', counts: 'issues' }),
    head({ name: 'Closed' }),
    head({ name: 'Rejected', color: 'gray', show_rate: true }),
  ],
  buckets: DAYS,
  counts: [],
  distinct: [],
  rates: { rows: [], totals: [] },
  people: new Map([
    ['casey', member('Casey', 'Casey Lee')],
    ['ravi', member('ravi', 'Ravi Rao')],
    ['alex', member('alex', 'Alex Kim')],
  ]),
  named: null,
  labels: { system: 'System', none: 'Unassigned' },
  ...over,
});

describe('flowBuckets', () => {
  test('a day each for 7–18 Dec', () => {
    expect(DAYS).toHaveLength(12);
    expect(DAYS[0]).toEqual({ from: '2026-12-07', to: '2026-12-07' });
    expect(DAYS.at(-1)).toEqual({ from: '2026-12-18', to: '2026-12-18' });
  });

  test('weeks start on the organisation’s day and are clipped to the period', () => {
    expect(flowBuckets('2026-12-07', '2026-12-18', 'week', 1)).toEqual([
      { from: '2026-12-07', to: '2026-12-13' },
      { from: '2026-12-14', to: '2026-12-18' },
    ]);
    expect(flowBuckets('2026-12-07', '2026-12-18', 'week', 0)).toEqual([
      { from: '2026-12-07', to: '2026-12-12' },
      { from: '2026-12-13', to: '2026-12-18' },
    ]);
  });

  test('months start on day 1, clipped', () => {
    expect(flowBuckets('2026-11-28', '2026-12-03', 'month', 1)).toEqual([
      { from: '2026-11-28', to: '2026-11-30' },
      { from: '2026-12-01', to: '2026-12-03' },
    ]);
  });
});

describe('defaultFlowInterval', () => {
  test('day up to 31 days, week up to 183, else month', () => {
    expect(defaultFlowInterval('2026-12-01', '2026-12-31')).toBe('day');
    expect(defaultFlowInterval('2026-12-01', '2027-01-01')).toBe('week');
    expect(defaultFlowInterval('2026-01-01', '2026-07-02')).toBe('week');
    expect(defaultFlowInterval('2026-01-01', '2026-07-03')).toBe('month');
  });
});

describe('assembleFlow', () => {
  test('rows sort by name, System and the no-value row last', () => {
    const out = assembleFlow(
      input({
        counts: [
          { measure: 1, credit: FLOW_NONE, bucket: '2026-12-08', moves: 1 },
          { measure: 1, credit: FLOW_SYSTEM, bucket: '2026-12-08', moves: 2 },
          { measure: 1, credit: 'ravi', bucket: '2026-12-08', moves: 1 },
          { measure: 1, credit: 'ravi', bucket: '2026-12-09', moves: 2 },
          { measure: 0, credit: 'casey', bucket: '2026-12-09', moves: 4 },
        ],
      }),
    );
    expect(out.rows.map(r => [r.kind, r.label, r.member?.username ?? null, r.counts])).toEqual([
      ['person', 'Casey Lee', 'Casey', [4, 0, 0]],
      ['person', 'Ravi Rao', 'ravi', [0, 3, 0]],
      ['system', 'System', null, [0, 2, 0]],
      ['none', 'Unassigned', null, [0, 1, 0]],
    ]);
    expect(out.truncated).toBe(false);
  });

  test('named people with nothing get zero rows, and no System or no-value row', () => {
    const out = assembleFlow(
      input({
        named: ['alex', 'ravi'],
        counts: [
          { measure: 1, credit: 'ravi', bucket: '2026-12-08', moves: 1 },
          { measure: 1, credit: FLOW_SYSTEM, bucket: '2026-12-08', moves: 2 },
        ],
      }),
    );
    expect(out.rows.map(r => [r.label, r.counts])).toEqual([
      ['Alex Kim', [0, 0, 0]],
      ['Ravi Rao', [0, 1, 0]],
    ]);
  });

  test('rates only for show_rate measures, share to a whole percent', () => {
    const out = assembleFlow(
      input({
        counts: [{ measure: 0, credit: 'casey', bucket: '2026-12-09', moves: 18 }],
        rates: {
          rows: [{ measure: 2, credit: 'casey', of: 18, count: 5 }],
          totals: [{ measure: 2, of: 18, count: 5 }],
        },
      }),
    );
    expect(out.rows[0]!.rates).toEqual([null, null, { of: 18, count: 5, share: 28 }]);
    expect(out.totals.rates).toEqual([null, null, { of: 18, count: 5, share: 28 }]);
  });

  test('a person known only from a rate still gets a row, with a zero rate when nothing was filed', () => {
    const out = assembleFlow(
      input({
        counts: [{ measure: 2, credit: 'ravi', bucket: '2026-12-09', moves: 1 }],
        rates: { rows: [], totals: [] },
      }),
    );
    expect(out.rows[0]!.rates[2]).toEqual({ of: 0, count: 0, share: 0 });
    expect(out.totals.rates[2]).toEqual({ of: 0, count: 0, share: 0 });
  });

  test('totals and series use distinct events, not the column sum', () => {
    const out = assembleFlow(
      input({
        measures: [head({ name: 'Closed', multi_valued: true })],
        counts: [
          { measure: 0, credit: 'casey', bucket: '2026-12-08', moves: 1 },
          { measure: 0, credit: 'ravi', bucket: '2026-12-08', moves: 1 },
        ],
        distinct: [
          { measure: 0, bucket: '2026-12-08', issues: 1, events: 1 },
          { measure: 0, bucket: null, issues: 1, events: 1 },
        ],
      }),
    );
    expect(out.rows.map(r => r.counts)).toEqual([[1], [1]]);
    expect(out.totals.counts).toEqual([1]);
    expect(out.measures[0]).toMatchObject({ total: 1, distinct_issues: 1, multi_valued: true });
    expect(out.measures[0]!.series).toEqual([0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  });

  test('a person no longer in the organisation still shows by username', () => {
    const out = assembleFlow(input({ counts: [{ measure: 1, credit: 'gone', bucket: '2026-12-08', moves: 1 }] }));
    expect(out.rows[0]).toMatchObject({
      kind: 'person',
      label: 'gone',
      member: { username: 'gone', former_member: true },
    });
  });
});

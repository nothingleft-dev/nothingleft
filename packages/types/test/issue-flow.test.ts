import { describe, expect, test } from 'bun:test';
import { IssueFlowQuerySchema, PutIssueFlowSetupSchema } from '../src/index.ts';

const opened = { name: 'Opened', color: 'blue', event: 'created', credit: { kind: 'created_by' } };
const closed = { name: 'Closed', color: 'green', event: 'status', into: ['Done'], credit: { kind: 'actor' } };
const rejected = { name: 'Rejected', color: 'gray', event: 'status', into: ['Cancelled'], credit: { kind: 'actor' } };
const reopened = {
  name: 'Reopened',
  color: 'orange',
  event: 'status',
  into: ['Todo'],
  from: ['Done'],
  credit: { kind: 'actor' },
};
const parse = (measures: unknown[]) => PutIssueFlowSetupSchema.safeParse({ measures });

describe('PutIssueFlowSetupSchema', () => {
  test('accepts the four defaults', () => {
    const r = parse([opened, closed, rejected, reopened]);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.measures[1]?.show_rate).toBe(false);
  });

  test('rejects two created measures', () => {
    expect(parse([opened, { ...opened, name: 'Filed' }]).success).toBe(false);
  });

  test('rejects a status measure with no into', () => {
    expect(parse([{ ...closed, into: [] }]).success).toBe(false);
  });

  test('rejects duplicate names ignoring case', () => {
    expect(parse([closed, { ...rejected, name: 'closed' }]).success).toBe(false);
  });

  test('rejects nine measures', () => {
    const nine = Array.from({ length: 9 }, (_, i) => ({ ...closed, name: `M${i}` }));
    expect(parse(nine).success).toBe(false);
    expect(parse(nine.slice(0, 8)).success).toBe(true);
  });

  test('rejects an empty list', () => {
    expect(parse([]).success).toBe(false);
  });

  test('field credit needs a field, and only field credit takes one', () => {
    expect(parse([{ ...closed, credit: { kind: 'field' } }]).success).toBe(false);
    expect(parse([{ ...closed, credit: { kind: 'field', field: 'owner' } }]).success).toBe(true);
    expect(parse([{ ...closed, credit: { kind: 'actor', field: 'owner' } }]).success).toBe(false);
  });

  test('rejects show_rate on a created measure', () => {
    expect(parse([{ ...opened, show_rate: true }]).success).toBe(false);
  });

  test('rejects into or from on a created measure', () => {
    expect(parse([{ ...opened, into: ['Done'] }]).success).toBe(false);
    expect(parse([{ ...opened, from: ['Done'] }]).success).toBe(false);
  });
});

describe('IssueFlowQuerySchema', () => {
  test('reads users, sprint and interval', () => {
    const r = IssueFlowQuerySchema.parse({ users: 'me, casey', sprint: 'PROJ/Sprint 24', interval: 'week' });
    expect(r.users).toEqual(['me', 'casey']);
    expect(r.interval).toBe('week');
  });

  test('rejects an unknown interval', () => {
    expect(IssueFlowQuerySchema.safeParse({ interval: 'year' }).success).toBe(false);
  });
});

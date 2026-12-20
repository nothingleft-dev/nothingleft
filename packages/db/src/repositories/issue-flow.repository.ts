import { and, asc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { Query } from '@nothingleft/query';
import { RESOLVED_STATUS_CATEGORIES, type IssueFlowCreditKind, type IssueFlowInterval } from '@nothingleft/types';
import type { Queryable } from '../client.ts';
import {
  issue_flow_measure_statuses,
  issue_flow_measures,
  issues,
  type IssueFlowMeasureRow,
  type IssueFlowMeasureStatusRow,
} from '../schema/index.ts';
import { issueGroupSource } from '../search/issue-groups.ts';
import { issueSearch } from '../search/issue-query.ts';
import type { TenantContext } from '../tenant-context.ts';
import type { SearchScope } from './issue-search.repository.ts';

export interface IssueFlowMeasureInsert {
  name: string;
  color: string;
  event: 'created' | 'status';
  credit: IssueFlowCreditKind;
  credit_field_id: number | null;
  show_rate: boolean;
  into: readonly number[];
  from: readonly number[];
}

export type FlowCredit =
  { kind: 'actor' } | { kind: 'created_by' } | { kind: 'group'; field: 'assignee' | `custom:${string}` };

/** One project's rule for one merged measure; `into` and `from` are lowercased status names. */
export interface FlowMatcher {
  measure: number;
  projectId: number;
  event: 'created' | 'status';
  into: string[];
  from: string[] | null;
  credit: FlowCredit;
}

/** Calendar days `from`..`to` in `timezone`, bucketed by `interval`. */
export interface FlowWindow {
  from: string;
  to: string;
  timezone: string;
  interval: IssueFlowInterval;
  weekStartsOn: number;
}

/** Every current status name of a project, lowercased. */
export interface KnownStatuses {
  projectId: number;
  names: string[];
}

/** A credit is a lowercased username, `FLOW_NONE` for an empty person field, or `FLOW_SYSTEM`. */
export const FLOW_SYSTEM = '\u0000system';
export const FLOW_NONE = '';

export interface FlowCountRow {
  measure: number;
  credit: string;
  bucket: string;
  moves: number;
}

/** `bucket` null is the whole period. */
export interface FlowDistinctRow {
  measure: number;
  bucket: string | null;
  issues: number;
  events: number;
}

export interface FlowRates {
  rows: { measure: number; credit: string; of: number; count: number }[];
  totals: { measure: number; of: number; count: number }[];
}

export interface FlowEventRow {
  issue_id: number;
  key: string;
  title: string;
  resolved: boolean;
  at: Date;
  from: string | null;
  to: string | null;
  actor_id: number | null;
  credit: string | null;
}

export interface FlowEventFilter {
  measure: number;
  credit?: string | undefined;
  bucket?: string | undefined;
}

type Rows<T> = { rows: T[] };

const num = (v: unknown): number => Number(v ?? 0);
const json = (value: unknown) => sql`${JSON.stringify(value)}::jsonb`;
const textArray = (values: readonly string[]) =>
  values.length === 0
    ? sql`'{}'::text[]`
    : sql`array[${sql.join(
        values.map(v => sql`${v}`),
        sql`, `,
      )}]::text[]`;
const resolvedCategories = sql.join(
  RESOLVED_STATUS_CATEGORIES.map(c => sql`${c}`),
  sql`, `,
);

// SQL text cannot hold the system sentinel's NUL, so the queries carry System as a null credit.
const toCredit = (k: string | null): string => (k === null ? FLOW_SYSTEM : k);

export function issueFlowRepository(db: Queryable) {
  async function reset(ctx: TenantContext, projectId: number): Promise<number> {
    const rows = await db
      .delete(issue_flow_measures)
      .where(and(eq(issue_flow_measures.org_id, ctx.orgId), eq(issue_flow_measures.project_id, projectId)))
      .returning({ id: issue_flow_measures.id });
    return rows.length;
  }

  const compiler = (ctx: TenantContext, scope: SearchScope) => {
    if (ctx.userId === null) throw new Error('a report needs the caller in its TenantContext');
    return issueSearch({ ...scope, orgId: ctx.orgId, userId: ctx.userId });
  };

  const startOf = (window: FlowWindow) => sql`((${window.from})::date::timestamp at time zone ${window.timezone})`;
  const endOf = (window: FlowWindow) => sql`(((${window.to})::date + 1)::timestamp at time zone ${window.timezone})`;

  function bucketOf(window: FlowWindow, at: SQL): SQL {
    const day = sql`((${at}) at time zone ${window.timezone})::date`;
    const start =
      window.interval === 'day'
        ? day
        : window.interval === 'week'
          ? sql`(${day} - ((extract(dow from ${day})::int - ${window.weekStartsOn}::int + 7) % 7))`
          : sql`date_trunc('month', ${day})::date`;
    return sql`greatest(${start}, (${window.from})::date)::text`;
  }

  const matcherRows = (matchers: readonly FlowMatcher[]) =>
    json(
      matchers
        .filter(m => m.event === 'created' || m.into.length > 0)
        .map(m => ({
          measure: m.measure,
          project_id: m.projectId,
          event: m.event,
          into: m.into,
          from: m.from,
          credit: m.credit.kind,
          field: m.credit.kind === 'group' ? m.credit.field : null,
        })),
    );

  function creditSource(ctx: TenantContext, scope: SearchScope, matchers: readonly FlowMatcher[]): SQL {
    const username = (userId: SQL) =>
      sql`coalesce((select lower(om.username) from org_members om where om.org_id = ${ctx.orgId} and om.user_id = ${userId}), '')`;
    const branches: SQL[] = [];
    const kinds = new Set(matchers.map(m => m.credit.kind));
    if (kinds.has('actor')) {
      branches.push(
        sql`select case when e.actor_id is null then null else ${username(sql`e.actor_id`)} end k where e.credit = 'actor'`,
      );
    }
    if (kinds.has('created_by')) {
      branches.push(sql`select ${username(sql`${issues.created_by}`)} k where e.credit = 'created_by'`);
    }
    const fields = new Set(matchers.flatMap(m => (m.credit.kind === 'group' ? [m.credit.field] : [])));
    for (const field of fields) {
      const source = issueGroupSource(compiler(ctx, scope), { ...scope, orgId: ctx.orgId }, field);
      branches.push(
        sql`select coalesce(g.k, '') k from (select 1) one left join lateral ${source} g on true where e.credit = 'group' and e.field = ${field}`,
      );
    }
    if (branches.length === 0) return sql`(select null::text k where false)`;
    return sql`(${sql.join(branches, sql` union all `)})`;
  }

  /**
   * One row per counted event and credited person: `issue_id, ev` (the event), `measure`, `at`,
   * `actor_id`, `old_name`, `new_name`, `project_id`, `k` (the credit; null is System), `bucket`.
   */
  function flowSource(
    ctx: TenantContext,
    scope: SearchScope,
    query: Query,
    window: FlowWindow,
    matchers: readonly FlowMatcher[],
    known: readonly KnownStatuses[],
    credits: readonly string[] | null = null,
  ): SQL {
    const where = compiler(ctx, scope).where(query);
    const inWindow = (at: SQL) => sql`${at} >= ${startOf(window)} and ${at} < ${endOf(window)}`;
    const oldName = sql`lower(a.old_value->>'name')`;
    const newName = sql`lower(a.new_value->>'name')`;
    const named = credits ? sql`and c.k = any(${textArray(credits)})` : sql``;
    return sql`(with m as (
        select * from jsonb_to_recordset(${matcherRows(matchers)}) as m(measure int, project_id bigint, event text, "into" text[], "from" text[], credit text, field text)
      ), known as (
        select * from jsonb_to_recordset(${json(known.map(k => ({ project_id: k.projectId, names: k.names })))}) as known(project_id bigint, names text[])
      ), e as (
        select ${issues.id} as issue_id, 'a' || a.id as ev, m.measure, m.credit, m.field, a.created_at as at, a.actor_id,
          a.old_value->>'name' as old_name, a.new_value->>'name' as new_name
        from ${issues}
        join issue_activity a on a.issue_id = ${issues.id} and a.org_id = ${ctx.orgId}
        join known on known.project_id = ${issues.project_id}
        join m on m.event = 'status' and m.project_id = ${issues.project_id}
        where ${where} and a.kind = 'field_changed' and a.field = 'status' and ${inWindow(sql`a.created_at`)}
          and ${newName} = any(m."into") and ${oldName} <> all(m."into")
          and (m."from" is null or ${oldName} = any(m."from"))
          and ${newName} = any(known.names) and ${oldName} = any(known.names)
        union all
        select ${issues.id}, 'c' || ${issues.id}, m.measure, m.credit, m.field, ${issues.created_at}, ${issues.created_by},
          null, null
        from ${issues}
        join m on m.event = 'created' and m.project_id = ${issues.project_id}
        where ${where} and ${inWindow(sql`${issues.created_at}`)}
      )
      select e.issue_id, e.ev, e.measure, e.at, e.actor_id, e.old_name, e.new_name, ${issues.project_id} as project_id,
        c.k, ${bucketOf(window, sql`e.at`)} as bucket
      from e join ${issues} on ${issues.id} = e.issue_id
      cross join lateral ${creditSource(ctx, scope, matchers)} c
      where true ${named})`;
  }

  return {
    /** Events per measure, credited person and bucket; a multi-valued credit counts the event once per person. */
    async flowCounts(
      ctx: TenantContext,
      scope: SearchScope,
      query: Query,
      window: FlowWindow,
      matchers: readonly FlowMatcher[],
      known: readonly KnownStatuses[],
      credits: readonly string[] | null = null,
    ): Promise<FlowCountRow[]> {
      const result = (await db.execute(sql`select f.measure, f.k, f.bucket, count(*)::int as n
          from ${flowSource(ctx, scope, query, window, matchers, known, credits)} f group by 1, 2, 3`)) as Rows<{
        measure: number;
        k: string | null;
        bucket: string;
        n: number;
      }>;
      return result.rows.map(r => ({
        measure: num(r.measure),
        credit: toCredit(r.k),
        bucket: r.bucket,
        moves: num(r.n),
      }));
    },

    /** Distinct issues and events per measure, per bucket and for the whole period. */
    async flowDistinct(
      ctx: TenantContext,
      scope: SearchScope,
      query: Query,
      window: FlowWindow,
      matchers: readonly FlowMatcher[],
      known: readonly KnownStatuses[],
      credits: readonly string[] | null = null,
    ): Promise<FlowDistinctRow[]> {
      const result = (await db.execute(sql`select f.measure, f.bucket, grouping(f.bucket) as whole,
          count(distinct f.issue_id)::int as issues, count(distinct f.ev)::int as events
          from ${flowSource(ctx, scope, query, window, matchers, known, credits)} f
          group by grouping sets ((f.measure, f.bucket), (f.measure))`)) as Rows<{
        measure: number;
        bucket: string | null;
        whole: number;
        issues: number;
        events: number;
      }>;
      return result.rows.map(r => ({
        measure: num(r.measure),
        bucket: num(r.whole) === 1 ? null : r.bucket,
        issues: num(r.issues),
        events: num(r.events),
      }));
    },

    /** Status changes in the period whose old or new name is no current status of the issue's project. */
    async flowUnrecognised(
      ctx: TenantContext,
      scope: SearchScope,
      query: Query,
      window: FlowWindow,
      known: readonly KnownStatuses[],
    ): Promise<{ count: number; names: string[] }> {
      const where = compiler(ctx, scope).where(query);
      const result = (await db.execute(sql`with known as (
            select * from jsonb_to_recordset(${json(known.map(k => ({ project_id: k.projectId, names: k.names })))}) as known(project_id bigint, names text[])
          ), r as (
            select a.id, a.old_value->>'name' as old_name, a.new_value->>'name' as new_name,
              coalesce(known.names, '{}') as names
            from ${issues}
            join issue_activity a on a.issue_id = ${issues.id} and a.org_id = ${ctx.orgId}
            left join known on known.project_id = ${issues.project_id}
            where ${where} and a.kind = 'field_changed' and a.field = 'status'
              and a.created_at >= ${startOf(window)} and a.created_at < ${endOf(window)}
          ), unknown as (
            select * from r where not (coalesce(lower(new_name), '') = any(names) and coalesce(lower(old_name), '') = any(names))
          )
          select (select count(*)::int from unknown) as n,
            (select coalesce(array_agg(name order by lower(name)), '{}') from (
              select min(x.name) as name from unknown u
              cross join lateral (values (u.old_name), (u.new_name)) x(name)
              where x.name is not null and not (lower(x.name) = any(u.names))
              group by lower(x.name) order by lower(min(x.name)) limit 10) names) as names`)) as Rows<{
        n: number;
        names: string[];
      }>;
      const row = result.rows[0];
      return { count: num(row?.n), names: row?.names ?? [] };
    },

    /**
     * Per rated measure and person: issues the created measure credits to them in the period (`of`)
     * and how many of those sit in the measure's `into` now (`count`). Totals count each issue once.
     */
    async flowRates(
      ctx: TenantContext,
      scope: SearchScope,
      query: Query,
      window: FlowWindow,
      opened: readonly FlowMatcher[],
      rated: readonly FlowMatcher[],
      credits: readonly string[] | null = null,
    ): Promise<FlowRates> {
      const ratings = rated.filter(r => r.into.length > 0);
      if (opened.length === 0 || ratings.length === 0) return { rows: [], totals: [] };
      const r = json(ratings.map(m => ({ measure: m.measure, project_id: m.projectId, into: m.into })));
      const result = (await db.execute(sql`select r.measure, f.k, grouping(f.k) as whole,
          count(distinct f.issue_id)::int as of,
          count(distinct f.issue_id) filter (where lower(s.name) = any(r."into"))::int as n
          from ${flowSource(ctx, scope, query, window, opened, [], credits)} f
          join ${issues} on ${issues.id} = f.issue_id
          join workflow_statuses s on s.id = ${issues.status_id}
          join jsonb_to_recordset(${r}) as r(measure int, project_id bigint, "into" text[]) on r.project_id = f.project_id
          group by grouping sets ((r.measure, f.k), (r.measure))`)) as Rows<{
        measure: number;
        k: string | null;
        whole: number;
        of: number;
        n: number;
      }>;
      const rows: FlowRates['rows'] = [];
      const totals: FlowRates['totals'] = [];
      for (const row of result.rows) {
        if (num(row.whole) === 1) totals.push({ measure: num(row.measure), of: num(row.of), count: num(row.n) });
        else rows.push({ measure: num(row.measure), credit: toCredit(row.k), of: num(row.of), count: num(row.n) });
      }
      return { rows, totals };
    },

    /**
     * The events behind one measure, optionally one credit and one bucket: newest first, each event once.
     * `credit` is null on an event credited to several people.
     */
    async flowEvents(
      ctx: TenantContext,
      scope: SearchScope,
      query: Query,
      window: FlowWindow,
      matchers: readonly FlowMatcher[],
      known: readonly KnownStatuses[],
      filter: FlowEventFilter,
      page: { limit: number; offset: number },
      credits: readonly string[] | null = null,
    ): Promise<{ rows: FlowEventRow[]; total: number }> {
      const own = matchers.filter(m => m.measure === filter.measure);
      if (own.length === 0) return { rows: [], total: 0 };
      const credit =
        filter.credit === undefined
          ? sql``
          : filter.credit === FLOW_SYSTEM
            ? sql`and f.k is null`
            : sql`and f.k = ${filter.credit}`;
      const bucket = filter.bucket === undefined ? sql`` : sql`and f.bucket = ${filter.bucket}`;
      const events = sql`(select f.ev, f.issue_id, f.at, f.actor_id, f.old_name, f.new_name,
          count(*) as people, min(f.k) as k, bool_or(f.k is null) as system
          from ${flowSource(ctx, scope, query, window, own, known, credits)} f
          where f.measure = ${filter.measure} ${credit} ${bucket}
          group by f.ev, f.issue_id, f.at, f.actor_id, f.old_name, f.new_name) e`;
      const [result, count] = await Promise.all([
        db.execute(sql`select e.issue_id, p.key || '-' || ${issues.key_number} as key,
            ${issues.title} as title, s.category in (${resolvedCategories}) as resolved, e.at, e.old_name, e.new_name,
            e.actor_id, e.people, e.k, e.system
            from ${events}
            join ${issues} on ${issues.id} = e.issue_id
            join projects p on p.id = ${issues.project_id}
            join workflow_statuses s on s.id = ${issues.status_id}
            order by e.at desc, e.ev desc
            limit ${page.limit} offset ${page.offset}`) as Promise<
          Rows<{
            issue_id: number | string;
            key: string;
            title: string;
            resolved: boolean;
            at: Date | string;
            old_name: string | null;
            new_name: string | null;
            actor_id: number | string | null;
            people: number | string;
            k: string | null;
            system: boolean;
          }>
        >,
        db.execute(sql`select count(*)::int as n from ${events}`) as Promise<Rows<{ n: number }>>,
      ]);
      return {
        rows: result.rows.map(r => ({
          issue_id: Number(r.issue_id),
          key: r.key,
          title: r.title,
          resolved: r.resolved,
          at: new Date(r.at),
          from: r.old_name,
          to: r.new_name,
          actor_id: r.actor_id === null ? null : Number(r.actor_id),
          credit: num(r.people) > 1 ? null : r.system ? FLOW_SYSTEM : (r.k ?? FLOW_NONE),
        })),
        total: num(count.rows[0]?.n),
      };
    },

    async listMeasures(ctx: TenantContext, projectIds: readonly number[]): Promise<IssueFlowMeasureRow[]> {
      if (projectIds.length === 0) return [];
      return db
        .select()
        .from(issue_flow_measures)
        .where(
          and(
            eq(issue_flow_measures.org_id, ctx.orgId),
            inArray(issue_flow_measures.project_id, [...new Set(projectIds)]),
          ),
        )
        .orderBy(asc(issue_flow_measures.project_id), asc(issue_flow_measures.position));
    },

    async listMeasureStatuses(ctx: TenantContext, measureIds: readonly number[]): Promise<IssueFlowMeasureStatusRow[]> {
      if (measureIds.length === 0) return [];
      return db
        .select()
        .from(issue_flow_measure_statuses)
        .where(
          and(
            eq(issue_flow_measure_statuses.org_id, ctx.orgId),
            inArray(issue_flow_measure_statuses.measure_id, [...new Set(measureIds)]),
          ),
        );
    },

    /** The whole list, in order; run it in the caller's transaction. */
    async replace(
      ctx: TenantContext,
      projectId: number,
      actorId: number,
      measures: readonly IssueFlowMeasureInsert[],
    ): Promise<IssueFlowMeasureRow[]> {
      await reset(ctx, projectId);
      if (measures.length === 0) return [];
      const rows = await db
        .insert(issue_flow_measures)
        .values(
          measures.map((m, position) => ({
            org_id: ctx.orgId,
            project_id: projectId,
            position,
            name: m.name,
            color: m.color,
            event: m.event,
            credit: m.credit,
            credit_field_id: m.credit_field_id,
            show_rate: m.show_rate,
            created_by: actorId,
            updated_by: actorId,
          })),
        )
        .returning();
      const byPosition = [...rows].sort((a, b) => a.position - b.position);
      const links = measures.flatMap((m, i) => {
        const measure_id = byPosition[i]!.id;
        const side = (name: 'into' | 'from', ids: readonly number[]) =>
          [...new Set(ids)].map(status_id => ({
            measure_id,
            status_id,
            side: name,
            project_id: projectId,
            org_id: ctx.orgId,
          }));
        return [...side('into', m.into), ...side('from', m.from)];
      });
      if (links.length > 0) await db.insert(issue_flow_measure_statuses).values(links);
      return byPosition;
    },

    reset,

    /**
     * Before `statusId` is deleted: a measure whose only `from` status it is loses its `into` too, so it
     * counts nothing instead of widening to a move from any status. Returns the measures emptied.
     */
    async emptyMeasuresLosingLastFrom(ctx: TenantContext, statusId: number): Promise<number> {
      const s = issue_flow_measure_statuses;
      const onlyFrom = db
        .select({ measure_id: s.measure_id })
        .from(s)
        .where(and(eq(s.org_id, ctx.orgId), eq(s.side, 'from')))
        .groupBy(s.measure_id)
        .having(sql`bool_and(${s.status_id} = ${statusId})`);
      const rows = await db
        .delete(s)
        .where(and(eq(s.org_id, ctx.orgId), eq(s.side, 'into'), inArray(s.measure_id, onlyFrom)))
        .returning({ measure_id: s.measure_id });
      return new Set(rows.map(r => r.measure_id)).size;
    },

    async measureCreditingField(ctx: TenantContext, fieldId: number): Promise<{ name: string } | null> {
      const [row] = await db
        .select({ name: issue_flow_measures.name })
        .from(issue_flow_measures)
        .where(and(eq(issue_flow_measures.org_id, ctx.orgId), eq(issue_flow_measures.credit_field_id, fieldId)))
        .orderBy(asc(issue_flow_measures.position))
        .limit(1);
      return row ?? null;
    },
  };
}

export type IssueFlowRepository = ReturnType<typeof issueFlowRepository>;

import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { IssueFlowCreditKind } from '@nothingleft/types';
import type { Queryable } from '../client.ts';
import {
  issue_flow_measure_statuses,
  issue_flow_measures,
  type IssueFlowMeasureRow,
  type IssueFlowMeasureStatusRow,
} from '../schema/index.ts';
import type { TenantContext } from '../tenant-context.ts';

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

export function issueFlowRepository(db: Queryable) {
  async function reset(ctx: TenantContext, projectId: number): Promise<number> {
    const rows = await db
      .delete(issue_flow_measures)
      .where(and(eq(issue_flow_measures.org_id, ctx.orgId), eq(issue_flow_measures.project_id, projectId)))
      .returning({ id: issue_flow_measures.id });
    return rows.length;
  }

  return {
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

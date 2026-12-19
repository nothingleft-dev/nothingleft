import {
  viaOf,
  type IssueFlowMeasure,
  type IssueFlowSetup,
  type LabelColor,
  type Principal,
  type PutIssueFlowSetup,
  type StatusCategory,
} from '@nothingleft/types';
import type {
  CustomFieldRow,
  CustomFieldsRepository,
  IssueFlowMeasureInsert,
  IssueFlowRepository,
  ProjectSchemaRepository,
  TenantContext,
  WorkflowStatusRow,
} from '@nothingleft/db';
import type { Analytics } from '@nothingleft/analytics';
import { AppError } from '@lib/errors';
import type { AccessService, ProjectAccess } from '@services/access';
import {
  lowerMeasure,
  resolveMeasureStatuses,
  type MeasureStatuses,
  type ProjectStatus,
  type ResolvedMeasure,
} from '@services/issue-flow-measures';
import { can } from '@services/permissions';
import type { OrgHints } from '@services/tenancy.service';
import type { InTenantTransaction, TenantRepos } from '@services/transaction';

export interface IssueFlowDeps {
  access: AccessService;
  issueFlow: IssueFlowRepository;
  schema: ProjectSchemaRepository;
  customFields: CustomFieldsRepository;
  inTransaction: InTenantTransaction;
  analytics: Analytics;
}

type Repos = Pick<TenantRepos, 'schema' | 'customFields'> & { issueFlow: IssueFlowRepository };

const PERSON_FIELD_TYPES = new Set(['user', 'multi_user']);
const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const toProjectStatus = (s: WorkflowStatusRow): ProjectStatus => ({
  id: s.id,
  project_id: s.project_id,
  name: s.name,
  category: s.category as StatusCategory,
});

export function issueFlowService({ access, issueFlow, schema, customFields, inTransaction, analytics }: IssueFlowDeps) {
  async function writable(principal: Principal, key: string, hints: OrgHints): Promise<ProjectAccess> {
    const project = await access.project(principal, key, hints);
    access.require(principal, 'project.schema.manage', project.scope);
    if (project.project.is_archived) throw new AppError('project.archived', 409, { key: project.project.key });
    return project;
  }

  async function load(repos: Repos, ctx: TenantContext, projectIds: number[]) {
    // One after another: inside a transaction they share one connection.
    const statuses = await repos.schema.listForProjects(ctx, 'statuses', projectIds);
    const fields = await repos.customFields.listForProjects(ctx, projectIds);
    const rows = await repos.issueFlow.listMeasures(ctx, projectIds);
    const links = await repos.issueFlow.listMeasureStatuses(
      ctx,
      rows.map(r => r.id),
    );
    return { statuses, fields, rows, links };
  }

  function measuresOf(data: Awaited<ReturnType<typeof load>>, projectId: number): MeasureStatuses[] {
    const rows = data.rows.filter(r => r.project_id === projectId);
    return resolveMeasureStatuses(
      rows.length > 0 ? rows : null,
      data.links,
      data.statuses.filter(s => s.project_id === projectId).map(toProjectStatus),
      data.fields.filter(f => f.project_id === projectId),
    );
  }

  async function setup(repos: Repos, principal: Principal, project: ProjectAccess): Promise<IssueFlowSetup> {
    const data = await load(repos, project.ctx, [project.project.id]);
    const measures = measuresOf(data, project.project.id);
    const named = new Set(measures.flatMap(m => [...m.into, ...(m.from ?? [])]).map(s => s.id));
    const credited = new Set(measures.map(m => m.credit.field?.slug));
    const toDto = (m: MeasureStatuses): IssueFlowMeasure => ({
      name: m.name,
      color: m.color,
      event: m.event,
      into: m.into.map(s => s.name),
      from: m.from?.map(s => s.name) ?? null,
      credit: m.credit,
      show_rate: m.show_rate,
    });
    return {
      project: { key: project.project.key, name: project.project.name },
      is_default: data.rows.length === 0,
      can_edit: !project.project.is_archived && can(principal, 'project.schema.manage', project.scope),
      measures: measures.map(toDto),
      statuses: data.statuses
        .filter(s => !s.is_archived || named.has(s.id))
        .map(s => ({ name: s.name, category: s.category as StatusCategory, color: s.color as LabelColor })),
      person_fields: data.fields
        .filter(f => PERSON_FIELD_TYPES.has(f.type) && (!f.is_archived || credited.has(f.slug)))
        .map(f => ({ slug: f.slug, name: f.name, type: f.type })),
    };
  }

  function assertListRules(body: PutIssueFlowSetup) {
    const seen = new Set<string>();
    body.measures.forEach((m, i) => {
      if (seen.has(m.name.toLowerCase())) {
        throw new AppError('issue_flow.name_taken', 400, { name: m.name }, `measures.${i}.name`);
      }
      seen.add(m.name.toLowerCase());
    });
    const created = body.measures.flatMap((m, i) => (m.event === 'created' ? [i] : []));
    if (created.length > 1) throw new AppError('issue_flow.two_created', 400, {}, `measures.${created[1]}.event`);
    const rated = body.measures.findIndex(m => m.show_rate);
    if (rated >= 0 && created.length === 0) {
      throw new AppError(
        'issue_flow.rate_needs_created',
        400,
        { name: body.measures[rated]!.name },
        `measures.${rated}.show_rate`,
      );
    }
  }

  function toInserts(
    body: PutIssueFlowSetup,
    key: string,
    statuses: WorkflowStatusRow[],
    fields: CustomFieldRow[],
  ): IssueFlowMeasureInsert[] {
    const statusIds = (names: readonly string[], path: string) =>
      names.map(name => {
        const status = statuses.find(s => sameName(s.name, name));
        if (!status) {
          throw new AppError(
            'issue_flow.unknown_status',
            400,
            { name, project: key },
            path,
            statuses.map(s => s.name),
          );
        }
        return status.id;
      });
    const people = fields.filter(f => PERSON_FIELD_TYPES.has(f.type));
    const fieldId = (slug: string, path: string) => {
      const field = fields.find(f => f.slug === slug.toLowerCase()) ?? fields.find(f => sameName(f.name, slug));
      if (!field) {
        throw new AppError(
          'issue_flow.unknown_field',
          400,
          { slug, project: key },
          path,
          people.map(f => f.slug),
        );
      }
      if (!PERSON_FIELD_TYPES.has(field.type)) {
        throw new AppError(
          'issue_flow.field_not_person',
          400,
          { name: field.name },
          path,
          people.map(f => f.slug),
        );
      }
      return field.id;
    };
    return body.measures.map((m, i) => ({
      name: m.name,
      color: m.color,
      event: m.event,
      credit: m.credit.kind,
      credit_field_id: m.credit.field === undefined ? null : fieldId(m.credit.field, `measures.${i}.credit.field`),
      show_rate: m.show_rate,
      into: statusIds(m.into, `measures.${i}.into`),
      from: statusIds(m.from ?? [], `measures.${i}.from`),
    }));
  }

  async function record(
    repos: TenantRepos,
    project: ProjectAccess,
    actorId: number,
    action: 'updated' | 'reset',
    before: IssueFlowSetup,
    after: IssueFlowSetup,
    ip: string | null,
  ) {
    const base = { project_key: project.project.key, table: 'issue_flow_measures', action };
    await repos.activity.record(project.ctx, {
      actor_id: actorId,
      kind: 'schema_changed',
      target_type: 'project',
      target_id: String(project.project.id),
      old_value: { ...base, is_default: before.is_default, measures: before.measures },
      new_value: { ...base, is_default: after.is_default, measures: after.measures },
      ip,
    });
  }

  const captureSaved = (principal: Principal, project: ProjectAccess, measureCount: number, reset: boolean) =>
    analytics.capture(
      'issue_flow_setup_saved',
      { via: viaOf(principal), measure_count: measureCount, reset },
      { userId: principal.userId, orgId: project.organization.id },
    );

  return {
    async getSetup(principal: Principal, key: string, hints: OrgHints = {}): Promise<IssueFlowSetup> {
      const project = await access.project(principal, key, hints);
      access.require(principal, 'project.read', project.scope);
      return setup({ issueFlow, schema, customFields }, principal, project);
    },

    async putSetup(
      principal: Principal,
      key: string,
      body: PutIssueFlowSetup,
      ip: string | null,
      hints: OrgHints = {},
    ): Promise<IssueFlowSetup> {
      const project = await writable(principal, key, hints);
      assertListRules(body);
      const dto = await inTransaction(async repos => {
        const before = await setup(repos, principal, project);
        const statuses = await repos.schema.list(project.ctx, 'statuses', project.project.id);
        const fields = await repos.customFields.listForProjects(project.ctx, [project.project.id]);
        const inserts = toInserts(body, project.project.key, statuses, fields);
        await repos.issueFlow.replace(project.ctx, project.project.id, principal.userId, inserts);
        const after = await setup(repos, principal, project);
        await record(repos, project, principal.userId, 'updated', before, after, ip);
        return after;
      });
      captureSaved(principal, project, dto.measures.length, false);
      return dto;
    },

    /** Deletes the project's measures; it counts by the category defaults again. */
    async resetSetup(
      principal: Principal,
      key: string,
      ip: string | null,
      hints: OrgHints = {},
    ): Promise<IssueFlowSetup> {
      const project = await writable(principal, key, hints);
      const dto = await inTransaction(async repos => {
        const before = await setup(repos, principal, project);
        const removed = await repos.issueFlow.reset(project.ctx, project.project.id);
        const after = await setup(repos, principal, project);
        if (removed > 0) await record(repos, project, principal.userId, 'reset', before, after, ip);
        return after;
      });
      captureSaved(principal, project, dto.measures.length, true);
      return dto;
    },

    /** Each project's measures, resolved for matching: the defaults where a project saved none. */
    async measuresFor(ctx: TenantContext, projectIds: readonly number[]): Promise<Map<number, ResolvedMeasure[]>> {
      const ids = [...new Set(projectIds)];
      const data = await load({ issueFlow, schema, customFields }, ctx, ids);
      return new Map(ids.map(id => [id, measuresOf(data, id).map(lowerMeasure)]));
    },
  };
}

export type IssueFlowService = ReturnType<typeof issueFlowService>;

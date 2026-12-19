import { z } from 'zod';
import {
  ISSUE_FLOW_CREDIT_KINDS,
  ISSUE_FLOW_INTERVALS,
  ISSUE_FLOW_MEASURE_NAME_MAX,
  ISSUE_FLOW_MEASURES_MAX,
  LABEL_COLORS,
  PALETTE_HUES,
  STATUS_CATEGORIES,
} from './constants.ts';
import { MemberRefSchema } from './organizations.ts';
import {
  ReportBaseSchema,
  ReportPeriodQuerySchema,
  ReportProjectRefSchema,
  ReportScopeQuerySchema,
  ReportUsersSchema,
} from './reports.ts';

const SlugSchema = z.string().trim().min(1).max(40);
const StatusNamesSchema = z.array(z.string().trim().min(1).max(100));

export const IssueFlowIntervalSchema = z.enum(ISSUE_FLOW_INTERVALS);
export const IssueFlowCreditKindSchema = z.enum(ISSUE_FLOW_CREDIT_KINDS);

export const IssueFlowCreditSchema = z.object({
  kind: IssueFlowCreditKindSchema,
  field: z.object({ slug: z.string(), name: z.string() }).nullable(),
});
export type IssueFlowCredit = z.infer<typeof IssueFlowCreditSchema>;

export const IssueFlowCreditInputSchema = z
  .object({ kind: IssueFlowCreditKindSchema, field: SlugSchema.optional() })
  .refine(c => (c.kind === 'field') === (c.field !== undefined), { path: ['field'] });
export type IssueFlowCreditInput = z.input<typeof IssueFlowCreditInputSchema>;

const MeasureNameSchema = z.string().trim().min(1).max(ISSUE_FLOW_MEASURE_NAME_MAX);
const MeasureEventSchema = z.enum(['created', 'status']);

export const IssueFlowMeasureSchema = z.object({
  name: z.string(),
  color: z.enum(PALETTE_HUES),
  event: MeasureEventSchema,
  into: z.array(z.string()),
  from: z.array(z.string()).nullable(),
  credit: IssueFlowCreditSchema,
  show_rate: z.boolean(),
});
export type IssueFlowMeasure = z.infer<typeof IssueFlowMeasureSchema>;

export const IssueFlowMeasureInputSchema = z
  .object({
    name: MeasureNameSchema,
    color: z.enum(PALETTE_HUES),
    event: MeasureEventSchema,
    into: StatusNamesSchema.default([]),
    from: StatusNamesSchema.optional(),
    credit: IssueFlowCreditInputSchema,
    show_rate: z.boolean().default(false),
  })
  .superRefine((m, ctx) => {
    if (m.event === 'created') {
      if (m.into.length > 0) ctx.addIssue({ code: 'custom', path: ['into'] });
      if (m.from !== undefined) ctx.addIssue({ code: 'custom', path: ['from'] });
      if (m.show_rate) ctx.addIssue({ code: 'custom', path: ['show_rate'] });
    } else if (m.into.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['into'] });
    }
  });
export type IssueFlowMeasureInput = z.input<typeof IssueFlowMeasureInputSchema>;

// The route takes this one: the service answers the list-wide rules below with their own error codes.
export const PutIssueFlowSetupBodySchema = z.object({
  measures: z.array(IssueFlowMeasureInputSchema).min(1).max(ISSUE_FLOW_MEASURES_MAX),
});

export const PutIssueFlowSetupSchema = PutIssueFlowSetupBodySchema.superRefine(({ measures }, ctx) => {
  const seen = new Set<string>();
  measures.forEach((m, i) => {
    const key = m.name.toLowerCase();
    if (seen.has(key)) ctx.addIssue({ code: 'custom', path: ['measures', i, 'name'] });
    seen.add(key);
  });
  const created = measures.flatMap((m, i) => (m.event === 'created' ? [i] : []));
  for (const i of created.slice(1)) ctx.addIssue({ code: 'custom', path: ['measures', i, 'event'] });
});
export type PutIssueFlowSetup = z.output<typeof PutIssueFlowSetupSchema>;

export const IssueFlowSetupSchema = z.object({
  project: ReportProjectRefSchema,
  is_default: z.boolean(),
  can_edit: z.boolean(),
  measures: z.array(IssueFlowMeasureSchema),
  statuses: z.array(z.object({ name: z.string(), category: z.enum(STATUS_CATEGORIES), color: z.enum(LABEL_COLORS) })),
  person_fields: z.array(z.object({ slug: z.string(), name: z.string(), type: z.string() })),
});
export type IssueFlowSetup = z.infer<typeof IssueFlowSetupSchema>;

export const IssueFlowQuerySchema = ReportScopeQuerySchema.merge(ReportPeriodQuerySchema).extend({
  sprint: z.string().trim().min(1).max(200).optional(),
  interval: IssueFlowIntervalSchema.optional(),
  users: ReportUsersSchema.optional(),
});
export type IssueFlowQuery = z.output<typeof IssueFlowQuerySchema>;

const IssueFlowRuleSchema = z.object({
  projects: z.array(z.string()),
  into: z.array(z.string()),
  from: z.array(z.string()).nullable(),
  credit: IssueFlowCreditSchema,
});

const IssueFlowRateSchema = z.object({ of: z.number().int(), count: z.number().int(), share: z.number() });
const IssueFlowRatesSchema = z.array(IssueFlowRateSchema.nullable());

export const IssueFlowReportSchema = ReportBaseSchema.extend({
  report: z.literal('issue-flow'),
  interval: IssueFlowIntervalSchema,
  buckets: z.array(z.object({ from: z.iso.date(), to: z.iso.date() })),
  measures: z.array(
    z.object({
      name: z.string(),
      color: z.enum(PALETTE_HUES),
      event: MeasureEventSchema,
      counts: z.enum(['issues', 'moves']),
      multi_valued: z.boolean(),
      rules: z.array(IssueFlowRuleSchema),
      show_rate: z.boolean(),
      empty_rule: z.boolean(),
      total: z.number().int(),
      distinct_issues: z.number().int(),
      series: z.array(z.number().int()),
    }),
  ),
  rows: z.array(
    z.object({
      kind: z.enum(['person', 'system', 'none']),
      member: MemberRefSchema.nullable(),
      label: z.string(),
      counts: z.array(z.number().int()),
      rates: IssueFlowRatesSchema,
    }),
  ),
  totals: z.object({ counts: z.array(z.number().int()), rates: IssueFlowRatesSchema }),
  unrecognised: z.object({ count: z.number().int(), statuses: z.array(z.string()) }),
  truncated: z.boolean(),
});
export type IssueFlowReport = z.infer<typeof IssueFlowReportSchema>;

export const IssueFlowEventsQuerySchema = IssueFlowQuerySchema.extend({
  measure: z.string().trim().min(1).max(ISSUE_FLOW_MEASURE_NAME_MAX),
  // A username, `system` or `none`.
  credited: z.string().trim().min(1).max(41).optional(),
  bucket: z.iso.date().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
export type IssueFlowEventsQuery = z.output<typeof IssueFlowEventsQuerySchema>;

export const IssueFlowEventSchema = z.object({
  issue: z.object({ key: z.string(), title: z.string(), resolved: z.boolean() }),
  measure: z.string(),
  at: z.string(),
  from: z.string().nullable(),
  to: z.string().nullable(),
  actor: MemberRefSchema.nullable(),
  credited: MemberRefSchema.nullable(),
});
export type IssueFlowEvent = z.infer<typeof IssueFlowEventSchema>;

import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  foreignKey,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { oneOf } from '../check.ts';
import { custom_fields } from './custom-fields.ts';
import { organizations } from './organizations.ts';
import { projects } from './projects.ts';
import { users } from './users.ts';
import { workflow_statuses } from './workflow-statuses.ts';

const ISSUE_FLOW_EVENTS = ['created', 'status'] as const;
const ISSUE_FLOW_CREDITS = ['actor', 'created_by', 'assignee', 'field'] as const;
const ISSUE_FLOW_SIDES = ['into', 'from'] as const;

export const issue_flow_measures = pgTable(
  'issue_flow_measures',
  {
    id: bigint({ mode: 'number' }).generatedAlwaysAsIdentity().primaryKey(),
    org_id: bigint({ mode: 'number' })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    project_id: bigint({ mode: 'number' }).notNull(),
    position: smallint().notNull(),
    name: text().notNull(),
    color: text().notNull(),
    event: text().notNull(),
    credit: text().notNull(),
    credit_field_id: bigint({ mode: 'number' }),
    show_rate: boolean().notNull().default(false),
    created_by: bigint({ mode: 'number' })
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    updated_by: bigint({ mode: 'number' })
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    created_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updated_at: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  t => [
    foreignKey({
      columns: [t.project_id, t.org_id],
      foreignColumns: [projects.id, projects.org_id],
      name: 'issue_flow_measures_project_org_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.credit_field_id, t.project_id],
      foreignColumns: [custom_fields.id, custom_fields.project_id],
      name: 'issue_flow_measures_credit_field_fk',
    }).onDelete('restrict'),
    unique('issue_flow_measures_id_org_unique').on(t.id, t.org_id),
    unique('issue_flow_measures_id_project_unique').on(t.id, t.project_id),
    uniqueIndex('issue_flow_measures_project_lower_name_unique').on(t.project_id, sql`lower(${t.name})`),
    check('issue_flow_measures_event_check', oneOf(t.event, ISSUE_FLOW_EVENTS)),
    check('issue_flow_measures_credit_check', oneOf(t.credit, ISSUE_FLOW_CREDITS)),
    check('issue_flow_measures_credit_field_check', sql`(${t.credit} = 'field') = (${t.credit_field_id} is not null)`),
    check('issue_flow_measures_rate_check', sql`${t.event} = 'status' or not ${t.show_rate}`),
    check('issue_flow_measures_position_check', sql`${t.position} between 0 and 7`),
  ],
);

export const issue_flow_measure_statuses = pgTable(
  'issue_flow_measure_statuses',
  {
    measure_id: bigint({ mode: 'number' }).notNull(),
    status_id: bigint({ mode: 'number' }).notNull(),
    side: text().notNull(),
    project_id: bigint({ mode: 'number' }).notNull(),
    org_id: bigint({ mode: 'number' })
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
  },
  t => [
    primaryKey({ columns: [t.measure_id, t.side, t.status_id], name: 'issue_flow_measure_statuses_pk' }),
    foreignKey({
      columns: [t.measure_id, t.project_id],
      foreignColumns: [issue_flow_measures.id, issue_flow_measures.project_id],
      name: 'issue_flow_measure_statuses_measure_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.measure_id, t.org_id],
      foreignColumns: [issue_flow_measures.id, issue_flow_measures.org_id],
      name: 'issue_flow_measure_statuses_measure_org_fk',
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.status_id, t.project_id],
      foreignColumns: [workflow_statuses.id, workflow_statuses.project_id],
      name: 'issue_flow_measure_statuses_status_fk',
    }).onDelete('cascade'),
    check('issue_flow_measure_statuses_side_check', oneOf(t.side, ISSUE_FLOW_SIDES)),
  ],
);

export type IssueFlowMeasureRow = typeof issue_flow_measures.$inferSelect;
export type NewIssueFlowMeasureRow = typeof issue_flow_measures.$inferInsert;
export type IssueFlowMeasureStatusRow = typeof issue_flow_measure_statuses.$inferSelect;
export type NewIssueFlowMeasureStatusRow = typeof issue_flow_measure_statuses.$inferInsert;

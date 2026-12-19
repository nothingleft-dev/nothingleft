CREATE TABLE "issue_flow_measure_statuses" (
	"measure_id" bigint NOT NULL,
	"status_id" bigint NOT NULL,
	"side" text NOT NULL,
	"project_id" bigint NOT NULL,
	"org_id" bigint NOT NULL,
	CONSTRAINT "issue_flow_measure_statuses_pk" PRIMARY KEY("measure_id","side","status_id"),
	CONSTRAINT "issue_flow_measure_statuses_side_check" CHECK ("issue_flow_measure_statuses"."side" in ('into','from'))
);
--> statement-breakpoint
CREATE TABLE "issue_flow_measures" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "issue_flow_measures_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"org_id" bigint NOT NULL,
	"project_id" bigint NOT NULL,
	"position" smallint NOT NULL,
	"name" text NOT NULL,
	"color" text NOT NULL,
	"event" text NOT NULL,
	"credit" text NOT NULL,
	"credit_field_id" bigint,
	"show_rate" boolean DEFAULT false NOT NULL,
	"created_by" bigint NOT NULL,
	"updated_by" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "issue_flow_measures_id_org_unique" UNIQUE("id","org_id"),
	CONSTRAINT "issue_flow_measures_id_project_unique" UNIQUE("id","project_id"),
	CONSTRAINT "issue_flow_measures_event_check" CHECK ("issue_flow_measures"."event" in ('created','status')),
	CONSTRAINT "issue_flow_measures_credit_check" CHECK ("issue_flow_measures"."credit" in ('actor','created_by','assignee','field')),
	CONSTRAINT "issue_flow_measures_credit_field_check" CHECK (("issue_flow_measures"."credit" = 'field') = ("issue_flow_measures"."credit_field_id" is not null)),
	CONSTRAINT "issue_flow_measures_rate_check" CHECK ("issue_flow_measures"."event" = 'status' or not "issue_flow_measures"."show_rate"),
	CONSTRAINT "issue_flow_measures_position_check" CHECK ("issue_flow_measures"."position" between 0 and 7)
);
--> statement-breakpoint
ALTER TABLE "issue_flow_measure_statuses" ADD CONSTRAINT "issue_flow_measure_statuses_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue_flow_measure_statuses" ADD CONSTRAINT "issue_flow_measure_statuses_measure_fk" FOREIGN KEY ("measure_id","project_id") REFERENCES "public"."issue_flow_measures"("id","project_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue_flow_measure_statuses" ADD CONSTRAINT "issue_flow_measure_statuses_measure_org_fk" FOREIGN KEY ("measure_id","org_id") REFERENCES "public"."issue_flow_measures"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue_flow_measure_statuses" ADD CONSTRAINT "issue_flow_measure_statuses_status_fk" FOREIGN KEY ("status_id","project_id") REFERENCES "public"."workflow_statuses"("id","project_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue_flow_measures" ADD CONSTRAINT "issue_flow_measures_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue_flow_measures" ADD CONSTRAINT "issue_flow_measures_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue_flow_measures" ADD CONSTRAINT "issue_flow_measures_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue_flow_measures" ADD CONSTRAINT "issue_flow_measures_project_org_fk" FOREIGN KEY ("project_id","org_id") REFERENCES "public"."projects"("id","org_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "issue_flow_measures" ADD CONSTRAINT "issue_flow_measures_credit_field_fk" FOREIGN KEY ("credit_field_id","project_id") REFERENCES "public"."custom_fields"("id","project_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "issue_flow_measures_project_lower_name_unique" ON "issue_flow_measures" USING btree ("project_id",lower("name"));
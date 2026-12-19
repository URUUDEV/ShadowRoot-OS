import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// -----------------------------------------------------------------------------
// 1. Tenants
// -----------------------------------------------------------------------------
export const tenants = pgTable(
  "tenants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    status: text("status", { enum: ["ACTIVE", "SUSPENDED"] })
      .notNull()
      .default("ACTIVE"),
    mfaRequiredForPrivileged: boolean("mfa_required_for_privileged")
      .notNull()
      .default(true),
    allowExternalAiSecurityData: boolean("allow_external_ai_security_data")
      .notNull()
      .default(false),
    approvedAiProviders: text("approved_ai_providers")
      .array()
      .notNull()
      .default([]),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [uniqueIndex("tenants_slug_uq").on(table.slug)]
);

// -----------------------------------------------------------------------------
// 2. Users & Memberships
// -----------------------------------------------------------------------------
export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey(),
    email: text("email").notNull(),
    fullName: text("full_name").notNull(),
    mfaEnrolled: boolean("mfa_enrolled").notNull().default(false),
    status: text("status", { enum: ["ACTIVE", "DISABLED"] })
      .notNull()
      .default("ACTIVE"),
    lastSignInAt: timestamp("last_sign_in_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [uniqueIndex("users_email_uq").on(table.email)]
);

// -----------------------------------------------------------------------------
// 3. Roles & Permissions (defined before tenantMemberships for customRoleId FK)
// -----------------------------------------------------------------------------
export const permissions = pgTable(
  "permissions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    key: text("key").notNull(),
    resource: text("resource").notNull(),
    action: text("action").notNull(),
    description: text("description").notNull(),
    requiresMfa: boolean("requires_mfa").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [uniqueIndex("permissions_key_uq").on(table.key)]
);

export const roles = pgTable(
  "roles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    isSystem: boolean("is_system").notNull().default(false),
    requiresMfa: boolean("requires_mfa").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("roles_tenant_slug_uq").on(table.tenantId, table.slug),
    index("roles_tenant_id_idx").on(table.tenantId),
  ]
);

export const rolePermissions = pgTable(
  "role_permissions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    permissionId: uuid("permission_id")
      .notNull()
      .references(() => permissions.id, { onDelete: "cascade" }),
    resourceScope: jsonb("resource_scope")
      .$type<{ departmentIds?: string[] }>()
      .notNull()
      .default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("role_permissions_role_perm_uq").on(
      table.roleId,
      table.permissionId
    ),
    index("role_permissions_tenant_id_idx").on(table.tenantId),
  ]
);

export const tenantMemberships = pgTable(
  "tenant_memberships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    userId: uuid("user_id").notNull(),
    role: text("role", {
      enum: ["owner", "admin", "security_lead", "engineer", "analyst", "viewer"],
    }).notNull(),
    customRoleId: uuid("custom_role_id").references(() => roles.id, {
      onDelete: "set null",
    }),
    status: text("status", { enum: ["ACTIVE", "INVITED", "SUSPENDED"] })
      .notNull()
      .default("ACTIVE"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("tenant_memberships_tenant_user_uq").on(
      table.tenantId,
      table.userId
    ),
    index("tenant_memberships_tenant_id_idx").on(table.tenantId),
    index("tenant_memberships_user_id_idx").on(table.userId),
  ]
);

// -----------------------------------------------------------------------------
// 4. Departments
// -----------------------------------------------------------------------------
export const departments = pgTable(
  "departments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    parentDepartmentId: uuid("parent_department_id"),
    leadUserId: uuid("lead_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    status: text("status", { enum: ["ACTIVE", "ARCHIVED"] })
      .notNull()
      .default("ACTIVE"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("departments_tenant_code_uq").on(table.tenantId, table.code),
    index("departments_tenant_id_idx").on(table.tenantId),
  ]
);

// -----------------------------------------------------------------------------
// 5. Agent Registry, Versions, Permissions & Evaluations (Inactive in Sprint 1)
// -----------------------------------------------------------------------------
export const agents = pgTable(
  "agents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    agentId: text("agent_id").notNull(),
    name: text("name").notNull(),
    departmentId: uuid("department_id")
      .notNull()
      .references(() => departments.id, { onDelete: "restrict" }),
    role: text("role").notNull(),
    currentVersion: text("current_version").notNull().default("0.1.0"),
    supervisorUserId: uuid("supervisor_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    configuration: jsonb("configuration")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    status: text("status", {
      enum: ["DRAFT", "REGISTERED", "SUSPENDED", "RETIRED"],
    })
      .notNull()
      .default("REGISTERED"),
    autonomyLevel: text("autonomy_level", {
      enum: ["L1", "L2", "L3", "L4"],
    })
      .notNull()
      .default("L1"),
    approvalPolicy: jsonb("approval_policy")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    isRuntimeEnabled: boolean("is_runtime_enabled").notNull().default(false),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("agents_tenant_agent_id_uq").on(table.tenantId, table.agentId),
    index("agents_tenant_id_idx").on(table.tenantId),
    index("agents_tenant_dept_idx").on(table.tenantId, table.departmentId),
    index("agents_tenant_status_idx").on(table.tenantId, table.status),
  ]
);

export const agentVersions = pgTable(
  "agent_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    agentUuid: uuid("agent_uuid")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    version: text("version").notNull(),
    changelog: text("changelog").notNull(),
    configurationSnapshot: jsonb("configuration_snapshot")
      .$type<Record<string, unknown>>()
      .notNull(),
    autonomyLevelSnapshot: text("autonomy_level_snapshot", {
      enum: ["L1", "L2", "L3", "L4"],
    }).notNull(),
    approvalPolicySnapshot: jsonb("approval_policy_snapshot")
      .$type<Record<string, unknown>>()
      .notNull(),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("agent_versions_agent_ver_uq").on(table.agentUuid, table.version),
    index("agent_versions_tenant_agent_idx").on(table.tenantId, table.agentUuid),
  ]
);

export const agentPermissions = pgTable(
  "agent_permissions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    agentUuid: uuid("agent_uuid")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    permissionId: uuid("permission_id")
      .notNull()
      .references(() => permissions.id, { onDelete: "cascade" }),
    resourceScope: jsonb("resource_scope")
      .$type<{ departmentIds?: string[] }>()
      .notNull()
      .default({}),
    grantedByUserId: uuid("granted_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("agent_permissions_agent_perm_uq").on(
      table.agentUuid,
      table.permissionId
    ),
    index("agent_permissions_tenant_agent_idx").on(
      table.tenantId,
      table.agentUuid
    ),
  ]
);

export const agentEvaluations = pgTable(
  "agent_evaluations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    agentUuid: uuid("agent_uuid")
      .notNull()
      .references(() => agents.id, { onDelete: "cascade" }),
    agentVersion: text("agent_version").notNull(),
    evaluatedByUserId: uuid("evaluated_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    score: integer("score").notNull(),
    verdict: text("verdict", {
      enum: ["PASS", "REVIEW_REQUIRED", "FAIL"],
    }).notNull(),
    summary: text("summary").notNull(),
    metrics: jsonb("metrics")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("agent_evaluations_tenant_agent_idx").on(
      table.tenantId,
      table.agentUuid
    ),
  ]
);

// -----------------------------------------------------------------------------
// 6. Tasks & Task Events
// -----------------------------------------------------------------------------
export const tasks = pgTable(
  "tasks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    taskKey: text("task_key").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    departmentId: uuid("department_id").references(() => departments.id, {
      onDelete: "set null",
    }),
    status: text("status", {
      enum: [
        "BACKLOG",
        "TODO",
        "IN_PROGRESS",
        "BLOCKED",
        "IN_REVIEW",
        "COMPLETED",
        "CANCELLED",
      ],
    })
      .notNull()
      .default("TODO"),
    priority: text("priority", {
      enum: ["LOW", "MEDIUM", "HIGH", "CRITICAL"],
    })
      .notNull()
      .default("MEDIUM"),
    assigneeUserId: uuid("assignee_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    assigneeAgentUuid: uuid("assignee_agent_uuid").references(() => agents.id, {
      onDelete: "set null",
    }),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    requiresApproval: boolean("requires_approval").notNull().default(false),
    dueAt: timestamp("due_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("tasks_tenant_task_key_uq").on(table.tenantId, table.taskKey),
    index("tasks_tenant_status_idx").on(table.tenantId, table.status),
    index("tasks_tenant_dept_idx").on(table.tenantId, table.departmentId),
  ]
);

export const taskEvents = pgTable(
  "task_events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    actorType: text("actor_type", {
      enum: ["user", "agent", "system"],
    }).notNull(),
    actorId: text("actor_id").notNull(),
    eventType: text("event_type").notNull(),
    previousState: jsonb("previous_state").$type<Record<string, unknown>>(),
    newState: jsonb("new_state").$type<Record<string, unknown>>(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("task_events_tenant_task_idx").on(table.tenantId, table.taskId)]
);

// -----------------------------------------------------------------------------
// 7. Evidence Objects, Approvals & Immutable Audit Logs
// -----------------------------------------------------------------------------
export const evidenceObjects = pgTable(
  "evidence_objects",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    storageKey: text("storage_key").notNull(),
    sha256Checksum: text("sha256_checksum").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    classification: text("classification")
      .notNull()
      .default("CLIENT_SECURITY_EVIDENCE"),
    uploadedByUserId: uuid("uploaded_by_user_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("evidence_objects_storage_key_uq").on(table.storageKey),
    index("evidence_objects_tenant_id_idx").on(table.tenantId),
  ]
);

export const approvalRequests = pgTable(
  "approval_requests",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    workflowRunId: text("workflow_run_id").notNull(),
    taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }),
    agentUuid: uuid("agent_uuid").references(() => agents.id, {
      onDelete: "set null",
    }),
    autonomyLevel: text("autonomy_level", {
      enum: ["L1", "L2", "L3", "L4"],
    }),
    actionType: text("action_type").notNull(),
    riskLevel: text("risk_level", {
      enum: ["LOW", "MEDIUM", "HIGH", "CRITICAL"],
    }).notNull(),
    payloadHash: text("payload_hash").notNull(),
    status: text("status", {
      enum: ["PENDING", "APPROVED", "REJECTED", "EXPIRED"],
    })
      .notNull()
      .default("PENDING"),
    requestedByAgent: text("requested_by_agent").notNull(),
    reason: text("reason"),
    decidedByUserId: uuid("decided_by_user_id"),
    decisionNote: text("decision_note"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("approval_requests_tenant_id_idx").on(table.tenantId),
    index("approval_requests_workflow_run_idx").on(table.workflowRunId),
    index("approval_requests_status_idx").on(table.tenantId, table.status),
  ]
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    actorType: text("actor_type", {
      enum: ["user", "worker", "system"],
    }).notNull(),
    actorId: text("actor_id").notNull(),
    eventType: text("event_type").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    severity: text("severity", { enum: ["INFO", "WARN", "CRITICAL"] })
      .notNull()
      .default("INFO"),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    metadata: jsonb("metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("audit_logs_tenant_id_idx").on(table.tenantId),
    index("audit_logs_created_at_idx").on(table.createdAt),
    index("audit_logs_event_type_idx").on(table.tenantId, table.eventType),
  ]
);

// Public website intake; contact information remains tenant scoped.
export const websiteEnquiries = pgTable("website_enquiries", {
  id: uuid("id").defaultRandom().primaryKey(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "restrict" }),
  submissionId: uuid("submission_id").notNull(),
  payloadHash: text("payload_hash").notNull(),
  reference: text("reference").notNull(),
  kind: text("kind", { enum: ["PROJECT", "ACADEMY"] }).notNull(),
  service: text("service").notNull(),
  brief: jsonb("brief").$type<Record<string, string | boolean>>().notNull(),
  consentVersion: text("consent_version").notNull(),
  status: text("status", { enum: ["NEW", "REVIEWING", "CONTACTED", "CLOSED", "SPAM"] }).notNull().default("NEW"),
  assigneeUserId: uuid("assignee_user_id").references(() => users.id, { onDelete: "set null" }),
  isVerificationTest: boolean("is_verification_test").notNull().default(false),
  nextAction: text("next_action"),
  nextActionDueAt: timestamp("next_action_due_at", { withTimezone: true }),
  triageNotes: text("triage_notes"),
  closureReason: text("closure_reason"),
  lastContactedAt: timestamp("last_contacted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("website_enquiries_submission_uq").on(table.tenantId, table.submissionId),
  uniqueIndex("website_enquiries_reference_uq").on(table.reference),
  index("website_enquiries_inbox_idx").on(table.tenantId, table.createdAt),
  index("website_enquiries_assignee_idx").on(table.assigneeUserId),
  index("website_enquiries_followup_idx").on(table.tenantId, table.status, table.nextActionDueAt),
]);

// -----------------------------------------------------------------------------
// 8. Sprint 2: Clients, Projects, Security Centre & Workflow Runs
// -----------------------------------------------------------------------------
export const clients = pgTable(
  "clients",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    clientCode: text("client_code").notNull(),
    name: text("name").notNull(),
    industry: text("industry"),
    tier: text("tier", {
      enum: ["ENTERPRISE", "GROWTH", "STANDARD", "ACADEMY"],
    })
      .notNull()
      .default("ENTERPRISE"),
    status: text("status", {
      enum: ["PROSPECT", "ACTIVE", "PAUSED", "ARCHIVED"],
    })
      .notNull()
      .default("ACTIVE"),
    primaryContactName: text("primary_contact_name"),
    primaryContactEmail: text("primary_contact_email"),
    accountOwnerUserId: uuid("account_owner_user_id").references(
      () => users.id,
      { onDelete: "set null" }
    ),
    sourceEnquiryId: uuid("source_enquiry_id").references(
      () => websiteEnquiries.id,
      { onDelete: "set null" }
    ),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("clients_tenant_code_uq").on(table.tenantId, table.clientCode),
    index("clients_tenant_status_idx").on(table.tenantId, table.status),
  ]
);

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    projectKey: text("project_key").notNull(),
    clientId: uuid("client_id").references(() => clients.id, {
      onDelete: "set null",
    }),
    departmentId: uuid("department_id").references(() => departments.id, {
      onDelete: "set null",
    }),
    sourceEnquiryId: uuid("source_enquiry_id").references(
      () => websiteEnquiries.id,
      { onDelete: "set null" }
    ),
    billingControlled: boolean("billing_controlled").notNull().default(false),
    name: text("name").notNull(),
    description: text("description"),
    serviceLine: text("service_line", {
      enum: [
        "ENGINEERING",
        "CYBERSECURITY",
        "AI_AUTOMATION",
        "CLOUD_INFRASTRUCTURE",
        "ACADEMY",
        "ADVISORY",
      ],
    })
      .notNull()
      .default("ENGINEERING"),
    status: text("status", {
      enum: ["SCOPING", "ACTIVE", "AT_RISK", "ON_HOLD", "COMPLETED", "ARCHIVED"],
    })
      .notNull()
      .default("SCOPING"),
    priority: text("priority", {
      enum: ["LOW", "MEDIUM", "HIGH", "CRITICAL"],
    })
      .notNull()
      .default("MEDIUM"),
    leadUserId: uuid("lead_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    targetDate: timestamp("target_date", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("projects_tenant_key_uq").on(table.tenantId, table.projectKey),
    index("projects_tenant_status_idx").on(table.tenantId, table.status),
    index("projects_tenant_client_idx").on(table.tenantId, table.clientId),
  ]
);

export const securityEngagements = pgTable(
  "security_engagements",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    engagementCode: text("engagement_code").notNull(),
    clientId: uuid("client_id").references(() => clients.id, {
      onDelete: "set null",
    }),
    projectId: uuid("project_id").references(() => projects.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    engagementType: text("engagement_type", {
      enum: [
        "PENTEST",
        "RED_TEAM",
        "SOC_MONITORING",
        "INCIDENT_RESPONSE",
        "APPSEC_REVIEW",
        "CLOUD_AUDIT",
      ],
    })
      .notNull()
      .default("APPSEC_REVIEW"),
    classification: text("classification", {
      enum: ["INTERNAL", "CONFIDENTIAL", "CLIENT_SECURITY_EVIDENCE"],
    })
      .notNull()
      .default("CLIENT_SECURITY_EVIDENCE"),
    status: text("status", {
      enum: ["SCOPING", "ACTIVE", "REMEDIATION", "CLOSED"],
    })
      .notNull()
      .default("ACTIVE"),
    leadUserId: uuid("lead_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    scopeSummary: text("scope_summary"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("security_engagements_tenant_code_uq").on(
      table.tenantId,
      table.engagementCode
    ),
    index("security_engagements_tenant_status_idx").on(
      table.tenantId,
      table.status
    ),
  ]
);

export const securityFindings = pgTable(
  "security_findings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    engagementId: uuid("engagement_id")
      .notNull()
      .references(() => securityEngagements.id, { onDelete: "cascade" }),
    findingCode: text("finding_code").notNull(),
    title: text("title").notNull(),
    severity: text("severity", {
      enum: ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFO"],
    }).notNull(),
    status: text("status", {
      enum: ["OPEN", "IN_REMEDIATION", "VERIFIED", "ACCEPTED_RISK", "CLOSED"],
    })
      .notNull()
      .default("OPEN"),
    affectedAsset: text("affected_asset"),
    cvssScore: text("cvss_score"),
    remediationGuidance: text("remediation_guidance"),
    evidenceObjectId: uuid("evidence_object_id").references(
      () => evidenceObjects.id,
      { onDelete: "set null" }
    ),
    reportedByUserId: uuid("reported_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("security_findings_tenant_code_uq").on(
      table.tenantId,
      table.findingCode
    ),
    index("security_findings_tenant_eng_idx").on(
      table.tenantId,
      table.engagementId
    ),
    index("security_findings_tenant_sev_idx").on(table.tenantId, table.severity),
  ]
);

export const workflowRuns = pgTable(
  "workflow_runs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    correlationId: uuid("correlation_id").notNull(),
    agentUuid: uuid("agent_uuid")
      .notNull()
      .references(() => agents.id, { onDelete: "restrict" }),
    taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }),
    projectId: uuid("project_id").references(() => projects.id, {
      onDelete: "set null",
    }),
    requestedAction: text("requested_action").notNull(),
    autonomyLevel: text("autonomy_level", {
      enum: ["L1", "L2", "L3", "L4"],
    }).notNull(),
    dataClassification: text("data_classification", {
      enum: [
        "PUBLIC",
        "INTERNAL",
        "CONFIDENTIAL",
        "CLIENT_SECURITY_EVIDENCE",
        "RESTRICTED_PII",
      ],
    }).notNull(),
    inputRef: text("input_ref").notNull(),
    status: text("status", {
      enum: [
        "QUEUED",
        "RUNNING",
        "AWAITING_HUMAN_APPROVAL",
        "COMPLETED",
        "REJECTED",
        "FAILED",
      ],
    })
      .notNull()
      .default("QUEUED"),
    bullmqJobId: text("bullmq_job_id"),
    approvalRequestId: uuid("approval_request_id").references(
      () => approvalRequests.id,
      { onDelete: "set null" }
    ),
    resultSummary: text("result_summary"),
    errorMessage: text("error_message"),
    initiatedByUserId: uuid("initiated_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("workflow_runs_tenant_corr_uq").on(
      table.tenantId,
      table.correlationId
    ),
    index("workflow_runs_tenant_status_idx").on(table.tenantId, table.status),
    index("workflow_runs_tenant_agent_idx").on(table.tenantId, table.agentUuid),
  ]
);

// -----------------------------------------------------------------------------
// 9. Sprint 3: Knowledge Base (pgvector RAG & Runbooks) & Engineering SDLC
// -----------------------------------------------------------------------------
export const knowledgeDocuments = pgTable(
  "knowledge_documents",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    docCode: text("doc_code").notNull(),
    title: text("title").notNull(),
    category: text("category", {
      enum: ["RUNBOOK", "ARCHITECTURE", "PLAYBOOK", "POLICY", "POSTMORTEM"],
    })
      .notNull()
      .default("RUNBOOK"),
    classification: text("classification", {
      enum: ["PUBLIC", "INTERNAL", "CONFIDENTIAL", "CLIENT_SECURITY_EVIDENCE"],
    })
      .notNull()
      .default("INTERNAL"),
    status: text("status", {
      enum: ["DRAFT", "VERIFIED", "ARCHIVED"],
    })
      .notNull()
      .default("VERIFIED"),
    departmentId: uuid("department_id").references(() => departments.id, {
      onDelete: "set null",
    }),
    projectId: uuid("project_id").references(() => projects.id, {
      onDelete: "set null",
    }),
    tags: text("tags").array().notNull().default([]),
    summary: text("summary"),
    redactedBody: text("redacted_body").notNull(),
    chunkCount: integer("chunk_count").notNull().default(0),
    redactionApplied: boolean("redaction_applied").notNull().default(false),
    authorUserId: uuid("author_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("knowledge_docs_tenant_code_uq").on(
      table.tenantId,
      table.docCode
    ),
    index("knowledge_docs_tenant_cat_idx").on(table.tenantId, table.category),
    index("knowledge_docs_dept_idx").on(table.departmentId),
    index("knowledge_docs_project_idx").on(table.projectId),
    index("knowledge_docs_author_idx").on(table.authorUserId),
  ]
);

export const knowledgeChunks = pgTable(
  "knowledge_chunks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    documentId: uuid("document_id")
      .notNull()
      .references(() => knowledgeDocuments.id, { onDelete: "cascade" }),
    chunkIndex: integer("chunk_index").notNull(),
    content: text("content").notNull(),
    tokenEstimate: integer("token_estimate").notNull(),
    embedding: real("embedding").array().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("knowledge_chunks_doc_idx_uq").on(
      table.documentId,
      table.chunkIndex
    ),
    index("knowledge_chunks_tenant_doc_idx").on(
      table.tenantId,
      table.documentId
    ),
  ]
);

export const engineeringRepositories = pgTable(
  "engineering_repositories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    repoCode: text("repo_code").notNull(),
    name: text("name").notNull(),
    repoUrl: text("repo_url").notNull(),
    defaultBranch: text("default_branch").notNull().default("main"),
    projectId: uuid("project_id").references(() => projects.id, {
      onDelete: "set null",
    }),
    departmentId: uuid("department_id").references(() => departments.id, {
      onDelete: "set null",
    }),
    tier: text("tier", {
      enum: [
        "CORE_PLATFORM",
        "CLIENT_DELIVERY",
        "SECURITY_TOOLING",
        "INFRASTRUCTURE",
      ],
    })
      .notNull()
      .default("CORE_PLATFORM"),
    ciStatus: text("ci_status", {
      enum: ["PASSING", "FAILING", "DEGRADED", "PENDING"],
    })
      .notNull()
      .default("PASSING"),
    securityGateStatus: text("security_gate_status", {
      enum: ["VERIFIED", "REVIEW_REQUIRED", "BLOCKED"],
    })
      .notNull()
      .default("VERIFIED"),
    protectedProdBranch: boolean("protected_prod_branch")
      .notNull()
      .default(true),
    lastCommitSha: text("last_commit_sha"),
    leadUserId: uuid("lead_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("eng_repos_tenant_code_uq").on(table.tenantId, table.repoCode),
    index("eng_repos_tenant_ci_idx").on(table.tenantId, table.ciStatus),
    index("eng_repos_project_idx").on(table.projectId),
    index("eng_repos_dept_idx").on(table.departmentId),
    index("eng_repos_lead_idx").on(table.leadUserId),
  ]
);

export const engineeringReleases = pgTable(
  "engineering_releases",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    repositoryId: uuid("repository_id")
      .notNull()
      .references(() => engineeringRepositories.id, { onDelete: "cascade" }),
    releaseTag: text("release_tag").notNull(),
    targetEnvironment: text("target_environment", {
      enum: ["DEVELOPMENT", "STAGING", "PRODUCTION"],
    }).notNull(),
    commitSha: text("commit_sha").notNull(),
    status: text("status", {
      enum: [
        "DRAFT",
        "VERIFYING",
        "AWAITING_APPROVAL",
        "APPROVED",
        "DEPLOYED",
        "ROLLED_BACK",
      ],
    })
      .notNull()
      .default("VERIFYING"),
    checksPassed: boolean("checks_passed").notNull().default(true),
    secretScanPassed: boolean("secret_scan_passed").notNull().default(true),
    approvalRequestId: uuid("approval_request_id").references(
      () => approvalRequests.id,
      { onDelete: "set null" }
    ),
    summary: text("summary").notNull(),
    initiatedByUserId: uuid("initiated_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    deployedAt: timestamp("deployed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("eng_releases_repo_tag_uq").on(
      table.repositoryId,
      table.releaseTag
    ),
    index("eng_releases_tenant_env_idx").on(
      table.tenantId,
      table.targetEnvironment
    ),
    index("eng_releases_approval_idx").on(table.approvalRequestId),
    index("eng_releases_initiator_idx").on(table.initiatedByUserId),
  ]
);

// -----------------------------------------------------------------------------
// 10. Sprint 4: Immutable Posture Reports & Governed Tenant Integrations
// -----------------------------------------------------------------------------
export const generatedReports = pgTable(
  "generated_reports",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    reportCode: text("report_code").notNull(),
    title: text("title").notNull(),
    reportType: text("report_type", {
      enum: [
        "EXECUTIVE_POSTURE",
        "SECURITY_COMPLIANCE",
        "AI_WORKFORCE_EVALUATION",
        "ENGINEERING_DELIVERY",
      ],
    }).notNull(),
    classification: text("classification", {
      enum: ["INTERNAL", "CONFIDENTIAL", "CLIENT_SECURITY_EVIDENCE"],
    })
      .notNull()
      .default("CONFIDENTIAL"),
    metricsSnapshot: jsonb("metrics_snapshot")
      .$type<Record<string, unknown>>()
      .notNull(),
    markdownBody: text("markdown_body").notNull(),
    sha256Checksum: text("sha256_checksum").notNull(),
    evidenceObjectId: uuid("evidence_object_id").references(
      () => evidenceObjects.id,
      { onDelete: "set null" }
    ),
    generatedByUserId: uuid("generated_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("generated_reports_tenant_code_uq").on(
      table.tenantId,
      table.reportCode
    ),
    index("generated_reports_tenant_type_idx").on(
      table.tenantId,
      table.reportType
    ),
    index("generated_reports_evidence_idx").on(table.evidenceObjectId),
    index("generated_reports_user_idx").on(table.generatedByUserId),
  ]
);

export const tenantIntegrations = pgTable(
  "tenant_integrations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    tenantId: uuid("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    integrationKey: text("integration_key").notNull(),
    name: text("name").notNull(),
    category: text("category", {
      enum: [
        "WEBSITE_INTAKE",
        "AI_MODEL_GATEWAY",
        "SOURCE_CONTROL",
        "SIEM_TELEMETRY",
        "CLOUD_POSTURE",
        "OBJECT_STORAGE",
      ],
    }).notNull(),
    provider: text("provider").notNull(),
    endpointUrl: text("endpoint_url"),
    secretEnvKey: text("secret_env_key"),
    keyVersionLabel: text("key_version_label"),
    zeroDataRetention: boolean("zero_data_retention").notNull().default(false),
    allowSecurityEvidence: boolean("allow_security_evidence")
      .notNull()
      .default(false),
    status: text("status", {
      enum: ["ACTIVE", "CONFIGURED", "DISABLED", "DEGRADED"],
    })
      .notNull()
      .default("CONFIGURED"),
    configMetadata: jsonb("config_metadata")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    lastVerifiedAt: timestamp("last_verified_at", { withTimezone: true }),
    configuredByUserId: uuid("configured_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("tenant_integrations_tenant_key_uq").on(
      table.tenantId,
      table.integrationKey
    ),
    index("tenant_integrations_tenant_cat_idx").on(
      table.tenantId,
      table.category
    ),
    index("tenant_integrations_user_idx").on(table.configuredByUserId),
  ]
);

// Admin-managed commercial catalogue and immutable proposal snapshots.
export const commercialCatalogues = pgTable('commercial_catalogues', {
 tenantId: uuid('tenant_id').primaryKey().references(()=>tenants.id,{onDelete:'restrict'}),
 version:integer('version').notNull(), document:jsonb('document').$type<Record<string,unknown>>().notNull(),
 updatedBy:uuid('updated_by').notNull().references(()=>users.id),updatedAt:timestamp('updated_at',{withTimezone:true}).notNull().defaultNow(),
});
export const enquiryProposals = pgTable('enquiry_proposals', {
 id:uuid('id').primaryKey().defaultRandom(),tenantId:uuid('tenant_id').notNull().references(()=>tenants.id,{onDelete:'restrict'}),
 enquiryId:uuid('enquiry_id').notNull().references(()=>websiteEnquiries.id,{onDelete:'restrict'}), reference:text('reference').notNull(),
 revision:integer('revision').notNull(),status:text('status',{enum:['DRAFT','SUBMITTED','UNDER_REVIEW','APPROVED','ISSUED','REJECTED','EXPIRED','CANCELLED']}).notNull().default('DRAFT'),
 approvedRevision:integer('approved_revision'),approvedBy:uuid('approved_by').references(()=>users.id),approvedAt:timestamp('approved_at',{withTimezone:true}),
 updatedAt:timestamp('updated_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[uniqueIndex('enquiry_proposals_enquiry_uq').on(t.tenantId,t.enquiryId),uniqueIndex('enquiry_proposals_ref_uq').on(t.reference)]);
export const proposalVersions = pgTable('proposal_versions', {
 id:uuid('id').primaryKey().defaultRandom(),tenantId:uuid('tenant_id').notNull().references(()=>tenants.id,{onDelete:'restrict'}),proposalId:uuid('proposal_id').notNull().references(()=>enquiryProposals.id,{onDelete:'restrict'}),
 revision:integer('revision').notNull(),snapshot:jsonb('snapshot').$type<Record<string,unknown>>().notNull(),createdBy:uuid('created_by').notNull().references(()=>users.id),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>[uniqueIndex('proposal_versions_revision_uq').on(t.proposalId,t.revision),index('proposal_versions_tenant_idx').on(t.tenantId)]);

export const proposalAcceptances = pgTable("proposal_acceptances", {
  proposalId: uuid("proposal_id").primaryKey(),
  tenantId: uuid("tenant_id").notNull(),
  revision: integer("revision").notNull(),
  acceptedAt: timestamp("accepted_at", { withTimezone: true }).notNull(),
  evidenceReference: text("evidence_reference").notNull(),
  recordedBy: uuid("recorded_by").notNull().references(() => users.id),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
});

// Client-scoped billing and transactional delivery.
export const clientMemberships=pgTable('client_memberships',{id:uuid('id').primaryKey().defaultRandom(),tenantId:uuid('tenant_id').notNull().references(()=>tenants.id),clientId:uuid('client_id').notNull().references(()=>clients.id),userId:uuid('user_id').notNull().references(()=>users.id),status:text('status',{enum:['ACTIVE','REVOKED']}).notNull().default('ACTIVE'),grantedBy:uuid('granted_by').notNull().references(()=>users.id),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow()},t=>[uniqueIndex('client_memberships_scope_uq').on(t.tenantId,t.clientId,t.userId),index('client_memberships_user_idx').on(t.userId)]);
export const billingAccounts=pgTable('billing_accounts',{id:uuid('id').primaryKey().defaultRandom(),tenantId:uuid('tenant_id').notNull().references(()=>tenants.id),clientId:uuid('client_id').notNull().references(()=>clients.id),projectId:uuid('project_id').notNull().references(()=>projects.id),proposalId:uuid('proposal_id').notNull().references(()=>enquiryProposals.id),proposalRevision:integer('proposal_revision').notNull(),reference:text('reference').notNull(),snapshot:jsonb('snapshot').$type<Record<string,unknown>>().notNull(),status:text('status',{enum:['AWAITING_ACCEPTANCE','AWAITING_DEPOSIT','READY_TO_START','ACTIVE','COMPLETED','CANCELLED']}).notNull().default('AWAITING_ACCEPTANCE'),signedAgreementReference:text('signed_agreement_reference'),agreementVerifiedBy:uuid('agreement_verified_by').references(()=>users.id),agreementVerifiedAt:timestamp('agreement_verified_at',{withTimezone:true}),notificationEmail:text('notification_email'),recipientUserId:uuid('recipient_user_id').references(()=>users.id),emailEnabled:boolean('email_enabled').notNull().default(false),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow()},t=>[uniqueIndex('billing_accounts_proposal_uq').on(t.proposalId,t.proposalRevision),uniqueIndex('billing_accounts_reference_uq').on(t.reference),index('billing_accounts_client_idx').on(t.tenantId,t.clientId)]);
export const billingAgreements=pgTable('billing_agreements',{id:uuid('id').primaryKey().defaultRandom(),tenantId:uuid('tenant_id').notNull(),clientId:uuid('client_id').notNull(),accountId:uuid('account_id').notNull().references(()=>billingAccounts.id),snapshot:jsonb('snapshot').$type<Record<string,unknown>>().notNull(),snapshotHash:text('snapshot_hash').notNull(),acceptedBy:uuid('accepted_by').notNull().references(()=>users.id),acceptedName:text('accepted_name').notNull(),acceptedAt:timestamp('accepted_at',{withTimezone:true}).notNull().defaultNow()},t=>[uniqueIndex('billing_agreements_account_uq').on(t.accountId),index('billing_agreements_scope_idx').on(t.tenantId,t.clientId)]);
export const billingInvoices=pgTable('billing_invoices',{id:uuid('id').primaryKey().defaultRandom(),tenantId:uuid('tenant_id').notNull(),clientId:uuid('client_id').notNull(),accountId:uuid('account_id').notNull().references(()=>billingAccounts.id),reference:text('reference').notNull(),sequence:integer('sequence').notNull(),label:text('label').notNull(),amountMinor:integer('amount_minor').notNull(),dueAt:timestamp('due_at',{withTimezone:true}).notNull(),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow()},t=>[uniqueIndex('billing_invoices_reference_uq').on(t.reference),uniqueIndex('billing_invoices_sequence_uq').on(t.accountId,t.sequence),index('billing_invoices_due_idx').on(t.tenantId,t.dueAt)]);
export const billingPaymentReports=pgTable('billing_payment_reports',{id:uuid('id').primaryKey().defaultRandom(),tenantId:uuid('tenant_id').notNull(),clientId:uuid('client_id').notNull(),accountId:uuid('account_id').notNull().references(()=>billingAccounts.id),reportedBy:uuid('reported_by').notNull().references(()=>users.id),amountMinor:integer('amount_minor').notNull(),method:text('method').notNull(),transactionReference:text('transaction_reference').notNull(),referenceHash:text('reference_hash').notNull(),status:text('status',{enum:['PENDING','VERIFIED','REJECTED']}).notNull().default('PENDING'),reviewNote:text('review_note'),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow()},t=>[uniqueIndex('billing_reports_dedupe_uq').on(t.accountId,t.method,t.referenceHash),index('billing_reports_scope_idx').on(t.tenantId,t.clientId)]);
export const billingPayments=pgTable('billing_payments',{id:uuid('id').primaryKey().defaultRandom(),tenantId:uuid('tenant_id').notNull(),clientId:uuid('client_id').notNull(),accountId:uuid('account_id').notNull().references(()=>billingAccounts.id),reportId:uuid('report_id').notNull().references(()=>billingPaymentReports.id),receiptReference:text('receipt_reference').notNull(),amountMinor:integer('amount_minor').notNull(),method:text('method').notNull(),transactionReference:text('transaction_reference').notNull(),referenceHash:text('reference_hash').notNull(),verifiedBy:uuid('verified_by').notNull().references(()=>users.id),verifiedAt:timestamp('verified_at',{withTimezone:true}).notNull().defaultNow()},t=>[uniqueIndex('billing_payments_report_uq').on(t.reportId),uniqueIndex('billing_payments_receipt_uq').on(t.receiptReference),uniqueIndex('billing_payments_transaction_uq').on(t.tenantId,t.method,t.referenceHash),index('billing_payments_scope_idx').on(t.tenantId,t.clientId)]);
export const billingAllocations=pgTable('billing_allocations',{id:uuid('id').primaryKey().defaultRandom(),tenantId:uuid('tenant_id').notNull(),clientId:uuid('client_id').notNull(),accountId:uuid('account_id').notNull().references(()=>billingAccounts.id),paymentId:uuid('payment_id').notNull().references(()=>billingPayments.id),invoiceId:uuid('invoice_id').notNull().references(()=>billingInvoices.id),amountMinor:integer('amount_minor').notNull()},t=>[uniqueIndex('billing_allocations_invoice_uq').on(t.paymentId,t.invoiceId),index('billing_allocations_invoice_idx').on(t.invoiceId)]);
export const billingEvents=pgTable('billing_events',{id:uuid('id').primaryKey().defaultRandom(),tenantId:uuid('tenant_id').notNull(),clientId:uuid('client_id').notNull(),accountId:uuid('account_id').notNull().references(()=>billingAccounts.id),eventType:text('event_type').notNull(),actorId:uuid('actor_id').notNull().references(()=>users.id),metadata:jsonb('metadata').$type<Record<string,unknown>>().notNull().default({}),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow()},t=>[index('billing_events_scope_idx').on(t.tenantId,t.clientId,t.createdAt)]);
export const billingSupport=pgTable('billing_support',{id:uuid('id').primaryKey().defaultRandom(),tenantId:uuid('tenant_id').notNull(),clientId:uuid('client_id').notNull(),accountId:uuid('account_id').notNull().references(()=>billingAccounts.id),createdBy:uuid('created_by').notNull().references(()=>users.id),subject:text('subject').notNull(),message:text('message').notNull(),reply:text('reply'),status:text('status',{enum:['OPEN','CLOSED']}).notNull().default('OPEN'),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow()},t=>[index('billing_support_scope_idx').on(t.tenantId,t.clientId)]);
export const billingNotifications=pgTable('billing_notifications',{id:uuid('id').primaryKey().defaultRandom(),tenantId:uuid('tenant_id').notNull(),clientId:uuid('client_id').notNull(),accountId:uuid('account_id').notNull().references(()=>billingAccounts.id),dedupeKey:text('dedupe_key').notNull(),kind:text('kind').notNull(),state:text('state',{enum:['PENDING','REVIEWED']}).notNull().default('PENDING'),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow()},t=>[uniqueIndex('billing_notifications_dedupe_uq').on(t.tenantId,t.dedupeKey)]);
export const billingMailOutbox=pgTable('billing_mail_outbox',{id:uuid('id').primaryKey().defaultRandom(),tenantId:uuid('tenant_id').notNull(),clientId:uuid('client_id').notNull(),accountId:uuid('account_id').notNull().references(()=>billingAccounts.id),dedupeKey:text('dedupe_key').notNull(),recipient:text('recipient').notNull(),recipientHash:text('recipient_hash').notNull(),deliveryEnvelope:jsonb('delivery_envelope').$type<Record<string,unknown>>(),payload:jsonb('payload').$type<Record<string,unknown>>().notNull(),state:text('state',{enum:['PENDING','SENDING','SENT','SUPPRESSED','UNCERTAIN']}).notNull().default('PENDING'),attempts:integer('attempts').notNull().default(0),firstAttemptAt:timestamp('first_attempt_at',{withTimezone:true}),nextAttemptAt:timestamp('next_attempt_at',{withTimezone:true}).notNull().defaultNow(),leaseUntil:timestamp('lease_until',{withTimezone:true}),providerId:text('provider_id'),deliveredAt:timestamp('delivered_at',{withTimezone:true}),suppressed:boolean('suppressed').notNull().default(false),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow()},t=>[uniqueIndex('billing_mail_dedupe_uq').on(t.tenantId,t.dedupeKey),uniqueIndex('billing_mail_provider_uq').on(t.providerId),index('billing_mail_dispatch_idx').on(t.tenantId,t.state,t.nextAttemptAt)]);
export const billingMailEvents=pgTable('billing_mail_events',{id:uuid('id').primaryKey().defaultRandom(),tenantId:uuid('tenant_id').notNull(),eventId:text('event_id').notNull(),providerId:text('provider_id').notNull(),kind:text('kind').notNull(),processedAt:timestamp('processed_at',{withTimezone:true}),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow()},t=>[uniqueIndex('billing_mail_events_id_uq').on(t.tenantId,t.eventId)]);
export const billingMailSuppressions=pgTable('billing_mail_suppressions',{id:uuid('id').primaryKey().defaultRandom(),tenantId:uuid('tenant_id').notNull(),recipientHash:text('recipient_hash').notNull(),reason:text('reason').notNull(),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow()},t=>[uniqueIndex('billing_mail_suppression_uq').on(t.tenantId,t.recipientHash)]);

export const personalOperatingDesks = pgTable("personal_operating_desks", {
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  revision: integer("revision").notNull(),
  document: jsonb("document").$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [primaryKey({ columns: [table.tenantId, table.userId] })]);

export const personalDeskAudit = pgTable("personal_desk_audit", {
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  revision: integer("revision").notNull(),
  operation: text("operation", { enum: ["INSERT", "UPDATE"] }).notNull(),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [primaryKey({ columns: [table.tenantId, table.userId, table.revision] })]);

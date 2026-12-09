import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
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
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("website_enquiries_submission_uq").on(table.tenantId, table.submissionId),
  uniqueIndex("website_enquiries_reference_uq").on(table.reference),
  index("website_enquiries_inbox_idx").on(table.tenantId, table.createdAt),
]);

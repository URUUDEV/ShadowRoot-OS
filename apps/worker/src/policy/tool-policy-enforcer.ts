import {
  agentPermissions,
  agents,
  evidenceObjects,
  knowledgeChunks,
  knowledgeDocuments,
  permissions,
  tasks,
  type ShadowrootTx,
} from "@shadowroot/db";
import { redactSensitiveAttributes } from "@shadowroot/observability";
import { and, desc, eq, ilike } from "drizzle-orm";

export const ALLOWLISTED_WORKER_TOOLS = [
  "read_task_context",
  "search_verified_knowledge",
  "inspect_evidence_metadata",
] as const;

export type AllowlistedWorkerTool = (typeof ALLOWLISTED_WORKER_TOOLS)[number];

export const TOOL_REQUIRED_PERMISSION: Readonly<
  Record<AllowlistedWorkerTool, string>
> = {
  read_task_context: "tasks:read",
  search_verified_knowledge: "knowledge:read",
  inspect_evidence_metadata: "security:evidence_read",
};

const ACTION_CANDIDATE_TOOLS: Readonly<
  Record<string, ReadonlyArray<AllowlistedWorkerTool>>
> = {
  OBSERVE_TELEMETRY: ["read_task_context", "search_verified_knowledge"],
  SUMMARIZE_SECURITY_POSTURE: [
    "read_task_context",
    "search_verified_knowledge",
    "inspect_evidence_metadata",
  ],
  PREPARE_REMEDIATION_PLAN: [
    "read_task_context",
    "search_verified_knowledge",
    "inspect_evidence_metadata",
  ],
  DRAFT_PROJECT_BRIEF: ["read_task_context", "search_verified_knowledge"],
  SUMMARIZE_EVIDENCE_METADATA: ["inspect_evidence_metadata"],
  CLASSIFY_SECURITY_FINDING: [
    "search_verified_knowledge",
    "inspect_evidence_metadata",
  ],
  GENERATE_REMEDIATION_PLAN: [
    "read_task_context",
    "search_verified_knowledge",
  ],
  ROTATE_COMPROMISED_CREDENTIALS: [
    "read_task_context",
    "search_verified_knowledge",
  ],
  DEPLOY_PRODUCTION_CHANGE: ["read_task_context", "search_verified_knowledge"],
  MODIFY_FIREWALL_RULE: ["read_task_context", "search_verified_knowledge"],
  MODIFY_NETWORK_POLICY: ["read_task_context", "search_verified_knowledge"],
};

export class ToolPolicyViolationError extends Error {
  readonly code = "TOOL_POLICY_VIOLATION";
  constructor(message: string) {
    super(message);
    this.name = "ToolPolicyViolationError";
  }
}

export function isAllowlistedWorkerTool(
  toolName: string
): toolName is AllowlistedWorkerTool {
  return (ALLOWLISTED_WORKER_TOOLS as ReadonlyArray<string>).includes(toolName);
}

export interface VerifiedRuntimeAgent {
  id: string;
  agentId: string;
  departmentId: string;
  autonomyLevel: "L1" | "L2" | "L3" | "L4";
  isRuntimeEnabled: boolean;
}

/**
 * Verifies inside the worker's tenant-scoped transaction that the target agent
 * is REGISTERED and eligible to execute under controlled autonomy policies.
 */
export async function verifyAgentRuntimeEligibility(
  tx: ShadowrootTx,
  params: {
    tenantId: string;
    agentCode: string;
    hasVerifiedHumanApproval: boolean;
  }
): Promise<VerifiedRuntimeAgent> {
  const [agent] = await tx
    .select({
      id: agents.id,
      agentId: agents.agentId,
      departmentId: agents.departmentId,
      status: agents.status,
      autonomyLevel: agents.autonomyLevel,
      isRuntimeEnabled: agents.isRuntimeEnabled,
    })
    .from(agents)
    .where(
      and(
        eq(agents.tenantId, params.tenantId),
        eq(agents.agentId, params.agentCode)
      )
    )
    .limit(1);

  if (!agent) {
    throw new ToolPolicyViolationError(
      `Registered agent "${params.agentCode}" not found in active tenant.`
    );
  }

  if (agent.status !== "REGISTERED") {
    throw new ToolPolicyViolationError(
      `Agent "${agent.agentId}" cannot execute while status is "${agent.status}".`
    );
  }

  if (!params.hasVerifiedHumanApproval) {
    if (agent.autonomyLevel !== "L1" && agent.autonomyLevel !== "L2") {
      throw new ToolPolicyViolationError(
        `Agent "${agent.agentId}" (${agent.autonomyLevel}) requires explicit human approval before execution.`
      );
    }
    if (!agent.isRuntimeEnabled) {
      throw new ToolPolicyViolationError(
        `Controlled L1/L2 runtime is disabled for agent "${agent.agentId}".`
      );
    }
  }

  return {
    id: agent.id,
    agentId: agent.agentId,
    departmentId: agent.departmentId,
    autonomyLevel: agent.autonomyLevel,
    isRuntimeEnabled: agent.isRuntimeEnabled,
  };
}

export async function getGrantedAgentPermissions(
  tx: ShadowrootTx,
  params: { tenantId: string; agentUuid: string }
): Promise<Map<string, { departmentIds?: string[] }>> {
  const rows = await tx
    .select({
      key: permissions.key,
      resourceScope: agentPermissions.resourceScope,
    })
    .from(agentPermissions)
    .innerJoin(permissions, eq(agentPermissions.permissionId, permissions.id))
    .where(
      and(
        eq(agentPermissions.tenantId, params.tenantId),
        eq(agentPermissions.agentUuid, params.agentUuid)
      )
    );

  const granted = new Map<string, { departmentIds?: string[] }>();
  for (const row of rows) {
    granted.set(row.key, row.resourceScope ?? {});
  }
  return granted;
}

/**
 * Dedicated Security Policy Enforcement Layer for worker agent tools.
 * - Strictly blocks unallowlisted, mutating, shell, or arbitrary network tools.
 * - Verifies explicit human-assigned agent_permissions + department resource scopes.
 * - Redacts all retrieved records before returning context to the model gateway.
 */
export async function invokePolicyCheckedWorkerTool(
  tx: ShadowrootTx,
  params: {
    tenantId: string;
    agentUuid: string;
    toolName: string;
    inputRef: string;
    taskId?: string | null;
  }
): Promise<Record<string, unknown>> {
  if (!isAllowlistedWorkerTool(params.toolName)) {
    throw new ToolPolicyViolationError(
      `Security policy block: tool "${params.toolName}" is not in the worker read-only allowlist.`
    );
  }

  const requiredPerm = TOOL_REQUIRED_PERMISSION[params.toolName];
  const granted = await getGrantedAgentPermissions(tx, {
    tenantId: params.tenantId,
    agentUuid: params.agentUuid,
  });

  const scope = granted.get(requiredPerm);
  if (!scope) {
    throw new ToolPolicyViolationError(
      `Agent lacks required human-granted permission "${requiredPerm}" for tool "${params.toolName}".`
    );
  }

  if (params.toolName === "read_task_context") {
    const conditions = [eq(tasks.tenantId, params.tenantId)];
    if (params.taskId) {
      conditions.push(eq(tasks.id, params.taskId));
    }

    const taskRows = await tx
      .select({
        id: tasks.id,
        taskKey: tasks.taskKey,
        title: tasks.title,
        status: tasks.status,
        priority: tasks.priority,
        departmentId: tasks.departmentId,
      })
      .from(tasks)
      .where(and(...conditions))
      .orderBy(desc(tasks.updatedAt))
      .limit(3);

    const scopedRows = taskRows.filter((row) => {
      if (
        scope.departmentIds &&
        scope.departmentIds.length > 0 &&
        row.departmentId &&
        !scope.departmentIds.includes(row.departmentId)
      ) {
        return false;
      }
      return true;
    });

    if (params.taskId && taskRows.length > 0 && scopedRows.length === 0) {
      throw new ToolPolicyViolationError(
        `Department scope restriction blocked tool "read_task_context" for task "${params.taskId}".`
      );
    }

    return redactSensitiveAttributes({
      tool: "read_task_context",
      tasks: scopedRows,
    });
  }

  if (params.toolName === "search_verified_knowledge") {
    const keyword = params.inputRef
      .replace(/[^a-zA-Z0-9 _-]/g, " ")
      .trim()
      .split(/\s+/)[0];

    const docConditions = [
      eq(knowledgeDocuments.tenantId, params.tenantId),
      eq(knowledgeDocuments.status, "VERIFIED"),
    ];

    const chunkRows = await tx
      .select({
        docCode: knowledgeDocuments.docCode,
        title: knowledgeDocuments.title,
        classification: knowledgeDocuments.classification,
        departmentId: knowledgeDocuments.departmentId,
        snippet: knowledgeChunks.content,
      })
      .from(knowledgeChunks)
      .innerJoin(
        knowledgeDocuments,
        eq(knowledgeChunks.documentId, knowledgeDocuments.id)
      )
      .where(
        keyword && keyword.length >= 3
          ? and(...docConditions, ilike(knowledgeChunks.content, `%${keyword}%`))
          : and(...docConditions)
      )
      .limit(3);

    const scopedChunks = chunkRows
      .filter((row) => {
        if (
          scope.departmentIds &&
          scope.departmentIds.length > 0 &&
          row.departmentId &&
          !scope.departmentIds.includes(row.departmentId)
        ) {
          return false;
        }
        return true;
      })
      .map((r) => ({
        docCode: r.docCode,
        title: r.title,
        classification: r.classification,
        snippet: r.snippet.slice(0, 320),
      }));

    return redactSensitiveAttributes({
      tool: "search_verified_knowledge",
      snippets: scopedChunks,
    });
  }

  // inspect_evidence_metadata (metadata only — never fetches raw S3 bytes)
  const evidenceRows = await tx
    .select({
      id: evidenceObjects.id,
      storageKey: evidenceObjects.storageKey,
      mimeType: evidenceObjects.mimeType,
      sizeBytes: evidenceObjects.sizeBytes,
      classification: evidenceObjects.classification,
      sha256Checksum: evidenceObjects.sha256Checksum,
    })
    .from(evidenceObjects)
    .where(eq(evidenceObjects.tenantId, params.tenantId))
    .orderBy(desc(evidenceObjects.createdAt))
    .limit(3);

  return redactSensitiveAttributes({
    tool: "inspect_evidence_metadata",
    evidenceMetadata: evidenceRows,
  });
}

/**
 * Gathers grounded, redacted read-only context across candidate tools for an action,
 * invoking ONLY tools for which the agent holds explicit human-assigned permissions.
 */
export async function collectPermittedActionContext(
  tx: ShadowrootTx,
  params: {
    tenantId: string;
    agentUuid: string;
    requestedAction: string;
    inputRef: string;
    taskId?: string | null;
  }
): Promise<{
  invokedTools: string[];
  deniedTools: string[];
  sanitizedContext: string;
}> {
  const candidates = ACTION_CANDIDATE_TOOLS[params.requestedAction] ?? [];
  const granted = await getGrantedAgentPermissions(tx, {
    tenantId: params.tenantId,
    agentUuid: params.agentUuid,
  });

  const invokedTools: string[] = [];
  const deniedTools: string[] = [];
  const payloads: Record<string, unknown>[] = [];

  for (const toolName of candidates) {
    const requiredPerm = TOOL_REQUIRED_PERMISSION[toolName];
    if (!granted.has(requiredPerm)) {
      deniedTools.push(`${toolName}(missing:${requiredPerm})`);
      continue;
    }

    const out = await invokePolicyCheckedWorkerTool(tx, {
      tenantId: params.tenantId,
      agentUuid: params.agentUuid,
      toolName,
      inputRef: params.inputRef,
      taskId: params.taskId,
    });
    invokedTools.push(toolName);
    payloads.push(out);
  }

  return {
    invokedTools,
    deniedTools,
    sanitizedContext:
      payloads.length > 0 ? JSON.stringify(payloads) : "no-tool-context-granted",
  };
}

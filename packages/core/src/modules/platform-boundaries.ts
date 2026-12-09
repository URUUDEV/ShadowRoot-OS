import { ForbiddenError } from "../errors.js";
import type { AutonomyLevel } from "./agent-registry/index.js";

/**
 * Architectural module descriptors for Phase 2+ platform domains.
 * Keeps explicit module boundaries in the modular monolith without faking active UI data.
 */
export interface PlatformModuleBlueprint {
  slug: string;
  name: string;
  phase: "Sprint 2" | "Sprint 3" | "Sprint 4";
  ownerModule: string;
  summary: string;
  securityControls: string[];
}

export const FUTURE_MODULE_BLUEPRINTS: ReadonlyArray<PlatformModuleBlueprint> = [
  {
    slug: "command-centre",
    name: "Command Centre",
    phase: "Sprint 2",
    ownerModule: "modules/workflows",
    summary:
      "Real-time multi-agent orchestration cockpit backed by LangGraph checkpoints and BullMQ queues.",
    securityControls: [
      "Human approval pause/resume checkpoints",
      "Per-tenant concurrency quotas",
    ],
  },
  {
    slug: "projects",
    name: "Projects",
    phase: "Sprint 2",
    ownerModule: "modules/projects",
    summary:
      "Delivery tracking linking engineering sprints, client engagements, and task dependencies.",
    securityControls: [
      "Tenant-isolated RLS project records",
      "Department-scoped RBAC boundaries",
    ],
  },
  {
    slug: "security-centre",
    name: "Security Centre",
    phase: "Sprint 2",
    ownerModule: "modules/security-operations",
    summary:
      "Offensive and defensive security operations, vulnerability triage, and evidence custody.",
    securityControls: [
      "Private KMS-encrypted S3/R2 evidence storage",
      "Fail-closed AI gateway data classification",
    ],
  },
  {
    slug: "clients",
    name: "Clients",
    phase: "Sprint 3",
    ownerModule: "modules/clients",
    summary:
      "Multi-tenant client portfolio management, SLAs, and contractual AI privacy policies.",
    securityControls: [
      "Strict cross-tenant isolation via PostgreSQL FORCE RLS",
      "Zero external AI transmission without explicit policy approval",
    ],
  },
  {
    slug: "engineering",
    name: "Engineering",
    phase: "Sprint 3",
    ownerModule: "modules/workflows",
    summary:
      "SDLC automation, repository posture tracking, and release gate telemetry.",
    securityControls: [
      "Protected production environments with human sign-off",
      "Allowlisted CI/CD dispatch only",
    ],
  },
  {
    slug: "knowledge",
    name: "Knowledge",
    phase: "Sprint 3",
    ownerModule: "modules/knowledge",
    summary:
      "Tenant-scoped RAG knowledge base powered by pgvector embeddings and verified runbooks.",
    securityControls: [
      "Tenant-partitioned vector queries under RLS",
      "Redaction prior to embedding generation",
    ],
  },
  {
    slug: "reports",
    name: "Reports",
    phase: "Sprint 4",
    ownerModule: "modules/observability",
    summary:
      "Executive posture reports, compliance evidence exports, and evaluation scorecards.",
    securityControls: [
      "Short-lived signed downloads (<= 900s)",
      "Audit trail on every export event",
    ],
  },
  {
    slug: "integrations",
    name: "Integrations",
    phase: "Sprint 4",
    ownerModule: "modules/integrations",
    summary:
      "Controlled connectors for SIEM, GitHub, cloud posture APIs, and central model providers.",
    securityControls: [
      "Short-lived OIDC / scoped secrets",
      "Egress allowlists in worker network",
    ],
  },
];

export interface ToolExecutionPolicyCheck {
  agentId: string;
  isRuntimeEnabled: boolean;
  autonomyLevel: AutonomyLevel;
  toolName: string;
  toolRisk: "READ_ONLY" | "LOW_RISK_MUTATION" | "CRITICAL_MUTATION";
  hasExplicitPermission: boolean;
  hasHumanApproval: boolean;
}

/**
 * Security policy enforcement layer designed for future agent tool execution.
 * In Sprint 1, real AI tool execution is strictly blocked regardless of caller.
 */
export class AgentToolPolicyEnforcer {
  assertToolExecutionPermitted(check: ToolExecutionPolicyCheck): void {
    if (!check.isRuntimeEnabled) {
      throw new ForbiddenError(
        `Agent "${check.agentId}" runtime execution is disabled in Sprint 1.`
      );
    }
    if (!check.hasExplicitPermission) {
      throw new ForbiddenError(
        `Agent "${check.agentId}" lacks explicit human-granted permission for tool "${check.toolName}".`
      );
    }
    if (check.autonomyLevel === "L1" && check.toolRisk !== "READ_ONLY") {
      throw new ForbiddenError(
        `Autonomy level L1 permits read-only observation only (blocked "${check.toolName}").`
      );
    }
    if (check.autonomyLevel === "L2" && check.toolRisk !== "READ_ONLY") {
      throw new ForbiddenError(
        `Autonomy level L2 permits recommendations only, not mutations ("${check.toolName}").`
      );
    }
    if (
      (check.toolRisk === "CRITICAL_MUTATION" || check.autonomyLevel === "L4") &&
      !check.hasHumanApproval
    ) {
      throw new ForbiddenError(
        `Critical tool "${check.toolName}" requires explicit human approval.`
      );
    }
  }
}

export const authenticationBoundary = { module: "authentication" } as const;
export const workflowsBoundary = { module: "workflows" } as const;
export const clientsBoundary = { module: "clients" } as const;
export const projectsBoundary = { module: "projects" } as const;
export const securityOperationsBoundary = {
  module: "security-operations",
  enforcer: new AgentToolPolicyEnforcer(),
} as const;
export const integrationsBoundary = { module: "integrations" } as const;
export const observabilityBoundary = { module: "observability" } as const;

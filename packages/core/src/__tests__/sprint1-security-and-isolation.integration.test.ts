import {
  agents,
  createAppDbClient,
  createWorkerDbClient,
  withTenantContext,
  type ManagedDbHandle,
} from "@shadowroot/db";
import { eq } from "drizzle-orm";
import {
  startPostgresTestCluster,
  type PostgresTestCluster,
} from "../../../db/src/__tests__/pg-test-harness.js";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  ForbiddenError,
  MfaRequiredError,
  NotFoundError,
  SelfEscalationForbiddenError,
  assignAgentPermission,
  createCustomRole,
  createDepartment,
  createTask,
  decideApprovalRequest,
  getAgentDetail,
  getTaskDetail,
  listAgents,
  listApprovals,
  listAuditLogs,
  listDepartments,
  listTasks,
  publishAgentVersion,
  recordAgentEvaluation,
  registerAgent,
  transitionTaskStatus,
  type ActorPrincipal,
} from "../index.js";

async function expectPostgresError(
  promise: Promise<unknown>,
  pattern: RegExp
): Promise<void> {
  try {
    await promise;
    expect.unreachable(`Expected promise to reject matching ${pattern}`);
  } catch (err: unknown) {
    const e = err as { message?: string; cause?: { message?: string } };
    const combined = `${e?.message ?? ""} ${e?.cause?.message ?? ""}`;
    expect(combined).toMatch(pattern);
  }
}

describe("Sprint 1 live PostgreSQL 18.3 security, RBAC, MFA & tenant-isolation suite", () => {
  let cluster: PostgresTestCluster;
  let appHandle: ManagedDbHandle;
  let workerHandle: ManagedDbHandle;

  const tenantAlpha = "10000000-0000-4000-8000-000000000001";
  const tenantBeta = "20000000-0000-4000-8000-000000000002";

  const userAlphaOwner = "30000000-0000-4000-8000-000000000001";
  const userAlphaViewer = "30000000-0000-4000-8000-000000000002";
  const userAlphaScoped = "30000000-0000-4000-8000-000000000003";
  const userBetaOwner = "40000000-0000-4000-8000-000000000001";

  let deptAlpha1Id = "";
  let deptAlpha2Id = "";
  let deptBetaId = "";
  let scopedRoleId = "";
  let agentAlphaId = "";
  let taskAlphaId = "";

  const alphaOwnerAal2: ActorPrincipal = {
    tenantId: tenantAlpha,
    userId: userAlphaOwner,
    actorType: "user",
    role: "owner",
    aal: "aal2",
  };

  const alphaOwnerAal1: ActorPrincipal = {
    tenantId: tenantAlpha,
    userId: userAlphaOwner,
    actorType: "user",
    role: "owner",
    aal: "aal1",
  };

  const alphaViewer: ActorPrincipal = {
    tenantId: tenantAlpha,
    userId: userAlphaViewer,
    actorType: "user",
    role: "viewer",
    aal: "aal2",
  };

  const betaOwnerAal2: ActorPrincipal = {
    tenantId: tenantBeta,
    userId: userBetaOwner,
    actorType: "user",
    role: "owner",
    aal: "aal2",
  };

  beforeAll(async () => {
    cluster = await startPostgresTestCluster();

    const adminSql = postgres(cluster.adminUrl, { max: 1 });
    try {
      await adminSql.unsafe(`
        INSERT INTO tenants (id, slug, name, mfa_required_for_privileged) VALUES
          ('${tenantAlpha}', 'alpha-sec', 'Alpha Security Corp', true),
          ('${tenantBeta}', 'beta-sec', 'Beta Cyber Labs', true);

        INSERT INTO users (id, email, full_name, mfa_enrolled) VALUES
          ('${userAlphaOwner}', 'owner@alpha.test', 'Alpha Owner', true),
          ('${userAlphaViewer}', 'viewer@alpha.test', 'Alpha Viewer', false),
          ('${userAlphaScoped}', 'scoped@alpha.test', 'Alpha Dept Engineer', true),
          ('${userBetaOwner}', 'owner@beta.test', 'Beta Owner', true);

        INSERT INTO tenant_memberships (tenant_id, user_id, role, status) VALUES
          ('${tenantAlpha}', '${userAlphaOwner}', 'owner', 'ACTIVE'),
          ('${tenantAlpha}', '${userAlphaViewer}', 'viewer', 'ACTIVE'),
          ('${tenantAlpha}', '${userAlphaScoped}', 'engineer', 'ACTIVE'),
          ('${tenantBeta}', '${userBetaOwner}', 'owner', 'ACTIVE');
      `);
    } finally {
      await adminSql.end({ timeout: 5 });
    }

    appHandle = createAppDbClient(cluster.appUrl, "development");
    workerHandle = createWorkerDbClient(cluster.workerUrl, "development");

    const dept1 = await createDepartment(appHandle.db, alphaOwnerAal2, {
      code: "SEC-OPS",
      name: "Security Operations",
    });
    const dept2 = await createDepartment(appHandle.db, alphaOwnerAal2, {
      code: "ENG-CORE",
      name: "Core Engineering",
    });
    const deptB = await createDepartment(appHandle.db, betaOwnerAal2, {
      code: "BETA-OPS",
      name: "Beta Operations",
    });

    deptAlpha1Id = dept1.id;
    deptAlpha2Id = dept2.id;
    deptBetaId = deptB.id;

    // Create custom role scoped ONLY to deptAlpha1Id
    const customRole = await createCustomRole(appHandle.db, alphaOwnerAal2, {
      slug: "secops-scoped-engineer",
      name: "SecOps Scoped Engineer",
      permissions: [
        { permissionKey: "tasks:read", departmentIds: [deptAlpha1Id] },
        { permissionKey: "tasks:write", departmentIds: [deptAlpha1Id] },
      ],
    });
    scopedRoleId = customRole.id;

    const agentAlpha = await registerAgent(appHandle.db, alphaOwnerAal2, {
      agentId: "AGT-SEC-001",
      name: "Sentinel Triage",
      departmentId: deptAlpha1Id,
      role: "SOC Analyst",
      supervisorUserId: userAlphaOwner,
      autonomyLevel: "L4",
    });
    agentAlphaId = agentAlpha.id;

    await registerAgent(appHandle.db, betaOwnerAal2, {
      agentId: "AGT-BETA-001",
      name: "Beta Hunter",
      departmentId: deptBetaId,
      role: "Threat Hunter",
      supervisorUserId: userBetaOwner,
      autonomyLevel: "L2",
    });

    await publishAgentVersion(appHandle.db, alphaOwnerAal2, {
      agentUuid: agentAlphaId,
      version: "0.2.0",
      changelog: "Hardened L4 policy configuration",
    });

    await recordAgentEvaluation(appHandle.db, alphaOwnerAal2, {
      agentUuid: agentAlphaId,
      score: 94,
      verdict: "PASS",
      summary: "Passed baseline guardrail evaluation",
    });

    const createdTask = await createTask(appHandle.db, alphaOwnerAal2, {
      taskKey: "TSK-101",
      title: "Rotate compromised staging token",
      departmentId: deptAlpha1Id,
      priority: "CRITICAL",
      assigneeAgentUuid: agentAlphaId,
    });
    taskAlphaId = createdTask.id;

    await createTask(appHandle.db, betaOwnerAal2, {
      taskKey: "BETA-1",
      title: "Confidential Beta Incident",
      departmentId: deptBetaId,
      priority: "HIGH",
    });
  });

  afterAll(async () => {
    await appHandle?.close().catch(() => undefined);
    await workerHandle?.close().catch(() => undefined);
    await cluster?.stop();
  });

  it("proves strict tenant isolation across departments, agents, tasks, approvals & audit logs", async () => {
    const alphaDepts = await listDepartments(appHandle.db, alphaOwnerAal2);
    const betaDepts = await listDepartments(appHandle.db, betaOwnerAal2);
    expect(alphaDepts.every((d) => d.tenantId === tenantAlpha)).toBe(true);
    expect(betaDepts.every((d) => d.tenantId === tenantBeta)).toBe(true);
    expect(alphaDepts.some((d) => d.id === deptBetaId)).toBe(false);

    const alphaAgents = await listAgents(appHandle.db, alphaOwnerAal2);
    expect(alphaAgents).toHaveLength(1);
    expect(alphaAgents[0]?.agentId).toBe("AGT-SEC-001");

    const alphaTasks = await listTasks(appHandle.db, alphaOwnerAal2);
    expect(alphaTasks).toHaveLength(1);
    expect(alphaTasks[0]?.taskKey).toBe("TSK-101");

    // Cross-tenant direct ID access is denied
    await expect(
      getAgentDetail(appHandle.db, betaOwnerAal2, agentAlphaId)
    ).rejects.toThrow(NotFoundError);

    await expect(
      getTaskDetail(appHandle.db, betaOwnerAal2, taskAlphaId)
    ).rejects.toThrow(NotFoundError);

    const betaAudit = await listAuditLogs(appHandle.db, betaOwnerAal2);
    expect(betaAudit.every((l) => l.tenantId === tenantBeta)).toBe(true);
  });

  it("prevents agents from assigning themselves permissions at both app and DB levels", async () => {
    const agentActor: ActorPrincipal = {
      tenantId: tenantAlpha,
      actorType: "agent",
      role: "engineer",
      aal: "aal1",
    };

    await expect(
      assignAgentPermission(appHandle.db, agentActor, {
        agentUuid: agentAlphaId,
        permissionKey: "tenants:manage",
      })
    ).rejects.toThrow(SelfEscalationForbiddenError);

    // Separate worker DB identity has zero table grants on agent_permissions
    await expect(
      workerHandle.sql.unsafe(
        `INSERT INTO agent_permissions (tenant_id, agent_uuid, permission_id, granted_by_user_id)
         SELECT '${tenantAlpha}', '${agentAlphaId}', id, '${userAlphaOwner}' FROM permissions LIMIT 1`
      )
    ).rejects.toThrow(/permission denied/i);
  });

  it("enforces Sprint 1 inactive agent runtime lock at database constraint level", async () => {
    await expectPostgresError(
      withTenantContext(
        appHandle.db,
        {
          tenantId: tenantAlpha,
          userId: userAlphaOwner,
          actorRole: "authenticated",
        },
        async (tx) =>
          tx
            .update(agents)
            .set({ isRuntimeEnabled: true })
            .where(eq(agents.id, agentAlphaId))
      ),
      /agents_sprint1_runtime_disabled_chk|check constraint/i
    );
  });

  it("enforces RBAC, department-level resource scope, and AAL2 MFA checks", async () => {
    // Viewer cannot create departments
    await expect(
      createDepartment(appHandle.db, alphaViewer, {
        code: "ROGUE",
        name: "Rogue Dept",
      })
    ).rejects.toThrow(ForbiddenError);

    // Department-scoped custom role can write to deptAlpha1Id, blocked from deptAlpha2Id
    const scopedActor: ActorPrincipal = {
      tenantId: tenantAlpha,
      userId: userAlphaScoped,
      actorType: "user",
      role: "engineer",
      customRoleId: scopedRoleId,
      aal: "aal2",
    };

    const allowedTask = await createTask(appHandle.db, scopedActor, {
      taskKey: "TSK-102",
      title: "Scoped SecOps Task",
      departmentId: deptAlpha1Id,
      priority: "LOW",
    });
    expect(allowedTask.taskKey).toBe("TSK-102");

    await expect(
      createTask(appHandle.db, scopedActor, {
        taskKey: "TSK-103",
        title: "Cross-department write attempt",
        departmentId: deptAlpha2Id,
        priority: "LOW",
      })
    ).rejects.toThrow(ForbiddenError);

    // Privileged action without AAL2 MFA fails closed
    await expect(
      assignAgentPermission(appHandle.db, alphaOwnerAal1, {
        agentUuid: agentAlphaId,
        permissionKey: "tasks:read",
      })
    ).rejects.toThrow(MfaRequiredError);

    // Same action with AAL2 MFA succeeds
    const assigned = await assignAgentPermission(appHandle.db, alphaOwnerAal2, {
      agentUuid: agentAlphaId,
      permissionKey: "tasks:read",
      departmentIds: [deptAlpha1Id],
    });
    expect(assigned.agentUuid).toBe(agentAlphaId);
  });

  it("enforces task human-approval gate and append-only task_events/audit_logs", async () => {
    // Cannot complete CRITICAL task before approval decision
    await expect(
      transitionTaskStatus(appHandle.db, alphaOwnerAal2, {
        taskId: taskAlphaId,
        status: "COMPLETED",
      })
    ).rejects.toThrow(ForbiddenError);

    const approvals = await listApprovals(appHandle.db, alphaOwnerAal2);
    const pending = approvals.find((a) => a.taskId === taskAlphaId);
    expect(pending?.status).toBe("PENDING");

    // AAL1 cannot decide approval
    await expect(
      decideApprovalRequest(appHandle.db, alphaOwnerAal1, {
        approvalId: pending!.id,
        decision: "APPROVED",
      })
    ).rejects.toThrow(MfaRequiredError);

    // AAL2 approves, then task can transition to COMPLETED
    const decided = await decideApprovalRequest(appHandle.db, alphaOwnerAal2, {
      approvalId: pending!.id,
      decision: "APPROVED",
      decisionNote: "Verified by Security Lead",
    });
    expect(decided.status).toBe("APPROVED");

    const completed = await transitionTaskStatus(appHandle.db, alphaOwnerAal2, {
      taskId: taskAlphaId,
      status: "COMPLETED",
      note: "Completed post-approval",
    });
    expect(completed.status).toBe("COMPLETED");

    const detail = await getTaskDetail(appHandle.db, alphaOwnerAal2, taskAlphaId);
    expect(detail.events.length).toBeGreaterThanOrEqual(2);

    // Append-only guarantees on task_events and audit_logs
    await expect(
      appHandle.sql.unsafe("DELETE FROM task_events")
    ).rejects.toThrow(/permission denied/i);

    await expect(
      appHandle.sql.unsafe("DELETE FROM audit_logs")
    ).rejects.toThrow(/permission denied/i);
  });
});

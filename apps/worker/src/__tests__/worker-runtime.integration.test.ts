import {
  CentralModelGateway,
  LocalDeterministicPolicyProvider,
} from "@shadowroot/ai-gateway";
import {
  assignAgentPermission,
  createDepartment,
  createTask,
  decideApprovalRequest,
  dispatchWorkflowRun,
  getTaskDetail,
  ingestKnowledgeDocument,
  listWorkflowRuns,
  registerAgent,
  toggleAgentRuntime,
  type ActorPrincipal,
  type EnqueuedAgentTaskJob,
} from "@shadowroot/core";
import {
  agentPermissions,
  createAppDbClient,
  createWorkerDbClient,
  withTenantContext,
  type ManagedDbHandle,
} from "@shadowroot/db";
import type { Job } from "bullmq";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  startPostgresTestCluster,
  type PostgresTestCluster,
} from "../../../../packages/db/src/__tests__/pg-test-harness.js";
import {
  ToolPolicyViolationError,
  invokePolicyCheckedWorkerTool,
} from "../policy/tool-policy-enforcer.js";
import { createAgentTaskProcessor } from "../processors/agent-task.processor.js";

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

describe("Phase 2 Live shadowroot_worker LangGraph Runtime & Tool Policy Enforcer suite", () => {
  let cluster: PostgresTestCluster;
  let appHandle: ManagedDbHandle;
  let workerHandle: ManagedDbHandle;

  const tenantAlpha = "15000000-0000-4000-8000-000000000001";
  const userAlphaOwner = "36000000-0000-4000-8000-000000000001";

  const alphaOwnerAal2: ActorPrincipal = {
    tenantId: tenantAlpha,
    userId: userAlphaOwner,
    actorType: "user",
    role: "owner",
    aal: "aal2",
  };

  beforeAll(async () => {
    cluster = await startPostgresTestCluster();

    const adminSql = postgres(cluster.adminUrl, { max: 1 });
    try {
      await adminSql.unsafe(`
        INSERT INTO tenants (
          id, slug, name, mfa_required_for_privileged, allow_external_ai_security_data
        ) VALUES
          ('${tenantAlpha}', 'alpha-p2', 'Alpha Phase 2', true, false);

        INSERT INTO users (id, email, full_name, mfa_enrolled) VALUES
          ('${userAlphaOwner}', 'owner@alpha-p2.test', 'Alpha Owner', true);

        INSERT INTO tenant_memberships (tenant_id, user_id, role, status) VALUES
          ('${tenantAlpha}', '${userAlphaOwner}', 'owner', 'ACTIVE');
      `);
    } finally {
      await adminSql.end({ timeout: 5 });
    }

    appHandle = createAppDbClient(cluster.appUrl, "development");
    workerHandle = createWorkerDbClient(cluster.workerUrl, "development");
  });

  afterAll(async () => {
    await appHandle?.close().catch(() => undefined);
    await workerHandle?.close().catch(() => undefined);
    await cluster?.stop();
  });

  it("executes L1 workflow via shadowroot_worker, enforces explicit agent_permissions & department scopes, and records task_events", async () => {
    const secDept = await createDepartment(appHandle.db, alphaOwnerAal2, {
      code: "SEC-P2",
      name: "Security Operations P2",
    });
    const finDept = await createDepartment(appHandle.db, alphaOwnerAal2, {
      code: "FIN-P2",
      name: "Finance Operations P2",
    });

    const sentinel = await registerAgent(appHandle.db, alphaOwnerAal2, {
      agentId: "SENTINEL-P2",
      name: "Sentinel Worker Agent",
      departmentId: secDept.id,
      role: "SOC Analyst",
      supervisorUserId: userAlphaOwner,
      autonomyLevel: "L1",
    });

    // Grant ONLY tasks:read scoped to secDept (intentionally omit knowledge:read first)
    await assignAgentPermission(appHandle.db, alphaOwnerAal2, {
      agentUuid: sentinel.id,
      permissionKey: "tasks:read",
      departmentIds: [secDept.id],
    });

    await ingestKnowledgeDocument(appHandle.db, alphaOwnerAal2, {
      docCode: "RUNBOOK-SOC-01",
      title: "Zero-Trust Webhook Triage Runbook",
      category: "RUNBOOK",
      classification: "INTERNAL",
      departmentId: secDept.id,
      body: "Verify HMAC replay window and inspect correlation audit receipts before escalating telemetry anomalies.",
    });

    const secTask = await createTask(appHandle.db, alphaOwnerAal2, {
      taskKey: "TSK-201",
      title: "Investigate webhook latency spike",
      departmentId: secDept.id,
      priority: "HIGH",
      assigneeAgentUuid: sentinel.id,
    });

    const finTask = await createTask(appHandle.db, alphaOwnerAal2, {
      taskKey: "FIN-999",
      title: "Confidential Payroll Reconciliation",
      departmentId: finDept.id,
      priority: "MEDIUM",
    });

    // Direct policy check: out-of-department task is blocked for Sentinel
    await expect(
      withTenantContext(
        workerHandle.db,
        { tenantId: tenantAlpha, actorRole: "worker" },
        async (tx) =>
          invokePolicyCheckedWorkerTool(tx, {
            tenantId: tenantAlpha,
            agentUuid: sentinel.id,
            toolName: "read_task_context",
            inputRef: "telemetry",
            taskId: finTask.id,
          })
      )
    ).rejects.toThrow(ToolPolicyViolationError);

    // Enable controlled L1 runtime (AAL2)
    await toggleAgentRuntime(appHandle.db, alphaOwnerAal2, {
      agentUuid: sentinel.id,
      isRuntimeEnabled: true,
    });

    const enqueuedJobs: EnqueuedAgentTaskJob[] = [];
    const dispatched = await dispatchWorkflowRun(
      appHandle.db,
      alphaOwnerAal2,
      {
        agentUuid: sentinel.id,
        requestedAction: "OBSERVE_TELEMETRY",
        dataClassification: "INTERNAL",
        inputRef: "webhook telemetry anomaly",
        taskId: secTask.id,
      },
      async (job) => {
        enqueuedJobs.push(job);
        return `bullmq:${job.correlationId}`;
      }
    );

    expect(dispatched.dispatchedToQueue).toBe(true);
    expect(enqueuedJobs).toHaveLength(1);

    const modelGateway = new CentralModelGateway({
      providers: [new LocalDeterministicPolicyProvider()],
    });
    const processor = createAgentTaskProcessor({
      db: workerHandle.db,
      modelGateway,
      envAllowExternalSecurityData: false,
    });

    // Process queued job using restricted shadowroot_worker connection
    const firstResult = await processor({
      id: `bullmq:${enqueuedJobs[0]!.correlationId}`,
      data: enqueuedJobs[0]!,
    } as unknown as Job);

    expect(firstResult.status).toBe("EXECUTED");
    expect(firstResult.invokedTools).toEqual(["read_task_context"]);
    expect(firstResult.deniedTools).toEqual([
      "search_verified_knowledge(missing:knowledge:read)",
    ]);

    // Task detail reflects agent.workflow_completed event written by shadowroot_worker
    const taskDetail = await getTaskDetail(
      appHandle.db,
      alphaOwnerAal2,
      secTask.id
    );
    expect(
      taskDetail.events.some((e) => e.eventType === "agent.workflow_completed")
    ).toBe(true);

    // Now grant knowledge:read via AAL2 human operator and verify second run invokes both tools
    await assignAgentPermission(appHandle.db, alphaOwnerAal2, {
      agentUuid: sentinel.id,
      permissionKey: "knowledge:read",
      departmentIds: [secDept.id],
    });

    const secondDispatched = await dispatchWorkflowRun(
      appHandle.db,
      alphaOwnerAal2,
      {
        agentUuid: sentinel.id,
        requestedAction: "OBSERVE_TELEMETRY",
        dataClassification: "INTERNAL",
        inputRef: "webhook",
        taskId: secTask.id,
      },
      async (job) => {
        enqueuedJobs.push(job);
        return `bullmq:${job.correlationId}`;
      }
    );
    expect(secondDispatched.dispatchedToQueue).toBe(true);

    const secondResult = await processor({
      id: `bullmq:${enqueuedJobs[1]!.correlationId}`,
      data: enqueuedJobs[1]!,
    } as unknown as Job);
    expect(secondResult.invokedTools).toEqual([
      "read_task_context",
      "search_verified_knowledge",
    ]);
    expect(secondResult.deniedTools).toEqual([]);

    // shadowroot_worker still cannot INSERT/UPDATE/DELETE agent_permissions (zero self-escalation)
    await expectPostgresError(
      withTenantContext(
        workerHandle.db,
        { tenantId: tenantAlpha, actorRole: "worker" },
        async (tx) => tx.delete(agentPermissions)
      ),
      /permission denied/i
    );
  });

  it("closes the human-in-the-loop AAL2 approval -> BullMQ resume -> shadowroot_worker execution and rejection loops", async () => {
    const opsDept = await createDepartment(appHandle.db, alphaOwnerAal2, {
      code: "OPS-P2",
      name: "Infrastructure Operations P2",
    });

    const vectorAgent = await registerAgent(appHandle.db, alphaOwnerAal2, {
      agentId: "VECTOR-P2",
      name: "Vector Response Agent",
      departmentId: opsDept.id,
      role: "Incident Responder",
      supervisorUserId: userAlphaOwner,
      autonomyLevel: "L4",
    });

    // 1. Dispatching a CRITICAL action parks the run in AWAITING_HUMAN_APPROVAL without enqueueing
    const parked = await dispatchWorkflowRun(
      appHandle.db,
      alphaOwnerAal2,
      {
        agentUuid: vectorAgent.id,
        requestedAction: "ROTATE_COMPROMISED_CREDENTIALS",
        dataClassification: "CONFIDENTIAL",
        inputRef: "incident-ref:INC-2026-88",
      },
      async () => "should-not-enqueue-yet"
    );

    expect(parked.dispatchedToQueue).toBe(false);
    expect(parked.run.status).toBe("AWAITING_HUMAN_APPROVAL");
    expect(parked.approvalRequest?.status).toBe("PENDING");

    // 2. Human AAL2 approval resumes the workflow run onto the queue with approvalRequestId attached
    const resumedJobs: EnqueuedAgentTaskJob[] = [];
    const approved = await decideApprovalRequest(
      appHandle.db,
      alphaOwnerAal2,
      {
        approvalId: parked.approvalRequest!.id,
        decision: "APPROVED",
        decisionNote: "Verified incident scope; proceed with controlled rotation plan.",
      },
      async (job) => {
        resumedJobs.push(job);
        return `bullmq:${job.correlationId}-approved`;
      }
    );

    expect(approved.status).toBe("APPROVED");
    expect(resumedJobs).toHaveLength(1);
    expect(resumedJobs[0]!.approvalRequestId).toBe(parked.approvalRequest!.id);

    const modelGateway = new CentralModelGateway({
      providers: [new LocalDeterministicPolicyProvider()],
    });
    const processor = createAgentTaskProcessor({
      db: workerHandle.db,
      modelGateway,
      envAllowExternalSecurityData: false,
    });

    // 3. shadowroot_worker verifies the APPROVED DB record and completes the run
    const workerOut = await processor({
      id: `bullmq:${resumedJobs[0]!.correlationId}-approved`,
      data: resumedJobs[0]!,
    } as unknown as Job);

    expect(workerOut.status).toBe("EXECUTED");

    // 4. Rejection path transitions parked workflow_run directly to REJECTED without enqueueing
    const parkedForReject = await dispatchWorkflowRun(
      appHandle.db,
      alphaOwnerAal2,
      {
        agentUuid: vectorAgent.id,
        requestedAction: "MODIFY_FIREWALL_RULE",
        dataClassification: "CONFIDENTIAL",
        inputRef: "fw-policy:egress-block-443",
      }
    );

    const rejectedJobs: EnqueuedAgentTaskJob[] = [];
    await decideApprovalRequest(
      appHandle.db,
      alphaOwnerAal2,
      {
        approvalId: parkedForReject.approvalRequest!.id,
        decision: "REJECTED",
        decisionNote: "Change window frozen.",
      },
      async (job) => {
        rejectedJobs.push(job);
        return "unexpected";
      }
    );
    expect(rejectedJobs).toHaveLength(0);

    const runs = await listWorkflowRuns(appHandle.db, alphaOwnerAal2);
    const approvedRun = runs.find((r) => r.id === parked.run.id);
    const rejectedRun = runs.find((r) => r.id === parkedForReject.run.id);
    expect(approvedRun?.status).toBe("COMPLETED");
    expect(rejectedRun?.status).toBe("REJECTED");
  });
});

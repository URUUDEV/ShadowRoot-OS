import { describe, expect, it, vi } from "vitest";
import type { ModelGateway } from "@shadowroot/ai-gateway";
import {
  DisallowedAgentActionError,
  buildApprovalGatedAgentGraph,
} from "../orchestration/approval-gated-graph.js";

describe("apps/worker LangGraph human-approval & allowlist controls", () => {
  const baseInput = {
    tenantId: "11111111-1111-4111-8111-111111111111",
    correlationId: "22222222-2222-4222-8222-222222222222",
    dataClassification: "CLIENT_SECURITY_EVIDENCE" as const,
    inputRef: "tenants/t1/evidence/ev1/report.json",
    privacyPolicy: {
      tenantId: "11111111-1111-4111-8111-111111111111",
      allowExternalSecurityData: false,
      approvedExternalProviders: [],
    },
    requiresHumanApproval: false,
    status: "INITIALIZED" as const,
    resultSummary: undefined,
  };

  it("blocks arbitrary or unallowlisted actions immediately", async () => {
    const generate = vi.fn();
    const graph = buildApprovalGatedAgentGraph({ generate } as ModelGateway);

    await expect(
      graph.invoke({
        ...baseInput,
        requestedAction: "ARBITRARY_SHELL_EXEC",
        approvalStatus: "APPROVED",
        approvedByUserId: "33333333-3333-4333-8333-333333333333",
      })
    ).rejects.toThrow(DisallowedAgentActionError);

    expect(generate).not.toHaveBeenCalled();
  });

  it("halts critical actions at AWAITING_HUMAN_APPROVAL without invoking model", async () => {
    const generate = vi.fn();
    const graph = buildApprovalGatedAgentGraph({ generate } as ModelGateway);

    const out = await graph.invoke({
      ...baseInput,
      requestedAction: "ROTATE_COMPROMISED_CREDENTIALS",
      approvalStatus: "PENDING",
      approvedByUserId: undefined,
    });

    expect(out.status).toBe("AWAITING_HUMAN_APPROVAL");
    expect(out.requiresHumanApproval).toBe(true);
    expect(generate).not.toHaveBeenCalled();
  });

  it("executes critical action only after explicit human approval", async () => {
    const generate = vi.fn().mockResolvedValue({
      providerId: "local-sandbox",
      modelId: "policy-v1",
      content: "executed",
      effectiveClassification: "CLIENT_SECURITY_EVIDENCE",
    });
    const graph = buildApprovalGatedAgentGraph({ generate } as ModelGateway);

    const out = await graph.invoke({
      ...baseInput,
      requestedAction: "ROTATE_COMPROMISED_CREDENTIALS",
      approvalStatus: "APPROVED",
      approvedByUserId: "33333333-3333-4333-8333-333333333333",
    });

    expect(out.status).toBe("EXECUTED");
    expect(generate).toHaveBeenCalledTimes(1);
  });
});

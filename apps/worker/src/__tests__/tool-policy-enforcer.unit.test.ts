import { describe, expect, it } from "vitest";
import {
  ALLOWLISTED_WORKER_TOOLS,
  ToolPolicyViolationError,
  invokePolicyCheckedWorkerTool,
  isAllowlistedWorkerTool,
} from "../policy/tool-policy-enforcer.js";

describe("apps/worker AgentToolPolicyEnforcer allowlist", () => {
  it("recognizes only canonical read-only worker tools", () => {
    for (const tool of ALLOWLISTED_WORKER_TOOLS) {
      expect(isAllowlistedWorkerTool(tool)).toBe(true);
    }
    expect(isAllowlistedWorkerTool("exec_shell")).toBe(false);
    expect(isAllowlistedWorkerTool("http_post_external")).toBe(false);
    expect(isAllowlistedWorkerTool("mutate_database")).toBe(false);
  });

  it("fails closed before touching PostgreSQL when tool is unallowlisted", async () => {
    await expect(
      invokePolicyCheckedWorkerTool({} as never, {
        tenantId: "11111111-1111-4111-8111-111111111111",
        agentUuid: "22222222-2222-4222-8222-222222222222",
        toolName: "exec_shell",
        inputRef: "whoami",
      })
    ).rejects.toThrow(ToolPolicyViolationError);
  });
});

import { describe, expect, it, vi } from "vitest";
import {
  CentralModelGateway,
  PrivacyPolicyFallbackDeniedError,
  PrivacyPolicyViolationError,
  classifyModelPayload,
  type ModelProviderAdapter,
} from "../index.js";

function makeProvider(
  overrides: Partial<ModelProviderAdapter>
): ModelProviderAdapter {
  return {
    id: "provider-default",
    locality: "local",
    zeroDataRetention: true,
    supportedCapabilities: ["reasoning", "classification", "summarization"],
    defaultModelId: "model-v1",
    async invoke() {
      return { content: "ok" };
    },
    ...overrides,
  };
}

describe("@shadowroot/ai-gateway policy and fail-closed routing", () => {
  it("automatically upgrades classification when security evidence markers appear", () => {
    const classification = classifyModelPayload({
      declaredClassification: "INTERNAL",
      messages: [
        {
          role: "user",
          content:
            "Inspect artifact tenants/t1/evidence/ev1/scan.json for CVE-2025-1234",
        },
      ],
    });
    expect(classification).toBe("CLIENT_SECURITY_EVIDENCE");
  });

  it("blocks external providers for CLIENT_SECURITY_EVIDENCE unless explicitly permitted", async () => {
    const externalInvoke = vi.fn().mockResolvedValue({ content: "leaked" });
    const externalProvider = makeProvider({
      id: "external-openai",
      locality: "external",
      zeroDataRetention: true,
      invoke: externalInvoke,
    });

    const gateway = new CentralModelGateway({ providers: [externalProvider] });

    await expect(
      gateway.generate({
        correlationId: "corr-1",
        capability: "reasoning",
        declaredClassification: "CLIENT_SECURITY_EVIDENCE",
        privacyPolicy: {
          tenantId: "tenant-1",
          allowExternalSecurityData: false,
          approvedExternalProviders: [],
        },
        messages: [{ role: "user", content: "Analyze security finding" }],
      })
    ).rejects.toThrow(PrivacyPolicyViolationError);

    expect(externalInvoke).not.toHaveBeenCalled();
  });

  it("permits external provider ONLY when tenant allows it, allowlists provider, and ZDR is true", async () => {
    const externalProvider = makeProvider({
      id: "external-zdr",
      locality: "external",
      zeroDataRetention: true,
      invoke: vi.fn().mockResolvedValue({ content: "compliant-output" }),
    });

    const gateway = new CentralModelGateway({ providers: [externalProvider] });
    const res = await gateway.generate({
      correlationId: "corr-2",
      capability: "reasoning",
      declaredClassification: "CLIENT_SECURITY_EVIDENCE",
      privacyPolicy: {
        tenantId: "tenant-1",
        allowExternalSecurityData: true,
        approvedExternalProviders: ["external-zdr"],
      },
      messages: [{ role: "user", content: "Summarize evidence" }],
    });

    expect(res.providerId).toBe("external-zdr");
    expect(res.content).toBe("compliant-output");
  });

  it("fails CLOSED when local provider errors — never falls back to blocked external provider", async () => {
    const localFailing = makeProvider({
      id: "local-vllm",
      locality: "local",
      invoke: vi.fn().mockRejectedValue(new Error("local GPU unavailable")),
    });
    const externalBlocked = makeProvider({
      id: "external-fallback",
      locality: "external",
      zeroDataRetention: false,
      invoke: vi.fn().mockResolvedValue({ content: "should-never-run" }),
    });

    const gateway = new CentralModelGateway({
      providers: [localFailing, externalBlocked],
    });

    await expect(
      gateway.generate({
        correlationId: "corr-3",
        capability: "reasoning",
        declaredClassification: "CLIENT_SECURITY_EVIDENCE",
        privacyPolicy: {
          tenantId: "tenant-1",
          allowExternalSecurityData: false,
          approvedExternalProviders: [],
        },
        messages: [{ role: "user", content: "Analyze evidence" }],
      })
    ).rejects.toThrow(PrivacyPolicyFallbackDeniedError);

    expect(externalBlocked.invoke).not.toHaveBeenCalled();
  });
});

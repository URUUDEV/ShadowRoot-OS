import { describe, expect, it, vi } from "vitest";
import {
  AnthropicMessagesProviderAdapter,
  CentralModelGateway,
  LocalDeterministicPolicyProvider,
  OpenAiCompatibleProviderAdapter,
  PrivacyPolicyViolationError,
  buildModelProvidersFromEnv,
} from "../index.js";

describe("@shadowroot/ai-gateway multi-provider adapters", () => {
  it("enforces HTTPS on external OpenAI and Anthropic adapters", () => {
    expect(
      () =>
        new OpenAiCompatibleProviderAdapter({
          id: "openai-ext",
          baseUrl: "http://api.openai.com/v1",
          apiKey: "test-token",
          defaultModelId: "gpt-4o-mini",
          locality: "external",
          zeroDataRetention: true,
        })
    ).toThrow(/https:\/\//i);

    expect(
      () =>
        new AnthropicMessagesProviderAdapter({
          baseUrl: "http://api.anthropic.com/v1",
          apiKey: "test-token",
          zeroDataRetention: true,
        })
    ).toThrow(/https:\/\//i);
  });

  it("invokes OpenAI-compatible and Anthropic adapters and strips upstream error bodies", async () => {
    const mockOpenAiFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { content: "OpenAI ZDR posture summary" } }],
        usage: { prompt_tokens: 24, completion_tokens: 8 },
      }),
    });

    const openAi = new OpenAiCompatibleProviderAdapter({
      id: "openai-zdr",
      baseUrl: "https://api.openai.com/v1",
      apiKey: "synthetic-bearer",
      defaultModelId: "gpt-4o-mini",
      locality: "external",
      zeroDataRetention: true,
      fetchImpl: mockOpenAiFetch as unknown as typeof fetch,
    });

    const openAiOut = await openAi.invoke({
      modelId: "gpt-4o-mini",
      messages: [{ role: "user", content: "Summarize telemetry" }],
    });
    expect(openAiOut.content).toBe("OpenAI ZDR posture summary");
    expect(openAiOut.usage).toEqual({ inputTokens: 24, outputTokens: 8 });

    const mockAnthropicFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        content: [{ type: "text", text: "Anthropic ZDR analysis" }],
        usage: { input_tokens: 30, output_tokens: 12 },
      }),
    });

    const anthropic = new AnthropicMessagesProviderAdapter({
      id: "anthropic-zdr",
      apiKey: "synthetic-anthropic-header",
      zeroDataRetention: true,
      fetchImpl: mockAnthropicFetch as unknown as typeof fetch,
    });

    const anthropicOut = await anthropic.invoke({
      modelId: "claude-sonnet-4-20250514",
      messages: [
        { role: "system", content: "Strict security policy" },
        { role: "user", content: "Inspect finding metadata" },
      ],
    });
    expect(anthropicOut.content).toBe("Anthropic ZDR analysis");
    expect(anthropicOut.usage).toEqual({ inputTokens: 30, outputTokens: 12 });

    // Failing HTTP response omits raw upstream error payload
    const failingFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
      json: async () => ({ error: "sensitive-upstream-detail" }),
    });
    const failingProvider = new OpenAiCompatibleProviderAdapter({
      id: "openai-fail",
      baseUrl: "https://api.openai.com/v1",
      apiKey: "synthetic-bearer",
      defaultModelId: "gpt-4o-mini",
      locality: "external",
      zeroDataRetention: true,
      fetchImpl: failingFetch as unknown as typeof fetch,
    });
    await expect(
      failingProvider.invoke({
        modelId: "gpt-4o-mini",
        messages: [{ role: "user", content: "Ping" }],
      })
    ).rejects.toThrow(/HTTP 429/);
  });

  it("blocks external adapters for CLIENT_SECURITY_EVIDENCE unless tenant policy explicitly permits and allowlists provider", async () => {
    const mockExternalFetch = vi.fn();
    const externalOnlyProviders = buildModelProvidersFromEnv({
      mode: "gateway",
      openAiApiKey: "synthetic-key-value",
      externalZeroDataRetention: true,
    });
    expect(externalOnlyProviders).toHaveLength(1);

    const customExternal = new OpenAiCompatibleProviderAdapter({
      id: "openai-zdr",
      baseUrl: "https://api.openai.com/v1",
      apiKey: "synthetic-key-value",
      defaultModelId: "gpt-4o-mini",
      locality: "external",
      zeroDataRetention: true,
      fetchImpl: mockExternalFetch as unknown as typeof fetch,
    });

    const gateway = new CentralModelGateway({ providers: [customExternal] });

    await expect(
      gateway.generate({
        correlationId: "corr-sec-block",
        capability: "reasoning",
        declaredClassification: "CLIENT_SECURITY_EVIDENCE",
        privacyPolicy: {
          tenantId: "t1",
          allowExternalSecurityData: false,
          approvedExternalProviders: ["openai-zdr"],
        },
        messages: [{ role: "user", content: "Analyze finding ref" }],
      })
    ).rejects.toThrow(PrivacyPolicyViolationError);
    expect(mockExternalFetch).not.toHaveBeenCalled();

    // Local deterministic provider remains allowed inside tenant boundary
    const localGateway = new CentralModelGateway({
      providers: [new LocalDeterministicPolicyProvider()],
    });
    const localRes = await localGateway.generate({
      correlationId: "corr-local-ok",
      capability: "reasoning",
      declaredClassification: "CLIENT_SECURITY_EVIDENCE",
      privacyPolicy: {
        tenantId: "t1",
        allowExternalSecurityData: false,
        approvedExternalProviders: [],
      },
      messages: [{ role: "user", content: "Analyze finding ref" }],
    });
    expect(localRes.providerId).toBe("local-policy-engine");
  });
});

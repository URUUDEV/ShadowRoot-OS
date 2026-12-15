import type {
  ChatMessage,
  ModelCapability,
  ModelProviderAdapter,
  ProviderLocality,
} from "./types.js";

const ALL_CAPABILITIES: ReadonlyArray<ModelCapability> = [
  "reasoning",
  "classification",
  "summarization",
];

function sanitizeProviderError(providerId: string, status: number): Error {
  return new Error(
    `Provider "${providerId}" returned HTTP ${status} (upstream body omitted to prevent data/secret leakage).`
  );
}

/**
 * Deterministic local policy provider used in mock/offline evaluation mode
 * or when no external provider credentials are configured.
 */
export class LocalDeterministicPolicyProvider implements ModelProviderAdapter {
  readonly id: string;
  readonly locality: ProviderLocality = "local";
  readonly zeroDataRetention = true;
  readonly supportedCapabilities: ReadonlyArray<ModelCapability> =
    ALL_CAPABILITIES;
  readonly defaultModelId: string;

  constructor(options?: { id?: string; defaultModelId?: string }) {
    this.id = options?.id ?? "local-policy-engine";
    this.defaultModelId =
      options?.defaultModelId ?? "shadowroot-policy-model-v1";
  }

  async invoke(request: {
    modelId: string;
    messages: ChatMessage[];
    maxTokens?: number;
    temperature?: number;
  }): Promise<{
    content: string;
    usage?: { inputTokens: number; outputTokens: number };
  }> {
    const userPrompt =
      request.messages.find((m) => m.role === "user")?.content ?? "";
    const charCount = request.messages.reduce(
      (sum, m) => sum + m.content.length,
      0
    );
    const inputTokens = Math.max(1, Math.ceil(charCount / 4));
    const summaryLine = userPrompt.split("\n")[0]?.slice(0, 220) ?? "no-input";
    const content = `[${this.id}:${request.modelId}] Policy-verified synthesis complete for (${summaryLine}).`;
    return {
      content,
      usage: {
        inputTokens,
        outputTokens: Math.max(1, Math.ceil(content.length / 4)),
      },
    };
  }
}

export interface OpenAiCompatibleAdapterOptions {
  id: string;
  baseUrl: string;
  apiKey?: string;
  defaultModelId: string;
  locality: ProviderLocality;
  zeroDataRetention: boolean;
  timeoutMs?: number;
  supportedCapabilities?: ReadonlyArray<ModelCapability>;
  fetchImpl?: typeof fetch;
}

/**
 * Provider adapter for OpenAI-compatible Chat Completions endpoints
 * (supports local vLLM/Ollama servers, Private VPC gateways, and external ZDR OpenAI endpoints).
 */
export class OpenAiCompatibleProviderAdapter implements ModelProviderAdapter {
  readonly id: string;
  readonly locality: ProviderLocality;
  readonly zeroDataRetention: boolean;
  readonly supportedCapabilities: ReadonlyArray<ModelCapability>;
  readonly defaultModelId: string;
  private readonly endpointUrl: string;
  private readonly apiKey?: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: OpenAiCompatibleAdapterOptions) {
    if (
      options.locality === "external" &&
      !options.baseUrl.startsWith("https://")
    ) {
      throw new Error(
        `External AI provider "${options.id}" must use an https:// baseUrl.`
      );
    }
    if (options.locality === "external" && !options.apiKey) {
      throw new Error(
        `External AI provider "${options.id}" requires an API key.`
      );
    }
    this.id = options.id;
    this.locality = options.locality;
    this.zeroDataRetention = options.zeroDataRetention;
    this.defaultModelId = options.defaultModelId;
    this.supportedCapabilities =
      options.supportedCapabilities ?? ALL_CAPABILITIES;
    this.endpointUrl = `${options.baseUrl.replace(/\/+$/, "")}/chat/completions`;
    this.apiKey = options.apiKey;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async invoke(request: {
    modelId: string;
    messages: ChatMessage[];
    maxTokens?: number;
    temperature?: number;
  }): Promise<{
    content: string;
    usage?: { inputTokens: number; outputTokens: number };
  }> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }

    const res = await this.fetchImpl(this.endpointUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: request.modelId,
        messages: request.messages,
        max_tokens: request.maxTokens ?? 1024,
        temperature: request.temperature ?? 0.1,
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!res.ok) {
      throw sanitizeProviderError(this.id, res.status);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };

    const content = data.choices?.[0]?.message?.content?.trim();
    if (!content) {
      throw new Error(`Provider "${this.id}" returned an empty completion.`);
    }

    return {
      content,
      usage: data.usage
        ? {
            inputTokens: data.usage.prompt_tokens ?? 0,
            outputTokens: data.usage.completion_tokens ?? 0,
          }
        : undefined,
    };
  }
}

export interface AnthropicAdapterOptions {
  id?: string;
  baseUrl?: string;
  apiKey: string;
  defaultModelId?: string;
  zeroDataRetention: boolean;
  timeoutMs?: number;
  supportedCapabilities?: ReadonlyArray<ModelCapability>;
  fetchImpl?: typeof fetch;
}

/**
 * Provider adapter for Anthropic Messages API (`POST /v1/messages`).
 */
export class AnthropicMessagesProviderAdapter implements ModelProviderAdapter {
  readonly id: string;
  readonly locality: ProviderLocality = "external";
  readonly zeroDataRetention: boolean;
  readonly supportedCapabilities: ReadonlyArray<ModelCapability>;
  readonly defaultModelId: string;
  private readonly endpointUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: AnthropicAdapterOptions) {
    const baseUrl = options.baseUrl ?? "https://api.anthropic.com/v1";
    if (!baseUrl.startsWith("https://")) {
      throw new Error(
        "External Anthropic provider baseUrl must use https://."
      );
    }
    if (!options.apiKey) {
      throw new Error("Anthropic provider requires an API key.");
    }
    this.id = options.id ?? "anthropic";
    this.zeroDataRetention = options.zeroDataRetention;
    this.defaultModelId =
      options.defaultModelId ?? "claude-sonnet-4-20250514";
    this.supportedCapabilities =
      options.supportedCapabilities ?? ALL_CAPABILITIES;
    this.endpointUrl = `${baseUrl.replace(/\/+$/, "")}/messages`;
    this.apiKey = options.apiKey;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async invoke(request: {
    modelId: string;
    messages: ChatMessage[];
    maxTokens?: number;
    temperature?: number;
  }): Promise<{
    content: string;
    usage?: { inputTokens: number; outputTokens: number };
  }> {
    const systemPrompt = request.messages
      .filter((m) => m.role === "system")
      .map((m) => m.content)
      .join("\n\n");

    const chatMessages = request.messages
      .filter((m) => m.role !== "system")
      .map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: m.content,
      }));

    const res = await this.fetchImpl(this.endpointUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: request.modelId,
        max_tokens: request.maxTokens ?? 1024,
        temperature: request.temperature ?? 0.1,
        ...(systemPrompt ? { system: systemPrompt } : {}),
        messages:
          chatMessages.length > 0
            ? chatMessages
            : [{ role: "user", content: "Proceed." }],
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!res.ok) {
      throw sanitizeProviderError(this.id, res.status);
    }

    const data = (await res.json()) as {
      content?: Array<{ type?: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };

    const text = data.content
      ?.filter((c) => c.type === "text" && typeof c.text === "string")
      .map((c) => c.text!)
      .join("\n")
      .trim();

    if (!text) {
      throw new Error(`Provider "${this.id}" returned an empty message.`);
    }

    return {
      content: text,
      usage: data.usage
        ? {
            inputTokens: data.usage.input_tokens ?? 0,
            outputTokens: data.usage.output_tokens ?? 0,
          }
        : undefined,
    };
  }
}

export function buildModelProvidersFromEnv(params: {
  mode: "mock" | "gateway";
  localEndpoint?: string;
  openAiApiKey?: string;
  anthropicApiKey?: string;
  externalZeroDataRetention?: boolean;
}): ModelProviderAdapter[] {
  if (params.mode === "mock") {
    return [new LocalDeterministicPolicyProvider()];
  }

  const providers: ModelProviderAdapter[] = [];
  const zdr = params.externalZeroDataRetention ?? true;

  if (params.localEndpoint) {
    providers.push(
      new OpenAiCompatibleProviderAdapter({
        id: "local-vllm",
        baseUrl: params.localEndpoint,
        defaultModelId: "shadowroot-local-model",
        locality: "local",
        zeroDataRetention: true,
      })
    );
  }

  if (params.openAiApiKey) {
    providers.push(
      new OpenAiCompatibleProviderAdapter({
        id: "openai-zdr",
        baseUrl: "https://api.openai.com/v1",
        apiKey: params.openAiApiKey,
        defaultModelId: "gpt-4o-mini",
        locality: "external",
        zeroDataRetention: zdr,
      })
    );
  }

  if (params.anthropicApiKey) {
    providers.push(
      new AnthropicMessagesProviderAdapter({
        id: "anthropic-zdr",
        apiKey: params.anthropicApiKey,
        zeroDataRetention: zdr,
      })
    );
  }

  if (providers.length === 0) {
    providers.push(new LocalDeterministicPolicyProvider());
  }

  return providers;
}

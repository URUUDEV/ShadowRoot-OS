export type DataClassification =
  | "PUBLIC"
  | "INTERNAL"
  | "CONFIDENTIAL"
  | "CLIENT_SECURITY_EVIDENCE"
  | "RESTRICTED_PII";

export type ModelCapability = "reasoning" | "classification" | "summarization";

export type ProviderLocality = "local" | "private_vpc" | "external";

export interface TenantAiPrivacyPolicy {
  tenantId: string;
  allowExternalSecurityData: boolean;
  approvedExternalProviders: string[];
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ModelGatewayRequest {
  correlationId: string;
  capability: ModelCapability;
  declaredClassification: DataClassification;
  privacyPolicy: TenantAiPrivacyPolicy;
  messages: ChatMessage[];
  maxTokens?: number;
  temperature?: number;
}

export interface ModelGatewayResponse {
  providerId: string;
  modelId: string;
  content: string;
  effectiveClassification: DataClassification;
  usage?: {
    inputTokens: number;
    outputTokens: number;
  };
}

export interface ModelProviderAdapter {
  readonly id: string;
  readonly locality: ProviderLocality;
  readonly zeroDataRetention: boolean;
  readonly supportedCapabilities: ReadonlyArray<ModelCapability>;
  readonly defaultModelId: string;

  invoke(request: {
    modelId: string;
    messages: ChatMessage[];
    maxTokens?: number;
    temperature?: number;
  }): Promise<{
    content: string;
    usage?: { inputTokens: number; outputTokens: number };
  }>;
}

export interface ModelGateway {
  generate(request: ModelGatewayRequest): Promise<ModelGatewayResponse>;
}

export class PrivacyPolicyViolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PrivacyPolicyViolationError";
  }
}

export class PrivacyPolicyFallbackDeniedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PrivacyPolicyFallbackDeniedError";
  }
}

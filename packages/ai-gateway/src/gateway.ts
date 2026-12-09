import { createLogger, type Logger } from "@shadowroot/observability";
import { classifyModelPayload } from "./classifier.js";
import {
  PrivacyPolicyFallbackDeniedError,
  PrivacyPolicyViolationError,
  type DataClassification,
  type ModelGateway,
  type ModelGatewayRequest,
  type ModelGatewayResponse,
  type ModelProviderAdapter,
  type TenantAiPrivacyPolicy,
} from "./types.js";

export interface PolicyEvaluationResult {
  allowed: boolean;
  reason: string;
}

/**
 * Evaluates whether a specific provider adapter is permitted to process
 * payloads at the effective data classification under the tenant's policy.
 */
export function evaluateProviderPrivacyPolicy(params: {
  classification: DataClassification;
  policy: TenantAiPrivacyPolicy;
  provider: ModelProviderAdapter;
}): PolicyEvaluationResult {
  const { classification, policy, provider } = params;

  if (provider.locality === "local" || provider.locality === "private_vpc") {
    return {
      allowed: true,
      reason: `Provider "${provider.id}" runs inside controlled ${provider.locality} boundary.`,
    };
  }

  if (classification === "RESTRICTED_PII") {
    return {
      allowed: false,
      reason: `External provider "${provider.id}" is strictly prohibited for RESTRICTED_PII.`,
    };
  }

  if (classification === "CLIENT_SECURITY_EVIDENCE") {
    if (!policy.allowExternalSecurityData) {
      return {
        allowed: false,
        reason: `Tenant policy forbids sending CLIENT_SECURITY_EVIDENCE to external provider "${provider.id}".`,
      };
    }
    if (!policy.approvedExternalProviders.includes(provider.id)) {
      return {
        allowed: false,
        reason: `External provider "${provider.id}" is not in tenant's approvedExternalProviders allowlist.`,
      };
    }
    if (!provider.zeroDataRetention) {
      return {
        allowed: false,
        reason: `External provider "${provider.id}" lacks zero-data-retention guarantee.`,
      };
    }
  }

  return {
    allowed: true,
    reason: `Provider "${provider.id}" permitted for ${classification}.`,
  };
}

/**
 * Provider-independent AI Model Gateway.
 * - Classifies payload prior to routing.
 * - Enforces tenant privacy policies per candidate provider.
 * - Fails CLOSED if permitted providers fail: never silently falls back to an unpermitted external provider.
 */
export class CentralModelGateway implements ModelGateway {
  private readonly providers: ReadonlyArray<ModelProviderAdapter>;
  private readonly logger: Logger;

  constructor(options: {
    providers: ReadonlyArray<ModelProviderAdapter>;
    logger?: Logger;
  }) {
    if (options.providers.length === 0) {
      throw new Error("CentralModelGateway requires at least one registered provider.");
    }
    this.providers = options.providers;
    this.logger = options.logger ?? createLogger("ai-gateway");
  }

  async generate(request: ModelGatewayRequest): Promise<ModelGatewayResponse> {
    const effectiveClassification = classifyModelPayload({
      declaredClassification: request.declaredClassification,
      messages: request.messages,
    });

    const capableProviders = this.providers.filter((p) =>
      p.supportedCapabilities.includes(request.capability)
    );
    if (capableProviders.length === 0) {
      throw new PrivacyPolicyViolationError(
        `No provider supports capability "${request.capability}".`
      );
    }

    const permittedProviders: ModelProviderAdapter[] = [];
    const deniedReasons: string[] = [];

    for (const provider of capableProviders) {
      const verdict = evaluateProviderPrivacyPolicy({
        classification: effectiveClassification,
        policy: request.privacyPolicy,
        provider,
      });
      if (verdict.allowed) {
        permittedProviders.push(provider);
      } else {
        deniedReasons.push(verdict.reason);
      }
    }

    if (permittedProviders.length === 0) {
      throw new PrivacyPolicyViolationError(
        `All capable providers blocked by privacy policy for ${effectiveClassification}: ${deniedReasons.join(" | ")}`
      );
    }

    const invocationErrors: string[] = [];

    for (const provider of permittedProviders) {
      try {
        const result = await provider.invoke({
          modelId: provider.defaultModelId,
          messages: request.messages,
          maxTokens: request.maxTokens,
          temperature: request.temperature,
        });

        this.logger.info("AI gateway request completed", {
          correlationId: request.correlationId,
          tenantId: request.privacyPolicy.tenantId,
          providerId: provider.id,
          locality: provider.locality,
          effectiveClassification,
        });

        return {
          providerId: provider.id,
          modelId: provider.defaultModelId,
          content: result.content,
          effectiveClassification,
          usage: result.usage,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        invocationErrors.push(`${provider.id}: ${message}`);
        this.logger.warn("Permitted AI provider failed; evaluating compliant fallback only", {
          correlationId: request.correlationId,
          providerId: provider.id,
          effectiveClassification,
          error: message,
        });
      }
    }

    // Fail closed: never bypass denied external providers when permitted providers fail.
    throw new PrivacyPolicyFallbackDeniedError(
      `All policy-permitted providers failed (${invocationErrors.join("; ")}). Unpermitted external providers remain blocked (${deniedReasons.length} denied).`
    );
  }
}

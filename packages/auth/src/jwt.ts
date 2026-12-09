import { createRemoteJWKSet, jwtVerify } from "jose";

export interface VerifiedSupabaseIdentity {
  userId: string;
  email?: string;
  sessionId?: string;
  role: string;
  aal: "aal1" | "aal2";
  appMetadataTenantId?: string;
}

export class AuthenticationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthenticationError";
  }
}

export interface JwtVerificationConfig {
  supabaseUrl: string;
  jwksUrl?: string;
  jwtSecret?: string;
}

const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

function getJwks(jwksUrl: string): ReturnType<typeof createRemoteJWKSet> {
  const existing = jwksCache.get(jwksUrl);
  if (existing) return existing;
  const created = createRemoteJWKSet(new URL(jwksUrl));
  jwksCache.set(jwksUrl, created);
  return created;
}

/**
 * Verifies a Supabase Auth JWT using asymmetric JWKS (preferred) or symmetric secret (local/dev).
 * Rejects expired tokens, missing sub claims, or non-authenticated roles.
 */
export async function verifySupabaseAccessToken(
  token: string,
  config: JwtVerificationConfig
): Promise<VerifiedSupabaseIdentity> {
  const issuer = `${config.supabaseUrl.replace(/\/$/, "")}/auth/v1`;

  let payload: Record<string, unknown>;
  try {
    if (config.jwksUrl) {
      const jwks = getJwks(config.jwksUrl);
      const verified = await jwtVerify(token, jwks, {
        issuer,
        audience: "authenticated",
      });
      payload = verified.payload as Record<string, unknown>;
    } else if (config.jwtSecret) {
      const secretBytes = new TextEncoder().encode(config.jwtSecret);
      const verified = await jwtVerify(token, secretBytes, {
        issuer,
        audience: "authenticated",
      });
      payload = verified.payload as Record<string, unknown>;
    } else {
      throw new AuthenticationError(
        "No JWT verification key configured (SUPABASE_JWKS_URL or SUPABASE_JWT_SECRET required)."
      );
    }
  } catch (error) {
    if (error instanceof AuthenticationError) throw error;
    throw new AuthenticationError(
      `Invalid or expired Supabase access token: ${
        error instanceof Error ? error.message : "unknown error"
      }`
    );
  }

  const sub = typeof payload.sub === "string" ? payload.sub : "";
  if (!sub) {
    throw new AuthenticationError("Verified token is missing subject (sub) claim.");
  }

  const role = typeof payload.role === "string" ? payload.role : "";
  if (role !== "authenticated") {
    throw new AuthenticationError(`Unexpected JWT role: "${role}"`);
  }

  const appMetadata =
    payload.app_metadata && typeof payload.app_metadata === "object"
      ? (payload.app_metadata as Record<string, unknown>)
      : undefined;

  return {
    userId: sub,
    email: typeof payload.email === "string" ? payload.email : undefined,
    sessionId:
      typeof payload.session_id === "string" ? payload.session_id : undefined,
    role,
    aal: payload.aal === "aal2" ? "aal2" : "aal1",
    appMetadataTenantId:
      typeof appMetadata?.tenant_id === "string"
        ? appMetadata.tenant_id
        : undefined,
  };
}

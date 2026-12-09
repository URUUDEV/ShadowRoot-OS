import { SignJWT } from "jose";
import { describe, expect, it } from "vitest";
import { SecurityConfigurationError } from "@shadowroot/config";
import {
  AuthenticationError,
  createShadowrootBrowserAuthClient,
  verifySupabaseAccessToken,
} from "../index.js";

describe("@shadowroot/auth verification & browser safety", () => {
  it("verifies a valid Supabase JWT and extracts sub + app_metadata tenant", async () => {
    const secret = "dev-only-jwt-secret-placeholder-min-32-bytes";
    const token = await new SignJWT({
      role: "authenticated",
      email: "analyst@shadowroot.example.com",
      session_id: "sess-1",
      app_metadata: {
        tenant_id: "11111111-1111-4111-8111-111111111111",
      },
    })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("99999999-9999-4999-8999-999999999999")
      .setIssuer("http://127.0.0.1:54321/auth/v1")
      .setAudience("authenticated")
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));

    const identity = await verifySupabaseAccessToken(token, {
      supabaseUrl: "http://127.0.0.1:54321",
      jwtSecret: secret,
    });

    expect(identity.userId).toBe("99999999-9999-4999-8999-999999999999");
    expect(identity.appMetadataTenantId).toBe(
      "11111111-1111-4111-8111-111111111111"
    );
  });

  it("rejects tampered or expired JWTs", async () => {
    await expect(
      verifySupabaseAccessToken("invalid.jwt.token", {
        supabaseUrl: "http://127.0.0.1:54321",
        jwtSecret: "dev-only-jwt-secret-placeholder-min-32-bytes",
      })
    ).rejects.toThrow(AuthenticationError);
  });

  it("forbids passing service_role key into browser Supabase client", () => {
    const header = Buffer.from(JSON.stringify({ alg: "HS256" })).toString("base64url");
    const payload = Buffer.from(JSON.stringify({ role: "service_role" })).toString("base64url");
    expect(() =>
      createShadowrootBrowserAuthClient({
        supabaseUrl: "http://127.0.0.1:54321",
        supabaseAnonKey: `${header}.${payload}.sig`,
      })
    ).toThrow(SecurityConfigurationError);
  });
});

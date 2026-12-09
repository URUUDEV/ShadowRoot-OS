import {
  tenantMemberships,
  withTenantContext,
  type ShadowrootDb,
  type TenantExecutionContext,
} from "@shadowroot/db";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { and, eq } from "drizzle-orm";
import { AuthenticationError } from "./jwt.js";

export { AuthenticationError };

export interface CookieAdapter {
  getAll: () => Array<{ name: string; value: string }>;
  setAll?: (
    cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>
  ) => void;
}

export function createShadowrootServerAuthClient(params: {
  supabaseUrl: string;
  supabaseAnonKey: string;
  cookies: CookieAdapter;
}): SupabaseClient {
  return createServerClient(params.supabaseUrl, params.supabaseAnonKey, {
    cookies: {
      getAll() {
        return params.cookies.getAll();
      },
      setAll(
        cookiesToSet: Array<{
          name: string;
          value: string;
          options: CookieOptions;
        }>
      ) {
        params.cookies.setAll?.(cookiesToSet);
      },
    },
  });
}

/**
 * Authenticates the incoming request using supabase.auth.getUser() (never unverified cookies)
 * and resolves a verified tenant membership into a PostgreSQL RLS execution context.
 */
export async function requireAuthenticatedTenantContext(params: {
  supabase: SupabaseClient;
  db: ShadowrootDb;
  requestedTenantId: string;
}): Promise<
  TenantExecutionContext & {
    membershipRole: string;
    customRoleId: string | null;
    aal: "aal1" | "aal2";
    email?: string;
  }
> {
  const {
    data: { user },
    error,
  } = await params.supabase.auth.getUser();

  if (error || !user) {
    throw new AuthenticationError("Authentication required.");
  }

  let aal: "aal1" | "aal2" = "aal1";
  try {
    const aalResult =
      await params.supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aalResult.data?.currentLevel === "aal2") {
      aal = "aal2";
    }
  } catch {
    // Default to aal1 if MFA endpoint is unavailable.
  }

  const lookupCtx: TenantExecutionContext = {
    tenantId: params.requestedTenantId,
    userId: user.id,
    actorRole: "authenticated",
  };

  const rows = await withTenantContext(params.db, lookupCtx, async (tx) =>
    tx
      .select({
        tenantId: tenantMemberships.tenantId,
        role: tenantMemberships.role,
        customRoleId: tenantMemberships.customRoleId,
        status: tenantMemberships.status,
      })
      .from(tenantMemberships)
      .where(
        and(
          eq(tenantMemberships.tenantId, params.requestedTenantId),
          eq(tenantMemberships.userId, user.id)
        )
      )
      .limit(1)
  );

  const membership = rows[0];
  if (!membership || membership.status !== "ACTIVE") {
    throw new AuthenticationError(
      "User does not hold an active membership in the requested tenant."
    );
  }

  return {
    tenantId: membership.tenantId,
    userId: user.id,
    actorRole: "authenticated",
    membershipRole: membership.role,
    customRoleId: membership.customRoleId ?? null,
    aal,
    email: user.email ?? undefined,
  };
}

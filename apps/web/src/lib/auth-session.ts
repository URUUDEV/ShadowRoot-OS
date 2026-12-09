import "server-only";
import { AuthenticationError, createShadowrootServerAuthClient } from "@shadowroot/auth/server";
import type { ActorPrincipal, MembershipRole } from "@shadowroot/core";
import { tenantMemberships, tenants, users } from "@shadowroot/db";
import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { getServerServices } from "./server-services";

export const ACTIVE_TENANT_COOKIE = "sr_active_tenant";

export interface AuthenticatedSession {
  userId: string;
  email: string;
  aal: "aal1" | "aal2";
  activeTenantId: string;
  activeTenantSlug: string;
  activeTenantName: string;
  role: MembershipRole;
  customRoleId: string | null;
  availableTenants: Array<{
    tenantId: string;
    slug: string;
    name: string;
    role: MembershipRole;
  }>;
}

/**
 * Resolves the authenticated Supabase user and verifies tenant membership strictly
 * from the database. Never trusts an unverified client-supplied tenant ID.
 */
export async function resolveAuthenticatedSession(): Promise<AuthenticatedSession> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new AuthenticationError("Supabase authentication is not configured.");
  }

  const cookieStore = await cookies();
  const supabase = createShadowrootServerAuthClient({
    supabaseUrl,
    supabaseAnonKey,
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const cookie of cookiesToSet) {
            cookieStore.set(cookie.name, cookie.value, cookie.options);
          }
        } catch {
          // Server components may not allow mutating cookies during render.
        }
      },
    },
  });

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    throw new AuthenticationError("Authentication required.");
  }

  let aal: "aal1" | "aal2" = "aal1";
  try {
    const aalRes = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aalRes.data?.currentLevel === "aal2") {
      aal = "aal2";
    }
  } catch {
    // Fall back to aal1 when MFA info is unavailable.
  }

  const { dbHandle } = getServerServices();
  const memberships = await dbHandle.db
    .select({
      tenantId: tenantMemberships.tenantId,
      role: tenantMemberships.role,
      customRoleId: tenantMemberships.customRoleId,
      status: tenantMemberships.status,
      slug: tenants.slug,
      name: tenants.name,
    })
    .from(tenantMemberships)
    .innerJoin(tenants, eq(tenantMemberships.tenantId, tenants.id))
    .where(
      and(
        eq(tenantMemberships.userId, user.id),
        eq(tenantMemberships.status, "ACTIVE")
      )
    );

  if (memberships.length === 0) {
    throw new AuthenticationError(
      "Authenticated user does not belong to any active tenant."
    );
  }

  // Upsert user profile record lazily inside user's authenticated context
  await dbHandle.db
    .insert(users)
    .values({
      id: user.id,
      email: user.email ?? `${user.id}@unknown.local`,
      fullName:
        (user.user_metadata?.full_name as string | undefined) ??
        user.email?.split("@")[0] ??
        "Operator",
      mfaEnrolled: aal === "aal2",
      lastSignInAt: new Date(),
    })
    .onConflictDoUpdate({
      target: users.id,
      set: {
        lastSignInAt: new Date(),
        mfaEnrolled: aal === "aal2",
        updatedAt: new Date(),
      },
    })
    .catch(() => undefined);

  const requestedCookieTenant = cookieStore.get(ACTIVE_TENANT_COOKIE)?.value;
  const active =
    memberships.find((m) => m.tenantId === requestedCookieTenant) ??
    memberships[0]!;

  return {
    userId: user.id,
    email: user.email ?? "",
    aal,
    activeTenantId: active.tenantId,
    activeTenantSlug: active.slug,
    activeTenantName: active.name,
    role: active.role as MembershipRole,
    customRoleId: active.customRoleId ?? null,
    availableTenants: memberships.map((m) => ({
      tenantId: m.tenantId,
      slug: m.slug,
      name: m.name,
      role: m.role as MembershipRole,
    })),
  };
}

export function sessionToActorPrincipal(
  session: AuthenticatedSession,
  metadata?: { ipAddress?: string; userAgent?: string }
): ActorPrincipal {
  return {
    tenantId: session.activeTenantId,
    userId: session.userId,
    actorType: "user",
    role: session.role,
    customRoleId: session.customRoleId,
    aal: session.aal,
    ipAddress: metadata?.ipAddress,
    userAgent: metadata?.userAgent,
  };
}

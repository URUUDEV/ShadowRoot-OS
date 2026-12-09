import { SecurityConfigurationError } from "@shadowroot/config";
import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

function assertNotServiceRoleKey(key: string): void {
  const parts = key.split(".");
  if (parts.length === 3 && parts[1]) {
    try {
      const normalized = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      const json =
        typeof atob === "function"
          ? atob(normalized)
          : Buffer.from(normalized, "base64").toString("utf8");
      const claims = JSON.parse(json) as { role?: unknown };
      if (claims.role === "service_role") {
        throw new SecurityConfigurationError(
          "CRITICAL: service_role key cannot be passed to browser Supabase client."
        );
      }
    } catch (err) {
      if (err instanceof SecurityConfigurationError) throw err;
    }
  }
  if (key.includes("sb_secret_")) {
    throw new SecurityConfigurationError(
      "CRITICAL: sb_secret_ key cannot be passed to browser Supabase client."
    );
  }
}

export function createShadowrootBrowserAuthClient(params: {
  supabaseUrl: string;
  supabaseAnonKey: string;
}): SupabaseClient {
  assertNotServiceRoleKey(params.supabaseAnonKey);
  return createBrowserClient(params.supabaseUrl, params.supabaseAnonKey);
}

import { sql } from "drizzle-orm";
import type { PgTransaction } from "drizzle-orm/pg-core";
import type { PostgresJsQueryResultHKT } from "drizzle-orm/postgres-js";
import type { ShadowrootDb } from "./client.js";
import type * as schema from "./schema.js";

export interface TenantExecutionContext {
  tenantId: string;
  userId?: string;
  actorRole: "authenticated" | "worker" | "client" | "mail_dispatch";
}

export type ShadowrootTx = PgTransaction<
  PostgresJsQueryResultHKT,
  typeof schema,
  Record<string, never>
>;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Executes a callback inside a transaction with transaction-local (SET LOCAL) RLS context.
 * Safe for transaction-mode connection pooling (PgBouncer / Supavisor) because variables
 * automatically reset on COMMIT or ROLLBACK.
 */
export async function withTenantContext<T>(
  db: ShadowrootDb,
  ctx: TenantExecutionContext,
  fn: (tx: ShadowrootTx) => Promise<T>
): Promise<T> {
  if (!UUID_REGEX.test(ctx.tenantId)) {
    throw new Error(`Invalid tenantId UUID for RLS context: "${ctx.tenantId}"`);
  }
  if (ctx.userId && !UUID_REGEX.test(ctx.userId)) {
    throw new Error(`Invalid userId UUID for RLS context: "${ctx.userId}"`);
  }

  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select
        set_config('app.current_tenant_id', ${ctx.tenantId}, true),
        set_config('app.current_user_id', ${ctx.userId ?? ""}, true),
        set_config('app.actor_role', ${ctx.actorRole}, true)`
    );
    return fn(tx as unknown as ShadowrootTx);
  });
}

/**
 * Executes a callback inside a transaction scoped strictly to an authenticated user
 * prior to tenant selection (used for membership discovery via SECURITY DEFINER lookup).
 */
export async function withUserContext<T>(
  db: ShadowrootDb,
  userId: string,
  fn: (tx: ShadowrootTx) => Promise<T>
): Promise<T> {
  if (!UUID_REGEX.test(userId)) {
    throw new Error(`Invalid userId UUID for RLS context: "${userId}"`);
  }

  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select
        set_config('app.current_tenant_id', '', true),
        set_config('app.current_user_id', ${userId}, true),
        set_config('app.actor_role', 'authenticated', true)`
    );
    return fn(tx as unknown as ShadowrootTx);
  });
}

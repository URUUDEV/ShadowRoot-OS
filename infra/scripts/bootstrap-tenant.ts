import { loadMigratorEnv } from "@shadowroot/config";
import {
  createMigrationClient,
  departments,
  tenantMemberships,
  tenants,
  users,
} from "@shadowroot/db";
import { eq } from "drizzle-orm";
import { z } from "zod";

const BootstrapInputSchema = z.object({
  tenantSlug: z
    .string()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9-]+$/),
  tenantName: z.string().min(2).max(120),
  ownerUserId: z.string().uuid(),
  ownerEmail: z.string().email(),
  ownerFullName: z.string().min(2).max(120),
});

const DEFAULT_DEPARTMENTS = [
  {
    code: "SEC-OPS",
    name: "Security Operations",
    description: "Defensive monitoring, vulnerability triage, and incident coordination.",
  },
  {
    code: "ENG-CORE",
    name: "Software Engineering",
    description: "Platform architecture, reliability engineering, and delivery.",
  },
  {
    code: "BD-INTAKE",
    name: "Business Development & Intake",
    description: "Client enquiries, project scoping, and Academy onboarding.",
  },
] as const;

async function main(): Promise<void> {
  const migratorEnv = loadMigratorEnv();
  const parsed = BootstrapInputSchema.parse({
    tenantSlug: process.env.BOOTSTRAP_TENANT_SLUG ?? "shadowroot-internal",
    tenantName:
      process.env.BOOTSTRAP_TENANT_NAME ?? "Shadowroot Security Technology",
    ownerUserId: process.env.BOOTSTRAP_OWNER_USER_ID,
    ownerEmail: process.env.BOOTSTRAP_OWNER_EMAIL,
    ownerFullName: process.env.BOOTSTRAP_OWNER_NAME ?? "Shadowroot Owner",
  });

  const handle = createMigrationClient(
    migratorEnv.DATABASE_DIRECT_URL,
    migratorEnv.APP_ENV
  );

  try {
    const [existingTenant] = await handle.db
      .select()
      .from(tenants)
      .where(eq(tenants.slug, parsed.tenantSlug))
      .limit(1);

    const tenant =
      existingTenant ??
      (
        await handle.db
          .insert(tenants)
          .values({
            slug: parsed.tenantSlug,
            name: parsed.tenantName,
            status: "ACTIVE",
            mfaRequiredForPrivileged: true,
            allowExternalAiSecurityData: false,
          })
          .returning()
      )[0]!;

    await handle.db
      .insert(users)
      .values({
        id: parsed.ownerUserId,
        email: parsed.ownerEmail,
        fullName: parsed.ownerFullName,
        status: "ACTIVE",
      })
      .onConflictDoUpdate({
        target: users.id,
        set: {
          email: parsed.ownerEmail,
          fullName: parsed.ownerFullName,
          updatedAt: new Date(),
        },
      });

    await handle.db
      .insert(tenantMemberships)
      .values({
        tenantId: tenant.id,
        userId: parsed.ownerUserId,
        role: "owner",
        status: "ACTIVE",
      })
      .onConflictDoUpdate({
        target: [tenantMemberships.tenantId, tenantMemberships.userId],
        set: {
          role: "owner",
          status: "ACTIVE",
          updatedAt: new Date(),
        },
      });

    for (const dept of DEFAULT_DEPARTMENTS) {
      await handle.db
        .insert(departments)
        .values({
          tenantId: tenant.id,
          code: dept.code,
          name: dept.name,
          description: dept.description,
          leadUserId: parsed.ownerUserId,
          status: "ACTIVE",
        })
        .onConflictDoNothing({
          target: [departments.tenantId, departments.code],
        });
    }

    console.log(
      JSON.stringify({
        status: "bootstrapped",
        tenantId: tenant.id,
        tenantSlug: tenant.slug,
        ownerUserId: parsed.ownerUserId,
        nextAction: `Set WEBSITE_INTAKE_TENANT_ID=${tenant.id} in web server environment.`,
      })
    );
  } finally {
    await handle.close();
  }
}

main().catch((err) => {
  console.error(
    "Tenant bootstrap failed:",
    err instanceof Error ? err.message : err
  );
  process.exit(1);
});

import { loadMigratorEnv } from "@shadowroot/config";
import {
  agentVersions,
  agents,
  createMigrationClient,
  departments,
  tenantMemberships,
  tenants,
  users,
} from "@shadowroot/db";
import { and, eq } from "drizzle-orm";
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
    code: "EXEC-CMD",
    name: "Executive Command Centre",
    description: "Strategic decisions, cross-company operational oversight, and escalation governance.",
  },
  {
    code: "ENG-CORE",
    name: "Software Engineering",
    description: "Platform architecture, reliability engineering, testing, and delivery pipelines.",
  },
  {
    code: "SEC-OPS",
    name: "Cybersecurity Operations",
    description: "Defensive monitoring, vulnerability triage, and incident coordination.",
  },
  {
    code: "FIN-ADMIN",
    name: "Finance & Administration",
    description: "Financial oversight, budgeting, compliance records, and vendor governance.",
  },
  {
    code: "RES-INTEL",
    name: "Research & Intelligence",
    description: "Threat research, knowledge synthesis, and technical intelligence discovery.",
  },
  {
    code: "BD-INTAKE",
    name: "Business Development & Intake",
    description: "Client enquiries, project scoping, and Academy onboarding.",
  },
] as const;

const DEFAULT_AGENTS = [
  {
    agentId: "AGT-ATLAS-01",
    name: "Atlas",
    departmentCode: "ENG-CORE",
    role: "Principal Software Engineering Specialist",
    autonomyLevel: "L2" as const,
    configuration: { archetype: "atlas", domain: "engineering", sprint1Mode: "registry-only" },
  },
  {
    agentId: "AGT-SENTINEL-01",
    name: "Sentinel",
    departmentCode: "SEC-OPS",
    role: "Defensive Cybersecurity Operations Specialist",
    autonomyLevel: "L2" as const,
    configuration: { archetype: "sentinel", domain: "cybersecurity", sprint1Mode: "registry-only" },
  },
  {
    agentId: "AGT-ORACLE-01",
    name: "Oracle",
    departmentCode: "RES-INTEL",
    role: "Threat Research & Intelligence Analyst",
    autonomyLevel: "L1" as const,
    configuration: { archetype: "oracle", domain: "intelligence", sprint1Mode: "registry-only" },
  },
  {
    agentId: "AGT-NEXUS-01",
    name: "Nexus",
    departmentCode: "EXEC-CMD",
    role: "Executive Command & Cross-Department Coordinator",
    autonomyLevel: "L2" as const,
    configuration: { archetype: "nexus", domain: "executive", sprint1Mode: "registry-only" },
  },
  {
    agentId: "AGT-LEDGER-01",
    name: "Ledger",
    departmentCode: "FIN-ADMIN",
    role: "Finance, Procurement & Governance Analyst",
    autonomyLevel: "L1" as const,
    configuration: { archetype: "ledger", domain: "finance", sprint1Mode: "registry-only" },
  },
  {
    agentId: "AGT-VECTOR-01",
    name: "Vector",
    departmentCode: "BD-INTAKE",
    role: "Client Intake & Operations Triage Specialist",
    autonomyLevel: "L2" as const,
    configuration: { archetype: "vector", domain: "operations", sprint1Mode: "registry-only" },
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

    const departmentIdByCode = new Map<string, string>();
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

      const [deptRow] = await handle.db
        .select({ id: departments.id })
        .from(departments)
        .where(
          and(eq(departments.tenantId, tenant.id), eq(departments.code, dept.code))
        )
        .limit(1);
      if (deptRow) {
        departmentIdByCode.set(dept.code, deptRow.id);
      }
    }

    const defaultApprovalPolicy = { requireHumanApprovalForL4: true };
    for (const spec of DEFAULT_AGENTS) {
      const deptId = departmentIdByCode.get(spec.departmentCode);
      if (!deptId) {
        throw new Error(`Missing department ${spec.departmentCode} during agent seed.`);
      }

      await handle.db
        .insert(agents)
        .values({
          tenantId: tenant.id,
          agentId: spec.agentId,
          name: spec.name,
          departmentId: deptId,
          role: spec.role,
          currentVersion: "0.1.0",
          supervisorUserId: parsed.ownerUserId,
          configuration: spec.configuration,
          status: "REGISTERED",
          autonomyLevel: spec.autonomyLevel,
          approvalPolicy: defaultApprovalPolicy,
          isRuntimeEnabled: false,
          createdByUserId: parsed.ownerUserId,
        })
        .onConflictDoNothing({
          target: [agents.tenantId, agents.agentId],
        });

      const [agentRow] = await handle.db
        .select({ id: agents.id })
        .from(agents)
        .where(
          and(eq(agents.tenantId, tenant.id), eq(agents.agentId, spec.agentId))
        )
        .limit(1);

      if (agentRow) {
        await handle.db
          .insert(agentVersions)
          .values({
            tenantId: tenant.id,
            agentUuid: agentRow.id,
            version: "0.1.0",
            changelog: "Phase 1 canonical inactive registry seed",
            configurationSnapshot: spec.configuration,
            autonomyLevelSnapshot: spec.autonomyLevel,
            approvalPolicySnapshot: defaultApprovalPolicy,
            createdByUserId: parsed.ownerUserId,
          })
          .onConflictDoNothing({
            target: [agentVersions.agentUuid, agentVersions.version],
          });
      }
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

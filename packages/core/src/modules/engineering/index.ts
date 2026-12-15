import { createHash, randomUUID } from "node:crypto";
import {
  approvalRequests,
  departments,
  engineeringReleases,
  engineeringRepositories,
  projects,
  withTenantContext,
  type ShadowrootDb,
} from "@shadowroot/db";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../errors.js";
import { recordAuditEvent } from "../audit-logging/index.js";
import { authorizeAction, type ActorPrincipal } from "../permissions/index.js";

export const REPOSITORY_TIERS = [
  "CORE_PLATFORM",
  "CLIENT_DELIVERY",
  "SECURITY_TOOLING",
  "INFRASTRUCTURE",
] as const;

export const REPOSITORY_CI_STATUSES = [
  "PASSING",
  "FAILING",
  "DEGRADED",
  "PENDING",
] as const;

export const REPOSITORY_SECURITY_GATES = [
  "VERIFIED",
  "REVIEW_REQUIRED",
  "BLOCKED",
] as const;

export const RELEASE_ENVIRONMENTS = [
  "DEVELOPMENT",
  "STAGING",
  "PRODUCTION",
] as const;

export const RELEASE_STATUSES = [
  "DRAFT",
  "VERIFYING",
  "AWAITING_APPROVAL",
  "APPROVED",
  "DEPLOYED",
  "ROLLED_BACK",
] as const;

export const CreateEngineeringRepositorySchema = z.object({
  repoCode: z
    .string()
    .trim()
    .min(3)
    .max(40)
    .regex(/^[A-Z0-9-]+$/),
  name: z.string().trim().min(2).max(160),
  repoUrl: z
    .url()
    .max(300)
    .refine((u) => u.startsWith("https://"), "Repository URL must use HTTPS."),
  defaultBranch: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-zA-Z0-9._/-]+$/)
    .default("main"),
  projectId: z.string().uuid().optional(),
  departmentId: z.string().uuid().optional(),
  tier: z.enum(REPOSITORY_TIERS).default("CORE_PLATFORM"),
  ciStatus: z.enum(REPOSITORY_CI_STATUSES).default("PASSING"),
  securityGateStatus: z.enum(REPOSITORY_SECURITY_GATES).default("VERIFIED"),
  protectedProdBranch: z.boolean().default(true),
  lastCommitSha: z
    .string()
    .trim()
    .regex(/^[a-fA-F0-9]{7,40}$/)
    .optional(),
});

export const UpdateEngineeringRepositoryPostureSchema = z.object({
  repositoryId: z.string().uuid(),
  ciStatus: z.enum(REPOSITORY_CI_STATUSES).optional(),
  securityGateStatus: z.enum(REPOSITORY_SECURITY_GATES).optional(),
  lastCommitSha: z
    .string()
    .trim()
    .regex(/^[a-fA-F0-9]{7,40}$/)
    .optional(),
});

export const CreateEngineeringReleaseSchema = z.object({
  repositoryId: z.string().uuid(),
  releaseTag: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[a-zA-Z0-9._-]+$/),
  targetEnvironment: z.enum(RELEASE_ENVIRONMENTS),
  commitSha: z
    .string()
    .trim()
    .regex(/^[a-fA-F0-9]{7,40}$/),
  checksPassed: z.boolean().default(true),
  secretScanPassed: z.boolean().default(true),
  summary: z.string().trim().min(5).max(1500),
});

export const UpdateEngineeringReleaseStatusSchema = z.object({
  releaseId: z.string().uuid(),
  status: z.enum(["VERIFYING", "DEPLOYED", "ROLLED_BACK"]),
});

function isPgUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === "23505" || e?.cause?.code === "23505";
}

function tenantRole(actor: ActorPrincipal): "authenticated" | "worker" {
  return actor.actorType === "user" ? "authenticated" : "worker";
}

export async function listEngineeringRepositories(
  db: ShadowrootDb,
  actor: ActorPrincipal
) {
  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "engineering:read", {
        enforceMfaPolicy: false,
      });

      return tx
        .select({
          id: engineeringRepositories.id,
          repoCode: engineeringRepositories.repoCode,
          name: engineeringRepositories.name,
          repoUrl: engineeringRepositories.repoUrl,
          defaultBranch: engineeringRepositories.defaultBranch,
          projectId: engineeringRepositories.projectId,
          projectKey: projects.projectKey,
          departmentId: engineeringRepositories.departmentId,
          departmentCode: departments.code,
          tier: engineeringRepositories.tier,
          ciStatus: engineeringRepositories.ciStatus,
          securityGateStatus: engineeringRepositories.securityGateStatus,
          protectedProdBranch: engineeringRepositories.protectedProdBranch,
          lastCommitSha: engineeringRepositories.lastCommitSha,
          updatedAt: engineeringRepositories.updatedAt,
        })
        .from(engineeringRepositories)
        .leftJoin(
          projects,
          eq(engineeringRepositories.projectId, projects.id)
        )
        .leftJoin(
          departments,
          eq(engineeringRepositories.departmentId, departments.id)
        )
        .where(eq(engineeringRepositories.tenantId, actor.tenantId))
        .orderBy(desc(engineeringRepositories.updatedAt));
    }
  );
}

export async function createEngineeringRepository(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof CreateEngineeringRepositorySchema>
) {
  const parsed = CreateEngineeringRepositorySchema.parse(input);

  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "engineering:write", {
        departmentId: parsed.departmentId,
        enforceMfaPolicy: false,
      });

      if (parsed.projectId) {
        const [proj] = await tx
          .select({ id: projects.id })
          .from(projects)
          .where(
            and(
              eq(projects.id, parsed.projectId),
              eq(projects.tenantId, actor.tenantId)
            )
          )
          .limit(1);
        if (!proj) {
          throw new NotFoundError("Referenced project not found in tenant.");
        }
      }

      if (parsed.departmentId) {
        const [dept] = await tx
          .select({ id: departments.id })
          .from(departments)
          .where(
            and(
              eq(departments.id, parsed.departmentId),
              eq(departments.tenantId, actor.tenantId)
            )
          )
          .limit(1);
        if (!dept) {
          throw new NotFoundError("Referenced department not found in tenant.");
        }
      }

      try {
        const [created] = await tx
          .insert(engineeringRepositories)
          .values({
            tenantId: actor.tenantId,
            repoCode: parsed.repoCode,
            name: parsed.name,
            repoUrl: parsed.repoUrl,
            defaultBranch: parsed.defaultBranch,
            projectId: parsed.projectId ?? null,
            departmentId: parsed.departmentId ?? null,
            tier: parsed.tier,
            ciStatus: parsed.ciStatus,
            securityGateStatus: parsed.securityGateStatus,
            protectedProdBranch: parsed.protectedProdBranch,
            lastCommitSha: parsed.lastCommitSha ?? null,
            leadUserId: actor.userId ?? null,
          })
          .returning();

        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorType: actor.actorType === "user" ? "user" : "system",
          actorId: actor.userId ?? "system",
          eventType: "engineering.repository_registered",
          targetType: "engineering_repository",
          targetId: created!.id,
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
          metadata: {
            repoCode: created!.repoCode,
            tier: created!.tier,
            protectedProdBranch: created!.protectedProdBranch,
          },
        });

        return created!;
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          throw new ConflictError(
            `Repository code "${parsed.repoCode}" already exists.`
          );
        }
        throw err;
      }
    }
  );
}

export async function updateEngineeringRepositoryPosture(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof UpdateEngineeringRepositoryPostureSchema>
) {
  const parsed = UpdateEngineeringRepositoryPostureSchema.parse(input);

  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "engineering:write", {
        enforceMfaPolicy: false,
      });

      const [existing] = await tx
        .select()
        .from(engineeringRepositories)
        .where(
          and(
            eq(engineeringRepositories.tenantId, actor.tenantId),
            eq(engineeringRepositories.id, parsed.repositoryId)
          )
        )
        .limit(1);

      if (!existing) {
        throw new NotFoundError("Engineering repository not found.");
      }

      const [updated] = await tx
        .update(engineeringRepositories)
        .set({
          ciStatus: parsed.ciStatus ?? existing.ciStatus,
          securityGateStatus:
            parsed.securityGateStatus ?? existing.securityGateStatus,
          lastCommitSha: parsed.lastCommitSha ?? existing.lastCommitSha,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(engineeringRepositories.tenantId, actor.tenantId),
            eq(engineeringRepositories.id, existing.id)
          )
        )
        .returning();

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: actor.actorType === "user" ? "user" : "system",
        actorId: actor.userId ?? "system",
        eventType: "engineering.repository_posture_updated",
        targetType: "engineering_repository",
        targetId: updated!.id,
        metadata: {
          ciStatus: updated!.ciStatus,
          securityGateStatus: updated!.securityGateStatus,
        },
      });

      return updated!;
    }
  );
}

export async function listEngineeringReleases(
  db: ShadowrootDb,
  actor: ActorPrincipal
) {
  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "engineering:read", {
        enforceMfaPolicy: false,
      });

      return tx
        .select({
          id: engineeringReleases.id,
          repositoryId: engineeringReleases.repositoryId,
          repoCode: engineeringRepositories.repoCode,
          repoName: engineeringRepositories.name,
          releaseTag: engineeringReleases.releaseTag,
          targetEnvironment: engineeringReleases.targetEnvironment,
          commitSha: engineeringReleases.commitSha,
          status: engineeringReleases.status,
          checksPassed: engineeringReleases.checksPassed,
          secretScanPassed: engineeringReleases.secretScanPassed,
          approvalRequestId: engineeringReleases.approvalRequestId,
          approvalStatus: approvalRequests.status,
          summary: engineeringReleases.summary,
          deployedAt: engineeringReleases.deployedAt,
          createdAt: engineeringReleases.createdAt,
        })
        .from(engineeringReleases)
        .innerJoin(
          engineeringRepositories,
          eq(engineeringReleases.repositoryId, engineeringRepositories.id)
        )
        .leftJoin(
          approvalRequests,
          eq(engineeringReleases.approvalRequestId, approvalRequests.id)
        )
        .where(eq(engineeringReleases.tenantId, actor.tenantId))
        .orderBy(desc(engineeringReleases.createdAt))
        .limit(50);
    }
  );
}

/**
 * Registers a release candidate.
 * PRODUCTION releases automatically require an AAL2 human approval request before promotion.
 */
export async function createEngineeringRelease(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof CreateEngineeringReleaseSchema>
) {
  const parsed = CreateEngineeringReleaseSchema.parse(input);

  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      await authorizeAction(tx, actor, "engineering:write", {
        enforceMfaPolicy: false,
      });

      const [repo] = await tx
        .select()
        .from(engineeringRepositories)
        .where(
          and(
            eq(engineeringRepositories.tenantId, actor.tenantId),
            eq(engineeringRepositories.id, parsed.repositoryId)
          )
        )
        .limit(1);

      if (!repo) {
        throw new NotFoundError("Engineering repository not found.");
      }

      if (
        parsed.targetEnvironment === "PRODUCTION" &&
        repo.securityGateStatus === "BLOCKED"
      ) {
        throw new ForbiddenError(
          `Cannot stage a PRODUCTION release while repository "${repo.repoCode}" security gate is BLOCKED.`
        );
      }

      try {
        let approvalRequestId: string | null = null;
        let initialStatus: (typeof RELEASE_STATUSES)[number] = "VERIFYING";

        if (parsed.targetEnvironment === "PRODUCTION") {
          const payloadHash = createHash("sha256")
            .update(
              `${actor.tenantId}:${repo.repoCode}:${parsed.releaseTag}:${parsed.commitSha}`
            )
            .digest("hex");

          const [approval] = await tx
            .insert(approvalRequests)
            .values({
              tenantId: actor.tenantId,
              workflowRunId: `release:${randomUUID()}`,
              actionType: "DEPLOY_PRODUCTION_RELEASE",
              riskLevel: "CRITICAL",
              payloadHash,
              status: "PENDING",
              requestedByAgent: `release-gate:${repo.repoCode}`,
              reason: `Production release sign-off required for ${repo.repoCode} ${parsed.releaseTag} (${parsed.commitSha.slice(0, 8)}).`,
              expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
            })
            .returning();

          approvalRequestId = approval!.id;
          initialStatus = "AWAITING_APPROVAL";
        }

        const [release] = await tx
          .insert(engineeringReleases)
          .values({
            tenantId: actor.tenantId,
            repositoryId: repo.id,
            releaseTag: parsed.releaseTag,
            targetEnvironment: parsed.targetEnvironment,
            commitSha: parsed.commitSha,
            status: initialStatus,
            checksPassed: parsed.checksPassed,
            secretScanPassed: parsed.secretScanPassed,
            approvalRequestId,
            summary: parsed.summary,
            initiatedByUserId: actor.userId!,
          })
          .returning();

        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorType: actor.actorType === "user" ? "user" : "system",
          actorId: actor.userId ?? "system",
          eventType: "engineering.release_created",
          targetType: "engineering_release",
          targetId: release!.id,
          severity:
            parsed.targetEnvironment === "PRODUCTION" ? "WARN" : "INFO",
          ipAddress: actor.ipAddress,
          userAgent: actor.userAgent,
          metadata: {
            repoCode: repo.repoCode,
            releaseTag: release!.releaseTag,
            targetEnvironment: release!.targetEnvironment,
            status: release!.status,
            approvalRequestId,
          },
        });

        return release!;
      } catch (err) {
        if (isPgUniqueViolation(err)) {
          throw new ConflictError(
            `Release tag "${parsed.releaseTag}" already exists for repository "${repo.repoCode}".`
          );
        }
        throw err;
      }
    }
  );
}

/**
 * Promotes or rolls back an engineering release (requires AAL2 MFA).
 * PRODUCTION deployments fail closed unless CI checks + secret scan passed AND
 * the linked human approval request is APPROVED.
 */
export async function updateEngineeringReleaseStatus(
  db: ShadowrootDb,
  actor: ActorPrincipal,
  input: z.input<typeof UpdateEngineeringReleaseStatusSchema>
) {
  const parsed = UpdateEngineeringReleaseStatusSchema.parse(input);

  return withTenantContext(
    db,
    {
      tenantId: actor.tenantId,
      userId: actor.userId,
      actorRole: tenantRole(actor),
    },
    async (tx) => {
      const requiresDeployMfa =
        parsed.status === "DEPLOYED" || parsed.status === "ROLLED_BACK";
      await authorizeAction(
        tx,
        actor,
        requiresDeployMfa ? "engineering:release_deploy" : "engineering:write",
        { enforceMfaPolicy: requiresDeployMfa }
      );

      const [release] = await tx
        .select()
        .from(engineeringReleases)
        .where(
          and(
            eq(engineeringReleases.tenantId, actor.tenantId),
            eq(engineeringReleases.id, parsed.releaseId)
          )
        )
        .limit(1);

      if (!release) {
        throw new NotFoundError("Engineering release not found.");
      }

      if (parsed.status === "DEPLOYED") {
        if (!release.checksPassed || !release.secretScanPassed) {
          throw new ForbiddenError(
            "Cannot promote release to DEPLOYED when automated checks or secret scan failed."
          );
        }

        if (release.targetEnvironment === "PRODUCTION") {
          if (!release.approvalRequestId) {
            throw new ForbiddenError(
              "PRODUCTION release requires a linked human approval request."
            );
          }

          const [approval] = await tx
            .select({ status: approvalRequests.status })
            .from(approvalRequests)
            .where(
              and(
                eq(approvalRequests.tenantId, actor.tenantId),
                eq(approvalRequests.id, release.approvalRequestId)
              )
            )
            .limit(1);

          if (!approval || approval.status !== "APPROVED") {
            throw new ForbiddenError(
              `PRODUCTION release remains gated until human approval is APPROVED (current: ${approval?.status ?? "MISSING"}).`
            );
          }
        }
      }

      const [updated] = await tx
        .update(engineeringReleases)
        .set({
          status: parsed.status,
          deployedAt:
            parsed.status === "DEPLOYED" ? new Date() : release.deployedAt,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(engineeringReleases.tenantId, actor.tenantId),
            eq(engineeringReleases.id, release.id)
          )
        )
        .returning();

      await recordAuditEvent(tx, {
        tenantId: actor.tenantId,
        actorType: actor.actorType === "user" ? "user" : "system",
        actorId: actor.userId ?? "system",
        eventType: `engineering.release_${parsed.status.toLowerCase()}`,
        targetType: "engineering_release",
        targetId: updated!.id,
        severity:
          release.targetEnvironment === "PRODUCTION" ? "CRITICAL" : "INFO",
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
        metadata: {
          releaseTag: updated!.releaseTag,
          targetEnvironment: updated!.targetEnvironment,
          status: updated!.status,
        },
      });

      return updated!;
    }
  );
}

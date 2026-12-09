# Shadowroot OS — Backup and Recovery Procedures

## 1. Recovery Objectives

| Environment | RPO (Max Data Loss) | RTO (Max Recovery Time) | Retention |
| --- | --- | --- | --- |
| **Production** | ≤ 5 minutes (continuous WAL archiving / PITR) | ≤ 30 minutes | 30 days PITR + 90 days encrypted daily snapshots |
| **Staging** | ≤ 24 hours (daily automated snapshot) | ≤ 2 hours | 7 days |
| **Development** | Ephemeral / reproducible via `01-roles.sql` + `db:migrate` | < 5 minutes | Local volume |

## 2. Managed PostgreSQL Backup & Pre-Migration Policy

1. **Continuous Point-in-Time Recovery (PITR)**:
   - Managed PostgreSQL MUST run with continuous WAL archiving enabled in Production.
2. **Pre-Migration Snapshot Gate**:
   - Before any production Drizzle migration (`npm run db:migrate`), an automated or verified pre-migration snapshot MUST exist (`backup_verified=yes` enforced on manual `deploy-production.yml` dispatch).
3. **Encrypted Logical Dump Verification**:
   ```bash
   pg_dump "$DATABASE_DIRECT_URL" \
     --format=custom \
     --no-owner \
     --no-privileges \
     --file="shadowroot-prod-$(date -u +%Y%m%dT%H%M%SZ).dump"
   ```
   Encrypt backups with environment-specific KMS/age keys before storing in an isolated backup bucket with cross-region replication. Never restore Production dumps into Development or Staging without deterministic anonymization.

## 3. Private Object Storage (Client Security Evidence)

- Bucket ACLs: **Private**, Block Public Access enabled (`BlockPublicAcls`, `IgnorePublicAcls`, `BlockPublicPolicy`, `RestrictPublicBuckets`).
- Versioning: **Enabled** on both Staging and Production evidence buckets.
- Production Immutability: Enable **S3 Object Lock (Governance/Compliance WORM)** for audit-critical evidence artifacts.
- Server-Side Encryption: KMS Customer Managed Key (`STORAGE_KMS_KEY_ID`) with automatic annual key rotation; KMS key deletion protection enabled (`PendingWindowInDays >= 30`).

## 4. Redis & BullMQ Queue Recovery

- Redis acts as a transient coordination layer (`AgentTaskJobPayload` stores only `inputRef` storage keys and DB correlation IDs — **never** authoritative state or raw evidence).
- Production Redis enables **AOF (`appendonly yes`, `everysec`)** + daily RDB snapshots.
- If Redis is lost and restored empty, PostgreSQL (`approval_requests` and `audit_logs`) remains the source of truth; incomplete jobs can be safely re-enqueued idempotently by `correlationId`.

## 5. Quarterly Restore Drill Runbook

1. Provision an isolated temporary PostgreSQL 18 restore instance inside the private VPC (never restore over live Production).
2. Restore the latest PITR target or `.dump` archive via `pg_restore`.
3. Re-verify least-privilege roles (`shadowroot_app`, `shadowroot_worker`, `shadowroot_migrator`) and confirm `FORCE ROW LEVEL SECURITY` is active on all tenant tables (`SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname IN ('tenants','tenant_memberships','evidence_objects','approval_requests','audit_logs');`).
4. Run `npm run infra:validate -- --env staging --mode live` against the restored sandbox and record restore duration + row-count checksums in the audit log.
5. Destroy the temporary restore instance after verification.

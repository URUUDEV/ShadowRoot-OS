# Environment Variable Documentation

All environment variables are validated at startup by `@shadowroot/config` (`packages/config/src/public.ts` and `packages/config/src/server.ts`). Startup fails closed on missing variables, weak TLS in `staging`/`production`, cross-environment production host references, or service-role secrets placed inside `NEXT_PUBLIC_*`.

| Variable | Runtime Scope | Required Envs | Sensitivity | Purpose |
| --- | --- | --- | --- | --- |
| `APP_ENV` | Web + Worker + Migrator | All | Public | `development \| staging \| production` |
| `NEXT_PUBLIC_APP_ENV` | Browser + SSR | All | Public | UI environment badge |
| `NEXT_PUBLIC_APP_URL` | Browser + SSR | All | Public | Canonical web origin |
| `NEXT_PUBLIC_SUPABASE_URL` | Browser + SSR | All | Public | Supabase Auth URL (`https://` in staging/prod) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser + SSR | All | Public | Supabase public anon key (rejects `service_role` / `sb_secret_`) |
| `SUPABASE_URL` | Web Server | All | Internal | Server-side Supabase Auth URL |
| `SUPABASE_ANON_KEY` | Web Server | All | Internal | Server-side Supabase anon key |
| `SUPABASE_JWKS_URL` | Web Server | Staging/Prod (or secret in Dev) | Internal | Asymmetric JWKS verification endpoint |
| `SUPABASE_JWT_SECRET` | Web Server | Optional Dev fallback | Secret | HS256 JWT verification fallback for local dev |
| `DATABASE_URL` | Web Server | All | Secret | Pooled PostgreSQL DSN for `shadowroot_app` (`sslmode=verify-full` in staging/prod) |
| `WORKER_DATABASE_URL` | Worker | All | Secret | Pooled PostgreSQL DSN for `shadowroot_worker` (must differ from `DATABASE_URL` user) |
| `DATABASE_DIRECT_URL` | Migrator / CI | Migrations | Secret | Direct PostgreSQL DSN for `shadowroot_migrator` |
| `REDIS_URL` | Web + Worker | All | Secret | Redis DSN (`rediss://` TLS required in staging/prod) |
| `STORAGE_ENDPOINT` | Web + Worker | All | Internal | Private S3/R2 endpoint (`https://` in staging/prod) |
| `STORAGE_REGION` | Web + Worker | All | Public | Bucket region |
| `STORAGE_BUCKET` | Web + Worker | All | Internal | Isolated per-env private evidence bucket |
| `STORAGE_ACCESS_KEY_ID` | Web + Worker | All | Secret | Storage IAM / short-lived credential ID |
| `STORAGE_SECRET_ACCESS_KEY` | Web + Worker | All | Secret | Storage IAM / short-lived secret key |
| `STORAGE_FORCE_PATH_STYLE` | Web + Worker | Dev/MinIO | Public | `true` for MinIO, `false` for AWS S3 |
| `STORAGE_PRESIGN_TTL_SECONDS` | Web + Worker | All | Public | Bounded strictly `30..900` seconds (default `300`) |
| `STORAGE_KMS_KEY_ID` | Web + Worker | Staging/Prod | Internal | KMS key ARN for SSE-KMS encryption |
| `AI_ALLOW_EXTERNAL_SECURITY_DATA` | Worker | All | Internal | Global kill-switch (`false` by default) |
| `AI_GATEWAY_MODE` | Worker | All | Internal | `mock \| gateway` |
| `OTEL_SERVICE_NAME` | Web + Worker | All | Public | OpenTelemetry service identifier |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Web + Worker | All | Internal | OTLP HTTP collector URL (`https://` in staging/prod) |
| `WEBSITE_INTAKE_SECRET` | Web Server | Staging/Prod/Optional Dev | Secret | Shared HMAC-SHA256 key (`>= 32` chars) verifying `POST /api/integrations/website/enquiries` |
| `WEBSITE_INTAKE_TENANT_ID` | Web Server | Staging/Prod/Optional Dev | Internal | Target internal tenant UUID receiving public website enquiries |

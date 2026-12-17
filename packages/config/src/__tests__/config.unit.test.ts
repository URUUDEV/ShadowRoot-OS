import { describe, expect, it } from "vitest";
import {
  SecurityConfigurationError,
  loadPublicEnv,
  loadWebServerEnv,
  loadWorkerEnv,
} from "../index.js";

function makeBaseEnv(overrides: Record<string, string | undefined> = {}) {
  return {
    APP_ENV: "staging",
    NEXT_PUBLIC_APP_ENV: "staging",
    NEXT_PUBLIC_APP_URL: "https://staging.shadowroot.example.com",
    NEXT_PUBLIC_SUPABASE_URL: "https://staging-proj.supabase.co",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key-placeholder-at-least-20-chars",
    SUPABASE_URL: "https://staging-proj.supabase.co",
    SUPABASE_ANON_KEY: "anon-key-placeholder-at-least-20-chars",
    SUPABASE_JWKS_URL:
      "https://staging-proj.supabase.co/auth/v1/.well-known/jwks.json",
    DATABASE_URL:
      "postgresql://shadowroot_app:pass@db.staging.internal:6543/shadowroot_staging?sslmode=verify-full",
    WORKER_DATABASE_URL:
      "postgresql://shadowroot_worker:pass@db.staging.internal:6543/shadowroot_staging?sslmode=verify-full",
    REDIS_URL: "rediss://default:pass@redis.staging.internal:6379/0",
    STORAGE_ENDPOINT: "https://s3.us-east-1.amazonaws.com",
    STORAGE_REGION: "us-east-1",
    STORAGE_BUCKET: "shadowroot-staging-evidence",
    STORAGE_ACCESS_KEY_ID: "AKIAIOSFODNN7EXAMPLE_STG",
    STORAGE_SECRET_ACCESS_KEY: "staging-secret-key-placeholder",
    STORAGE_FORCE_PATH_STYLE: "false",
    STORAGE_PRESIGN_TTL_SECONDS: "300",
    OTEL_SERVICE_NAME: "shadowroot-staging",
    OTEL_EXPORTER_OTLP_ENDPOINT: "https://otel.staging.internal:4318",
    ...overrides,
  };
}

describe("@shadowroot/config security invariants", () => {
  it("loads valid staging web and worker configs with distinct DB roles", () => {
    const env = makeBaseEnv();
    expect(loadPublicEnv(env).NEXT_PUBLIC_APP_ENV).toBe("staging");
    expect(loadWebServerEnv(env).APP_ENV).toBe("staging");
    expect(loadWorkerEnv(env).APP_ENV).toBe("staging");
  });

  it("allows a missing collector and requires HTTPS when one is configured", () => {
    for (const load of [loadWebServerEnv, loadWorkerEnv]) {
      expect(load(makeBaseEnv({ OTEL_EXPORTER_OTLP_ENDPOINT: "" })).OTEL_EXPORTER_OTLP_ENDPOINT)
        .toBeUndefined();
      expect(() => load(makeBaseEnv({
        OTEL_EXPORTER_OTLP_ENDPOINT: "http://otel.staging.internal:4318",
      }))).toThrow(SecurityConfigurationError);
    }
  });

  it("rejects service_role JWT inside NEXT_PUBLIC_*", () => {
    const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
    const payload = Buffer.from(JSON.stringify({ role: "service_role" })).toString("base64url");
    const syntheticJwt = `${header}.${payload}.sig`;
    expect(() =>
      loadPublicEnv(makeBaseEnv({ NEXT_PUBLIC_SUPABASE_ANON_KEY: syntheticJwt }))
    ).toThrow(SecurityConfigurationError);
  });

  it("rejects non-TLS PostgreSQL or Redis URLs in staging/production", () => {
    expect(() =>
      loadWebServerEnv(
        makeBaseEnv({
          DATABASE_URL:
            "postgresql://shadowroot_app:pass@db.staging.internal:6543/shadowroot_staging?sslmode=disable",
        })
      )
    ).toThrow(SecurityConfigurationError);

    expect(() =>
      loadWebServerEnv(
        makeBaseEnv({
          REDIS_URL: "redis://default:pass@redis.staging.internal:6379/0",
        })
      )
    ).toThrow(SecurityConfigurationError);
  });

  it("rejects production endpoints inside development or preview environments", () => {
    expect(() =>
      loadWebServerEnv(
        makeBaseEnv({
          APP_ENV: "development",
          VERCEL_ENV: "preview",
          DATABASE_URL:
            "postgresql://shadowroot_app:pass@db.prod.internal:6543/shadowroot_prod?sslmode=verify-full",
        })
      )
    ).toThrow(SecurityConfigurationError);
  });

  it("rejects identical DB username for application and worker roles", () => {
    expect(() =>
      loadWorkerEnv(
        makeBaseEnv({
          WORKER_DATABASE_URL:
            "postgresql://shadowroot_app:pass@db.staging.internal:6543/shadowroot_staging?sslmode=verify-full",
        })
      )
    ).toThrow(SecurityConfigurationError);
  });

  it("validates optional WEBSITE_INTAKE_SECRET and WEBSITE_INTAKE_TENANT_ID", () => {
    const valid = loadWebServerEnv(
      makeBaseEnv({
        WEBSITE_INTAKE_SECRET: "a".repeat(32),
        WEBSITE_INTAKE_TENANT_ID: "11111111-1111-4111-8111-111111111111",
      })
    );
    expect(valid.WEBSITE_INTAKE_TENANT_ID).toBe(
      "11111111-1111-4111-8111-111111111111"
    );

    const emptyStrings = loadWebServerEnv(
      makeBaseEnv({
        WEBSITE_INTAKE_SECRET: "",
        WEBSITE_INTAKE_TENANT_ID: "",
      })
    );
    expect(emptyStrings.WEBSITE_INTAKE_SECRET).toBeUndefined();
    expect(emptyStrings.WEBSITE_INTAKE_TENANT_ID).toBeUndefined();

    expect(() =>
      loadWebServerEnv(makeBaseEnv({ WEBSITE_INTAKE_SECRET: "too-short" }))
    ).toThrow(SecurityConfigurationError);
    expect(() =>
      loadWebServerEnv(makeBaseEnv({ WEBSITE_INTAKE_TENANT_ID: "not-a-uuid" }))
    ).toThrow(SecurityConfigurationError);
  });

  it("supports Supabase Supavisor pooler usernames (<role>.<project_ref>) and optional worker S3 keys", () => {
    const workerCfg = loadWorkerEnv(
      makeBaseEnv({
        DATABASE_URL:
          "postgresql://shadowroot_app.projref123:pass@aws-1-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=require",
        WORKER_DATABASE_URL:
          "postgresql://shadowroot_worker.projref123:pass@aws-1-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=require",
        STORAGE_ACCESS_KEY_ID: undefined,
        STORAGE_SECRET_ACCESS_KEY: undefined,
      })
    );
    expect(workerCfg.STORAGE_ACCESS_KEY_ID).toBeUndefined();

    // Still rejects shadowroot_app.<project_ref> when passed as WORKER_DATABASE_URL
    expect(() =>
      loadWorkerEnv(
        makeBaseEnv({
          WORKER_DATABASE_URL:
            "postgresql://shadowroot_app.projref123:pass@aws-1-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=require",
        })
      )
    ).toThrow(SecurityConfigurationError);
  });
});

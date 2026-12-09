import { describe, expect, it } from "vitest";
import { SecurityConfigurationError } from "@shadowroot/config";
import {
  S3PrivateObjectStorage,
  StorageSecurityError,
} from "../index.js";

describe("@shadowroot/storage private evidence enforcement", () => {
  const storage = new S3PrivateObjectStorage({
    appEnv: "development",
    endpoint: "http://127.0.0.1:9000",
    region: "us-east-1",
    bucket: "shadowroot-dev-evidence",
    accessKeyId: "dev_access_key",
    secretAccessKey: "dev_secret_key",
    forcePathStyle: true,
    defaultPresignTtlSeconds: 300,
  });

  it("requires https:// endpoint in staging and production", () => {
    expect(
      () =>
        new S3PrivateObjectStorage({
          appEnv: "production",
          endpoint: "http://s3.us-east-1.amazonaws.com",
          region: "us-east-1",
          bucket: "shadowroot-prod-evidence",
          accessKeyId: "key",
          secretAccessKey: "secret-key",
          forcePathStyle: false,
        })
    ).toThrow(SecurityConfigurationError);
  });

  it("rejects path traversal and cross-tenant presigned downloads", async () => {
    expect(() =>
      storage.buildTenantEvidenceKey({
        tenantId: "../other-tenant",
        evidenceId: "ev-1",
        artifactName: "report.json",
      })
    ).toThrow(StorageSecurityError);

    await expect(
      storage.createPresignedDownloadUrl({
        tenantId: "tenant-a",
        key: "tenants/tenant-b/evidence/ev-1/report.json",
      })
    ).rejects.toThrow(StorageSecurityError);
  });

  it("enforces short-lived presigned TTL (<= 900s) and server-side encryption headers", async () => {
    await expect(
      storage.createPresignedUploadUrl({
        tenantId: "tenant-a",
        evidenceId: "ev-1",
        artifactName: "scan.json",
        contentType: "application/json",
        sha256Base64: "47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=",
        ttlSeconds: 3600,
      })
    ).rejects.toThrow(StorageSecurityError);

    const signed = await storage.createPresignedUploadUrl({
      tenantId: "tenant-a",
      evidenceId: "ev-1",
      artifactName: "scan.json",
      contentType: "application/json",
      sha256Base64: "47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=",
      ttlSeconds: 300,
    });
    expect(signed.key).toBe("tenants/tenant-a/evidence/ev-1/scan.json");
    expect(signed.requiredHeaders["x-amz-server-side-encryption"]).toBe("AES256");
    expect(signed.url).toContain("X-Amz-Expires=300");
  });
});

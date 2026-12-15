import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  type PutObjectCommandInput,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { SecurityConfigurationError, type AppEnv } from "@shadowroot/config";
import {
  StorageSecurityError,
  type ObjectMetadataSummary,
  type PresignedUrlResult,
  type PrivateObjectStorage,
} from "./interface.js";

const MIN_PRESIGN_TTL_SECONDS = 30;
const MAX_PRESIGN_TTL_SECONDS = 900;

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{3,128}$/;
const SAFE_ARTIFACT_REGEX = /^[a-zA-Z0-9._-]{1,128}$/;

export interface S3PrivateStorageConfig {
  appEnv: AppEnv;
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
  defaultPresignTtlSeconds?: number;
  kmsKeyId?: string;
}

function validateTtl(ttl: number): number {
  if (
    !Number.isInteger(ttl) ||
    ttl < MIN_PRESIGN_TTL_SECONDS ||
    ttl > MAX_PRESIGN_TTL_SECONDS
  ) {
    throw new StorageSecurityError(
      `Presigned URL TTL must be between ${MIN_PRESIGN_TTL_SECONDS}s and ${MAX_PRESIGN_TTL_SECONDS}s (got ${ttl}s).`
    );
  }
  return ttl;
}

function assertSafeSegment(value: string, label: string): void {
  if (
    !SAFE_ID_REGEX.test(value) ||
    value.includes("..") ||
    value.includes("/") ||
    value.includes("\\")
  ) {
    throw new StorageSecurityError(`Unsafe ${label} path segment: "${value}"`);
  }
}

export function buildTenantEvidenceKey(params: {
  tenantId: string;
  evidenceId: string;
  artifactName: string;
}): string {
  assertSafeSegment(params.tenantId, "tenantId");
  assertSafeSegment(params.evidenceId, "evidenceId");
  if (
    !SAFE_ARTIFACT_REGEX.test(params.artifactName) ||
    params.artifactName.includes("..") ||
    params.artifactName.startsWith(".")
  ) {
    throw new StorageSecurityError(
      `Unsafe artifactName: "${params.artifactName}"`
    );
  }
  return `tenants/${params.tenantId}/evidence/${params.evidenceId}/${params.artifactName}`;
}

export function assertKeyBelongsToTenant(key: string, tenantId: string): void {
  assertSafeSegment(tenantId, "tenantId");
  const expectedPrefix = `tenants/${tenantId}/evidence/`;
  if (!key.startsWith(expectedPrefix) || key.includes("..")) {
    throw new StorageSecurityError(
      `Access denied: object key "${key}" is outside tenant "${tenantId}" namespace.`
    );
  }
}

export class S3PrivateObjectStorage implements PrivateObjectStorage {
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly defaultTtl: number;
  private readonly kmsKeyId?: string;

  constructor(config: S3PrivateStorageConfig) {
    if (
      (config.appEnv === "staging" || config.appEnv === "production") &&
      !config.endpoint.startsWith("https://")
    ) {
      throw new SecurityConfigurationError(
        `Private storage endpoint must use https:// in ${config.appEnv}.`
      );
    }

    this.defaultTtl = validateTtl(config.defaultPresignTtlSeconds ?? 300);
    this.bucket = config.bucket;
    this.kmsKeyId = config.kmsKeyId || undefined;

    this.client = new S3Client({
      region: config.region,
      endpoint: config.endpoint,
      forcePathStyle: config.forcePathStyle,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    });
  }

  buildTenantEvidenceKey(params: {
    tenantId: string;
    evidenceId: string;
    artifactName: string;
  }): string {
    return buildTenantEvidenceKey(params);
  }

  async createPresignedUploadUrl(params: {
    tenantId: string;
    evidenceId: string;
    artifactName: string;
    contentType: string;
    sha256Base64: string;
    ttlSeconds?: number;
  }): Promise<PresignedUrlResult> {
    const ttl = validateTtl(params.ttlSeconds ?? this.defaultTtl);
    const key = this.buildTenantEvidenceKey({
      tenantId: params.tenantId,
      evidenceId: params.evidenceId,
      artifactName: params.artifactName,
    });

    const input: PutObjectCommandInput = {
      Bucket: this.bucket,
      Key: key,
      ContentType: params.contentType,
      ChecksumSHA256: params.sha256Base64,
      ServerSideEncryption: this.kmsKeyId ? "aws:kms" : "AES256",
      ...(this.kmsKeyId ? { SSEKMSKeyId: this.kmsKeyId } : {}),
      Metadata: {
        classification: "client-security-evidence",
        "tenant-id": params.tenantId,
      },
    };

    const command = new PutObjectCommand(input);
    const url = await getSignedUrl(this.client, command, { expiresIn: ttl });
    const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();

    return {
      url,
      key,
      expiresAt,
      ttlSeconds: ttl,
      requiredHeaders: {
        "Content-Type": params.contentType,
        "x-amz-checksum-sha256": params.sha256Base64,
        "x-amz-server-side-encryption": this.kmsKeyId ? "aws:kms" : "AES256",
      },
    };
  }

  async putEvidenceObject(params: {
    tenantId: string;
    evidenceId: string;
    artifactName: string;
    contentType: string;
    body: Uint8Array | string;
    sha256Base64?: string;
  }): Promise<{ key: string; sizeBytes: number }> {
    const key = this.buildTenantEvidenceKey({
      tenantId: params.tenantId,
      evidenceId: params.evidenceId,
      artifactName: params.artifactName,
    });
    const bytes =
      typeof params.body === "string"
        ? Buffer.from(params.body, "utf8")
        : params.body;

    const input: PutObjectCommandInput = {
      Bucket: this.bucket,
      Key: key,
      Body: bytes,
      ContentType: params.contentType,
      ...(params.sha256Base64 ? { ChecksumSHA256: params.sha256Base64 } : {}),
      ServerSideEncryption: this.kmsKeyId ? "aws:kms" : "AES256",
      ...(this.kmsKeyId ? { SSEKMSKeyId: this.kmsKeyId } : {}),
      Metadata: {
        classification: "client-security-evidence",
        "tenant-id": params.tenantId,
      },
    };

    await this.client.send(new PutObjectCommand(input));
    return { key, sizeBytes: bytes.byteLength };
  }

  async createPresignedDownloadUrl(params: {
    tenantId: string;
    key: string;
    ttlSeconds?: number;
  }): Promise<PresignedUrlResult> {
    assertKeyBelongsToTenant(params.key, params.tenantId);
    const ttl = validateTtl(params.ttlSeconds ?? this.defaultTtl);

    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: params.key,
    });
    const url = await getSignedUrl(this.client, command, { expiresIn: ttl });
    const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();

    return {
      url,
      key: params.key,
      expiresAt,
      ttlSeconds: ttl,
      requiredHeaders: {},
    };
  }

  async headEvidenceObject(params: {
    tenantId: string;
    key: string;
  }): Promise<ObjectMetadataSummary> {
    assertKeyBelongsToTenant(params.key, params.tenantId);
    const response = await this.client.send(
      new HeadObjectCommand({
        Bucket: this.bucket,
        Key: params.key,
      })
    );
    return {
      key: params.key,
      contentLength: response.ContentLength ?? 0,
      contentType: response.ContentType,
      etag: response.ETag,
      serverSideEncryption: response.ServerSideEncryption,
    };
  }

  async deleteEvidenceObject(params: {
    tenantId: string;
    key: string;
  }): Promise<void> {
    assertKeyBelongsToTenant(params.key, params.tenantId);
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: params.key,
      })
    );
  }

  async verifyBucketConnectivity(): Promise<void> {
    await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
  }
}

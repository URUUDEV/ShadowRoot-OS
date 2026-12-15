export class StorageSecurityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StorageSecurityError";
  }
}

export interface PresignedUrlResult {
  url: string;
  key: string;
  expiresAt: string;
  ttlSeconds: number;
  requiredHeaders: Record<string, string>;
}

export interface ObjectMetadataSummary {
  key: string;
  contentLength: number;
  contentType?: string;
  etag?: string;
  serverSideEncryption?: string;
}

export interface PrivateObjectStorage {
  buildTenantEvidenceKey(params: {
    tenantId: string;
    evidenceId: string;
    artifactName: string;
  }): string;

  createPresignedUploadUrl(params: {
    tenantId: string;
    evidenceId: string;
    artifactName: string;
    contentType: string;
    sha256Base64: string;
    ttlSeconds?: number;
  }): Promise<PresignedUrlResult>;

  putEvidenceObject(params: {
    tenantId: string;
    evidenceId: string;
    artifactName: string;
    contentType: string;
    body: Uint8Array | string;
    sha256Base64?: string;
  }): Promise<{ key: string; sizeBytes: number }>;

  createPresignedDownloadUrl(params: {
    tenantId: string;
    key: string;
    ttlSeconds?: number;
  }): Promise<PresignedUrlResult>;

  headEvidenceObject(params: {
    tenantId: string;
    key: string;
  }): Promise<ObjectMetadataSummary>;

  deleteEvidenceObject(params: {
    tenantId: string;
    key: string;
  }): Promise<void>;

  verifyBucketConnectivity(): Promise<void>;
}

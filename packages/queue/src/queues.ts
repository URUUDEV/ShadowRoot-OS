import type { AppEnv } from "@shadowroot/config";
import { Queue, type JobsOptions } from "bullmq";
import type IORedis from "ioredis";
import { z } from "zod";
import { getBullMqPrefix } from "./connection.js";

export const AGENT_ORCHESTRATION_QUEUE = "agent-orchestration";
export const EVIDENCE_PROCESSING_QUEUE = "evidence-processing";

export const DataClassificationSchema = z.enum([
  "PUBLIC",
  "INTERNAL",
  "CONFIDENTIAL",
  "CLIENT_SECURITY_EVIDENCE",
  "RESTRICTED_PII",
]);

const INLINE_SECRET_PATTERN =
  /(-----BEGIN [A-Z ]*PRIVATE KEY-----|sb_secret_|sk-[a-zA-Z0-9_-]{16,}|postgres(ql)?:\/\/)/i;

export const AgentTaskJobSchema = z.object({
  tenantId: z.string().uuid(),
  correlationId: z.string().uuid(),
  workflowId: z.string().min(1).max(128),
  requestedAction: z.string().min(1).max(128),
  dataClassification: DataClassificationSchema,
  /**
   * Reference to private storage key or DB record ID — raw security evidence
   * and credentials must never be embedded inline inside Redis job payloads.
   */
  inputRef: z
    .string()
    .min(1)
    .max(512)
    .refine(
      (val) => !INLINE_SECRET_PATTERN.test(val),
      "Inline secrets or raw connection strings are forbidden in Redis payloads."
    ),
  approvalRequestId: z.string().uuid().optional(),
  initiatedByUserId: z.string().uuid(),
});

export type AgentTaskJobPayload = z.infer<typeof AgentTaskJobSchema>;

export const DEFAULT_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: {
    type: "exponential",
    delay: 2000,
  },
  removeOnComplete: {
    age: 3600,
    count: 1000,
  },
  removeOnFail: {
    age: 86400,
    count: 5000,
  },
};

export function createAgentOrchestrationQueue(params: {
  connection: IORedis;
  appEnv: AppEnv;
}): Queue<AgentTaskJobPayload> {
  return new Queue<AgentTaskJobPayload>(AGENT_ORCHESTRATION_QUEUE, {
    connection: params.connection,
    prefix: getBullMqPrefix(params.appEnv),
    defaultJobOptions: DEFAULT_JOB_OPTIONS,
  });
}

export function parseAgentTaskJob(payload: unknown): AgentTaskJobPayload {
  return AgentTaskJobSchema.parse(payload);
}

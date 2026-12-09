import { createHmac, timingSafeEqual } from "node:crypto";
import {
  acceptWebsiteEnquiry,
  DomainError,
  SlidingWindowRateLimiter,
  UUID_V4_RE,
} from "@shadowroot/core";
import type { ShadowrootDb } from "@shadowroot/db";
import { ZodError } from "zod";

const limiter = new SlidingWindowRateLimiter({ maxKeys: 10 });
const MAX_BYTES = 16_384;
const MAX_TIMESTAMP_DRIFT_SECONDS = 300;

export async function handleWebsiteIntake(
  request: Request,
  options: {
    secret?: string;
    tenantId?: string;
    getDb: () => ShadowrootDb;
  }
): Promise<Response> {
  const reply = (body: object, status: number) =>
    Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

  if (!options.secret || options.secret.length < 32 || !options.tenantId) {
    return reply({ error: "Intake unavailable." }, 503);
  }

  const contentType =
    request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ??
    "";
  if (contentType !== "application/json") {
    return reply({ error: "JSON required." }, 415);
  }

  const timestamp = request.headers.get("x-shadowroot-timestamp") ?? "";
  const signature = request.headers.get("x-shadowroot-signature") ?? "";
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (
    !/^\d{9,11}$/.test(timestamp) ||
    Math.abs(nowSeconds - Number(timestamp)) > MAX_TIMESTAMP_DRIFT_SECONDS ||
    !/^v1=[a-f0-9]{64}$/.test(signature)
  ) {
    return reply({ error: "Unauthorized." }, 401);
  }

  let raw: Uint8Array;
  try {
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = request.body?.getReader();
    if (!reader) return reply({ error: "Body required." }, 400);
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BYTES) {
        await reader.cancel();
        return reply({ error: "Body too large." }, 413);
      }
      chunks.push(value);
    }
    raw = Buffer.concat(chunks);
  } catch {
    return reply({ error: "Invalid body." }, 400);
  }

  const expected = createHmac("sha256", Buffer.from(options.secret, "utf8"))
    .update(Buffer.from(`${timestamp}.`, "utf8"))
    .update(raw)
    .digest();
  const provided = Buffer.from(signature.slice(3), "hex");
  if (
    expected.length !== provided.length ||
    !timingSafeEqual(expected, provided)
  ) {
    return reply({ error: "Unauthorized." }, 401);
  }

  if (
    !limiter.check("website", { windowMs: 60_000, maxRequests: 120 }).allowed
  ) {
    return reply({ error: "Please retry later." }, 429);
  }

  const idempotencyKeyHeader =
    request.headers.get("x-shadowroot-idempotency-key") ?? "";
  if (!UUID_V4_RE.test(idempotencyKeyHeader)) {
    return reply({ error: "Invalid submission." }, 400);
  }

  try {
    const parsedBody = JSON.parse(Buffer.from(raw).toString("utf8")) as Record<
      string,
      unknown
    >;
    if (
      typeof parsedBody !== "object" ||
      parsedBody === null ||
      Array.isArray(parsedBody) ||
      typeof parsedBody.idempotencyKey !== "string" ||
      parsedBody.idempotencyKey.toLowerCase() !==
        idempotencyKeyHeader.toLowerCase()
    ) {
      return reply({ error: "Invalid submission." }, 400);
    }

    const result = await acceptWebsiteEnquiry(
      options.getDb(),
      options.tenantId,
      parsedBody
    );
    if (result.duplicate) {
      return reply(
        {
          received: true,
          duplicate: true,
          submissionId: result.submissionId,
          reference: result.reference,
        },
        200
      );
    }
    return reply(
      {
        received: true,
        submissionId: result.submissionId,
        reference: result.reference,
      },
      201
    );
  } catch (error) {
    if (error instanceof ZodError || error instanceof SyntaxError) {
      return reply({ error: "Invalid submission." }, 400);
    }
    if (error instanceof DomainError && error.statusCode === 409) {
      return reply({ error: "Submission conflict." }, 409);
    }
    return reply({ error: "Unable to save enquiry. Please retry." }, 503);
  }
}

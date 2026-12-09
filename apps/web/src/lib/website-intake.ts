import { createHmac, timingSafeEqual } from "node:crypto";
import { acceptWebsiteEnquiry, DomainError, SlidingWindowRateLimiter } from "@shadowroot/core";
import type { ShadowrootDb } from "@shadowroot/db";
import { ZodError } from "zod";

const limiter = new SlidingWindowRateLimiter({ maxKeys: 10 });
const MAX_BYTES = 16_384;
export async function handleWebsiteIntake(request: Request, options: {
  secret?: string; tenantId?: string; getDb: () => ShadowrootDb;
}): Promise<Response> {
  const reply = (body: object, status: number) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  if (!options.secret || options.secret.length < 32 || !options.tenantId) return reply({ error: "Intake unavailable." }, 503);
  const timestamp = request.headers.get("x-shadowroot-timestamp") ?? "";
  const signature = request.headers.get("x-shadowroot-signature") ?? "";
  if (!/^\d{13}$/.test(timestamp) || Math.abs(Date.now() - Number(timestamp)) > 300_000 || !/^[a-f0-9]{64}$/.test(signature)) return reply({ error: "Unauthorized." }, 401);
  if (request.headers.get("content-type") !== "application/json") return reply({ error: "JSON required." }, 415);
  let raw: Uint8Array;
  try {
    const chunks: Uint8Array[] = []; let size = 0;
    const reader = request.body?.getReader();
    if (!reader) return reply({ error: "Body required." }, 400);
    while (true) { const { done, value } = await reader.read(); if (done) break; size += value.length;
      if (size > MAX_BYTES) { await reader.cancel(); return reply({ error: "Body too large." }, 413); } chunks.push(value); }
    raw = Buffer.concat(chunks);
  } catch { return reply({ error: "Invalid body." }, 400); }
  const expected = createHmac("sha256", options.secret).update(timestamp + ".").update(raw).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, "hex"))) return reply({ error: "Unauthorized." }, 401);
  if (!limiter.check("website", { windowMs: 60_000, maxRequests: 120 }).allowed) return reply({ error: "Please retry later." }, 429);
  try {
    const result = await acceptWebsiteEnquiry(options.getDb(), options.tenantId, JSON.parse(Buffer.from(raw).toString("utf8")));
    return reply({ status: "received", ...result }, result.duplicate ? 200 : 201);
  } catch (error) {
    if (error instanceof ZodError || error instanceof SyntaxError) return reply({ error: "Invalid enquiry." }, 400);
    if (error instanceof DomainError && error.statusCode === 409) return reply({ error: "Submission conflict." }, 409);
    return reply({ error: "Unable to save enquiry. Please retry." }, 503);
  }
}

import { DomainError, listPersonalDeskAudit, signPersonalAuditExport } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase } from "@/lib/server-services";

export const runtime = "nodejs";

export const GET = withApiHandler(async ({ actor }) => {
  const records = await listPersonalDeskAudit(getServerDatabase().dbHandle.db, actor);
  return NextResponse.json({ records });
}, { redactErrorDetails: true });

export const POST = withApiHandler(async ({ actor, request }) => {
  if (request.headers.get("origin") !== request.nextUrl.origin) {
    throw new DomainError("A same-origin request is required.", 403, "FORBIDDEN");
  }
  const key = process.env.PERSONAL_AUDIT_ML_DSA_PRIVATE_KEY;
  if (!key) throw new DomainError("Audit signing is not configured.", 503, "AUDIT_SIGNER_UNAVAILABLE");
  const records = await listPersonalDeskAudit(getServerDatabase().dbHandle.db, actor);
  const payload = JSON.stringify({
    format: "shadowroot-personal-desk-audit-v1", tenantId: actor.tenantId, userId: actor.userId,
    exportedAt: new Date().toISOString(), order: "newest-first", limit: 100, records,
  });
  return NextResponse.json(signPersonalAuditExport(payload, key), {
    headers: { "Content-Disposition": 'attachment; filename="personal-desk-audit.json"' },
  });
}, { redactErrorDetails: true, maxRequestsPerMinute: 10 });

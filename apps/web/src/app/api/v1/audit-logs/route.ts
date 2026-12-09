import { listAuditLogs } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerServices } from "@/lib/server-services";

export const GET = withApiHandler(async ({ request, actor }) => {
  const eventType = request.nextUrl.searchParams.get("eventType") ?? undefined;
  const severity = request.nextUrl.searchParams.get("severity") ?? undefined;
  const limit = request.nextUrl.searchParams.get("limit") ?? undefined;
  const { dbHandle } = getServerServices();
  const auditLogs = await listAuditLogs(dbHandle.db, actor, {
    eventType,
    severity: severity as never,
    limit: limit ? Number(limit) : undefined,
  });
  return NextResponse.json({ auditLogs });
});

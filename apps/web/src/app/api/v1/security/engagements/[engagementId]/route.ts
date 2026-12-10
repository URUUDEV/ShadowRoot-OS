import { updateSecurityEngagementStatus } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase } from "@/lib/server-services";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ engagementId: string }> }
) {
  const { engagementId } = await context.params;
  return withApiHandler(async ({ request: req, actor }) => {
    const body = (await req.json()) as Record<string, unknown>;
    const { dbHandle } = getServerDatabase();
    const engagement = await updateSecurityEngagementStatus(dbHandle.db, actor, {
      ...body,
      engagementId,
    } as never);
    return NextResponse.json({ engagement });
  })(request as never);
}

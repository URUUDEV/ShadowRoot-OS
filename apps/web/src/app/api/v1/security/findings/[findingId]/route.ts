import { updateSecurityFindingStatus } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase } from "@/lib/server-services";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ findingId: string }> }
) {
  const { findingId } = await context.params;
  return withApiHandler(async ({ request: req, actor }) => {
    const body = (await req.json()) as Record<string, unknown>;
    const { dbHandle } = getServerDatabase();
    const finding = await updateSecurityFindingStatus(dbHandle.db, actor, {
      ...body,
      findingId,
    } as never);
    return NextResponse.json({ finding });
  })(request as never);
}

import { updateEngineeringReleaseStatus } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase } from "@/lib/server-services";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ releaseId: string }> }
) {
  const { releaseId } = await context.params;
  return withApiHandler(async ({ request: req, actor }) => {
    const body = (await req.json()) as Record<string, unknown>;
    const { dbHandle } = getServerDatabase();
    const release = await updateEngineeringReleaseStatus(dbHandle.db, actor, {
      ...body,
      releaseId,
    } as never);
    return NextResponse.json({ release });
  })(request as never);
}

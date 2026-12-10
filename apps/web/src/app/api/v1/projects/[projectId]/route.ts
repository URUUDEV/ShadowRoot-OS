import { updateProjectStatus } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase } from "@/lib/server-services";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ projectId: string }> }
) {
  const { projectId } = await context.params;
  return withApiHandler(async ({ request: req, actor }) => {
    const body = (await req.json()) as Record<string, unknown>;
    const { dbHandle } = getServerDatabase();
    const project = await updateProjectStatus(dbHandle.db, actor, {
      ...body,
      projectId,
    } as never);
    return NextResponse.json({ project });
  })(request as never);
}

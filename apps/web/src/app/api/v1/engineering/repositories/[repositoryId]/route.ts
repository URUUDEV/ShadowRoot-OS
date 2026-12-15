import { updateEngineeringRepositoryPosture } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase } from "@/lib/server-services";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ repositoryId: string }> }
) {
  const { repositoryId } = await context.params;
  return withApiHandler(async ({ request: req, actor }) => {
    const body = (await req.json()) as Record<string, unknown>;
    const { dbHandle } = getServerDatabase();
    const repository = await updateEngineeringRepositoryPosture(
      dbHandle.db,
      actor,
      {
        ...body,
        repositoryId,
      } as never
    );
    return NextResponse.json({ repository });
  })(request as never);
}

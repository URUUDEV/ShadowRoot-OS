import { updateClientStatus } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase } from "@/lib/server-services";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ clientId: string }> }
) {
  const { clientId } = await context.params;
  return withApiHandler(async ({ request: req, actor }) => {
    const body = (await req.json()) as Record<string, unknown>;
    const { dbHandle } = getServerDatabase();
    const client = await updateClientStatus(dbHandle.db, actor, {
      ...body,
      clientId,
    } as never);
    return NextResponse.json({ client });
  })(request as never);
}

import { getAgentDetail } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerServices } from "@/lib/server-services";

export async function GET(
  request: Request,
  context: { params: Promise<{ agentUuid: string }> }
) {
  const { agentUuid } = await context.params;
  return withApiHandler(async ({ actor }) => {
    const { dbHandle } = getServerServices();
    const detail = await getAgentDetail(dbHandle.db, actor, agentUuid);
    return NextResponse.json(detail);
  })(request as never);
}

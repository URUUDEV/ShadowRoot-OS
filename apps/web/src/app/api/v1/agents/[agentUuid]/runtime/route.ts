import { toggleAgentRuntime } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase } from "@/lib/server-services";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ agentUuid: string }> }
) {
  const { agentUuid } = await context.params;
  return withApiHandler(async ({ request: req, actor }) => {
    const body = (await req.json()) as Record<string, unknown>;
    const { dbHandle } = getServerDatabase();
    const agent = await toggleAgentRuntime(dbHandle.db, actor, {
      ...body,
      agentUuid,
    } as never);
    return NextResponse.json({ agent });
  })(request as never);
}

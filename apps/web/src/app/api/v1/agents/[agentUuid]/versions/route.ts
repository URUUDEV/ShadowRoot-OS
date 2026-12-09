import { publishAgentVersion } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerServices } from "@/lib/server-services";

export async function POST(
  request: Request,
  context: { params: Promise<{ agentUuid: string }> }
) {
  const { agentUuid } = await context.params;
  return withApiHandler(async ({ request: req, actor }) => {
    const body = (await req.json()) as Record<string, unknown>;
    const { dbHandle } = getServerServices();
    const agent = await publishAgentVersion(dbHandle.db, actor, {
      ...body,
      agentUuid,
    } as never);
    return NextResponse.json({ agent }, { status: 201 });
  })(request as never);
}

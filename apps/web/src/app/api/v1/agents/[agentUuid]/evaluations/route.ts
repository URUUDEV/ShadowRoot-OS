import { recordAgentEvaluation } from "@shadowroot/core";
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
    const evaluation = await recordAgentEvaluation(dbHandle.db, actor, {
      ...body,
      agentUuid,
    } as never);
    return NextResponse.json({ evaluation }, { status: 201 });
  })(request as never);
}

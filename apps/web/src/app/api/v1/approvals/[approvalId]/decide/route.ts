import { decideApprovalRequest } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerServices } from "@/lib/server-services";

export async function POST(
  request: Request,
  context: { params: Promise<{ approvalId: string }> }
) {
  const { approvalId } = await context.params;
  return withApiHandler(async ({ request: req, actor }) => {
    const body = (await req.json()) as Record<string, unknown>;
    const { dbHandle } = getServerServices();
    const approval = await decideApprovalRequest(dbHandle.db, actor, {
      ...body,
      approvalId,
    } as never);
    return NextResponse.json({ approval });
  })(request as never);
}

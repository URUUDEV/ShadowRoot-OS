import { createApprovalRequest, listApprovals } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerServices } from "@/lib/server-services";

export const GET = withApiHandler(async ({ actor }) => {
  const { dbHandle } = getServerServices();
  const approvals = await listApprovals(dbHandle.db, actor);
  return NextResponse.json({ approvals });
});

export const POST = withApiHandler(async ({ request, actor }) => {
  const body = await request.json();
  const { dbHandle } = getServerServices();
  const approval = await createApprovalRequest(dbHandle.db, actor, body);
  return NextResponse.json({ approval }, { status: 201 });
});

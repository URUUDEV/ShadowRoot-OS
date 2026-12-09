import { getTaskDetail, transitionTaskStatus } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerServices } from "@/lib/server-services";

export async function GET(
  request: Request,
  context: { params: Promise<{ taskId: string }> }
) {
  const { taskId } = await context.params;
  return withApiHandler(async ({ actor }) => {
    const { dbHandle } = getServerServices();
    const detail = await getTaskDetail(dbHandle.db, actor, taskId);
    return NextResponse.json(detail);
  })(request as never);
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ taskId: string }> }
) {
  const { taskId } = await context.params;
  return withApiHandler(async ({ request: req, actor }) => {
    const body = (await req.json()) as Record<string, unknown>;
    const { dbHandle } = getServerServices();
    const task = await transitionTaskStatus(dbHandle.db, actor, {
      ...body,
      taskId,
    } as never);
    return NextResponse.json({ task });
  })(request as never);
}

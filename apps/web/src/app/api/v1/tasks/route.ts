import { createTask, listTasks } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerServices } from "@/lib/server-services";

export const GET = withApiHandler(async ({ request, actor }) => {
  const status = request.nextUrl.searchParams.get("status") ?? undefined;
  const departmentId =
    request.nextUrl.searchParams.get("departmentId") ?? undefined;
  const { dbHandle } = getServerServices();
  const tasks = await listTasks(dbHandle.db, actor, {
    status: status as never,
    departmentId,
  });
  return NextResponse.json({ tasks });
});

export const POST = withApiHandler(async ({ request, actor }) => {
  const body = await request.json();
  const { dbHandle } = getServerServices();
  const task = await createTask(dbHandle.db, actor, body);
  return NextResponse.json({ task }, { status: 201 });
});

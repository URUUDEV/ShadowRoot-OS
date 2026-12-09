import {
  createDepartment,
  listDepartments,
  updateDepartment,
} from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerServices } from "@/lib/server-services";

export const GET = withApiHandler(async ({ actor }) => {
  const { dbHandle } = getServerServices();
  const departments = await listDepartments(dbHandle.db, actor);
  return NextResponse.json({ departments });
});

export const POST = withApiHandler(async ({ request, actor }) => {
  const body = await request.json();
  const { dbHandle } = getServerServices();
  const department = await createDepartment(dbHandle.db, actor, body);
  return NextResponse.json({ department }, { status: 201 });
});

export const PATCH = withApiHandler(async ({ request, actor }) => {
  const body = await request.json();
  const { dbHandle } = getServerServices();
  const department = await updateDepartment(dbHandle.db, actor, body);
  return NextResponse.json({ department });
});

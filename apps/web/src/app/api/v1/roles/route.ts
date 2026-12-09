import { createCustomRole, listRolesAndPermissions } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerServices } from "@/lib/server-services";

export const GET = withApiHandler(async ({ actor }) => {
  const { dbHandle } = getServerServices();
  const rbac = await listRolesAndPermissions(dbHandle.db, actor);
  return NextResponse.json(rbac);
});

export const POST = withApiHandler(async ({ request, actor }) => {
  const body = await request.json();
  const { dbHandle } = getServerServices();
  const role = await createCustomRole(dbHandle.db, actor, body);
  return NextResponse.json({ role }, { status: 201 });
});

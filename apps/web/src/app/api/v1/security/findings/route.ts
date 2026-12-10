import { createSecurityFinding, listSecurityFindings } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase } from "@/lib/server-services";

export const GET = withApiHandler(async ({ actor }) => {
  const { dbHandle } = getServerDatabase();
  const findings = await listSecurityFindings(dbHandle.db, actor);
  return NextResponse.json({ findings });
});

export const POST = withApiHandler(async ({ request, actor }) => {
  const body = await request.json();
  const { dbHandle } = getServerDatabase();
  const finding = await createSecurityFinding(dbHandle.db, actor, body);
  return NextResponse.json({ finding }, { status: 201 });
});

import {
  createSecurityEngagement,
  listSecurityEngagements,
} from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase } from "@/lib/server-services";

export const GET = withApiHandler(async ({ actor }) => {
  const { dbHandle } = getServerDatabase();
  const engagements = await listSecurityEngagements(dbHandle.db, actor);
  return NextResponse.json({ engagements });
});

export const POST = withApiHandler(async ({ request, actor }) => {
  const body = await request.json();
  const { dbHandle } = getServerDatabase();
  const engagement = await createSecurityEngagement(dbHandle.db, actor, body);
  return NextResponse.json({ engagement }, { status: 201 });
});

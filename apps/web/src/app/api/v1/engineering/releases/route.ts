import {
  createEngineeringRelease,
  listEngineeringReleases,
} from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase } from "@/lib/server-services";

export const GET = withApiHandler(async ({ actor }) => {
  const { dbHandle } = getServerDatabase();
  const releases = await listEngineeringReleases(dbHandle.db, actor);
  return NextResponse.json({ releases });
});

export const POST = withApiHandler(async ({ request, actor }) => {
  const body = await request.json();
  const { dbHandle } = getServerDatabase();
  const release = await createEngineeringRelease(dbHandle.db, actor, body);
  return NextResponse.json({ release }, { status: 201 });
});

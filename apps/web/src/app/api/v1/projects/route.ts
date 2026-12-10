import { createProject, listProjects } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase } from "@/lib/server-services";

export const GET = withApiHandler(async ({ actor }) => {
  const { dbHandle } = getServerDatabase();
  const projects = await listProjects(dbHandle.db, actor);
  return NextResponse.json({ projects });
});

export const POST = withApiHandler(async ({ request, actor }) => {
  const body = await request.json();
  const { dbHandle } = getServerDatabase();
  const project = await createProject(dbHandle.db, actor, body);
  return NextResponse.json({ project }, { status: 201 });
});

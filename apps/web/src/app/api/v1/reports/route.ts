import {
  generatePlatformReport,
  listGeneratedReports,
} from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase, getServerStorage } from "@/lib/server-services";

export const GET = withApiHandler(async ({ actor }) => {
  const { dbHandle } = getServerDatabase();
  const reports = await listGeneratedReports(dbHandle.db, actor);
  return NextResponse.json({ reports });
});

export const POST = withApiHandler(
  async ({ request, actor }) => {
    const body = await request.json();
    const { dbHandle } = getServerDatabase();
    const storage = getServerStorage();
    const report = await generatePlatformReport(
      dbHandle.db,
      actor,
      body,
      storage
    );
    return NextResponse.json({ report }, { status: 201 });
  },
  { maxRequestsPerMinute: 30 }
);

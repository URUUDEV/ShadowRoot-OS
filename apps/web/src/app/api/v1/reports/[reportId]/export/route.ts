import { exportGeneratedReport } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase, getServerStorage } from "@/lib/server-services";

export async function POST(
  request: Request,
  context: { params: Promise<{ reportId: string }> }
) {
  const { reportId } = await context.params;
  return withApiHandler(
    async ({ request: req, actor }) => {
      const body = (await req.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      const { dbHandle } = getServerDatabase();
      const storage = getServerStorage();
      const exported = await exportGeneratedReport(
        dbHandle.db,
        actor,
        {
          ...body,
          reportId,
        } as never,
        storage
      );
      return NextResponse.json(exported);
    },
    { maxRequestsPerMinute: 30 }
  )(request as never);
}

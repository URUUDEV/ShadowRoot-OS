import { issueEvidenceDownloadUrl } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerServices } from "@/lib/server-services";

export async function POST(
  request: Request,
  context: { params: Promise<{ evidenceId: string }> }
) {
  const { evidenceId } = await context.params;
  return withApiHandler(async ({ actor }) => {
    const { dbHandle, storage } = getServerServices();
    const result = await issueEvidenceDownloadUrl(
      dbHandle.db,
      actor,
      storage,
      evidenceId
    );
    return NextResponse.json(result);
  })(request as never);
}

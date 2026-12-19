import { enrollWorkspaceMember } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { commercialRequestBody } from "@/lib/commercial-request";
import { getServerDatabase } from "@/lib/server-services";

export const POST = withApiHandler(async ({ actor, request }) => {
  const input = await commercialRequestBody(request);
  const result = await enrollWorkspaceMember(getServerDatabase().dbHandle.db, actor, input);
  return NextResponse.json(result, { status: 201 });
}, { redactErrorDetails: true, maxRequestsPerMinute: 10 });

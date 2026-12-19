import { savePersonalDesk } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { commercialRequestBody } from "@/lib/commercial-request";
import { getServerDatabase } from "@/lib/server-services";

export const PUT = withApiHandler(async ({ actor, request }) => {
  const input = await commercialRequestBody(request);
  return NextResponse.json(await savePersonalDesk(getServerDatabase().dbHandle.db, actor, input));
}, { redactErrorDetails: true });

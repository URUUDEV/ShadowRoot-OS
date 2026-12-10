import { convertWebsiteEnquiryToClientProject } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase } from "@/lib/server-services";

export async function POST(
  request: Request,
  context: { params: Promise<{ enquiryId: string }> }
) {
  const { enquiryId } = await context.params;
  return withApiHandler(async ({ request: req, actor }) => {
    if (req.headers.get("origin") !== req.nextUrl.origin) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    const { dbHandle } = getServerDatabase();
    const result = await convertWebsiteEnquiryToClientProject(
      dbHandle.db,
      actor,
      enquiryId
    );
    return NextResponse.json(result, { status: 201 });
  })(request as never);
}

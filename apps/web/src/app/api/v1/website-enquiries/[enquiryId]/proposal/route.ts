import { getEnquiryProposal,saveEnquiryProposal,transitionEnquiryProposal,recordProposalAcceptance } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase } from "@/lib/server-services";
import { commercialRequestBody } from "@/lib/commercial-request";
const enquiryId=(path:string)=>path.split("/").at(-2)!;
export const GET=withApiHandler(async({actor,request})=>NextResponse.json(await getEnquiryProposal(getServerDatabase().dbHandle.db,actor,enquiryId(request.nextUrl.pathname))),{redactErrorDetails:true});
export const PUT=withApiHandler(async({actor,request})=>NextResponse.json(await saveEnquiryProposal(getServerDatabase().dbHandle.db,actor,enquiryId(request.nextUrl.pathname),await commercialRequestBody(request))),{redactErrorDetails:true});
export const PATCH=withApiHandler(async({actor,request})=>NextResponse.json(await transitionEnquiryProposal(getServerDatabase().dbHandle.db,actor,enquiryId(request.nextUrl.pathname),await commercialRequestBody(request))),{redactErrorDetails:true});

export const POST = withApiHandler(async ({ actor, request }) => {
  const { dbHandle } = getServerDatabase();
  const record = await recordProposalAcceptance(
    dbHandle.db, actor, enquiryId(request.nextUrl.pathname), await commercialRequestBody(request),
  );
  return NextResponse.json(record);
}, { redactErrorDetails: true });

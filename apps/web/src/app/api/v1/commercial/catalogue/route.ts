import { getCommercialCatalogue,saveCommercialCatalogue } from "@shadowroot/core";
import { NextResponse } from "next/server";
import { withApiHandler } from "@/lib/api-handler";
import { getServerDatabase } from "@/lib/server-services";
import { commercialRequestBody } from "@/lib/commercial-request";
export const GET=withApiHandler(async({actor})=>NextResponse.json(await getCommercialCatalogue(getServerDatabase().dbHandle.db,actor)),{redactErrorDetails:true});
export const PUT=withApiHandler(async({actor,request})=>NextResponse.json(await saveCommercialCatalogue(getServerDatabase().dbHandle.db,actor,await commercialRequestBody(request))),{redactErrorDetails:true});

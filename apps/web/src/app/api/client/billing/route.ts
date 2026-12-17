import {NextResponse} from "next/server";
import {cookies} from "next/headers";
import {z} from "zod";
import {acceptBillingQuotation,clientBillingAction,getClientBilling,listClientAccess,reportClientPayment} from "@shadowroot/core";
import {withClientApiHandler} from "@/lib/client-api-handler";
import {getServerDatabase} from "@/lib/server-services";
import {commercialRequestBody} from "@/lib/commercial-request";
import {CLIENT_WORKSPACE_COOKIE} from "@/lib/client-session";
export const GET=withClientApiHandler(async c=>NextResponse.json(await getClientBilling(getServerDatabase().dbHandle.db,c)));
export const POST=withClientApiHandler(async(c,request)=>{const p=z.object({action:z.enum(["ACCEPT","REPORT_PAYMENT","PREFERENCE","SUPPORT","SWITCH_WORKSPACE"]),data:z.unknown()}).strict().parse(await commercialRequestBody(request)),db=getServerDatabase().dbHandle.db;
 if(p.action==="SWITCH_WORKSPACE"){const {membershipId}=z.object({membershipId:z.uuid()}).strict().parse(p.data),members=await listClientAccess(db,c.userId);if(!members.some(m=>m.id===membershipId))return NextResponse.json({error:"Workspace unavailable."},{status:403});(await cookies()).set(CLIENT_WORKSPACE_COOKIE,membershipId,{httpOnly:true,sameSite:"lax",secure:request.nextUrl.protocol==="https:",path:"/",maxAge:2592000});return NextResponse.json({ok:true});}
 const result=p.action==="ACCEPT"?await acceptBillingQuotation(db,c,p.data):p.action==="REPORT_PAYMENT"?await reportClientPayment(db,c,p.data):await clientBillingAction(db,c,p.data);return NextResponse.json(result);
});

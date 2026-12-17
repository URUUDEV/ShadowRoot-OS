import {NextResponse} from "next/server";
import {z} from "zod";
import {authoriseBillingDispatch,dispatchBillingMail,grantClientAccess,issueBillingAccount,listBillingAdministration,queueBillingReminders,readBillingMailConfig,updateBillingAdministration,verifyBillingPayment} from "@shadowroot/core";
import {withApiHandler} from "@/lib/api-handler";
import {commercialRequestBody} from "@/lib/commercial-request";
import {getServerDatabase} from "@/lib/server-services";
export const GET=withApiHandler(async({actor})=>NextResponse.json(await listBillingAdministration(getServerDatabase().dbHandle.db,actor)),{redactErrorDetails:true});
export const POST=withApiHandler(async({actor,request})=>{const p=z.object({action:z.enum(["ISSUE","GRANT_ACCESS","VERIFY_PAYMENT","ADMIN","QUEUE_REMINDERS","DISPATCH_EMAIL"]),data:z.unknown()}).strict().parse(await commercialRequestBody(request)),db=getServerDatabase().dbHandle.db;
 // The dispatch gate is checked via the admin view before machine-context delivery.
 if(p.action==="DISPATCH_EMAIL"){await authoriseBillingDispatch(db,actor);return NextResponse.json(await dispatchBillingMail(db,actor.tenantId,readBillingMailConfig()));}
 return NextResponse.json(p.action==="ISSUE"?await issueBillingAccount(db,actor,p.data):p.action==="GRANT_ACCESS"?await grantClientAccess(db,actor,p.data):p.action==="VERIFY_PAYMENT"?await verifyBillingPayment(db,actor,p.data):p.action==="QUEUE_REMINDERS"?await queueBillingReminders(db,actor):await updateBillingAdministration(db,actor,p.data));
},{redactErrorDetails:true});

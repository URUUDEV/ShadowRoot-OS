import {z} from "zod";
export const PAYMENT_METHODS=["BANK","MTN","AIRTEL","ZAMTEL","CARD"] as const;
export const amountSchema=z.number().int().min(1).max(2_000_000);
export const BillingSnapshotSchema=z.object({
 quotationReference:z.string().max(80),revision:z.number().int().positive(),currency:z.literal("ZMW"),
 totalMinor:amountSchema,subtotalMinor:z.number().int().nonnegative(),discountMinor:z.number().int().nonnegative(),taxMinor:z.number().int().nonnegative(),
 scope:z.string().min(10).max(8000),exclusions:z.string().max(4000),terms:z.string().min(10).max(8000),expiresAt:z.iso.datetime(),extendedAgreementRequired:z.boolean(),
 lines:z.array(z.object({name:z.string().max(120),unitMinor:z.number().int().nonnegative(),quantity:z.number().int().positive(),billing:z.enum(["ONCE","MONTHLY","ANNUAL","HOURLY"]),totalMinor:z.number().int().nonnegative()}).strict()).min(1).max(41),
 instalments:z.array(z.object({sequence:z.number().int().positive(),label:z.string().max(120),amountMinor:amountSchema,dueAt:z.iso.datetime()}).strict()).min(1).max(12),
}).strict().refine(s=>s.instalments.reduce((sum,x)=>sum+x.amountMinor,0)===s.totalMinor,"Instalments must equal the quotation total");
export type BillingSnapshot=z.infer<typeof BillingSnapshotSchema>;
export function canonicalBillingJson(value:unknown):string{if(value===null||typeof value!=="object")return JSON.stringify(value)??"null";if(Array.isArray(value))return"["+value.map(canonicalBillingJson).join(",")+"]";const record=value as Record<string,unknown>;return"{"+Object.keys(record).sort().map(key=>JSON.stringify(key)+":"+canonicalBillingJson(record[key])).join(",")+"}";}
export const PaymentReportSchema=z.object({accountId:z.uuid(),amountMinor:amountSchema,method:z.enum(PAYMENT_METHODS),transactionReference:z.string().trim().min(3).max(160).regex(/^[\p{L}\p{N} ._:/-]+$/u,"Use a transaction reference, without credentials or account passwords.")}).strict();
export function lusakaDay(now:Date=new Date()){return new Date(now.getTime()+2*3600000).toISOString().slice(0,10);}
export function dueTimestamp(day:string){if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||new Date(day+"T00:00:00.000Z").toISOString().slice(0,10)!==day)throw new Error("Use valid due dates.");return day+"T21:59:59.000Z";}
export function validateDueDates(dates:string[],count:number,now:Date=new Date()){
 if(dates.length!==count||dates.some((d,i)=>d<lusakaDay(now)||(i>0&&d<=dates[i-1]!)))throw new Error("Choose one future/today due date per instalment, in increasing order.");return dates.map(dueTimestamp);
}
export function invoiceBalances<T extends {id:string;amountMinor:number}>(invoices:T[],allocations:{invoiceId:string;amountMinor:number}[]){return invoices.map(invoice=>{const paidMinor=allocations.filter(a=>a.invoiceId===invoice.id).reduce((s,a)=>s+a.amountMinor,0);return{...invoice,paidMinor,balanceMinor:invoice.amountMinor-paidMinor};});}
export function validateAllocations(amountMinor:number,invoices:{id:string;balanceMinor:number}[],allocations:{invoiceId:string;amountMinor:number}[]){
 if(!allocations.length||new Set(allocations.map(a=>a.invoiceId)).size!==allocations.length||allocations.reduce((s,a)=>s+a.amountMinor,0)!==amountMinor)throw new Error("Allocate the verified payment exactly once across the selected invoices.");
 for(const a of allocations){const invoice=invoices.find(i=>i.id===a.invoiceId);if(!invoice||!Number.isInteger(a.amountMinor)||a.amountMinor<=0||a.amountMinor>invoice.balanceMinor)throw new Error("An allocation exceeds the unpaid invoice balance.");}
}
export function reminderStage(dueAt:Date,now:Date=new Date()):string|null{const days=Math.round((Date.parse(lusakaDay(dueAt))-Date.parse(lusakaDay(now)))/86400000);return days>7?null:days>3?"DUE_IN_7_DAYS":days>0?"DUE_IN_3_DAYS":days===0?"DUE_TODAY":days>-3?null:days>-7?"OVERDUE_3_DAYS":"ACCOUNT_REVIEW_7_DAYS";}

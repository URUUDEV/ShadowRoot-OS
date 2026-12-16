import { z } from "zod";
import seed from "./catalogue.json" with { type: "json" };

const minor = z.number().int().min(0).max(2_000_000);
const identifier = z.string().regex(/^[a-z][a-z0-9-]{0,59}$/);
const billing = z.enum(["ONCE", "MONTHLY", "ANNUAL", "HOURLY"]);
export const CatalogueSchema = z.object({
  version: z.number().int().positive(), currency: z.literal("ZMW"),
  minimumInitialMinor: z.literal(50_000), maximumInitialMinor: z.literal(2_000_000),
  packages: z.array(z.object({id:identifier,name:z.string().trim().min(2).max(120),category:identifier,minMinor:minor,maxMinor:minor,scope:z.string().trim().min(10).max(2000),billing,visible:z.boolean()}).strict().refine(p=>p.minMinor>0&&p.maxMinor>=p.minMinor,"Invalid package range")).min(1).max(100),
  addons: z.array(z.object({id:identifier,name:z.string().trim().min(2).max(120),unitMinor:minor,billing}).strict()).max(100),
  paymentPlans: z.array(z.object({id:z.enum(["FULL","SPLIT","MILESTONES","EXTENDED"]),name:z.string().min(2).max(120),minimumMinor:minor,shares:z.array(z.number().int().min(1).max(10000)).min(1).max(12)}).strict().refine(p=>p.shares.reduce((a,b)=>a+b,0)===10000,"Shares must sum to 100%")).min(1).max(4),
}).strict().superRefine((c,ctx)=>{
 for(const key of ["packages","addons","paymentPlans"] as const)if(new Set(c[key].map(p=>p.id)).size!==c[key].length)ctx.addIssue({code:"custom",path:[key],message:"Duplicate catalogue IDs"});
 const expected={FULL:[10000],SPLIT:[5000,5000],MILESTONES:[4000,3000,3000],EXTENDED:[4000,2000,2000,2000]};
 for(const p of c.paymentPlans){if(JSON.stringify(p.shares)!==JSON.stringify(expected[p.id])||p.minimumMinor<(p.id==="MILESTONES"?300000:p.id==="EXTENDED"?500000:50000))ctx.addIssue({code:"custom",path:["paymentPlans"],message:"Standard payment policy cannot be weakened"});}
});
export type CommercialCatalogue = z.infer<typeof CatalogueSchema>;
export const DEFAULT_CATALOGUE = CatalogueSchema.parse(seed);
export const ProposalInputSchema = z.object({
 packageId:identifier,baseMinor:minor,quantity:z.number().int().min(1).max(100).default(1),
 addons:z.array(z.object({id:identifier,quantity:z.number().int().min(1).max(100)}).strict()).max(20).default([]),
 customItems:z.array(z.object({name:z.string().trim().min(3).max(120),unitMinor:minor,quantity:z.number().int().min(1).max(100),billing}).strict()).max(20).default([]),
 discountMinor:minor.default(0),taxBasisPoints:z.number().int().min(0).max(10000).default(0),
 paymentPlan:z.enum(["FULL","SPLIT","MILESTONES","EXTENDED","CUSTOM"]),
 customShares:z.array(z.number().int().min(1).max(10000)).min(1).max(12).optional(),
 scope:z.string().trim().min(10).max(8000),exclusions:z.string().trim().min(3).max(4000),
 terms:z.string().trim().min(10).max(8000),pendingCosts:z.string().trim().max(1000).default(""),
 expiresAt:z.iso.datetime(),
}).strict();
export type ProposalInput = z.infer<typeof ProposalInputSchema>;
export function calculateProposal(input:unknown,catalogue:CommercialCatalogue=DEFAULT_CATALOGUE){
 const p=ProposalInputSchema.parse(input),catalog=CatalogueSchema.parse(catalogue);
 const selected=catalog.packages.find(item=>item.id===p.packageId&&item.visible);
 if(!selected||p.baseMinor<selected.minMinor||p.baseMinor>selected.maxMinor)throw new Error("Select a valid package and price within its range.");
 if(new Set(p.addons.map(a=>a.id)).size!==p.addons.length)throw new Error("Duplicate add-ons are not allowed.");
 const lines=[{name:selected.name,unitMinor:p.baseMinor,quantity:p.quantity,billing:selected.billing},...p.addons.map(a=>{const item=catalog.addons.find(item=>item.id===a.id);if(!item)throw new Error("Unknown add-on.");return{name:item.name,unitMinor:item.unitMinor,quantity:a.quantity,billing:item.billing};}),...p.customItems].map(line=>({...line,totalMinor:line.unitMinor*line.quantity}));
 const subtotalMinor=lines.reduce((total,line)=>total+line.totalMinor,0);
 if(p.discountMinor>subtotalMinor)throw new Error("Discount exceeds the subtotal.");
 const netMinor=subtotalMinor-p.discountMinor,taxMinor=Math.round(netMinor*p.taxBasisPoints/10000),totalMinor=netMinor+taxMinor;
 if(!Number.isSafeInteger(totalMinor)||totalMinor<catalog.minimumInitialMinor||totalMinor>catalog.maximumInitialMinor)throw new Error("Initial quotation must total K500-K20,000 including selected initial charges and tax.");
 if(p.paymentPlan==="CUSTOM"&&selected.category!=="enterprise")throw new Error("Custom schedules are for enterprise projects.");
 const plan=catalog.paymentPlans.find(plan=>plan.id===p.paymentPlan);
 if(p.paymentPlan!=="CUSTOM"&&(!plan||totalMinor<plan.minimumMinor))throw new Error("This payment plan is not eligible for the quotation total.");
 const shares=p.paymentPlan==="CUSTOM"?p.customShares:plan?.shares;
 if(!shares||shares.reduce((a,b)=>a+b,0)!==10000)throw new Error("Instalment shares must total 100%.");
 let remaining=totalMinor;
 const instalments=shares.map((share,i)=>{const amountMinor=i===shares.length-1?remaining:Math.floor(totalMinor*share/10000);remaining-=amountMinor;return{sequence:i+1,shareBasisPoints:share,amountMinor,label:p.paymentPlan==="EXTENDED"?(i===0?"Deposit":`Month ${i}`):i===0?"Commencement":i===shares.length-1?"Before final delivery":`Agreed milestone ${i}`};});
 return {catalogueVersion:catalog.version,currency:"ZMW" as const,input:p,lines,subtotalMinor,discountMinor:p.discountMinor,taxMinor,totalMinor,renewals:lines.filter(line=>line.billing==="MONTHLY"||line.billing==="ANNUAL"),instalments,extendedAgreementRequired:p.paymentPlan==="EXTENDED"};
}

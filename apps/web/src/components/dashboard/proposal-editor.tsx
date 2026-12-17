"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { CommercialCatalogue,ProposalInput } from "@shadowroot/core";
const money=(n:number)=>new Intl.NumberFormat("en-ZM",{style:"currency",currency:"ZMW"}).format(n/100);
const field="w-full rounded-lg border border-slate-600 bg-[#111b24] p-3 text-sm text-white";
type Snapshot={input:ProposalInput,totalMinor:number,taxMinor:number,lines:{name:string;totalMinor:number;billing:string}[],instalments:{label:string;amountMinor:number}[]};
export function ProposalEditor({enquiryId,reference,enquiryMessage,catalogue,proposal,versions,acceptance,portalIssued}:{portalIssued:boolean;acceptance:{acceptedAt:string;evidenceReference:string}|null;enquiryId:string;reference:string;enquiryMessage:string;catalogue:CommercialCatalogue;proposal:{id:string;reference:string;revision:number;status:string;approvedRevision:number|null}|null;versions:{revision:number;snapshot:Record<string,unknown>}[]}){
 const router=useRouter(),latest=versions[0]?.snapshot as Snapshot|undefined;
 const [draft,setDraft]=useState<ProposalInput>(latest?.input??{packageId:catalogue.packages[0]!.id,baseMinor:catalogue.packages[0]!.minMinor,quantity:1,addons:[],customItems:[],discountMinor:0,taxBasisPoints:0,paymentPlan:"SPLIT",scope:"",exclusions:"Domain, hosting, subscriptions and third-party fees unless itemised.",terms:"Final scope, delivery milestones and responsibilities require written agreement. Payment must be verified before work begins. Extended terms require a signed agreement.",pendingCosts:"",expiresAt:new Date(Date.now()+30*86400000).toISOString()});
 const [acceptedAt,setAcceptedAt]=useState("");
 const [evidenceReference,setEvidenceReference]=useState("");
 const [dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 async function recordAcceptance() {
  setBusy(true);
  setMessage("");
  try {
   const response = await fetch(`/api/v1/website-enquiries/${enquiryId}/proposal`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
     expectedRevision: proposal?.revision,
     acceptedAt: new Date(acceptedAt).toISOString(),
     evidenceReference,
    }),
   });
   const result = await response.json();
   if (!response.ok) {
    setMessage(result.error ?? "Unable to record acceptance.");
    return;
   }
   setMessage("Client acceptance recorded.");
   router.refresh();
  } catch {
   setMessage("Unable to record acceptance. Check the date and retry.");
  } finally {
   setBusy(false);
  }
 }
 function edit(patch:Partial<ProposalInput>){setDraft(d=>({...d,...patch}));setDirty(true);setMessage("Changes must be saved as a new revision. Previous approval will be cleared.");}
 async function send(method:"PUT"|"PATCH",status?:string){setBusy(true);setMessage("");try{const response=await fetch(`/api/v1/website-enquiries/${enquiryId}/proposal`,{method,headers:{"Content-Type":"application/json"},body:JSON.stringify(method==="PUT"?{expectedRevision:proposal?.revision??0,proposal:draft}:{expectedRevision:proposal?.revision,expectedStatus:proposal?.status,status})});const result=await response.json();if(!response.ok){setMessage(result.error??"Unable to save. Reload and try again.");return;}setMessage(method==="PUT"?"Saved new draft revision. Approval cleared.":`Status changed to ${status}.`);router.refresh();}catch{setMessage("Connection failed. Your edits remain here; retry after checking the saved version.");}finally{setBusy(false);}}
 const next:Record<string,string[]>={DRAFT:["SUBMITTED","CANCELLED"],SUBMITTED:["UNDER_REVIEW","REJECTED","CANCELLED"],UNDER_REVIEW:["APPROVED","REJECTED","CANCELLED"],APPROVED:["ISSUED","EXPIRED","CANCELLED"],ISSUED:["EXPIRED","CANCELLED"]};
 return <div className="space-y-6 text-slate-200"><Link href="/dashboard/website-enquiries" className="text-emerald-300">← Enquiry inbox</Link><header><p className="text-sm text-emerald-300">{reference}</p><h1 className="text-3xl font-semibold">Scope & quotation</h1><p className="mt-2">{proposal?`${proposal.reference} · Revision ${proposal.revision} · ${proposal.status}`:"New proposal"}</p><p className="mt-2 text-sm">Admin-only review. Saving any change creates an immutable revision and clears approval. Issuing records internal readiness; it sends no customer notification and records no acceptance or payment.</p></header>
 {!acceptance&&proposal?.id&&["APPROVED","ISSUED"].includes(proposal.status)&&<Link className="inline-block rounded-lg border border-emerald-300 px-4 py-3 text-emerald-300" href={`/dashboard/billing?proposal=${proposal.id}`}>Issue the approved quotation to a client workspace →</Link>}
 <details className="rounded-xl border border-slate-700 p-4"><summary>Original enquiry · untrusted customer text</summary><p className="mt-4 whitespace-pre-wrap text-sm text-slate-300">{enquiryMessage}</p></details>
 <div role="status" aria-live="polite" className="text-sm text-amber-200">{message}</div>
 <form className="space-y-5 rounded-2xl border border-slate-700 bg-[#0c141d] p-5" onSubmit={e=>{e.preventDefault();void send("PUT");}}><fieldset disabled={busy || !!acceptance} className="grid gap-4 md:grid-cols-2"><legend className="mb-4 text-xl">Prepare the proposal</legend>
 <label>Package<select className={field} value={draft.packageId} onChange={e=>{const p=catalogue.packages.find(p=>p.id===e.target.value)!;edit({packageId:p.id,baseMinor:p.minMinor});}}>{catalogue.packages.filter(p=>p.visible||p.id===draft.packageId).map(p=><option key={p.id} value={p.id}>{p.name} · {p.billing}</option>)}</select></label>
 <label>Base unit price (ZMW)<input className={field} type="number" min="0" max="20000" step="0.01" required value={draft.baseMinor/100} onChange={e=>edit({baseMinor:Math.round(Number(e.target.value)*100)})}/></label>
 <label>Quantity / initial units<input className={field} type="number" min="1" max="100" required value={draft.quantity} onChange={e=>edit({quantity:Number(e.target.value)})}/></label>
 <label>Quotation expiry<input className={field} type="date" required value={draft.expiresAt.slice(0,10)} onChange={e=>{if(e.target.value)edit({expiresAt:e.target.value+"T23:59:59.000Z"});}}/></label>
 <div className="space-y-2 md:col-span-2"><h2>Add-ons · first billing period included</h2>{catalogue.addons.map(a=><label className="flex items-center gap-3" key={a.id}><input type="checkbox" checked={draft.addons.some(x=>x.id===a.id)} onChange={e=>edit({addons:e.target.checked?[...draft.addons,{id:a.id,quantity:1}]:draft.addons.filter(x=>x.id!==a.id)})}/>{a.name} · {money(a.unitMinor)} / {a.billing}<input aria-label={`${a.name} quantity`} className="w-20 rounded bg-slate-800 p-2" type="number" min="1" max="100" disabled={!draft.addons.some(x=>x.id===a.id)} value={draft.addons.find(x=>x.id===a.id)?.quantity??1} onChange={e=>edit({addons:draft.addons.map(x=>x.id===a.id?{...x,quantity:Number(e.target.value)}:x)})}/></label>)}</div>
 <label>Discount (ZMW)<input className={field} type="number" min="0" step="0.01" value={draft.discountMinor/100} onChange={e=>edit({discountMinor:Math.round(Number(e.target.value)*100)})}/></label><label>Tax rate (%)<input className={field} type="number" min="0" max="100" step="0.01" value={draft.taxBasisPoints/100} onChange={e=>edit({taxBasisPoints:Math.round(Number(e.target.value)*100)})}/></label>
 <label>Payment arrangement<select className={field} value={draft.paymentPlan} onChange={e=>edit({paymentPlan:e.target.value as ProposalInput["paymentPlan"]})}>{catalogue.paymentPlans.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}<option value="CUSTOM">Custom enterprise milestones</option></select></label>
 {draft.paymentPlan==="CUSTOM"&&<label>Custom percentages, comma separated<input className={field} placeholder="40, 30, 30" defaultValue={draft.customShares?.map(n=>n/100).join(", ")} onChange={e=>edit({customShares:e.target.value.split(",").map(n=>Math.round(Number(n.trim())*100))})}/></label>}
 {([ ["scope","Scope and deliverables"],["exclusions","Exclusions and recurring costs"],["terms","Agreement and payment terms"],["pendingCosts","Unresolved third-party costs (blocks approval)"] ] as const).map(([key,label])=><label key={key} className="md:col-span-2">{label}<textarea className={field} rows={key==="scope"?5:3} required={key!=="pendingCosts"} maxLength={key==="pendingCosts"?1000:key==="exclusions"?4000:8000} value={draft[key]} onChange={e=>edit({[key]:e.target.value})}/></label>)}
 <div className="space-y-3 md:col-span-2"><h2>Itemised third-party or custom costs</h2>{draft.customItems.map((item,i)=><div className="grid gap-2 md:grid-cols-5" key={i}><input aria-label={`Item ${i+1} description`} className={field} placeholder="Domain registration" required value={item.name} onChange={e=>edit({customItems:draft.customItems.map((x,j)=>j===i?{...x,name:e.target.value}:x)})}/><input aria-label={`Item ${i+1} unit price in ZMW`} className={field} type="number" min="0" step=".01" value={item.unitMinor/100} onChange={e=>edit({customItems:draft.customItems.map((x,j)=>j===i?{...x,unitMinor:Math.round(Number(e.target.value)*100)}:x)})}/><input aria-label={`Item ${i+1} quantity`} className={field} type="number" min="1" max="100" value={item.quantity} onChange={e=>edit({customItems:draft.customItems.map((x,j)=>j===i?{...x,quantity:Number(e.target.value)}:x)})}/><select aria-label={`Item ${i+1} billing`} className={field} value={item.billing} onChange={e=>edit({customItems:draft.customItems.map((x,j)=>j===i?{...x,billing:e.target.value as typeof x.billing}:x)})}>{["ONCE","MONTHLY","ANNUAL","HOURLY"].map(v=><option key={v}>{v}</option>)}</select><button type="button" onClick={()=>edit({customItems:draft.customItems.filter((_,j)=>j!==i)})}>Remove item {i+1}</button></div>)}<button type="button" onClick={()=>edit({customItems:[...draft.customItems,{name:"",unitMinor:0,quantity:1,billing:"ANNUAL"}]})}>+ Add itemised cost</button></div>
 <button className="rounded-lg bg-emerald-300 px-5 py-3 font-semibold text-slate-950 md:col-span-2" type="submit">{busy?"Saving…":"Save new draft revision"}</button></fieldset></form>
 {latest&&<section className="space-y-4 rounded-2xl border border-slate-700 p-5"><h2 className="text-xl">Saved quotation · revision {proposal?.revision}</h2><p>{dirty?"Unsaved changes are not reflected below. Save before requesting approval.":"Server-calculated initial investment, including selected first-period recurring charges and configured tax."}</p><ul>{latest.lines.map((l,i)=><li className="flex justify-between gap-4 border-b border-slate-700 py-2" key={i}><span>{l.name} · {l.billing}</span><span>{money(l.totalMinor)}</span></li>)}</ul><p>Discount: {money(latest.input.discountMinor)} · Tax: {money(latest.taxMinor)}</p><p className="text-2xl font-semibold">Initial total: {money(latest.totalMinor)}</p><ol className="grid gap-3 md:grid-cols-4">{latest.instalments.map((step,i)=><li className="rounded-xl bg-slate-800 p-4" key={i}>{step.label}<strong className="block text-xl text-emerald-300">{money(step.amountMinor)}</strong></li>)}</ol><p className="text-sm">Renewals repeat at the stated monthly/annual rate after the initial period and are not silently included in the project instalments. Extended schedules require a signed agreement. No payment is verified here.</p><div className="flex flex-wrap gap-3">{(next[proposal?.status??""]??[]).map(status=><button className="rounded-lg border border-emerald-300 px-4 py-2 disabled:opacity-40" type="button" key={status} disabled={busy||dirty||!!acceptance} onClick={()=>void send("PATCH",status)}>{status.replaceAll("_"," ")}</button>)}</div></section>}
 {proposal?.status === "ISSUED" && !portalIssued && (
  <section className="space-y-4 rounded-2xl border border-slate-700 p-5">
   <h2 className="text-xl">Client acceptance</h2>
   {acceptance ? (
    <dl className="space-y-2">
     <div><dt>Accepted revision</dt><dd>{proposal.revision}</dd></div>
     <div><dt>Accepted at (UTC)</dt><dd>{acceptance.acceptedAt}</dd></div>
     <div><dt>Evidence reference</dt><dd className="break-words">{acceptance.evidenceReference}</dd></div>
    </dl>
   ) : (
    <form className="space-y-4" onSubmit={event=>{event.preventDefault();void recordAcceptance();}}>
     <p>Record written client acceptance for revision {proposal.revision}. Recording it locks this quotation.</p>
     <label className="block">Acceptance date and time (local)
      <input className={field} type="datetime-local" step="1" required value={acceptedAt} onChange={event=>setAcceptedAt(event.target.value)}/>
     </label>
     <label className="block">Written confirmation reference
      <input className={field} type="text" required maxLength={300} value={evidenceReference} onChange={event=>setEvidenceReference(event.target.value)}/>
     </label>
     <button className="rounded-lg bg-emerald-300 px-5 py-3 font-semibold text-slate-950 disabled:opacity-40" type="submit" disabled={busy||dirty}>Record acceptance</button>
    </form>
   )}
  </section>
 )}
 <details><summary>Revision history ({versions.length})</summary>{versions.map(v=><div className="my-3 rounded-lg border border-slate-700 p-4" key={v.revision}><h3>Revision {v.revision}</h3><pre className="max-h-96 overflow-auto whitespace-pre-wrap text-xs">{JSON.stringify(v.snapshot,null,2)}</pre></div>)}</details><Link className="text-emerald-300" href="/dashboard/commercial">Manage commercial catalogue →</Link>
 </div>;
}

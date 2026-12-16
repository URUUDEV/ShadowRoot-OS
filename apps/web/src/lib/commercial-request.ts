import { ForbiddenError,ValidationError } from "@shadowroot/core";
import type { NextRequest } from "next/server";
export async function commercialRequestBody(request:NextRequest){
 if(request.headers.get("origin")!==request.nextUrl.origin)throw new ForbiddenError("A same-origin request is required.");
 if(!request.headers.get("content-type")?.startsWith("application/json"))throw new ValidationError("JSON is required.");
 const reader=request.body?.getReader();if(!reader)throw new ValidationError("Request body is required.");
 const chunks:Uint8Array[]=[];let length=0;
 try{while(true){const {value,done}=await reader.read();if(done)break;length+=value.byteLength;if(length>60000){await reader.cancel();throw new ValidationError("Request is too large.");}chunks.push(value);}}finally{reader.releaseLock();}
 try{return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;}catch{throw new ValidationError("Invalid JSON.");}
}

import {it,expect} from "vitest";
import type {NextRequest} from "next/server";
import {commercialRequestBody} from "./commercial-request";
function request(body:string,origin="https://os.example.invalid"){return Object.assign(new Request("https://os.example.invalid/api/v1/commercial/catalogue",{method:"PUT",headers:{"content-type":"application/json",origin},body}),{nextUrl:new URL("https://os.example.invalid/api/v1/commercial/catalogue")}) as unknown as NextRequest;}
it("commercial mutations require same-origin JSON and bounded valid bodies",async()=>{expect(await commercialRequestBody(request('{"expectedVersion":1}'))).toEqual({expectedVersion:1});await expect(commercialRequestBody(request('{}','https://other.invalid'))).rejects.toMatchObject({statusCode:403});await expect(commercialRequestBody(request('not-json'))).rejects.toThrow(/Invalid JSON/);await expect(commercialRequestBody(request('x'.repeat(60001)))).rejects.toThrow(/too large/);});

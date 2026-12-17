import type {getClientBilling,listBillingAdministration} from "@shadowroot/core";
export type Serialized<T>=T extends Date?string:T extends Array<infer U>?Serialized<U>[]:T extends object?{[K in keyof T]:Serialized<T[K]>}:T;
export type ClientBillingData=Serialized<Awaited<ReturnType<typeof getClientBilling>>>;
export type AdminBillingData=Serialized<Awaited<ReturnType<typeof listBillingAdministration>>>;

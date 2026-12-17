import {getClientBilling} from '@shadowroot/core';
import {ClientWorkspace} from '@/components/billing/client-workspace';
import {clientPageSession} from '@/lib/client-session';
import {getServerDatabase} from '@/lib/server-services';
export default async function Page(){const client=await clientPageSession();if(!client)return null;const data=await getClientBilling(getServerDatabase().dbHandle.db,client);return <ClientWorkspace data={JSON.parse(JSON.stringify(data))} pane="invoices"/>;}

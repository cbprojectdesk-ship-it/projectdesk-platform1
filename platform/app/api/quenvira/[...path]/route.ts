import { env } from 'cloudflare:workers';
import { handle } from '../../../../server/api.mjs';
import { secureResponse } from '../../../../server/security-headers.mjs';
export const dynamic='force-dynamic';
const api=async(request:Request)=>secureResponse(await handle(request,env.DB,{bucket:env.BUCKET,pilotEmails:env.QUENVIRA_PILOT_EMAILS,billingEnv:env}));
export const GET=api;
export const POST=api;
export const OPTIONS=api;

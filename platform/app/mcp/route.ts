import {env} from 'cloudflare:workers';
import {emailMcp} from '../../server/email-mcp.mjs';
import {secureResponse} from '../../server/security-headers.mjs';
export const dynamic='force-dynamic';
export const POST=async(request:Request)=>secureResponse(await emailMcp(request,env.DB,{billingEnv:env,bucket:env.BUCKET}));

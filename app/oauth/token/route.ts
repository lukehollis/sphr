import { accountsEnabled, publicOrigin } from "@/lib/server/accounts";
import { preflight, tokenResponse, wrongMethod } from "@/lib/server/agent-oauth";

/** The token endpoint: codes with PKCE, and refresh tokens that rotate. */
export async function POST(request: Request) {
  if (!accountsEnabled()) return Response.json({ error: "not_found" }, { status: 404 });
  return tokenResponse(request, publicOrigin(request));
}

export function GET() { return wrongMethod("POST"); }
export function OPTIONS() { return preflight(); }

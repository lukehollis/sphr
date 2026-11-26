import { accountsEnabled } from "@/lib/server/accounts";
import { preflight, revokeResponse, wrongMethod } from "@/lib/server/agent-oauth";

/** RFC 7009 revocation: an access or refresh token ends its connection; a link token is unlinked. */
export async function POST(request: Request) {
  if (!accountsEnabled()) return Response.json({ error: "not_found" }, { status: 404 });
  return revokeResponse(request);
}

export function GET() { return wrongMethod("POST"); }
export function OPTIONS() { return preflight(); }

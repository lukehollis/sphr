import { accountsEnabled, publicOrigin } from "@/lib/server/accounts";
import { metadataResponse, preflight, serverMetadata } from "@/lib/server/agent-oauth";

export const dynamic = "force-dynamic";

/** RFC 8414: where agents register, send the person to sign in, and exchange and revoke tokens. */
export function GET(request: Request) {
  if (!accountsEnabled()) return Response.json({ error: "not_found" }, { status: 404 });
  return metadataResponse(serverMetadata(publicOrigin(request)));
}

export function OPTIONS() { return preflight(); }

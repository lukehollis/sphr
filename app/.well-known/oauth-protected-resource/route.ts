import { accountsEnabled, publicOrigin } from "@/lib/server/accounts";
import { metadataResponse, preflight, resourceMetadata } from "@/lib/server/agent-oauth";

export const dynamic = "force-dynamic";

/** RFC 9728: the hosted MCP endpoint takes OAuth access tokens, and this site issues them. */
export function GET(request: Request) {
  if (!accountsEnabled()) return Response.json({ error: "not_found" }, { status: 404 });
  return metadataResponse(resourceMetadata(publicOrigin(request)));
}

export function OPTIONS() { return preflight(); }

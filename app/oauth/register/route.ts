import { accountsEnabled } from "@/lib/server/accounts";
import { preflight, registerResponse, wrongMethod } from "@/lib/server/agent-oauth";

/** RFC 7591 dynamic registration, for public clients (agents) only. */
export async function POST(request: Request) {
  if (!accountsEnabled()) return Response.json({ error: "not_found" }, { status: 404 });
  return registerResponse(request);
}

export function GET() { return wrongMethod("POST"); }
export function OPTIONS() { return preflight(); }

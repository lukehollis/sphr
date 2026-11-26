import { revokeAgentToken } from "@/lib/server/accounts-store";
import { accountRequest, accountResponse } from "@/lib/server/accounts";
import { revokeAgentGrant } from "@/lib/server/agent-oauth";

/** Unlinks an agent: a token linked with a code, or a connection that signed in with OAuth ("oauth-<n>"). */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await accountRequest(request);
  if (error) return error;
  const id = (await params).id;
  return revokeAgentToken(user.id, id) || revokeAgentGrant(user.id, id) ? accountResponse({ ok: true }) : accountResponse({ error: "Agent not found." }, 404);
}

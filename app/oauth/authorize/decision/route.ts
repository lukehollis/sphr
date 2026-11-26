import { cookies } from "next/headers";
import { recordEvent } from "@/lib/server/analytics";
import { accountsEnabled, currentUser, loginPath, publicOrigin, sameOrigin, sessionCookie } from "@/lib/server/accounts";
import { authorizationRedirect, checkAuthorization, issueCode, readConsentForm, validConsentToken } from "@/lib/server/agent-oauth";
import { notifyTeam } from "@/lib/server/team-notify";

const see = (location: string) => new Response(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });

/**
 * The person's choice on the consent page. Only a same-origin form from their signed-in browser, carrying the
 * page's token, counts; anything else goes back to the page to choose again. Allow returns a single-use code to
 * the app's redirect URI, Deny returns access_denied.
 */
export async function POST(request: Request) {
  if (!accountsEnabled()) return Response.json({ error: "Accounts are unavailable." }, { status: 404 });
  const form = await readConsentForm(request);
  if (!form) return Response.json({ error: "Invalid request." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  const origin = publicOrigin(request);
  const checked = checkAuthorization(form, origin);
  if ("bad" in checked) {
    const shown = new URLSearchParams([...form].filter(([key]) => key !== "csrf" && key !== "op"));
    return see(`/oauth/authorize?${shown}`);
  }
  const authorization = checked.ok;
  const page = `/oauth/authorize?${new URLSearchParams(authorization.fields)}`;
  const user = await currentUser();
  if (!user) return see(loginPath(page));
  const session = (await cookies()).get(sessionCookie)?.value ?? "";
  if (!sameOrigin(request) || !validConsentToken(session, authorization, form.get("csrf"))) return see(`${page}&retry=1`);
  if (form.get("op") !== "allow") return see(authorizationRedirect(authorization, origin, { error: "access_denied", error_description: "The person denied access." }));
  const code = issueCode(authorization, user);
  await recordEvent("agent_linked", { userId: user.id, props: { client: authorization.identity.label, method: "oauth" } });
  void notifyTeam({ title: "Agent linked", fields: [["Agent", authorization.identity.label], ["Account", user.email]] });
  return see(authorizationRedirect(authorization, origin, { code }));
}

export function GET() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}

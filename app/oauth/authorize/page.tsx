import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import AgentConsent from "@/components/AgentConsent";
import { accountsEnabled, currentUser, loginPath, publicOrigin, sessionCookie } from "@/lib/server/accounts";
import { checkAuthorization, consentToken, returnsTo } from "@/lib/server/agent-oauth";
import { siteBrand } from "@/lib/server/brand";

export const dynamic = "force-dynamic";
// No referrer override: under no-referrer, browsers send "Origin: null" with the form's POST and the same-origin check in
// ./decision refuses every choice. The site's same-origin policy already keeps the query away from other sites.
export const metadata = { title: "Connect an agent", robots: { index: false, follow: false } };

/**
 * The authorization endpoint of agents' OAuth sign-in. The person, signed in, sees which app asks for their account
 * and where it returns, and allows or denies it; the choice is posted to ./decision. A request that is wrong is
 * explained here and never sent back to the app.
 */
export default async function AuthorizePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!accountsEnabled()) notFound();
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) for (const item of [value ?? []].flat()) params.append(key, item);
  const brand = siteBrand();
  const checked = checkAuthorization(params, publicOrigin());
  if ("bad" in checked) return <AgentConsent brand={brand} email="" problem={checked.bad} />;
  const request = checked.ok;
  const user = await currentUser();
  if (!user) redirect(loginPath(`/oauth/authorize?${new URLSearchParams(request.fields)}`));
  const session = (await cookies()).get(sessionCookie)?.value ?? "";
  const to = returnsTo(request.redirectUri);
  return <AgentConsent brand={brand} email={user.email} consent={{ label: request.identity.label, name: request.identity.name, kind: request.identity.kind,
    returnsTo: to.text, local: to.local, fields: request.fields, csrf: consentToken(session, request), retry: params.get("retry") === "1" }} />;
}

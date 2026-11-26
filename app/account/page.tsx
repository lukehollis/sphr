import { notFound, redirect } from "next/navigation";
import AccountDashboard from "@/components/AccountDashboard";
import { listCustomerSpaces, readSubscription, readUser } from "@/lib/server/accounts-store";
import { listLinkedAgents } from "@/lib/server/agent-oauth";
import { accountsEnabled, currentUser } from "@/lib/server/accounts";
import { applyCheckoutSession, billingEnabled, readPlans, syncQuantity, syncSubscription } from "@/lib/server/billing";
import { describeAccount, describeSpace } from "@/lib/server/customer-spaces";
import { siteBrand } from "@/lib/server/brand";
import { describeTours } from "@/lib/server/user-tours";
import { followingTours } from "@/lib/server/profiles";
import { listImports, summarizeImport } from "@/lib/server/imports";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your spaces", robots: { index: false, follow: false } };
const log = (label: string) => (error: unknown) => console.error(label, error instanceof Error ? error.message : error);

export default async function AccountPage({ searchParams }: { searchParams: Promise<{ checkout?: string; verified?: string; agent?: string; upload?: string }> }) {
  if (!accountsEnabled()) notFound();
  const user = await currentUser();
  const params = await searchParams;
  // Someone who paid in another browser signs in there and still lands on the payment's result.
  if (!user) redirect(typeof params.checkout === "string" && /^cs_[A-Za-z0-9_]{1,200}$/.test(params.checkout)
    ? `/account/login?next=${encodeURIComponent(`/account?checkout=${params.checkout}${params.agent === "1" ? "&agent=1" : ""}`)}`
    // "Upload a capture" from a signed-out page: make the account, then the upload sheet opens.
    : params.upload === "1" ? `/account/signup?next=${encodeURIComponent("/account?upload=1")}` : "/account/login");
  if (billingEnabled()) {
    // Returning from Checkout usually beats the webhook; apply the result now.
    if (typeof params.checkout === "string") await applyCheckoutSession(params.checkout, user.id).catch(log("Unable to apply Checkout:"));
    // Subscriptions saved before plans existed learn their plan once.
    const subscription = readSubscription(user.id);
    if (subscription && !subscription.plan) await syncSubscription(subscription.id).catch(log("Unable to read the subscription:"));
    // Repairs a quantity left behind by an earlier failed update.
    await syncQuantity(user.id).catch(log("Unable to update the subscription quantity:"));
  }
  const fresh = readUser(user.id)!;
  const spaces = await Promise.all(listCustomerSpaces(fresh.id).map(describeSpace));
  // Paying after a free preview leaves the files already processed, so there is nothing left to add.
  const processed = spaces.some(space => space.previewed && ["queued", "processing", "ready"].includes(space.status));
  const notice = params.verified === "1" ? "Email address confirmed." : params.verified === "0" ? "That confirmation link has expired. Send a new one below."
    : params.checkout && params.agent === "1" ? processed ? "Payment received. Your space is hosted now. Go back to your agent and it can make the space public." : "Payment received. Your agent can upload the files now."
    : params.checkout && processed ? "Payment received. Your space is hosted now. Open it to make it public whenever you are ready."
    // A plan bought before any space, from the pricing page.
    : params.checkout && !spaces.length ? "Payment received. Your plan is active: results show every player, and the agent drafts tours as often as you like."
    : params.checkout ? "Payment received. Add your files to each space." : undefined;
  return <AccountDashboard brand={siteBrand()} account={describeAccount(fresh)} spaces={spaces} plans={await readPlans()} notice={notice}
    fromCheckout={typeof params.checkout === "string"} openUpload={params.upload === "1"} agents={listLinkedAgents(fresh.id)} tours={await describeTours(fresh.id)}
    following={await followingTours(fresh.id)} imports={listImports(fresh.id).map(summarizeImport)} />;
}

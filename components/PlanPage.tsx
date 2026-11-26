"use client";

import { useState } from "react";
import { ArrowRight, CalendarClock, CreditCard, Info, Lock, Plus, Users } from "lucide-react";
import { toast } from "sonner";
import { accountRequest } from "./AccountAuth";
import { track } from "./Analytics";
import { Callout, Feedback, openPortal } from "./AccountDashboard";
import PlanPicker, { currentPlan, EnterpriseNote, hostingActive, OpenSourceNote, periodTotal } from "./PlanPicker";
import AccountShell from "./site/AccountShell";
import SpaceUsage from "./site/SpaceUsage";
import { PageHeader, SiteMain } from "./site/Page";
import type { Plan } from "@/lib/server/billing";
import type { AccountView } from "@/lib/server/customer-spaces";
import { formatMoney, formatPeriod } from "@/lib/price";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

function formatDate(seconds: number) {
  return new Date(seconds * 1000).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
}

const previewDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });

const price = (plan: Plan) => `${formatMoney(plan.amount, plan.currency)} ${formatPeriod(plan.interval, plan.intervalCount)}`;
const planLabel = (plan: Plan) => plan.spaces === null ? "pay as you go" : plan.name;

const arrow = <ArrowRight aria-hidden="true" className="transition-transform duration-200 group-hover/button:translate-x-0.5" />;

/**
 * Choosing how hosting is paid for. Before hosting starts this leads to Checkout on the
 * chosen plan; afterwards it switches the subscription between plans. From the tour builder
 * (`build`), for the agent's drafts, it comes before any space: pay as you go only saves a card then.
 * From a tour's class results (`results`), it also comes before any space; the page offers only
 * the plans that show every player (pay as you go bills nothing until there is a space, so it can't).
 * From a space's page (`forSpace`), it publishes a free preview or keeps it: Checkout returns to that space.
 * From the pricing page (`picked`), that plan is chosen already, and a plan covering a set number of
 * spaces can be paid for before any space. From a list of Matterport spaces coming over (`forImport`),
 * Checkout returns to the list, whose waiting spaces then start.
 */
export default function PlanPage({ account: initial, plans, brand, build, results, forSpace, forImport, picked }: { account: AccountView; plans: Plan[]; brand: string; build?: string;
  /** The customer's tour whose class results they came to see in full. */ results?: string;
  /** The space being published or kept after its free preview. */ forSpace?: { id: string; title: string; until: string | null; expired: boolean };
  /** The list of Matterport spaces waiting for hosting or for room in the plan. */ forImport?: { id: string; waiting: number };
  /** The plan chosen on the pricing page. */ picked?: string }) {
  const [account, setAccount] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const subscription = account.subscription;
  const active = hostingActive(account);
  const forResults = Boolean(results) && !active;
  const paused = Boolean(subscription && !active && ["unpaid", "incomplete", "paused"].includes(subscription.status));
  const current = active ? currentPlan(plans, subscription) : undefined;
  const spaces = account.spaceCount;
  // A plan has to cover every space the account has; the picker shows smaller ones as too small.
  const fits = (plan: Plan) => plan.spaces === null || plan.spaces >= Math.max(spaces, 1);
  const pickedPlan = plans.find(plan => plan.id === picked);
  const [choice, setChoice] = useState<string | null>(pickedPlan && fits(pickedPlan) ? pickedPlan.id : null);
  const selected = plans.find(plan => plan.id === choice) ?? current ?? plans.find(fits) ?? plans[0];
  // Before any space, a plan covering a set number of spaces is paid for now; pay as you go waits for a space.
  const upfront = spaces === 0 && Boolean(selected && selected.spaces !== null);

  async function run(work: () => Promise<void>) {
    setBusy(true); setError("");
    try { await work(); } catch (failure) { setError((failure as Error).message); } finally { setBusy(false); }
  }
  const pay = () => run(async () => {
    const from = results ? "results" : build ? "agent" : forSpace ? "preview" : forImport ? "import" : "plan_page";
    track("checkout_opened", { plan: selected?.id ?? "", from });
    const result = await accountRequest("/api/account/billing/checkout", { plan: selected?.id, ...results ? { results } : build ? { build } : forSpace ? { space: forSpace.id }
      : forImport ? { import: forImport.id } : {} });
    // Without a link, a payment made earlier was just applied.
    window.location.assign(result.url ?? "/account");
  });
  const change = () => run(async () => {
    const result = await accountRequest("/api/account/billing/plan", { plan: selected!.id });
    setAccount(result.account);
    setChoice(null);
    toast.success(`You're on ${planLabel(selected!)} now.${forImport ? " The spaces waiting on your list start coming over again." : ""}`);
  });
  const portal = () => run(openPortal);

  const total = active && subscription ? periodTotal(subscription) : undefined;
  const building = (Boolean(build) || forResults) && !active && !paused;
  const perSpace = plans.find(plan => plan.spaces === null);
  const saveCard = building && spaces === 0 && selected?.spaces === null;
  const team = account.team;
  const canManageBilling = (!team || team.role === "owner") && !team?.invoiced;
  let lead: string;
  if (team?.invoiced) {
    lead = `${team.name} is on an invoiced ${team.planName ?? "Enterprise"} plan${team.planSpaces ? ` covering up to ${team.planSpaces} spaces` : ""}. Your team is using ${spaces} ${spaces === 1 ? "space" : "spaces"}.`;
  } else if (team && team.role !== "owner") {
    lead = `Billing for ${team.name} is managed by the team owner.`;
  } else if (building && forResults) {
    lead = "Every plan shows all your players, with how far each one got, and lets you download them. With a plan the agent also drafts your tours and hunts as often as you like.";
  } else if (building) {
    lead = `Building tours and scavenger hunts by hand is free. With a plan the agent drafts them for you as often as you like.${perSpace ? ` Pay as you go costs nothing until you host a space of your own, then ${price(perSpace)} for each.` : ""}`;
  } else if (active && current) {
    lead = current.spaces === null ? `You're on pay as you go with ${spaces} ${spaces === 1 ? "space" : "spaces"}${total ? `, ${total}` : ""}.`
      : `You're on ${current.name} at ${price(current)}, which covers ${current.spaces === 1 ? "one space" : `up to ${current.spaces} spaces`}. You have ${spaces}.`;
  } else if (active) lead = "Your plan is not offered any more. You can keep it or choose another below.";
  else if (paused) lead = "Hosting is paused until a payment goes through. Update your payment method to change plans.";
  else if (forImport) {
    lead = `Start hosting to bring over the ${forImport.waiting === 1 ? "Matterport space" : `${forImport.waiting} Matterport spaces`} waiting on your list.${perSpace ? ` Pay as you go is ${price(perSpace)} for each space, and a plan covers a set number for one price.` : ""}`;
  } else if (forSpace) {
    lead = forSpace.expired ? `${forSpace.title} is offline because its free preview ended. Start hosting to bring it back, with the same link.`
      : `Start hosting to make ${forSpace.title} public with a link you can share and an embed, or to keep it after its free preview${forSpace.until ? ` ends on ${previewDate(forSpace.until)}` : ""}.${perSpace ? ` Pay as you go is ${price(perSpace)} for each space.` : ""}`;
  } else if (spaces === 0 && plans.length > 1) {
    lead = `Building tours and scavenger hunts is free. A plan shows every player in your results, lets the agent draft as often as you like, and covers a set number of spaces of your own.${perSpace ? ` Pay as you go is ${price(perSpace)} for each space you host.` : ""}`;
  } else {
    lead = perSpace ? `Pay as you go is ${price(perSpace)} for each space you host.${plans.length > 1 ? " A plan covers a set number of spaces for one price." : ""}${account.preview?.available ? " Your first capture is a free private preview, so you pay when you publish it or keep it." : ""}`
      : "Plans could not be loaded. Try again in a moment.";
  }
  const title = building ? forResults ? "Choose a plan to see every player" : "Choose a plan for the agent" : active ? "Your plan" : subscription && !paused ? "Restart hosting"
    : spaces === 0 ? "Choose a plan" : "Start hosting";
  const hint = active ? "A change applies now, and your next invoice is prorated for the rest of this period."
    : saveCard ? "Your card is saved on a secure page and nothing is charged today. Then you go straight to building."
    : building && forResults ? "You pay on a secure checkout page and can cancel any time. Then you're back at your results."
    : building ? "You pay on a secure checkout page and can cancel any time. Then you go straight to building."
    : forSpace ? "You pay on a secure checkout page, can cancel any time, and come back to your space afterwards."
    : forImport && spaces > 0 ? "You pay on a secure checkout page and can cancel any time. Then you're back at your list, and its spaces start coming over."
    : spaces > 0 || upfront ? "You pay on a secure checkout page and can cancel any time."
    : account.preview?.available ? "Nothing to pay yet. Your first capture is a free private preview, and you pay when you publish it or keep it."
    : "You pay once you add your first space.";
  return <AccountShell brand={brand} account={account} current="plan">
    <SiteMain>
      <PageHeader crumbs={[{ href: "/account", label: "Your spaces" }, ...(forImport ? [{ href: `/account/import/${forImport.id}`, label: "Your Matterport list" }] : []), { label: "Plan" }]} title={title} description={<span className="text-base text-foreground/80">{lead}</span>}
        actions={active && subscription?.periodEnd ? <Badge variant="outline" className="gap-1.5 rounded-full px-3 py-1 text-sm font-normal text-muted-foreground">
          <CalendarClock aria-hidden="true" className="size-3.5" />
          <span>{subscription.cancelAtPeriodEnd ? "Hosting ends" : "Renews"} {formatDate(subscription.periodEnd)}</span>
        </Badge> : null} />
      {canManageBilling && (spaces > 0 || active) && <SpaceUsage used={spaces} limit={active ? subscription?.plan?.spaces ?? null : null} plan={active ? current?.name ?? null : null} />}
      {pickedPlan && !fits(pickedPlan) && <Callout role="status" icon={<Info />} className="mb-6">
        <p>{pickedPlan.name} covers {pickedPlan.spaces === 1 ? "1 space" : `up to ${pickedPlan.spaces} spaces`} and you have {spaces}, so it can&apos;t be chosen. Plans that fit are below.</p>
      </Callout>}
      <Feedback error={error} />

      {!canManageBilling ? <Button asChild className="group/button"><a href="/account/team"><Users aria-hidden="true" />Team settings{arrow}</a></Button>
        : paused ? <Button type="button" disabled={busy} onClick={portal}>{busy ? <><Spinner aria-hidden="true" />Opening…</> : <><CreditCard aria-hidden="true" />Update payment method</>}</Button>
        : plans.length > 0 && <>
          <PlanPicker plans={plans} selected={selected?.id ?? null} onSelect={id => { setChoice(id); track("plan_chosen", { plan: id, surface: "plan_page" }); }} needed={Math.max(spaces, 1)} current={current?.id}
            name="plan" label="Plans" disabled={busy} />
          <div className="mt-8 flex flex-col gap-4 rounded-xl border bg-muted/40 p-4 animate-rise sm:flex-row sm:items-center sm:justify-between sm:p-5" style={{ animationDelay: "120ms" }}>
            <p className="flex max-w-xl items-start gap-2.5 text-sm text-pretty text-muted-foreground"><Lock aria-hidden="true" className="mt-0.5 size-4 shrink-0" />{hint}</p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
              {active ? <>
                <Button type="button" variant="ghost" disabled={busy} onClick={portal}>Billing and invoices</Button>
                <Button type="button" variant="brand" size="lg" disabled={busy || !selected || selected.id === current?.id || !fits(selected)} onClick={change}>
                  {busy ? <><Spinner aria-hidden="true" />Changing plans…</> : selected && selected.id !== current?.id ? `Switch to ${planLabel(selected)}` : "Choose another plan"}</Button>
              </> : spaces > 0 || building || upfront ? <Button type="button" variant="brand" size="lg" className="group/button" disabled={busy || !selected || !fits(selected)} onClick={pay}>
                {busy ? <><Spinner aria-hidden="true" />Opening payment…</> : <>{saveCard ? "Add a card" : "Continue to payment"}{arrow}</>}</Button>
              : <Button asChild variant="brand" size="lg" className="group/button"><a href="/account"><Plus aria-hidden="true" />Add a space{arrow}</a></Button>}
            </div>
          </div>
          <div className="mt-10 grid gap-3 border-t pt-6 empty:hidden">
            <EnterpriseNote email={account.salesEmail} />
            <OpenSourceNote brand={brand} sourceUrl={account.sourceUrl} />
          </div>
        </>}
    </SiteMain>
  </AccountShell>;
}

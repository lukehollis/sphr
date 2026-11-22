import { notFound } from "next/navigation";
import type { CSSProperties, ReactNode } from "react";
import { Check, CircleAlert, Info } from "lucide-react";
import SiteHeader from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/Chrome";
import { SiteMain, SiteShell } from "@/components/site/Page";
import PricingAction, { type PricingActionProps } from "@/components/site/PricingAction";
import SpaceUsage from "@/components/site/SpaceUsage";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { accountsEnabled, currentUser } from "@/lib/server/accounts";
import { readUser } from "@/lib/server/accounts-store";
import { salesEmail, siteBrand } from "@/lib/server/brand";
import { billingEnabled, readPlans, type Plan } from "@/lib/server/billing";
import { describeAccount } from "@/lib/server/customer-spaces";
import { previewDays } from "@/lib/server/previews";
import { FREE_PLAYERS } from "@/lib/server/tour-plays";
import { FREE_AGENT_DRAFTS } from "@/lib/server/user-tours";
import { formatMoney, formatPeriod } from "@/lib/price";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";
const title = "Pricing for hosting, tours and hunts";
const description = "Building tours and scavenger hunts is free. A hosting plan puts 3D spaces of your own online and shows every player in your results.";
export const metadata = {
  title, description, alternates: { canonical: "/pricing" },
  openGraph: { title, description, url: "/pricing" }
};

/** One plan as a card: its prices (monthly and yearly of the same Stripe product) and what it gives. */
type Offer = { product: string; name: string; key: string; spaces: number | null; prices: Plan[] };

function groupOffers(plans: Plan[]) {
  const offers: Offer[] = [];
  for (const plan of plans) {
    const product = plan.product || plan.id;
    const found = offers.find(offer => offer.product === product);
    if (found) found.prices.push(plan);
    else offers.push({ product, name: plan.name, key: plan.key ?? plan.name.toLowerCase(), spaces: plan.spaces, prices: [plan] });
  }
  return offers;
}

const yearly = (offer: Offer) => offer.prices.find(plan => plan.interval === "year" && plan.intervalCount === 1);
const monthly = (offer: Offer) => offer.prices.find(plan => plan.interval === "month" && plan.intervalCount === 1);
const amount = (plan: Plan) => formatMoney(plan.amount, plan.currency);
const price = (plan: Plan) => `${amount(plan)} ${formatPeriod(plan.interval, plan.intervalCount)}`;
const spacesText = (count: number) => count === 1 ? "one space" : `up to ${count} spaces`;

/** "27%" when paying yearly costs less than twelve months, if it saves enough to mention. */
function yearlySaving(offer: Offer) {
  const year = yearly(offer), month = monthly(offer);
  if (!year || !month || year.currency !== month.currency) return undefined;
  const saving = Math.round((1 - year.amount / (month.amount * 12)) * 100);
  return saving >= 5 ? `${saving}%` : undefined;
}

/** The smallest plan that covers these spaces for less than paying for each of them (as PlanPicker's cheaperPlan). */
function cheaperPlan(plans: Plan[], spaces: number) {
  const perSpace = plans.find(plan => plan.spaces === null);
  if (!perSpace || !spaces) return undefined;
  return plans.find(plan => plan.spaces !== null && plan.spaces >= spaces && plan.currency === perSpace.currency
    && plan.interval === perSpace.interval && plan.intervalCount === perSpace.intervalCount && plan.amount < perSpace.amount * spaces);
}

const prose = "[&_a]:font-medium [&_a]:text-foreground [&_a]:underline [&_a]:decoration-foreground/30 [&_a]:underline-offset-4 [&_a]:transition-colors [&_a:hover]:decoration-foreground";

function PlanCard({ name, flag, flagMuted = false, audience, plan, alternative, features, actions, note, featured, index = 0 }: {
  name: string; flag?: string; flagMuted?: boolean; audience: string; plan: { amount: string; period: string }; alternative?: ReactNode;
  features: string[]; actions: ReactNode; note?: ReactNode; featured?: string; index?: number }) {
  return <article aria-label={name} style={{ animationDelay: `${120 + index * 60}ms` }}
    className={cn("relative flex min-w-0 flex-col gap-6 rounded-xl border bg-card p-6 text-card-foreground shadow-xs animate-rise",
      "transition-[translate,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:shadow-md",
      featured && "border-primary shadow-md ring-1 ring-primary max-sm:order-first", flagMuted && "bg-muted/40 shadow-none hover:translate-y-0 hover:shadow-none")}>
    {featured && <Badge className="absolute -top-2.5 left-6 shadow-sm">{featured}</Badge>}
    <header className="grid gap-1">
      {flag && <p className={cn("mb-1 text-sm font-medium", flagMuted ? "text-muted-foreground" : "text-brand")}>{flag}</p>}
      <h3 className="text-lg font-semibold tracking-tight">{name}</h3>
      <p className="text-sm text-muted-foreground">{audience}</p>
    </header>
    <div className={cn(flagMuted && "opacity-60")}>
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1"><b className="text-4xl font-semibold tracking-tight tabular-nums">{plan.amount}</b><span className="text-sm text-muted-foreground">{plan.period}</span></p>
      {alternative && <p className="mt-2 text-sm text-muted-foreground">{alternative}</p>}
    </div>
    <ul className="grid flex-1 content-start gap-3 border-t pt-6 text-sm">{features.map(feature => <li key={feature} className="flex gap-2.5 leading-snug">
      <Check aria-hidden="true" className={cn("mt-px size-4 shrink-0", featured ? "text-foreground" : "text-muted-foreground")} />{feature}</li>)}</ul>
    <div className="grid gap-2">{actions}</div>
    {note && <p className={cn("text-xs leading-relaxed text-muted-foreground", prose)}>{note}</p>}
  </article>;
}

function GroupHead({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return <div className="mb-8 flex flex-wrap items-end justify-between gap-x-10 gap-y-2 animate-rise" style={{ animationDelay: "80ms" }}>
    <h2 id={id} className="text-2xl font-semibold tracking-tight">{title}</h2>
    <p className="max-w-xl text-sm text-pretty text-muted-foreground">{children}</p>
  </div>;
}

/**
 * What it costs, with a button on every plan. Amounts and names come from Stripe, so the page never
 * disagrees with Checkout. Signed-out visitors sign up first and land on the plan page with the plan
 * chosen; signed-in customers who can pay go straight to Checkout.
 */
export default async function PricingPage() {
  if (!accountsEnabled()) notFound();
  const brand = siteBrand();
  const billing = billingEnabled();
  const plans = billing ? await readPlans() : [];
  const sales = salesEmail();
  const user = await currentUser();
  const account = user ? describeAccount(readUser(user.id)!) : undefined;
  const subscription = account?.subscription;
  const live = Boolean(subscription && ["active", "trialing", "past_due"].includes(subscription.status));
  const paused = Boolean(subscription && !live && ["unpaid", "incomplete", "paused"].includes(subscription.status));
  const managesBilling = Boolean(account && (!account.team || account.team.role === "owner") && !account.team?.invoiced);
  const current = live ? plans.find(plan => plan.id === subscription?.plan?.price) : undefined;
  const spaces = account?.spaceCount ?? 0;
  // What the account's plan covers, shown against its spaces before any plan is picked.
  const limit = live ? subscription?.plan?.spaces ?? null : null;
  const planName = live ? current?.name ?? account?.team?.planName ?? null : null;
  // The card marked on the page: the plan the account is on, or the plan that covers its spaces for less.
  const better = account && !live && managesBilling ? cheaperPlan(plans, spaces) : undefined;

  /** The button for one price, by who is looking. */
  function action(plan: Plan, label: string, variant: PricingActionProps["variant"]): PricingActionProps {
    if (account && plan.spaces !== null && plan.spaces < spaces) {
      return { label: `Covers ${spacesText(plan.spaces)}, you have ${spaces}`, variant, disabled: true };
    }
    // Pay as you go bills spaces, so it starts with adding one.
    if (!account) return { label, variant, href: `/account/signup?next=${encodeURIComponent(plan.spaces === null ? "/account" : `/account/plan?plan=${plan.id}`)}` };
    if (!managesBilling || paused) return { label, variant, href: "/account/plan" };
    if (live) return plan.id === current?.id ? { label: "Your plan", variant: "outline", href: "/account/plan" }
      : { label: `Switch to ${price(plan)}`, variant, href: `/account/plan?plan=${plan.id}` };
    if (plan.spaces === null && account.spaceCount === 0) return { label, variant, href: "/account" };
    return { label, variant, checkout: plan.id };
  }

  const hostingOffers = groupOffers(plans);
  // Without an Enterprise plan in Stripe, Enterprise is a card of its own that only gets in touch.
  const enterpriseCard = Boolean(sales && hostingOffers.length && !hostingOffers.some(offer => offer.key === "enterprise"));
  const build = account ? "/account/tours/new" : `/account/signup?next=${encodeURIComponent("/account/tours/new")}`;
  const contact = (subject: string) => `mailto:${sales}?subject=${encodeURIComponent(subject)}`;
  const mail = (subject: string) => sales && <a href={contact(subject)}>{sales}</a>;

  function offerCard(offer: Offer, index: number) {
    const year = yearly(offer), month = monthly(offer);
    const main = year ?? offer.prices[0];
    const others = offer.prices.filter(plan => plan !== main);
    const saving = yearlySaving(offer);
    const tooSmall = Boolean(account && offer.spaces !== null && offer.spaces < spaces);
    const audience = offer.spaces === null ? "Pay only for the spaces you host" : `For ${spacesText(offer.spaces)}`;
    const features = offer.spaces === null ? [
      `${amount(main)} ${formatPeriod(main.interval, main.intervalCount)} for each space you host`,
      "A public link and an embed for every space",
      "Add or delete spaces any time, prorated on your next invoice",
      "Every player in your tours' results while you host"
    ] : [
      "Every player in your tours' results, with spreadsheets",
      "The agent drafts tours and hunts as often as you like",
      `Host ${spacesText(offer.spaces)} of your own, with a public link and embed`
    ];
    // The largest plan is also where bigger customers write, for more spaces or an invoice.
    const enterprise = offer.key === "enterprise" && sales;
    if (enterprise) features.push("More spaces, invoices and purchase orders when you get in touch");
    const featured = current && offer.prices.some(plan => plan.id === current.id) ? "Your plan"
      : better && offer.prices.some(plan => plan.id === better.id) ? `Covers your ${spaces} spaces for less` : undefined;
    // Hosting cards, four to a row, keep the button short.
    const label = (plan: Plan) => offer.spaces === null ? (account?.spaceCount ? "Pay as you go" : account ? "Add a space" : "Try it free")
      : `Choose ${offer.name}`;
    return <PlanCard key={offer.product} index={index} name={offer.name} audience={audience} featured={featured}
      flag={tooSmall ? `Too small for your ${spaces} spaces` : undefined} flagMuted={tooSmall}
      plan={{ amount: amount(main), period: offer.spaces === null ? `${formatPeriod(main.interval, main.intervalCount)} for each space` : formatPeriod(main.interval, main.intervalCount) }}
      alternative={others.length ? <>or {others.map(price).join(", or ")}{saving && main === year && month ? <> <Badge variant="secondary" className="ml-1 align-[1px]">Save {saving} yearly</Badge></> : null}</> : undefined}
      features={features}
      actions={<>
        <PricingAction {...action(main, label(main), "ink")} />
        {others.map(plan => <PricingAction key={plan.id} {...action(plan, `Or pay ${price(plan)}`, "outline")} />)}
        {enterprise && <PricingAction label="Get in touch" variant="outline" href={contact("Enterprise")} />}
      </>} />;
  }

  const currency = plans[0]?.currency.toUpperCase();
  const nav = [...(account ? [{ href: "/account", label: "Your spaces" }] : []), { href: "/learn", label: "How it works" }, { href: "/pricing", label: "Pricing", current: true }];
  const policies = [{ href: "/pricing", label: "Pricing" }, { href: "/terms", label: "Terms" }, { href: "/privacy", label: "Privacy" }];
  // Someone new starts on the free plan; a customer with spaces or a plan is shown hosting instead.
  const freeFirst = !account || (!live && spaces === 0);

  return <SiteShell>
    <SiteHeader brand={brand} nav={nav} account={user?.email} signOut={user ? "account" : undefined} />
    <SiteMain>
      <div className="mx-auto mb-12 max-w-2xl pt-4 text-center animate-rise sm:mb-16 sm:pt-8">
        <h1 className="text-4xl font-bold tracking-tight text-balance sm:text-5xl">Pricing</h1>
        <p className="mt-4 text-lg leading-relaxed text-pretty text-muted-foreground sm:text-xl">Build tours and scavenger hunts for free. Pay when you host 3D spaces of your own, and every player shows in your results.</p>
      </div>
      {account && (live || spaces > 0) && <SpaceUsage used={spaces} limit={limit} plan={planName} />}
      {live && current && <Alert role="status" className="mb-8 animate-rise"><Info aria-hidden="true" /><AlertDescription className={cn("text-foreground", prose)}><p>You&apos;re on {current.name} at {price(current)}. <a href="/account/plan">Manage your plan</a></p></AlertDescription></Alert>}
      {live && !current && <Alert role="status" className="mb-8 animate-rise"><Info aria-hidden="true" /><AlertDescription className={cn("text-foreground", prose)}><p>Your plan is not listed here any more. You can keep it, or switch on the <a href="/account/plan">plan page</a>.</p></AlertDescription></Alert>}

      {hostingOffers.length > 0 && <section aria-labelledby="hosting-title" id="hosting" className="scroll-mt-20">
        <GroupHead id="hosting-title" title="Hosting your own spaces">
          Upload a 3D capture and host it with a public link and an embed. Your first capture is a free private preview, so you pay when you publish it or keep it.
        </GroupHead>
        <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-[repeat(var(--cards),minmax(0,1fr))]" style={{ "--cards": hostingOffers.length + (enterpriseCard ? 1 : 0) } as CSSProperties}>
          {hostingOffers.map(offerCard)}
          {enterpriseCard && <PlanCard name="Enterprise" index={hostingOffers.length} audience="For museums, universities and companies" plan={{ amount: "Custom", period: "by the year" }}
            features={["As many spaces as you need", "Invoices and purchase orders", "Help moving your captures over"]}
            actions={<PricingAction label="Get in touch" variant="outline" href={contact("Enterprise")} />} />}
        </div>
      </section>}

      <section aria-labelledby="free-title" id="free"
        className={cn("mt-8 grid gap-6 rounded-xl border bg-muted/40 p-6 animate-rise md:grid-cols-[minmax(0,13rem)_minmax(0,1fr)_auto] md:items-center", !hostingOffers.length && "mt-0")}
        style={{ animationDelay: "360ms" }}>
        <div className="grid gap-1">
          <h2 id="free-title" className="text-lg font-semibold tracking-tight">Free</h2>
          <p className="flex items-baseline gap-2"><b className="text-3xl font-semibold tracking-tight tabular-nums">{formatMoney(0, plans[0]?.currency ?? "usd")}</b><span className="text-sm text-muted-foreground">forever</span></p>
        </div>
        <ul className="grid gap-x-8 gap-y-2.5 text-sm sm:grid-cols-2">
          {[`Build tours and scavenger hunts on ${brand}'s public spaces`, "Share them with a link, no player accounts needed", `Results for your first ${FREE_PLAYERS} players`,
            ...billing ? [`The agent drafts ${FREE_AGENT_DRAFTS} tours a month`, `Your first 3D capture as a free private preview for ${previewDays()} days`] : []]
            .map(feature => <li key={feature} className="flex gap-2.5 leading-snug"><Check aria-hidden="true" className="mt-px size-4 shrink-0 text-muted-foreground" />{feature}</li>)}
        </ul>
        <div className="md:w-52"><PricingAction label="Start building free" variant={freeFirst ? "ink" : "outline"} href={build} /></div>
      </section>

      {billing && !plans.length && <Alert variant="destructive" className="mt-10"><CircleAlert aria-hidden="true" /><AlertDescription>Plans can&apos;t be shown right now. Reload the page in a moment.</AlertDescription></Alert>}

      <section aria-labelledby="faq-title" className={cn("mt-24 grid gap-x-12 gap-y-10 border-t pt-12 md:grid-cols-2", prose)}>
        <h2 id="faq-title" className="text-2xl font-semibold tracking-tight md:col-span-2">Questions</h2>
        <div className="grid content-start gap-2">
          <h3 className="font-medium">Do players need accounts?</h3>
          <p className="text-sm leading-relaxed text-muted-foreground">No. They open your tour or hunt from its link and type their name, or play without one. Their progress shows in your results.</p>
        </div>
        <div className="grid content-start gap-2">
          <h3 className="font-medium">What counts as a space?</h3>
          <p className="text-sm leading-relaxed text-muted-foreground">A space is a 3D capture you upload, like a home, museum or site you scanned. Tours and hunts you build on {brand}&apos;s public spaces don&apos;t count, and you can build as many as you like.</p>
        </div>
        <div className="grid content-start gap-2">
          <h3 className="font-medium">How do I pay, and can I cancel?</h3>
          <p className="text-sm leading-relaxed text-muted-foreground">You pay on Stripe&apos;s secure checkout page. You can cancel any time from your account, and your plan keeps working until the end of the period you paid for.</p>
        </div>
        {sales && <div className="grid content-start gap-2">
          <h3 className="font-medium">Can we pay by invoice or purchase order?</h3>
          <p className="text-sm leading-relaxed text-muted-foreground">Yes. Email {mail("Invoice")} with your organization&apos;s name, and we will set you up with an invoice.</p>
        </div>}
      </section>

      {currency && <p className="mt-16 border-t pt-6 text-xs text-muted-foreground">Prices are in {currency === "USD" ? "US dollars" : currency}. Hosted spaces stay online until the end of the period you paid for.</p>}
    </SiteMain>
    <SiteFooter brand={brand} links={policies} />
  </SiteShell>;
}

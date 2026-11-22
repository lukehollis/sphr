"use client";

import type { CSSProperties } from "react";
import type { Plan } from "@/lib/server/billing";
import type { AccountView } from "@/lib/server/customer-spaces";
import { formatMoney, formatPeriod } from "@/lib/price";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type Subscription = NonNullable<AccountView["subscription"]>;

export const hostingActive = (account: AccountView) => Boolean(account.subscription && ["active", "trialing", "past_due"].includes(account.subscription.status));

/** The offered plan a subscription pays for: its price, or else pay as you go or the plan covering the same spaces. */
export function currentPlan(plans: Plan[], subscription: Subscription | null) {
  const paid = subscription?.plan;
  if (!paid) return subscription ? plans.find(plan => plan.spaces === null) : undefined;
  return plans.find(plan => plan.id === paid.price) ?? plans.find(plan => plan.spaces === paid.spaces);
}

/** What a subscription costs each period, "$14 a month", when its price is known. Prorations for changes come on top. */
export function periodTotal(subscription: Subscription) {
  const plan = subscription.plan;
  if (!plan || plan.amount === null) return undefined;
  return `${formatMoney(plan.spaces === null ? plan.amount * subscription.quantity : plan.amount, plan.currency)} ${formatPeriod(plan.interval, plan.intervalCount)}`;
}

/** The smallest plan that covers these spaces for less than paying for each of them. */
export function cheaperPlan(plans: Plan[], spaces: number) {
  const perSpace = plans.find(plan => plan.spaces === null);
  if (!perSpace || !spaces) return undefined;
  return plans.find(plan => plan.spaces !== null && plan.spaces >= spaces && plan.currency === perSpace.currency
    && plan.interval === perSpace.interval && plan.intervalCount === perSpace.intervalCount && plan.amount < perSpace.amount * spaces);
}

/**
 * The ways to pay for hosting as a row of radio cards: pay as you go, then plans that cover a set
 * number of spaces. Plans too small for `needed` spaces stay visible but cannot be chosen.
 * The radios are native inputs (visually hidden), so the choice works in a plain form and renders on the server.
 */
export default function PlanPicker({ plans, selected, onSelect, needed, current, name, label, disabled = false }: {
  plans: Plan[];
  selected: string | null;
  onSelect: (id: string) => void;
  /** Spaces the chosen plan has to cover. */
  needed: number;
  /** The plan the customer is on, marked as such. */
  current?: string | null;
  name: string;
  label: string;
  disabled?: boolean;
}) {
  return <fieldset className="@container/plans min-w-0 disabled:opacity-70" disabled={disabled}>
    <legend className="sr-only">{label}</legend>
    <div className="grid grid-cols-1 gap-3 @sm/plans:grid-cols-2 @2xl/plans:grid-cols-[repeat(var(--plans),minmax(0,1fr))]" style={{ "--plans": plans.length } as CSSProperties}>
      {plans.map((plan, index) => {
        const fits = plan.spaces === null || plan.spaces >= needed;
        const chosen = selected === plan.id;
        return <label key={plan.id} data-state={chosen ? "checked" : "unchecked"} data-disabled={fits ? undefined : ""}
          style={{ animationDelay: `${index * 50}ms` }}
          className={cn("group/plan relative grid min-w-0 cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 rounded-xl border bg-card px-4 py-3 text-card-foreground shadow-xs animate-rise @sm/plans:flex @sm/plans:flex-col @sm/plans:items-stretch @sm/plans:gap-4 @sm/plans:p-4",
            "transition-[translate,scale,box-shadow,border-color,background-color] duration-200 hover:-translate-y-0.5 hover:border-foreground/20 hover:shadow-md active:translate-y-0 active:scale-[0.99]",
            "has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50",
            "data-[state=checked]:border-primary data-[state=checked]:bg-primary/[0.03] data-[state=checked]:shadow-md data-[state=checked]:ring-1 data-[state=checked]:ring-primary",
            "data-[disabled]:cursor-not-allowed data-[disabled]:bg-muted/40 data-[disabled]:shadow-none data-[disabled]:hover:translate-y-0 data-[disabled]:hover:border-border data-[disabled]:hover:shadow-none data-[disabled]:active:scale-100")}>
          <input type="radio" className="sr-only" name={name} value={plan.id} checked={chosen} disabled={!fits} onChange={() => onSelect(plan.id)}
            aria-label={`${plan.name}, ${formatMoney(plan.amount, plan.currency)} ${formatPeriod(plan.interval, plan.intervalCount)}${plan.spaces === null ? " for each space" : ` for up to ${plan.spaces} ${plan.spaces === 1 ? "space" : "spaces"}`}`} />
          <span className="col-start-1 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5 group-data-[disabled]/plan:opacity-55">
            <span aria-hidden="true" className="grid size-4 shrink-0 place-items-center rounded-full border border-input bg-background shadow-xs transition-colors group-data-[state=checked]/plan:border-primary">
              <span className="size-2 scale-0 rounded-full bg-primary transition-transform duration-200 ease-out group-data-[state=checked]/plan:scale-100" />
            </span>
            <span className="max-w-[calc(100%-1.625rem)] flex-[1_0_auto] text-sm font-medium leading-snug break-words">{plan.name}</span>
            {current === plan.id ? <Badge variant="secondary">Your plan</Badge> : !fits && <Badge variant="outline" className="text-muted-foreground">Too small</Badge>}
          </span>
          <span className="col-start-2 row-span-2 row-start-1 flex flex-col items-end gap-0.5 text-right group-data-[disabled]/plan:opacity-55 @sm/plans:mt-auto @sm/plans:items-start @sm/plans:gap-1 @sm/plans:text-left">
            <b className="text-2xl font-semibold tracking-tight tabular-nums @sm/plans:text-3xl">{formatMoney(plan.amount, plan.currency)}</b>
            <span className="max-w-[12ch] text-xs leading-snug text-muted-foreground @sm/plans:min-h-[2.5em] @sm/plans:max-w-none @sm/plans:text-sm">{formatPeriod(plan.interval, plan.intervalCount)}{plan.spaces === null ? " for each space" : ""}</span>
          </span>
          <span className="col-start-1 pl-[1.625rem] text-sm text-muted-foreground group-data-[state=checked]/plan:text-foreground @sm/plans:border-t @sm/plans:pt-3 @sm/plans:pl-0 group-data-[disabled]/plan:opacity-55">{plan.spaces === null ? "Charged for each space you host" : `Up to ${plan.spaces} ${plan.spaces === 1 ? "space" : "spaces"}`}</span>
        </label>;
      })}
    </div>
  </fieldset>;
}

const noteLook = "max-w-2xl text-sm leading-relaxed text-pretty text-muted-foreground [&_a]:font-medium [&_a]:text-foreground [&_a]:underline [&_a]:underline-offset-4 [&_a]:transition-colors [&_a:hover]:text-foreground/70";

/** Where people choose how to pay, an offer to arrange a larger plan by email, when the deployment takes those. */
export function EnterpriseNote({ email }: { email: string | null }) {
  if (!email) return null;
  return <p className={noteLook}>
    Running tours for a museum, university or company at a larger scale? Email <a href={`mailto:${email}?subject=${encodeURIComponent("Enterprise plan")}`}>{email}</a> and
    we'll set you up with an enterprise plan.
  </p>;
}

/** Shown where people choose how to pay, when the deployment publishes its source. */
export function OpenSourceNote({ brand, sourceUrl }: { brand: string; sourceUrl: string | null }) {
  if (!sourceUrl) return null;
  return <p className={noteLook}>
    {brand} is <a href={sourceUrl} target="_blank" rel="noreferrer">open source software</a>. Hosting your spaces here supports its
    continued development and keeps virtual tour hosting affordable for good.
  </p>;
}

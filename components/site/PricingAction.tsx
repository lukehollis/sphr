"use client";

import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { accountRequest } from "../AccountAuth";
import { track } from "../Analytics";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Alert, AlertDescription } from "@/components/ui/alert";

export type PricingActionProps = {
  label: string;
  variant: "accent" | "ink" | "outline";
  /** Opens Checkout for this price straight away (a signed-in customer who can pay). */
  checkout?: string;
  /** Where the button leads otherwise: sign-up, the plan page, or building. */
  href?: string;
  /** A plan too small for the account's spaces: the button says so and leads nowhere. */
  disabled?: boolean;
};

/**
 * A plan's button on the pricing page. Signed-in customers who can pay go straight to Checkout;
 * everyone else follows a link (sign-up first, then the plan page with that plan chosen).
 */
export default function PricingAction({ label, variant, checkout, href, disabled = false }: PricingActionProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const look = variant === "outline" ? "outline" : variant === "accent" ? "brand" : "default";
  const arrow = <ArrowRight className="transition-transform duration-200 group-hover/button:translate-x-0.5" aria-hidden="true" />;
  if (disabled) return <Button size="lg" variant="secondary" className="w-full" disabled>{label}</Button>;
  if (!checkout) return <Button asChild size="lg" variant={look} className="group/button w-full justify-between"><a href={href}>{label}{arrow}</a></Button>;
  async function pay() {
    setBusy(true); setError("");
    track("checkout_opened", { plan: checkout ?? "", from: "pricing" });
    try {
      const result = await accountRequest("/api/account/billing/checkout", { plan: checkout, source: "pricing" });
      // Without a link, a payment made earlier was just applied.
      window.location.assign(result.url ?? "/account");
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  }
  return <>
    <Button size="lg" variant={look} className="group/button w-full justify-between" disabled={busy} onClick={pay}>
      {busy ? <>Opening checkout…<Spinner /></> : <>{label}{arrow}</>}
    </Button>
    {error && <Alert variant="destructive" className="mt-3"><AlertDescription>{error} <a className="underline underline-offset-4" href={`/account/plan?plan=${checkout}`}>Choose on the plan page</a></AlertDescription></Alert>}
  </>;
}

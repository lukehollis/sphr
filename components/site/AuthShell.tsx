import type { ReactNode } from "react";
import { PixelLabel, RefCode } from "./Chrome";
import { SiteShell } from "./Page";
import SiteHeader from "./SiteHeader";
import { cn } from "@/lib/utils";

/** The public pages a visitor can read before signing in, in the header as on the pricing and learn pages. */
const siteLinks = [{ href: "/learn", label: "How it works" }, { href: "/pricing", label: "Pricing" }];

/**
 * Sign-in pages, as spacery.dev's: the site header over graph paper, and one white card ruled in ink across
 * the top, headed by a pixel label and a red reference code. Fields, buttons and notes inside the card take
 * the site's square print style. `admin` leaves the customer sign-in links and upload button out of the header.
 */
export default function AuthShell({ brand, home = "/account", label, code, admin = false, children, className }:
  { brand: string; home?: string; label?: string; code?: string; admin?: boolean; children: ReactNode; className?: string }) {
  return <SiteShell className="graph-paper bg-paper-cream">
    <SiteHeader brand={brand} home={home} upload={admin ? false : undefined} signIn={!admin} nav={admin ? [] : siteLinks} />
    <main id="main" className="flex flex-1 justify-center px-4 pt-10 pb-16 sm:px-5 sm:pt-16">
      <section aria-label={label ?? `Your ${brand} account`}
        className={cn("h-fit w-full max-w-[480px] animate-rise border border-hairline border-t-4 border-t-ink bg-white p-[clamp(24px,5vw,40px)] text-ink",
          // shadcn parts inside the card, squared off like spacery.dev's forms
          "[&_[data-slot=input]]:h-[46px] [&_[data-slot=input]]:rounded-none [&_[data-slot=input]]:border-neutral-500 [&_[data-slot=input]]:bg-white [&_[data-slot=input]]:text-base [&_[data-slot=input]]:shadow-none",
          "[&_[data-slot=input-group]]:h-[46px] [&_[data-slot=input-group]]:rounded-none [&_[data-slot=input-group]]:border-neutral-500 [&_[data-slot=input-group]]:shadow-none [&_[data-slot=input-group]_[data-slot=input-group-control]]:h-full [&_[data-slot=input-group]_[data-slot=input-group-control]]:text-base",
          "[&_[data-slot=button]]:rounded-none [&_[data-slot=field-label]]:font-bold [&_[data-slot=item]]:rounded-none",
          className)}>
        <div className="flex items-baseline gap-3.5">
          <PixelLabel>{label ?? `Your ${brand} account`}</PixelLabel>
          {code && <RefCode className="ml-auto">{code}</RefCode>}
        </div>
        {children}
        <a href="/" className="mt-7 inline-block text-[13px] text-neutral-600 transition-colors hover:text-brand">← Back to {brand}</a>
      </section>
    </main>
  </SiteShell>;
}

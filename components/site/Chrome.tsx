import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

/** The site name alone in the pixel face, as in spacery.dev's header. */
export function Wordmark({ brand, href = "/account", className }: { brand: string; href?: string; className?: string }) {
  return <a href={href} className={cn("shrink-0 rounded-sm font-pixel text-[15px] leading-none tracking-wide text-foreground outline-none transition-colors hover:text-foreground/70 focus-visible:ring-[3px] focus-visible:ring-ring/50", className)}>
    {brand}
  </a>;
}

export type NavItem = { href: string; label: string; current?: boolean };

/** A small label in the pixel face, in capitals: spacery.dev's section headers ("Your Spacery account"). */
export function PixelLabel({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("pixel-label pt-[3px] text-foreground", className)}>{children}</span>;
}

/** A section's reference code ("01", "8.1") in red, as spacery.dev numbers its sections. */
export function RefCode({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("pixel-label tabular-nums text-brand", className)}>{children}</span>;
}

/** The foot of every page: the wordmark, links and a note (the year), as on spacery.dev. */
export function SiteFooter({ brand, links = [], note }: { brand: string; links?: NavItem[]; note?: ReactNode }) {
  return <footer className="border-t bg-muted/30">
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-10 sm:flex-row sm:items-center sm:justify-between sm:px-6">
      <span className="font-pixel text-sm tracking-wide text-foreground">{brand}</span>
      {links.length > 0 && <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2">
        {links.map(link => <a key={link.href} href={link.href} aria-current={link.current ? "page" : undefined}
          className="text-sm text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:text-foreground">{link.label}</a>)}
      </nav>}
      <span className="text-sm text-muted-foreground">{note ?? <>© {new Date().getFullYear()}</>}</span>
    </div>
  </footer>;
}

/** A section's heading row: its title, optional content beside it, and a small reference code on the right. */
export function SectionHeader({ title, code, strong = false, children, className }: { title: ReactNode; code?: string; strong?: boolean; children?: ReactNode; className?: string }) {
  return <div className={cn("mb-4 flex flex-wrap items-center gap-x-3 gap-y-2", strong && "border-t pt-8", className)}>
    <h2 className={cn("font-semibold tracking-tight text-foreground", strong ? "text-2xl" : "text-lg")}>{title}</h2>
    {children}
    {code && <RefCode className="ml-auto">{code}</RefCode>}
  </div>;
}

const statusText: Record<string, string> = {
  unpaid: "Waiting for payment", draft: "Add files", queued: "Submitted", processing: "Processing",
  ready: "Ready", failed: "Needs attention", public: "Public", private: "Private", offline: "Offline"
};

const statusDot: Record<string, string> = {
  public: "bg-emerald-500",
  ready: "bg-emerald-500",
  private: "bg-foreground",
  queued: "bg-sky-500",
  processing: "bg-sky-500",
  failed: "bg-destructive",
  unpaid: "bg-amber-500",
  draft: "bg-muted-foreground",
  offline: "bg-muted-foreground"
};

/** A space's or upload's state as a badge with a colored dot; work in progress pulses. */
export function StatusMark({ status, label, className }: { status: string; label?: string; className?: string }) {
  const live = status === "processing" || status === "queued";
  return <Badge variant="outline" className={cn("gap-1.5 rounded-full px-2 py-0.5 font-medium", className)} data-status={status}>
    <span className="relative flex size-1.5" aria-hidden="true">
      {live && <span className={cn("absolute inline-flex size-full animate-ping rounded-full opacity-75", statusDot[status])} />}
      <span className={cn("relative inline-flex size-1.5 rounded-full", statusDot[status] ?? "bg-muted-foreground")} />
    </span>
    {label ?? statusText[status] ?? status}
  </Badge>;
}

/** The loader's construction drawing of a cube, for sign-in and empty states. */
export function ConstructionDrawing({ className = "" }: { className?: string }) {
  return <svg className={cn("text-foreground", className)} viewBox="0 0 320 288" fill="none" aria-hidden="true" focusable="false">
    <path className="stroke-current opacity-10" strokeWidth="1" d="M160 0V288 M0 144H320 M16 224 304 64 M16 64 304 224 M68 40V248 M252 40V248" />
    <path className="stroke-current opacity-30" strokeWidth="1" strokeDasharray="3 5" d="M68 196 160 144 252 196 M160 144V40" />
    <path className="stroke-current opacity-80" strokeWidth="1.5" strokeLinejoin="round" d="M160 40 252 92V196L160 248 68 196V92Z M68 92 160 144 252 92 M160 144V248" />
    <path className="fill-current opacity-[0.04]" d="M160 40 252 92 160 144 68 92Z" />
    <g className="stroke-brand" strokeWidth="1.25">
      <path d="M52 92V196 M46 92H58 M46 196H58" /><path d="M68 264 160 264 M68 258V270 M160 258V270" />
    </g>
  </svg>;
}

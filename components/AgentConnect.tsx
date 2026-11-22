"use client";

import { useState } from "react";
import { Bot, Check, X } from "lucide-react";
import AuthShell from "./site/AuthShell";
import { accountRequest, Arrow, AuthHeading, AuthSwitch, FormError, SubmitButton } from "./AccountAuth";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

type Link = { code: string; client: string; approved: boolean };

/** Approves an agent's code so it can add spaces and upload files for this account. */
export default function AgentConnect({ brand, email, link }: { brand: string; email: string; link: Link | null }) {
  const [state, setState] = useState<"ask" | "linked" | "declined">(link?.approved ? "linked" : "ask");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function answer(approve: boolean) {
    if (!link) return;
    setBusy(true); setError("");
    try { await accountRequest("/api/account/agents", { code: link.code, approve }); setState(approve ? "linked" : "declined"); }
    catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  const client = link?.client ?? "Your agent";
  const heading = !link ? "This code has expired" : state === "linked" ? `${client} is linked` : state === "declined" ? "Link cancelled"
    : `Link ${client} to your account`;
  const lede = !link ? "Ask your agent to start again and it will open a new link."
    : state === "linked" ? `You can close this tab and go back to ${client}.`
    : state === "declined" ? `${client} was not linked. You can close this tab.`
    : `${client} will be able to add spaces and upload files to ${email}.`;
  return <AuthShell brand={brand} label="Connect an agent" code="06">
    <span key={state} aria-hidden="true" className={cn("mt-7 grid size-12 place-items-center animate-pop",
      state === "linked" ? "bg-success/10 text-success" : state === "declined" || !link ? "bg-[#f1f0ee] text-neutral-600" : "bg-ink text-white")}>
      {state === "linked" ? <Check className="size-6" /> : state === "declined" || !link ? <X className="size-6" /> : <Bot className="size-6" />}
    </span>
    <AuthHeading title={heading}>{lede}</AuthHeading>
    {link && state === "ask" && <div className="mt-7 flex flex-col gap-5">
      <div className="grid gap-3 border border-hairline bg-[#f1f0ee] p-4 text-center">
        <span className="pixel-label text-neutral-600">Code</span>
        <strong className="sr-only">{link.code}</strong>
        <div className="flex w-full items-center justify-center gap-1 font-mono" aria-hidden="true">
          {[...link.code].map((letter, index) => letter === "-"
            ? <span key={index} className="shrink-0 px-0.5 text-neutral-500">–</span>
            : <span key={index} className="grid h-11 min-w-0 max-w-9 flex-1 place-items-center border border-neutral-500 bg-white text-lg font-bold animate-pop" style={{ animationDelay: `${index * 40}ms` }}>{letter}</span>)}
        </div>
        <p className="text-sm text-neutral-600">Only link it if your agent shows this same code.</p>
      </div>
      {error && <FormError>{error}</FormError>}
      <SubmitButton type="button" disabled={busy} onClick={() => answer(true)}>
        {busy ? <><span>Linking…</span><Spinner aria-hidden="true" /></> : <>Link agent<Arrow /></>}</SubmitButton>
    </div>}
    {link && state === "ask"
      ? <AuthSwitch><button type="button" className="rounded-sm text-ink underline underline-offset-[3px] outline-none transition-colors hover:text-brand focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50" disabled={busy} onClick={() => answer(false)}>Cancel</button></AuthSwitch>
      : <AuthSwitch><a href="/account">Go to your spaces →</a></AuthSwitch>}
  </AuthShell>;
}

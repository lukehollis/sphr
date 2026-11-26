"use client";

import { useState, type FormEvent } from "react";
import { Bot, ShieldAlert, X } from "lucide-react";
import AuthShell from "./site/AuthShell";
import { Arrow, AuthHeading, AuthSwitch, FormError, SubmitButton } from "./AccountAuth";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

export type ConsentView = {
  /** who the app is, as the redirect proves it or as it names itself */
  label: string;
  name: string;
  kind: "vendor" | "named" | "local" | "unverified";
  /** the host (or program) the browser returns to */
  returnsTo: string;
  local: boolean;
  /** the authorization request, posted back with the choice */
  fields: Record<string, string>;
  csrf: string;
  /** the last choice came from a form that had expired */
  retry: boolean;
};

/**
 * The consent page of an agent's OAuth sign-in (claude.ai, ChatGPT and other apps that take a connector address):
 * which app asks for the account, where the browser returns, what it can do, and Allow or Deny. It is a plain form,
 * so it works without scripts.
 */
export default function AgentConsent({ brand, email, consent, problem }: { brand: string; email: string; consent?: ConsentView; problem?: string }) {
  const [choice, setChoice] = useState("");
  if (!consent) return <AuthShell brand={brand} label="Connect an agent" code="08">
    <span aria-hidden="true" className="mt-7 grid size-12 place-items-center bg-[#f1f0ee] text-neutral-600 animate-pop"><X className="size-6" /></span>
    <AuthHeading title="Cannot connect">The app that sent you here asked for something {brand} cannot give it.</AuthHeading>
    {problem && <FormError className="mt-7">{problem}</FormError>}
    <AuthSwitch><a href="/account">Go to your spaces →</a></AuthSwitch>
  </AuthShell>;

  const unverified = consent.kind === "unverified";
  const app = unverified ? `An app calling itself “${consent.name}”` : consent.label;
  function submit(event: FormEvent<HTMLFormElement>) {
    // One choice per page: a second press while the first is on its way does nothing.
    if (choice) { event.preventDefault(); return; }
    setChoice(((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value ?? "allow");
  }
  const row = "grid gap-1 sm:grid-cols-[104px_1fr] sm:items-baseline sm:gap-4";
  return <AuthShell brand={brand} label="Connect an agent" code="08">
    <span aria-hidden="true" className={cn("mt-7 grid size-12 place-items-center animate-pop", unverified ? "bg-brand/10 text-brand" : "bg-ink text-white")}>
      {unverified ? <ShieldAlert className="size-6" /> : <Bot className="size-6" />}
    </span>
    <AuthHeading title={unverified ? "Connect an unverified app" : `Connect ${consent.label}`}>
      {`${app} will be able to add spaces, upload files and build tours on ${email}.`}
    </AuthHeading>
    <dl className="mt-7 grid gap-3 border border-hairline bg-[#f1f0ee] p-4 text-sm">
      <div className={row}><dt className="pixel-label text-neutral-600">Account</dt><dd className="min-w-0 wrap-anywhere">{email}</dd></div>
      <div className={row}><dt className="pixel-label text-neutral-600">App</dt>
        <dd className="min-w-0 wrap-anywhere">{unverified ? <>“{consent.name}”<span className="ml-2 text-brand">unverified</span></>
          : consent.kind === "vendor" ? <>{consent.label}{consent.name !== consent.label && <span className="ml-2 text-neutral-600">registered as “{consent.name}”</span>}</>
          : consent.name}</dd></div>
      <div className={row}><dt className="pixel-label text-neutral-600">Returns to</dt>
        <dd className="min-w-0 wrap-anywhere"><code className="font-mono">{consent.returnsTo}</code>{consent.local && <span className="ml-2 text-neutral-600">a program on this computer</span>}</dd></div>
      <div className={row}><dt className="pixel-label text-neutral-600">Can</dt>
        <dd><ul className="list-disc space-y-1 pl-4">
          <li>See your spaces, tours and plan</li>
          <li>Add spaces, upload files and submit them for processing</li>
          <li>Make spaces and tours public or private</li>
          <li>Build guided tours and scavenger hunts</li>
          <li>Open Stripe Checkout for you to pay</li>
        </ul></dd></div>
    </dl>
    <p className="mt-4 text-sm leading-relaxed text-neutral-600">
      It never sees your password or card, and cannot delete spaces or change your plan. Only allow it if you just added {brand} to this app.
      Unlink it at any time under Linked agents on your spaces page.
    </p>
    {consent.retry && <FormError className="mt-5">This form expired. Choose again.</FormError>}
    <form method="post" action="/oauth/authorize/decision" className="mt-7" onSubmit={submit}>
      <input type="hidden" name="csrf" value={consent.csrf} />
      {Object.entries(consent.fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <SubmitButton type="submit" name="op" value="allow" aria-disabled={Boolean(choice) || undefined}>
        {choice === "allow" ? <><span>Allowing…</span><Spinner aria-hidden="true" /></> : <>Allow<Arrow /></>}
      </SubmitButton>
      <AuthSwitch>
        <button type="submit" name="op" value="deny" aria-disabled={Boolean(choice) || undefined}
          className="rounded-sm text-ink underline underline-offset-[3px] outline-none transition-colors hover:text-brand focus-visible:ring-[3px] focus-visible:ring-ring/50">
          {choice === "deny" ? "Denying…" : "Deny"}</button>
      </AuthSwitch>
    </form>
  </AuthShell>;
}

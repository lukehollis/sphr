"use client";

import { useState } from "react";
import { Check, Info, Users } from "lucide-react";
import AuthShell from "./site/AuthShell";
import { accountRequest, Arrow, AuthHeading, AuthSwitch, FormError, FormNote, SubmitButton } from "./AccountAuth";
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Spinner } from "@/components/ui/spinner";

type InviteView = {
  id: string;
  name: string;
  joinCode: string;
  joinDomain: string | null;
  planName: string | null;
  planSpaces: number | null;
};

type SignedInUser = {
  email: string;
  emailVerified: boolean;
  alreadyMember: boolean;
  otherTeamName: string | null;
};

export default function TeamJoin({
  brand,
  code,
  invite,
  user,
}: {
  brand: string;
  code: string;
  invite: InviteView | null;
  user: SignedInUser | null;
}) {
  const [joined, setJoined] = useState(Boolean(user?.alreadyMember));
  const [busy, setBusy] = useState(false);
  const [resent, setResent] = useState(false);
  const [error, setError] = useState("");

  const returnPath = `/account/join/${encodeURIComponent(code)}`;
  const userDomain = user?.email.split("@")[1]?.toLowerCase() ?? "";
  const domainMismatch = Boolean(invite?.joinDomain && user && userDomain !== invite.joinDomain);
  const needsVerification = Boolean(invite?.joinDomain && user && !domainMismatch && !user.emailVerified);

  async function join() {
    if (!invite) return;
    setBusy(true); setError("");
    try {
      await accountRequest("/api/account/team/join", { code: invite.joinCode });
      setJoined(true);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function resendVerification() {
    setBusy(true); setError("");
    try {
      await accountRequest("/api/account/verify/resend");
      setResent(true);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function signOutAndSwitch() {
    setBusy(true);
    await fetch("/api/account/logout", { method: "POST" }).catch(() => undefined);
    window.location.assign(`/account/signup?next=${encodeURIComponent(returnPath)}`);
  }

  const heading = !invite
    ? "This invite link is no longer valid"
    : joined
      ? `You're on ${invite.name}`
      : `Join ${invite.name}`;

  const lede = !invite
    ? "Ask your team owner for a current invite link."
    : joined
      ? `Your account shares spaces, tours, and ${invite.planName ? `the ${invite.planName} plan` : "billing"} with ${invite.name}.`
      : !user
        ? invite.joinDomain
          ? `Create an account or sign in with your @${invite.joinDomain} email address to join ${invite.name}.`
          : `Create an account or sign in to join ${invite.name} and share spaces and tours.`
        : domainMismatch
          ? `This invite link is restricted to @${invite.joinDomain} email addresses. You are signed in as ${user.email}.`
          : needsVerification
            ? `Confirm ${user.email} first so we know you own this @${invite.joinDomain} address, then join ${invite.name} below.`
            : `Signed in as ${user.email}.${invite.planName ? ` ${invite.name} is on the ${invite.planName} plan.` : ""}`;

  const linkButton = "rounded-sm font-bold text-ink underline underline-offset-[3px] outline-none transition-colors hover:text-brand focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50";

  return <AuthShell brand={brand} label="Team invitation" code="07">
    {invite && joined && <span className="mt-7 grid size-12 place-items-center bg-success/10 text-success animate-pop" aria-hidden="true"><Check className="size-6" /></span>}
    <AuthHeading title={heading}>{lede}</AuthHeading>
    <div className="mt-7 flex flex-col gap-5">

      {invite && !joined && <Item variant="outline" className="border-hairline bg-[#f1f0ee] animate-in fade-in slide-in-from-bottom-1 duration-300">
        <ItemMedia variant="icon" className="size-10 rounded-none border-hairline bg-white"><Users aria-hidden="true" /></ItemMedia>
        <ItemContent className="min-w-0 gap-0.5">
          <span className="pixel-label text-brand">Team invitation</span>
          <ItemTitle className="mt-1 w-full"><strong className="truncate text-base font-bold">{invite.name}</strong></ItemTitle>
          <ItemDescription>
            {invite.joinDomain ? `For @${invite.joinDomain} accounts` : "Team workspace"}
            {invite.planName ? ` · ${invite.planName} plan` : ""}
          </ItemDescription>
        </ItemContent>
      </Item>}

      {error && <FormError>{error}</FormError>}
      {resent && <FormNote>Confirmation link sent to {user?.email}.</FormNote>}

      {!invite && (
        <AuthSwitch><a href="/account">Go to your spaces →</a></AuthSwitch>
      )}

      {invite && joined && <>
        <SubmitButton asChild><a href="/account">Go to your spaces<Arrow /></a></SubmitButton>
        <AuthSwitch><a href="/account/team">View team settings →</a></AuthSwitch>
      </>}

      {invite && !joined && !user && <>
        <SubmitButton asChild><a href={`/account/signup?next=${encodeURIComponent(returnPath)}`}>Create an account<Arrow /></a></SubmitButton>
        <AuthSwitch>
          Already have an account? <a href={`/account/login?next=${encodeURIComponent(returnPath)}`}>Log in →</a>
        </AuthSwitch>
      </>}

      {invite && !joined && user && domainMismatch && <>
        <SubmitButton type="button" disabled={busy} onClick={() => void signOutAndSwitch()}>
          {busy ? <><span>Switching…</span><Spinner aria-hidden="true" /></> : <>{`Use an @${invite.joinDomain} account`}<Arrow /></>}
        </SubmitButton>
        <AuthSwitch><a href="/account">Back to your spaces →</a></AuthSwitch>
      </>}

      {invite && !joined && user && !domainMismatch && <>
        {user.otherTeamName && (
          <FormNote icon={<Info aria-hidden="true" />}>
            You are currently a member of {user.otherTeamName}. Leave {user.otherTeamName} in <a className="font-medium underline underline-offset-4" href="/account/team">Team settings</a> before joining {invite.name}.
          </FormNote>
        )}
        <SubmitButton type="button"
          disabled={busy || Boolean(user.otherTeamName)} onClick={() => void join()}>
          {busy ? <><span>Joining…</span><Spinner aria-hidden="true" /></> : <>{`Join ${invite.name}`}<Arrow /></>}
        </SubmitButton>
        {needsVerification && (
          <p className="text-sm text-neutral-600">
            Need a new confirmation email?{" "}
            <button type="button" className={linkButton} disabled={busy} onClick={() => void resendVerification()}>
              Send a new link
            </button>
          </p>
        )}
        <AuthSwitch><a href="/account">Go to your spaces →</a></AuthSwitch>
      </>}
    </div>
  </AuthShell>;
}

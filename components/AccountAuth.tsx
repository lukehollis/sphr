"use client";

import { useEffect, useState, type ComponentProps, type FormEvent, type ReactNode } from "react";
import { ArrowRight, ChevronLeft, CircleAlert, CreditCard, MailCheck, Smartphone } from "lucide-react";
import AuthShell from "./site/AuthShell";
import { googleEvent } from "./Analytics";
import type { AuthBuildPreview } from "@/lib/server/user-tours";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldSeparator } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

type Provider = { id: string; label: string };

/** Posts JSON to an account route. A failure throws an error carrying the status and the response body. */
export async function accountRequest(url: string, body?: object, method = "POST") {
  const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || "Something went wrong. Try again."), { status: response.status, data });
  return data;
}

const errors: Record<string, string> = {
  cancelled: "Sign-in was cancelled.",
  expired: "Sign-in took too long. Try again.",
  failed: "Sign-in failed. Try again.",
  busy: "Too many attempts. Try again in a few minutes.",
  email: "That account did not share a verified email address. Use another sign-in method."
};

function ProviderIcon({ id }: { id: string }) {
  if (id === "google") return <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M22.6 12.3c0-.8-.1-1.5-.2-2.3H12v4.3h6a5.1 5.1 0 0 1-2.2 3.4v2.8h3.6c2.1-2 3.2-4.9 3.2-8.2z"/><path fill="#34A853" d="M12 23c3 0 5.5-1 7.4-2.7l-3.6-2.8c-1 .7-2.3 1.1-3.8 1.1-2.9 0-5.4-2-6.3-4.6H2v2.9A11 11 0 0 0 12 23z"/><path fill="#FBBC05" d="M5.7 14a6.6 6.6 0 0 1 0-4.1V7H2a11 11 0 0 0 0 9.9L5.7 14z"/><path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.3 1.7l3.2-3.2A11 11 0 0 0 2 7l3.7 2.9C6.6 7.3 9.1 5.4 12 5.4z"/></svg>;
  if (id === "apple") return <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M16.4 12.6c0-2.6 2.1-3.8 2.2-3.9a4.8 4.8 0 0 0-3.8-2c-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9a5 5 0 0 0-4.2 2.6c-1.8 3.1-.5 7.7 1.3 10.2.8 1.2 1.8 2.6 3.1 2.5 1.2 0 1.7-.8 3.2-.8s1.9.8 3.2.8c1.3 0 2.2-1.2 3-2.4a10 10 0 0 0 1.4-2.8 4.3 4.3 0 0 1-2.1-4.2zM13.9 5a4.4 4.4 0 0 0 1-3.2 4.5 4.5 0 0 0-2.9 1.5 4.2 4.2 4.2 0 0 0-1.1 3.1c1.1.1 2.2-.6 3-1.4z"/></svg>;
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#0A66C2" d="M20.4 20.5h-3.6v-5.6c0-1.3 0-3-1.8-3s-2.1 1.4-2.1 2.9v5.7H9.3V9h3.4v1.6c.5-.9 1.7-1.8 3.4-1.8 3.6 0 4.3 2.4 4.3 5.5v6.2zM5.3 7.4a2.1 2.1 0 1 1 0-4.2 2.1 2.1 0 0 1 0 4.2zm1.8 13.1H3.5V9h3.6v11.5zM22.2 0H1.8C.8 0 0 .8 0 1.7v20.6c0 .9.8 1.7 1.8 1.7h20.4c1 0 1.8-.8 1.8-1.7V1.7C24 .8 23.2 0 22.2 0z"/></svg>;
}

/** The title block of every sign-in step, as on spacery.dev's sign-in card: a large bold heading and a line under it. */
export function AuthHeading({ title, children, className }: { title: ReactNode; children?: ReactNode; className?: string }) {
  return <div className={cn("mt-7", className)}>
    <h1 className="text-[clamp(30px,5vw,40px)] leading-[1.08] font-bold tracking-[-0.025em] text-balance [overflow-wrap:anywhere]">{title}</h1>
    {children && <p className="mt-4 text-[15px] leading-relaxed text-pretty text-neutral-600">{children}</p>}
  </div>;
}

/** An error kept next to the form it belongs to, ruled in red on the left like spacery.dev's. */
export function FormError({ children, className }: { children: ReactNode; className?: string }) {
  return <Alert variant="destructive" className={cn("rounded-none border-0 border-l-[3px] border-l-brand bg-[#f1f0ee] text-ink animate-in fade-in slide-in-from-top-1 duration-200 [&>svg]:text-brand *:data-[slot=alert-description]:text-ink", className)}>
    <CircleAlert aria-hidden="true" /><AlertDescription>{children}</AlertDescription>
  </Alert>;
}

/** A status line next to a form ("we sent a link"), ruled in ink on the left. */
export function FormNote({ children, icon, className }: { children: ReactNode; icon?: ReactNode; className?: string }) {
  return <Alert role="status" className={cn("rounded-none border-0 border-l-[3px] border-l-ink bg-[#f1f0ee] animate-in fade-in slide-in-from-top-1 duration-200", className)}>
    {icon ?? <MailCheck aria-hidden="true" />}<AlertDescription className="text-ink">{children}</AlertDescription>
  </Alert>;
}

/** The arrow on a form's main button, which nudges forward on hover. */
export function Arrow() {
  return <ArrowRight aria-hidden="true" className="transition-transform duration-200 group-hover/button:translate-x-0.5" />;
}

/** The form's main button: spacery.dev's red bar, its label on the left and the arrow on the right. */
export function SubmitButton({ className, ...props }: ComponentProps<typeof Button>) {
  return <Button variant="brand" size="lg" className={cn("group/button h-[46px] w-full justify-between px-5 text-[15px] font-bold has-[>svg]:px-5", className)} {...props} />;
}

/** A password field with spacery.dev's Show and Hide switch. */
export function PasswordInput(props: Omit<ComponentProps<typeof InputGroupInput>, "type">) {
  const [shown, setShown] = useState(false);
  return <InputGroup>
    <InputGroupInput {...props} type={shown ? "text" : "password"} />
    <InputGroupAddon align="inline-end" className="pr-1.5">
      <InputGroupButton type="button" size="sm" className="h-8 w-14 rounded-none font-bold text-ink" aria-label={shown ? "Hide password" : "Show password"} aria-pressed={shown}
        onClick={() => setShown(!shown)}>{shown ? "Hide" : "Show"}</InputGroupButton>
    </InputGroupAddon>
  </InputGroup>;
}

/** The links under a sign-in form ("New here? Sign up →"), under a hairline. */
export function AuthSwitch({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("mt-6 border-t border-hairline pt-5 text-sm text-ink [&_a]:font-bold [&_a]:whitespace-nowrap [&_a]:underline [&_a]:underline-offset-[3px] [&_a]:transition-colors [&_a:hover]:text-brand [&_button]:font-bold", className)}>{children}</p>;
}

// Apps that open links in their own browser. Google refuses to sign anyone in from these
// (its "disallowed_useragent" error), so the page says so and offers email instead.
const inAppBrowsers: [RegExp, string][] = [[/Instagram/, "Instagram"], [/FBAN|FBAV|FB_IAB/, "Facebook"], [/LinkedInApp/, "LinkedIn"],
  [/\bLine\//, "LINE"], [/musical_ly|BytedanceWebview|TikTok/i, "TikTok"], [/Snapchat/, "Snapchat"], [/Pinterest/, "Pinterest"], [/; wv\)/, ""]];

export default function AccountAuth({ mode: initialMode, providers: allProviders, passwordEnabled, returnPath, error: errorCode, brand, buildPreview, plan }:
  { mode: "login" | "signup"; providers: Provider[]; passwordEnabled: boolean; returnPath: string; error?: string; brand: string; buildPreview?: AuthBuildPreview | null;
    /** The plan picked on the pricing page, paid for after this step. */ plan?: { name: string; price: string } | null }) {
  const [mode, setMode] = useState<"login" | "signup" | "forgot">(initialMode);
  const [error, setError] = useState(errorCode ? errors[errorCode] ?? errors.failed : "");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [inApp, setInApp] = useState<string | null>(null);
  useEffect(() => {
    const match = inAppBrowsers.find(([pattern]) => pattern.test(navigator.userAgent));
    if (match) setInApp(match[1]);
  }, []);
  const googleBlocked = inApp !== null && passwordEnabled && allProviders.some(provider => provider.id === "google");
  const providers = googleBlocked ? allProviders.filter(provider => provider.id !== "google") : allProviders;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true); setError(""); setMessage("");
    try {
      if (mode === "forgot") {
        await accountRequest("/api/account/password/forgot", { email: form.get("email") });
        setMessage("If an account uses that address, we sent a link to reset its password.");
        setBusy(false);
        return;
      }
      await accountRequest(mode === "signup" ? "/api/account/signup" : "/api/account/login",
        { email: form.get("email"), password: form.get("password"), ...(mode === "signup" ? { name: form.get("name") } : {}) });
      googleEvent(mode === "signup" ? "sign_up" : "login", { method: "email" });
      window.location.assign(returnPath);
    } catch (failure) { setError((failure as Error).message); setBusy(false); }
  }
  const next = returnPath === "/account" ? "" : `?next=${encodeURIComponent(returnPath)}`;
  const building = returnPath.startsWith("/account/tours/new");
  // spacery.dev's wording: "Make room for your spaces." to sign up, "Welcome back." to log in.
  const heading = mode === "signup" ? (plan || building ? "Create your account." : "Make room for your spaces.") : mode === "forgot" ? "Reset your password." : "Welcome back.";
  const lede = mode === "signup" ? plan ? `Then pay for ${plan.name} on a secure checkout page and start building.` : building ? "Then build a guided tour or a scavenger hunt from a few words, or with your own agent." : `Create your ${brand} account. Add a space, upload your capture, and we host it.`
    : mode === "forgot" ? "We will email you a link to choose a new password." : plan ? `Log in to continue to ${plan.name}.` : building ? "Log in to open the 3D builder for this space." : `Log in to your ${brand} account.`;
  const label = mode === "signup" ? "Create account" : mode === "forgot" ? "Send reset link" : "Log in";
  const leave = (to: "login" | "forgot") => { setMode(to); setError(""); setMessage(""); };
  return <AuthShell brand={brand} code={mode === "signup" ? "01" : mode === "forgot" ? "03" : "02"}>
    <AuthHeading title={heading}>{lede}</AuthHeading>
    <div className="mt-7 flex flex-col gap-5">
      {plan && mode !== "forgot" && <Item variant="outline" className="border-hairline bg-[#f1f0ee] animate-in fade-in slide-in-from-bottom-1 duration-300">
        <ItemMedia variant="icon" className="rounded-none border-hairline bg-white"><CreditCard aria-hidden="true" /></ItemMedia>
        <ItemContent className="min-w-0">
          <span className="pixel-label text-brand">Your plan</span>
          <ItemTitle className="mt-1 w-full truncate"><strong className="truncate font-bold">{plan.name}, {plan.price}</strong></ItemTitle>
          <ItemDescription className="line-clamp-none text-neutral-600">You pay on a secure checkout page after this step, and can cancel any time.</ItemDescription>
        </ItemContent>
      </Item>}
      {buildPreview && mode !== "forgot" && <Item variant="outline" className="flex-nowrap border-hairline bg-[#f1f0ee] p-3 animate-in fade-in slide-in-from-bottom-1 duration-300">
        <ItemMedia variant="image" className="h-14 w-20 rounded-none border border-hairline">
          <img src={buildPreview.thumbnail} alt="" width={160} height={106} />
        </ItemMedia>
        <ItemContent className="min-w-0 gap-0.5">
          <span className="pixel-label text-brand">{buildPreview.kind === "hunt" ? "Scavenger hunt · Free to build" : "Guided tour · Free to build"}</span>
          <ItemTitle className="mt-1 w-full"><strong className="truncate font-bold">{buildPreview.title}</strong></ItemTitle>
          <span className="text-xs text-neutral-600">{buildPreview.nodeCount > 1 ? `${buildPreview.nodeCount} 3D viewpoints ready` : "3D space ready in the builder"}</span>
        </ItemContent>
      </Item>}
      {mode !== "forgot" && googleBlocked && <FormNote icon={<Smartphone aria-hidden="true" />}>Google sign-in does not work inside {inApp ? `the ${inApp} app` : "this app"}. Use your email below, or open this page in Safari or Chrome.</FormNote>}
      {mode !== "forgot" && providers.length > 0 && <div className="grid gap-2">
        {providers.map(provider => <Button key={provider.id} asChild variant="outline" size="lg" className="h-[46px] w-full justify-center gap-3 border-neutral-500 bg-white text-[15px] text-ink shadow-none transition-colors hover:bg-[#f1f0ee]">
          <a href={`/api/auth/${provider.id}${next}`}><ProviderIcon id={provider.id} /><span>{`Continue with ${provider.label}`}</span></a>
        </Button>)}
      </div>}
      {mode !== "forgot" && providers.length > 0 && passwordEnabled && <FieldSeparator className="my-0 *:data-[slot=field-separator-content]:bg-white">or with email</FieldSeparator>}
      {passwordEnabled && <form onSubmit={submit} aria-busy={busy}>
        <FieldGroup className="gap-5">
          {mode === "signup" && <Field className="gap-2">
            <FieldLabel htmlFor="name">Name</FieldLabel>
            <Input id="name" name="name" autoComplete="name" maxLength={120} disabled={busy} />
          </Field>}
          <Field className="gap-2">
            <FieldLabel htmlFor="email">Email</FieldLabel>
            <Input id="email" name="email" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} required maxLength={254} disabled={busy} />
          </Field>
          {mode !== "forgot" && <Field className="gap-2">
            <div className="flex items-center gap-2">
              <FieldLabel htmlFor="password">Password</FieldLabel>
              {mode === "login" && <button type="button" className="ml-auto rounded-sm text-[13px] text-neutral-600 underline-offset-[3px] outline-none transition-colors hover:text-brand hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
                onClick={() => leave("forgot")}>Forgot password?</button>}
            </div>
            <PasswordInput id="password" name="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} required minLength={mode === "signup" ? 8 : undefined} maxLength={256}
              aria-describedby={mode === "signup" ? "password-help" : undefined} disabled={busy} />
            {mode === "signup" && <FieldDescription id="password-help" className="text-xs text-neutral-600">Use at least 8 characters.</FieldDescription>}
          </Field>}
          {error && <FormError>{error}</FormError>}
          {message && <FormNote>{message}</FormNote>}
          <SubmitButton disabled={busy} type="submit">
            {busy ? <><span>{mode === "signup" ? "Creating account…" : mode === "forgot" ? "Sending…" : "Logging in…"}</span><Spinner aria-hidden="true" /></> : <>{label}<Arrow /></>}
          </SubmitButton>
        </FieldGroup>
      </form>}
      {!passwordEnabled && error && <FormError>{error}</FormError>}
    </div>
    <AuthSwitch>
      {mode === "login" ? <>New to {brand}? <a href={`/account/signup${next}`}>Sign up →</a></>
        : mode === "signup" ? <>Already have an account? <a href={`/account/login${next}`}>Log in →</a></>
        : <button type="button" className="group inline-flex items-center gap-1 rounded-sm text-ink underline underline-offset-[3px] outline-none transition-colors hover:text-brand focus-visible:ring-[3px] focus-visible:ring-ring/50"
          onClick={() => leave("login")}><ChevronLeft aria-hidden="true" className="size-4 transition-transform group-hover:-translate-x-0.5" />Back to log in</button>}
    </AuthSwitch>
    <p className="mt-3 text-xs text-pretty text-neutral-600 [&_a]:underline [&_a]:underline-offset-[3px] [&_a:hover]:text-brand">By continuing you agree to the <a href="/terms">terms</a> and <a href="/privacy">privacy policy</a>.</p>
  </AuthShell>;
}

export function ResetPassword({ token, brand }: { token: string; brand: string }) {
  const [error, setError] = useState(token ? "" : "This link is incomplete. Request a new one.");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (form.get("password") !== form.get("confirm")) { setError("Passwords do not match."); return; }
    setBusy(true); setError("");
    try {
      await accountRequest("/api/account/password/reset", { token, password: form.get("password") });
      window.location.assign("/account");
    } catch (failure) { setError((failure as Error).message); setBusy(false); }
  }
  return <AuthShell brand={brand} code="04">
    <AuthHeading title="Choose a new password.">Other sessions are signed out when you save.</AuthHeading>
    <form className="mt-7" onSubmit={submit} aria-busy={busy}>
      <FieldGroup className="gap-5">
        <Field className="gap-2">
          <FieldLabel htmlFor="password">New password</FieldLabel>
          <PasswordInput id="password" name="password" autoComplete="new-password" required minLength={8} maxLength={256} disabled={busy} />
        </Field>
        <Field className="gap-2">
          <FieldLabel htmlFor="confirm">Confirm password</FieldLabel>
          <PasswordInput id="confirm" name="confirm" autoComplete="new-password" required minLength={8} maxLength={256} disabled={busy} />
        </Field>
        {error && <FormError>{error}</FormError>}
        <SubmitButton disabled={busy || !token} type="submit">
          {busy ? <><span>Saving…</span><Spinner aria-hidden="true" /></> : <>Save password<Arrow /></>}
        </SubmitButton>
      </FieldGroup>
    </form>
    <AuthSwitch><a href="/account/login">Back to log in →</a></AuthSwitch>
  </AuthShell>;
}

export function ConfirmEmail({ token, brand }: { token: string; brand: string }) {
  const [error, setError] = useState(token ? "" : "This link is incomplete. Sign in to send a new one.");
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  async function confirm() {
    setBusy(true); setError("");
    try { await accountRequest("/api/account/verify", { token }); setConfirmed(true); }
    catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  return <AuthShell brand={brand} code="05">
    {confirmed && <span className="mt-7 grid size-12 place-items-center bg-success/10 text-success animate-pop" aria-hidden="true"><MailCheck className="size-6" /></span>}
    <AuthHeading title={confirmed ? "Email address confirmed." : "Confirm your email address."}>
      {confirmed ? "You can now add spaces to your account." : "Confirm that this address belongs to your account."}
    </AuthHeading>
    <div className="mt-7 flex flex-col gap-5">
      {error && <FormError>{error}</FormError>}
      {confirmed ? <SubmitButton asChild><a href="/account">Continue to your spaces<Arrow /></a></SubmitButton>
        : <SubmitButton type="button" disabled={busy || !token} onClick={confirm}>
          {busy ? <><span>Confirming…</span><Spinner aria-hidden="true" /></> : <>Confirm email address<Arrow /></>}
        </SubmitButton>}
    </div>
    {!confirmed && <AuthSwitch><a href="/account">Go to your spaces →</a></AuthSwitch>}
  </AuthShell>;
}

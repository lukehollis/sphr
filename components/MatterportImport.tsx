"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowRight, CreditCard, FileUp, Info, Link2, Plus } from "lucide-react";
import { accountRequest } from "./AccountAuth";
import { track } from "./Analytics";
import { accountNav, Callout, ConfirmAction, Feedback, legalLinks, Section } from "./AccountDashboard";
import SiteHeader from "./site/SiteHeader";
import { SiteFooter, StatusMark } from "./site/Chrome";
import { PageHeader, SiteMain, SiteShell } from "./site/Page";
import { getJson } from "./uploads";
import { readMatterportList } from "@/lib/matterport-link";
import type { AccountView } from "@/lib/server/customer-spaces";
import type { ImportSummary, ImportView } from "@/lib/server/imports";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

/*
 * Bringing over many Matterport spaces at once: a page that takes a pasted list of links or a CSV file of them,
 * and a page per list that follows every space as it comes over (lib/server/imports.ts holds the queue).
 */

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
// Server and browser render the same text: times are given in UTC.
const when = (iso: string) => `${new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC" })} UTC`;
const dayOf = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
const arrow = <ArrowRight aria-hidden="true" className="transition-transform duration-200 group-hover/button:translate-x-0.5" />;

/** The form: links pasted or read from a CSV file, counted as they are typed, and the owner's permission once for all of them. */
export function ImportStart({ brand, account, imports, maxLinks, daily, hint }: { brand: string; account: AccountView; imports: ImportSummary[]; maxLinks: number;
  daily: number; hint?: string }) {
  const [text, setText] = useState("");
  const [file, setFile] = useState("");
  const [allowed, setAllowed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const list = useMemo(() => readMatterportList(text), [text]);
  const count = list.links.length;
  const tooMany = count > maxLinks;

  async function choose(files: FileList | null) {
    const chosen = files?.[0];
    if (!chosen) return;
    if (chosen.size > 2e6) { setError("That file is larger than a list of links would be. Choose a CSV or text file that lists your Matterport links."); return; }
    const content = await chosen.text();
    setText(content); setFile(chosen.name); setError("");
    track("import_file_chosen", { links: readMatterportList(content).links.length });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      const result = await accountRequest("/api/account/imports", { links: list.links, permission: true });
      track("import_started", { links: count });
      window.location.assign(`/account/import/${result.import.id}`);
    } catch (failure) {
      track("import_refused", { message: (failure as Error).message.slice(0, 120) });
      setError((failure as Error).message);
      setBusy(false);
    }
  }

  const found = !text.trim() ? "" : [count ? `${plural(count, "Matterport space")} found.` : "No Matterport links found yet.",
    list.repeated ? `${plural(list.repeated, "link")} listed twice, kept once.` : "",
    list.unreadable ? `${plural(list.unreadable, "line")} without a Matterport link left out.` : "",
    tooMany ? `A list brings over up to ${maxLinks} spaces, so split this one.` : ""].filter(Boolean).join(" ");

  return <SiteShell>
    <SiteHeader brand={brand} nav={accountNav(account, "space")} account={account.email} signOut="account" />
    <SiteMain>
      <PageHeader crumbs={[{ href: "/account", label: "Your spaces" }, { label: "Matterport spaces" }]} title="Bring over your Matterport spaces"
        description="Paste the links to your Matterport spaces, one per line, or choose a CSV file that lists them. Each space comes over as a tour of its 360 photos, with where each was taken, the dollhouse and its tags. No E57 needed." />
      <form className="grid max-w-3xl gap-6 animate-rise" onSubmit={submit}>
        <Field className="gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <FieldLabel htmlFor="import-links">Links</FieldLabel>
            <Button type="button" variant="outline" size="sm" onClick={() => picker.current?.click()}>
              <FileUp aria-hidden="true" />{file ? `From ${file}. Choose another file` : "Choose a CSV file"}</Button>
          </div>
          <Textarea id="import-links" rows={10} spellCheck={false} autoComplete="off" value={text}
            className="min-h-56 font-mono text-[13px] leading-relaxed whitespace-pre [overflow-wrap:normal] max-md:text-base"
            placeholder={"https://my.matterport.com/show/?m=…\nhttps://my.matterport.com/show/?m=…"} onChange={event => { setText(event.target.value); setFile(""); }} />
          <input ref={picker} type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" hidden onChange={event => { void choose(event.target.files); event.target.value = ""; }} />
          <FieldDescription role="status" aria-live="polite" className={cn(count > 0 && !tooMany && "text-foreground", tooMany && "text-destructive")}>
            {found || "A CSV file can have the links in any column. A column named title or name gives each space its title, and otherwise each keeps its name from Matterport."}</FieldDescription>
        </Field>
        <div className="flex items-start gap-2.5">
          <Checkbox id="import-permission" className="mt-0.5" checked={allowed} onCheckedChange={checked => setAllowed(checked === true)} />
          <Label htmlFor="import-permission" className="leading-snug font-normal">I own these spaces or have their owners&apos; permission</Label>
        </div>
        <p className="flex max-w-2xl items-start gap-2.5 text-sm text-pretty text-muted-foreground"><Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>They come over one at a time, up to {daily} a day, so a long list takes a few days. Each appears in your spaces as it is ready, and one page follows them all.{hint ? ` ${hint}` : ""}</span></p>
        <Feedback error={error} className="mb-0" />
        <div>
          <Button type="submit" variant="brand" size="lg" className="group/button max-sm:w-full" disabled={busy || !allowed || !count || tooMany}>
            {busy ? <><Spinner aria-hidden="true" />Checking the links…</> : <>{count ? `Bring over ${plural(count, "space")}` : "Bring them over"}{arrow}</>}</Button>
        </div>
      </form>

      {imports.length > 0 && <Section id="import-lists" title="Your lists">
        <Card className="gap-0 overflow-hidden py-0">
          <ul className="divide-y" aria-labelledby="import-lists">
            {imports.map((item, index) => <li key={item.id} className="animate-rise" style={{ animationDelay: `${Math.min(index, 10) * 30}ms` }}>
              <a href={`/account/import/${item.id}`} className="group flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3.5 text-sm outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/50">
                <span className="grid size-9 shrink-0 place-items-center rounded-md border bg-muted/50 text-muted-foreground" aria-hidden="true"><Link2 className="size-4" /></span>
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <strong className="font-semibold underline-offset-4 group-hover:underline">{plural(item.total, "Matterport space")}</strong>
                  <span className="text-muted-foreground">Added {dayOf(item.created)}</span>
                </span>
                <span className="text-muted-foreground tabular-nums">{item.finished ? `${item.ready} ready${item.failed ? `, ${item.failed} need attention` : ""}`
                  : `${item.ready} ready, ${item.working + item.waiting} on the way`}</span>
                <ArrowRight aria-hidden="true" className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </a>
            </li>)}
          </ul>
        </Card>
      </Section>}
    </SiteMain>
    <SiteFooter brand={brand} links={legalLinks} />
  </SiteShell>;
}

type Item = ImportView["items"][number];

/** What one link is doing, in a few words. */
function itemLine(item: Item, view: ImportView) {
  const blocker = view.blocker;
  if (item.status === "checking") return "Checking the link with Matterport";
  if (item.status === "waiting") {
    if (item.space?.status === "unpaid") return "Waits for payment";
    if (blocker?.kind === "payment") return "Waits for hosting to start";
    if (blocker?.kind === "plan") return "Waits for room in your plan";
    if (blocker?.kind === "limit") return "Waits for room in your account";
    if (blocker?.kind === "billing") return "Waits a minute for billing";
    if (item.after) return `Starts after ${when(item.after)}`;
    return item.ahead ? `${plural(item.ahead, "space")} ahead of it` : "Next to come over";
  }
  if (item.status === "queued") return "In line for processing";
  if (item.status === "processing") return item.space?.progress ?? "Coming over now";
  if (item.status === "ready") return item.space?.preview ? "Ready as your free preview, private to you" : item.space?.public ? "Ready and public" : "Ready, private until you share it";
  if (item.status === "failed") return item.space?.message ?? "Needs attention";
  if (item.status === "refused") return item.reason ?? "Left out";
  if (item.status === "skipped") return "Taken off the list";
  return "Deleted from your spaces";
}

const marks: Record<string, [string, string]> = {
  checking: ["waiting", "Checking"], waiting: ["waiting", "Waiting"], queued: ["queued", "Submitted"], processing: ["processing", "Coming over"],
  ready: ["ready", "Ready"], failed: ["failed", "Needs attention"], refused: ["offline", "Left out"], skipped: ["offline", "Taken off"], deleted: ["offline", "Deleted"]
};

/** What holds the list back, and the one thing to do about it when there is one. */
function Holdup({ view }: { view: ImportView }) {
  const blocker = view.blocker;
  const waiting = view.counts.waiting;
  const preview = view.items.find(item => item.space?.preview && item.status !== "waiting");
  const plan = `/account/plan?import=${view.id}`;
  if (!waiting || view.finished) return null;
  if (blocker?.kind === "payment") return <Callout role="status" tone="brand" icon={<CreditCard />} className="mb-6"
    action={<Button asChild variant="brand" className="group/button"><a href={plan}>Start hosting{arrow}</a></Button>}>
    <p>{preview ? `Your free preview of ${preview.title} comes over first. Start hosting to bring over the other ${plural(waiting, "space")}.`
      : `Start hosting to bring over ${waiting === 1 ? "this space" : `these ${waiting} spaces`}. They come over as soon as payment goes through.`}</p>
  </Callout>;
  if (blocker?.kind === "plan") return <Callout role="status" tone="brand" icon={<CreditCard />} className="mb-6"
    action={<Button asChild variant="brand" className="group/button"><a href={plan}>Change plan{arrow}</a></Button>}>
    <p>Your plan covers {plural(blocker.spaces, "space")} and all of them are in use. Change plans to bring over the other {plural(waiting, "space")}.</p>
  </Callout>;
  if (blocker?.kind === "limit") return <Feedback error={blocker.message} />;
  if (blocker?.kind === "billing") return <Feedback message="Billing could not be updated, so the next space waits. We try again every minute." />;
  if (blocker?.kind === "daily") return <Feedback message={`Up to ${view.daily} spaces start each day, so the next one starts after ${blocker.until ? when(blocker.until) : "a day"}. The rest keep their place, and you can close this page.`} />;
  return <Feedback message={`Spaces come over one at a time, up to ${view.daily} a day. You can close this page, and we will email you once all of them are here.`} />;
}

/** One list: every link with what it became or what it waits for, updated every few seconds until the list is done. */
export function ImportProgress({ brand, account, initial, notice }: { brand: string; account: AccountView; initial: ImportView; notice?: string }) {
  const [view, setView] = useState(initial);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const done = Boolean(view.finished);
  useEffect(() => {
    if (done) return;
    const timer = setInterval(async () => {
      const result = await getJson(`/api/account/imports/${view.id}`).catch(() => undefined);
      if (result?.import) setView(result.import);
    }, 5000);
    return () => clearInterval(timer);
  }, [done, view.id]);

  async function act(key: string, body: object) {
    setBusy(key); setError("");
    try { setView((await accountRequest(`/api/account/imports/${view.id}`, body)).import); }
    catch (failure) { setError((failure as Error).message); }
    finally { setBusy(""); }
  }
  function stop() {
    track("import_stopped", { waiting: view.counts.waiting });
    void act("stop", { action: "stop" });
  }

  const { counts } = view;
  const coming = counts.total - counts.refused - counts.skipped;
  const settled = counts.ready + counts.failed + counts.deleted;
  const stats: [string, number][] = [["Ready", counts.ready], ["Coming over", counts.working], ["Waiting", counts.waiting], ["Need attention", counts.failed],
    ...(counts.refused + counts.skipped > 0 ? [["Left out", counts.refused + counts.skipped] as [string, number]] : [])];
  return <SiteShell>
    <SiteHeader brand={brand} nav={accountNav(account, "space")} account={account.email} signOut="account" />
    <SiteMain>
      <PageHeader crumbs={[{ href: "/account", label: "Your spaces" }, { href: "/account/import", label: "Matterport spaces" }, { label: `Added ${dayOf(view.created)}` }]}
        title={done ? "Your Matterport spaces are here" : `Bringing over ${plural(coming, "Matterport space")}`} />
      <Feedback message={notice} error={error} />
      <Holdup view={view} />
      <dl className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(140px,1fr))]">
        {stats.map(([label, value], index) => <Card key={label} className="animate-rise gap-1 px-4 py-4" style={{ animationDelay: `${60 + index * 40}ms` }}>
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd key={value} className="text-2xl font-bold tracking-tight tabular-nums animate-in fade-in">{value}</dd>
        </Card>)}
      </dl>
      {coming > 0 && <Progress value={Math.round(settled / coming * 100)} aria-label="Spaces brought over" className="mb-8 h-1.5" />}

      <Card className="gap-0 overflow-hidden py-0">
        <ul className="divide-y" aria-label="Matterport spaces">
          {view.items.map((item, index) => {
            const [mark, label] = marks[item.status] ?? ["offline", item.status];
            const quiet = item.status === "refused" || item.status === "skipped" || item.status === "deleted";
            return <li key={item.id} className="grid animate-rise items-center gap-x-4 gap-y-2 px-4 py-3.5 text-sm md:grid-cols-[minmax(0,1.3fr)_140px_minmax(0,1.5fr)_auto]"
              style={{ animationDelay: `${Math.min(index, 12) * 25}ms` }}>
              <span className="grid min-w-0 gap-0.5">
                {item.space ? <a className="font-semibold underline-offset-4 [overflow-wrap:anywhere] hover:underline" href={`/account/spaces/${item.space.id}`}>{item.title}</a>
                  : <strong className="font-semibold [overflow-wrap:anywhere]">{item.title}</strong>}
                <small className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{item.url}{item.sweeps ? `, ${plural(item.sweeps, "scan point")}` : ""}</small>
              </span>
              <StatusMark status={mark} label={label} className="w-fit" />
              <span className={cn("text-pretty [overflow-wrap:anywhere]", quiet ? "text-muted-foreground" : "line-clamp-3 text-foreground/90")}>{itemLine(item, view)}</span>
              <span className="flex flex-wrap gap-2 empty:hidden md:justify-end">
                {item.space?.path && <Button asChild variant="outline" size="sm"><a href={item.space.path}>Open</a></Button>}
                {(item.status === "checking" || (item.status === "waiting" && !item.space)) && <Button type="button" variant="ghost" size="sm" disabled={Boolean(busy)}
                  onClick={() => void act(item.id, { action: "skip", item: item.id })}>{busy === item.id ? <><Spinner aria-hidden="true" />Taking off…</> : "Take off the list"}</Button>}
              </span>
            </li>;
          })}
        </ul>
      </Card>
      <div className="mt-6 flex flex-wrap items-center gap-2">
        <Button asChild variant="outline"><a href="/account/import"><Plus aria-hidden="true" />Add another list</a></Button>
        {counts.waiting > 0 && !done && <ConfirmAction title="Stop the rest?" destructive action="Stop the rest" onConfirm={stop}
          description={`Take the ${plural(view.counts.waiting, "space")} still waiting off this list? Spaces already made stay.`}
          trigger={<Button type="button" variant="ghost" disabled={Boolean(busy)}>{busy === "stop" ? <><Spinner aria-hidden="true" />Stopping…</> : "Stop the rest"}</Button>} />}
      </div>
    </SiteMain>
    <SiteFooter brand={brand} links={legalLinks} />
  </SiteShell>;
}

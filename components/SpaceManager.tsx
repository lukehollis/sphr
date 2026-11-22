"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, ArrowUpRight, Check, CircleAlert, CircleCheck, Download, Globe, Link2, Lock, Pencil, Plus, Route, Sparkles, Trash2, TriangleAlert, Upload } from "lucide-react";
import { toast } from "sonner";
import { accountRequest } from "./AccountAuth";
import { googleEvent, track } from "./Analytics";
import { accountNav, Callout, legalLinks, spaceStatus } from "./AccountDashboard";
import SiteHeader from "./site/SiteHeader";
import { SectionHeader, SiteFooter, StatusMark } from "./site/Chrome";
import { PageHeader, SiteMain, SiteShell } from "./site/Page";
import UploadModal, { batchActive, useUploadBatches } from "./UploadModal";
import { fileIcon, getJson } from "./uploads";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger
} from "@/components/ui/alert-dialog";
import { AspectRatio } from "@/components/ui/aspect-ratio";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { formatBytes } from "@/lib/bytes";
import { formatMoney, formatPeriod } from "@/lib/price";
import { cn } from "@/lib/utils";
import type { Plan } from "@/lib/server/billing";
import type { AccountView, SpaceView } from "@/lib/server/customer-spaces";

const describe: Record<string, string> = {
  unpaid: "Complete payment to start uploading.",
  draft: "Add your capture files and processing starts on its own once they are uploaded.",
  queued: "Submitted. An agent will start on your files shortly, and this page updates as it works.",
  processing: "An agent is processing your files. This page updates as it works, and we will email you when the space is ready.",
  ready: "Your space is hosted.",
  failed: "Processing could not finish. Add or replace files, then submit again."
};

/** The same, for a space made from a Matterport link. */
const describeLink: Record<string, string> = {
  ...describe,
  unpaid: "Complete payment to bring over your Matterport space.",
  draft: "Ready to bring over your Matterport space. Start processing below.",
  queued: "Submitted. An agent will start bringing over your Matterport space shortly, and this page updates as it works.",
  processing: "An agent is bringing over your Matterport space. This page updates as it works, and we will email you when the space is ready.",
  failed: "Processing could not finish. Check that the Matterport space is public or unlisted, then submit again."
};

/** A date without a time zone surprise: the preview's last day, as the server sees it. */
export const previewDate = (iso: string | null) => iso ? new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" }) : "";
const days = (count: number) => `${count} ${count === 1 ? "day" : "days"}`;

const arrow = <ArrowRight aria-hidden="true" className="transition-transform duration-200 group-hover/button:translate-x-0.5" />;

/**
 * The result screen of a free preview: the space is ready and private, and hosting publishes it or keeps it.
 * One button opens Checkout on pay as you go and returns here; the plans are one link away.
 */
export function PublishGate({ space, plans, surface = "space" }: { space: SpaceView; plans: Plan[]; surface?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const preview = space.preview!;
  const perSpace = plans.find(plan => plan.spaces === null);
  const price = perSpace && `${formatMoney(perSpace.amount, perSpace.currency)} ${formatPeriod(perSpace.interval, perSpace.intervalCount)}`;
  useEffect(() => { track("publish_gate_shown", { surface, left: preview.daysLeft ?? 0 }); }, [surface, preview.daysLeft]);
  async function host() {
    setBusy(true); setError("");
    track("checkout_opened", { plan: perSpace?.id ?? "", from: "preview" });
    try {
      const result = await accountRequest("/api/account/billing/checkout", { space: space.id, ...(perSpace ? { plan: perSpace.id } : {}) });
      // Without a link, a payment made earlier was just applied.
      window.location.assign(result.url ?? `/account/spaces/${space.id}`);
    } catch (failure) { setError((failure as Error).message); setBusy(false); }
  }
  return <section className="mb-8 grid animate-rise gap-4 rounded-xl border bg-card p-5 text-card-foreground shadow-sm sm:p-6" aria-labelledby="publish-gate-title">
    <div className="flex items-center gap-3">
      <span className="grid size-9 shrink-0 animate-pop place-items-center rounded-full bg-primary text-primary-foreground [animation-delay:200ms]" aria-hidden="true"><Sparkles className="size-4" /></span>
      <h2 id="publish-gate-title" className="text-lg font-semibold tracking-tight">Your preview is ready</h2>
    </div>
    <p className="max-w-[72ch] text-sm leading-relaxed text-pretty text-muted-foreground">Only you can open it, until {previewDate(preview.until)} ({days(preview.daysLeft ?? 0)} left). Start hosting to make it public with a link you can share and an embed
      for your own site, or to keep it after that date. Hosting also lets you build tours and scavenger hunts on it. It is the same space and the same link either way.</p>
    {error && <Alert variant="destructive" className="animate-in fade-in slide-in-from-top-1"><CircleAlert aria-hidden="true" /><AlertDescription>{error}</AlertDescription></Alert>}
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" className="group/button" disabled={busy} onClick={() => void host()}>
        {busy && <Spinner aria-hidden="true" />}{busy ? "Opening payment…" : price ? `Host it for ${price}` : "Start hosting"}{!busy && arrow}</Button>
      <Button asChild variant="ghost"><a href={`/account/plan?space=${space.id}`}>See all plans</a></Button>
    </div>
    {price && <p className="text-xs text-muted-foreground">Pay as you go is billed for each space and you can cancel any time. You pay on Stripe's secure checkout page and come back here.</p>}
  </section>;
}

/** A card in the space page's side column. */
function AsideCard({ title, children, delay = 0 }: { title: string; children: ReactNode; delay?: number }) {
  return <Card className="animate-rise gap-3 py-5" style={{ animationDelay: `${delay}ms` }}>
    <CardHeader className="px-5"><CardTitle><h3 className="text-sm">{title}</h3></CardTitle></CardHeader>
    <CardContent className="grid gap-3 px-5 text-sm">{children}</CardContent>
  </Card>;
}

/** Removing an uploaded file, after a confirmation. */
function RemoveUpload({ name, onConfirm }: { name: string; onConfirm: () => void }) {
  return <AlertDialog>
    <AlertDialogTrigger asChild>
      <Button type="button" variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive">Remove</Button>
    </AlertDialogTrigger>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle className="[overflow-wrap:anywhere]">Remove {name}?</AlertDialogTitle>
        <AlertDialogDescription>The file is deleted from this space.</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>Keep it</AlertDialogCancel>
        <AlertDialogAction variant="destructive" onClick={onConfirm}>Remove</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}

export default function SpaceManager({ space: initial, account, brand, plans = [], notice, fromCheckout = false }: { space: SpaceView; account: AccountView; brand: string; plans?: Plan[];
  notice?: string; fromCheckout?: boolean }) {
  const [space, setSpace] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState(notice ?? "");
  const [modal, setModal] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [batchKey, setBatchKey] = useState<string | null>(null);
  const notes = useRef<HTMLTextAreaElement>(null);
  // A free preview is private to its owner, and usable until its window ends.
  const preview = space.hosted ? null : space.preview;
  const previewing = Boolean(preview?.open);
  const lapsed = Boolean(preview?.expired);
  const usable = space.hosted || previewing;
  const editable = ["draft", "failed", "ready"].includes(space.status) && usable;
  const complete = space.uploads.filter(upload => upload.status === "complete");
  // Uploads no page is sending any more: they are offered again or removed, not listed as uploading for good.
  const stalled = space.uploads.filter(upload => upload.stalled);

  const refresh = useCallback(async () => {
    const result = await getJson(`/api/account/spaces/${space.id}`).catch(() => undefined);
    if (result?.space) setSpace(result.space);
    return result?.space as SpaceView | undefined;
  }, [space.id]);
  const uploads = useUploadBatches(refresh);
  const batch = uploads.batches.find(item => item.key === batchKey);
  const uploading = uploads.batches.some(item => batchActive(item));

  // Paying from a preview returns here. Google Analytics counts the payment once per Checkout session; the server records it for the site's own numbers.
  useEffect(() => {
    const plan = account.subscription?.plan;
    if (fromCheckout && initial.hosted && plan) googleEvent("purchase", { transaction_id: new URLSearchParams(window.location.search).get("checkout") ?? "",
      currency: plan.currency.toUpperCase(), value: ((plan.amount ?? 0) * (plan.spaces ? 1 : account.subscription?.quantity ?? 1)) / 100 });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, on arrival from Checkout

  const waiting = space.status === "queued" || space.status === "processing";
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => { void refresh(); }, 5000);
    return () => clearInterval(timer);
  }, [waiting, refresh]);

  const openUploads = useCallback(() => {
    if (!editable || space.source) return;
    setBatchKey(key => uploads.batches.some(item => item.key === key && batchActive(item)) ? key : null);
    setModal(true);
  }, [editable, space.source, uploads.batches]);

  // Files dragged anywhere over the page open the sheet to receive them.
  useEffect(() => {
    const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes("Files");
    const enter = (event: DragEvent) => { if (hasFiles(event) && !modal) openUploads(); };
    const over = (event: DragEvent) => { if (hasFiles(event)) event.preventDefault(); };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", over);
    return () => { window.removeEventListener("dragenter", enter); window.removeEventListener("dragover", over); window.removeEventListener("drop", over); };
  }, [modal, openUploads]);

  // Confirmed in a dialog first.
  async function remove(id: string) {
    setError("");
    try { await accountRequest(`/api/account/uploads/${id}`, undefined, "DELETE"); await refresh(); }
    catch (failure) { setError((failure as Error).message); }
  }
  /** Removes every upload that stopped, so the space can start over or be processed with the files that arrived. */
  async function removeStalled() {
    setBusy(true); setError(""); setMessage("");
    try {
      for (const upload of stalled) await accountRequest(`/api/account/uploads/${upload.id}`, undefined, "DELETE");
      await refresh();
      setMessage(complete.length ? "The unfinished files are removed. You can process the rest or add files." : "The unfinished files are removed. Add your files to start over.");
    } catch (failure) { setError((failure as Error).message); await refresh(); }
    finally { setBusy(false); }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await accountRequest(`/api/account/spaces/${space.id}/submit`, { notes: notes.current?.value ?? "" });
      setSpace(result.space);
      toast.success("Processing started.");
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  async function patch(body: object, done: string) {
    setBusy(true); setError(""); setMessage("");
    try { const result = await accountRequest(`/api/account/spaces/${space.id}`, body, "PATCH"); setSpace(result.space); toast.success(done); }
    catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  const spent = space.previewed && !space.hosted && space.job ? " Your free preview is used up, so deleting it does not give you another." : "";
  // Confirmed in a dialog first.
  async function destroy() {
    setBusy(true); setError("");
    try { await accountRequest(`/api/account/spaces/${space.id}`, undefined, "DELETE"); window.location.assign("/account"); }
    catch (failure) { setError((failure as Error).message); setBusy(false); }
  }

  // A space that started as the free preview has no payment step before its files; payment comes after the preview.
  const link = space.source;
  const added = link ? "Link" : "Upload";
  const steps = [...(account.billing && !space.previewed ? ["Payment"] : []), added, "Processing", ...(space.previewed ? ["Preview"] : []), "Hosted"];
  const reached = space.status === "unpaid" ? "Payment" : ["draft", "failed"].includes(space.status) ? added
    : ["queued", "processing"].includes(space.status) ? "Processing" : space.previewed && !space.hosted ? "Preview" : "Hosted";
  const current = steps.indexOf(reached);
  const detail = previewing && space.status === "ready" ? `Your free preview is private. Only you can open it, until ${previewDate(preview!.until)}.`
    : previewing && space.status === "draft" ? link ? "This is your free preview. Start processing below to bring over your Matterport space. The result stays private to you."
      : "This is your free preview. Add your capture files and processing starts on its own once they are uploaded. The result stays private to you."
    : lapsed ? `Your free preview ended${preview!.until ? ` on ${previewDate(preview!.until)}` : ""}, so this space is offline. Start hosting to bring it back.`
    // A preview being processed is not offline: it reads like any space at that step.
    : space.hosted || space.status === "unpaid" || previewing ? (link ? describeLink : describe)[space.status] : "This space is offline because billing ended.";
  const status = spaceStatus(space);
  const gate = previewing && space.status === "ready" && space.scene ? <PublishGate space={space} plans={plans} /> : null;
  // A free preview is kept by hosting it, so it downloads once hosted.
  const downloadable = space.hosted || !space.previewed;
  async function downloadEverything() {
    const url = `/api/admin/scenes/${space.scene!.sceneId}/download`;
    setDownloading(true); setError(""); setMessage("");
    try {
      // Asked first, so a refusal shows here instead of as a failed download.
      const check = await fetch(url, { method: "HEAD", credentials: "same-origin", cache: "no-store" });
      if (!check.ok) throw new Error(check.status === 402 ? "Start hosting this space to download everything."
        : check.status === 401 ? "Sign in again to download this space."
        : check.status === 429 ? "Other downloads are still running. Try again when they finish."
        : "This space's files are unavailable right now. Try again in a few minutes.");
      const bytes = Number(check.headers.get("content-length"));
      window.location.assign(url);
      setMessage(bytes > 0 ? `Your download has started. It is ${formatBytes(bytes)}.` : "Your download has started.");
    } catch (failure) { setError((failure as Error).message); }
    finally { setDownloading(false); }
  }
  async function startPreview() {
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await accountRequest(`/api/account/spaces/${space.id}/preview`);
      setSpace(result.space);
      setMessage("Your free preview has started. Add your capture files below.");
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  const visibility = space.scene?.public ? "public" : "private";
  const runsHint = previewing && <FieldDescription>A free preview can be processed {preview!.runsLeft} more {preview!.runsLeft === 1 ? "time" : "times"}. Hosting lifts that.</FieldDescription>;
  const notesField = (placeholder: string) => <Field>
    <FieldLabel htmlFor="notes">Notes for processing <span className="font-normal text-muted-foreground">Optional</span></FieldLabel>
    <Textarea ref={notes} id="notes" name="notes" maxLength={2000} rows={3} defaultValue={space.notes ?? ""} placeholder={placeholder} className="min-h-20 bg-background" />
  </Field>;

  return <SiteShell>
    <SiteHeader brand={brand} nav={accountNav(account, "space")} account={account.email} signOut="account" />
    <SiteMain>
      <PageHeader crumbs={[{ href: "/account", label: "Your spaces" }, { label: space.title }]} title={space.title} className="mb-6"
        actions={<StatusMark status={status} label={status === "offline" ? "Offline" : previewing && status === "private" ? "Private preview" : link && status === "draft" ? "Ready to process" : undefined} />} />
      <div className="mb-8 animate-rise [animation-delay:60ms]">
        <ol className="grid gap-2" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }} aria-label="Progress">
          {steps.map((step, index) => {
            const done = index < current || (index === current && space.status === "ready");
            const now = index === current && !done;
            return <li key={step} className="grid min-w-0 gap-2" aria-current={index === current ? "step" : undefined}>
              <span className="relative block h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <span className={cn("absolute inset-0 origin-left rounded-full transition-transform duration-700 ease-out", done ? "bg-primary" : "bg-primary/60", done || now ? "scale-x-100" : "scale-x-0")} />
                {now && waiting && <span className="absolute inset-y-0 left-0 w-1/3 animate-shimmer bg-linear-to-r from-transparent via-white/70 to-transparent" />}
              </span>
              <span className={cn("flex min-w-0 items-center gap-1.5 text-xs max-sm:sr-only", now ? "font-medium text-foreground" : "text-muted-foreground")}>
                {done ? <Check aria-hidden="true" className="size-3.5 shrink-0 animate-pop text-success" /> : <span className="font-mono tabular-nums opacity-60" aria-hidden="true">{index + 1}</span>}
                <span className="truncate">{step}</span>
              </span>
            </li>;
          })}
        </ol>
        <p className="mt-2 text-xs text-muted-foreground sm:hidden" aria-hidden="true">Step {current + 1} of {steps.length}: <span className="font-medium text-foreground">{reached}</span></p>
      </div>
      <div className="empty:hidden mb-6 grid gap-3" aria-live="polite">
        {message && <Alert role="status" className="animate-in fade-in slide-in-from-top-1"><CircleCheck aria-hidden="true" className="text-success" /><AlertDescription className="text-foreground">{message}</AlertDescription></Alert>}
        {error && <Alert variant="destructive" className="animate-in fade-in slide-in-from-top-1"><CircleAlert aria-hidden="true" /><AlertDescription>{error}</AlertDescription></Alert>}
      </div>

      {gate}
      {lapsed && space.status !== "unpaid" && <Alert role="status" className="mb-8 border-amber-500/40 bg-amber-50/60">
        <CircleAlert aria-hidden="true" className="text-amber-600" />
        <AlertDescription className="flex flex-wrap items-center justify-between gap-3 text-foreground">
          <p>{detail}</p>
          <Button asChild size="sm" className="group/button"><a href={`/account/plan?space=${space.id}`}>Start hosting{arrow}</a></Button>
        </AlertDescription>
      </Alert>}

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          {space.scene && (usable || !space.previewed) && <section className="mb-10 animate-rise [animation-delay:90ms]" aria-labelledby="scene-heading">
            <SectionHeader title={<span id="scene-heading">{previewing ? "Private preview" : "Space"}</span>} />
            <a className="group relative block overflow-hidden rounded-xl border bg-muted shadow-xs outline-none transition-[transform,box-shadow] duration-200 ease-out hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-[3px] focus-visible:ring-ring/50"
              href={space.scene.path} target="_blank" rel="noreferrer" onClick={() => { if (previewing) track("preview_opened", { from: "space_page" }); }}>
              <AspectRatio ratio={3 / 2}>
                <img src={space.scene.thumbnail} alt="" width={960} height={640} className="size-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]" />
              </AspectRatio>
              <span className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-md bg-background/95 px-3 py-1.5 text-sm font-medium shadow-sm backdrop-blur-sm">
                {previewing ? "Open your preview" : "Open space"}
                <ArrowUpRight aria-hidden="true" className="size-4 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </span>
            </a>
          </section>}

          {link ? <section className="animate-rise [animation-delay:120ms]" aria-labelledby="files-heading">
            <SectionHeader title={<span id="files-heading">Matterport space</span>} />
            <a href={link.url} target="_blank" rel="noreferrer"
              className="group mb-6 flex items-center gap-3 rounded-xl border bg-card p-3 text-sm shadow-xs outline-none transition-colors hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50">
              <span className="grid size-9 shrink-0 place-items-center rounded-md border bg-muted/50 text-muted-foreground" aria-hidden="true"><Link2 className="size-4" /></span>
              <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{link.url}</span>
              <ArrowUpRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </a>
            {editable && <form className="grid max-w-2xl gap-4" onSubmit={submit}>
              {notesField("Anything we should know about the space")}
              <div><Button type="submit" className="group/button" disabled={busy}>{busy && <Spinner aria-hidden="true" />}{space.status === "ready" ? "Bring it over again" : "Start processing"}{!busy && arrow}</Button></div>
              {runsHint}
            </form>}
          </section>
          : <section className="animate-rise [animation-delay:120ms]" aria-labelledby="files-heading">
            <SectionHeader title={<span id="files-heading">Files</span>}>{space.uploads.length > 0 && <Badge variant="secondary" className="tabular-nums">{space.uploads.length}</Badge>}</SectionHeader>
            {editable && <div className="mb-4 flex flex-col items-start gap-3 rounded-xl border border-dashed bg-muted/30 p-4 transition-colors hover:border-muted-foreground/40 sm:flex-row sm:items-center sm:gap-4 sm:p-5">
              <span className="hidden size-10 shrink-0 place-items-center rounded-full border bg-background text-muted-foreground shadow-xs sm:grid" aria-hidden="true"><Upload className="size-4" /></span>
              <Button type="button" onClick={openUploads} className="shrink-0">{uploading ? <Spinner aria-hidden="true" /> : <Plus aria-hidden="true" />}{uploading ? "Show the upload" : "Add files"}</Button>
              <p className="text-sm text-pretty text-muted-foreground">Or drop files or a folder anywhere on this page. {previewing
                ? `A free preview holds up to ${preview!.files} files and ${formatBytes(preview!.bytes)}.` : `Up to ${formatBytes(account.maxSpaceBytes)} per space.`}</p>
            </div>}
            {stalled.length > 0 && !uploading && <Callout role="status" tone="warning" icon={<TriangleAlert />} className="mb-4"
              action={<div className="flex flex-col gap-2 sm:flex-row">
                {editable && <Button type="button" variant="outline" onClick={openUploads}>{stalled.length === 1 ? "Choose the file again" : "Choose the files again"}</Button>}
                <Button type="button" variant="ghost" disabled={busy} onClick={() => void removeStalled()}>{`Remove ${stalled.length === 1 ? "it" : "them"} and start over`}</Button>
              </div>}>
              <p>{`${stalled.length === 1 ? "1 file" : `${stalled.length} files`} started uploading on ${previewDate(stalled[0].created)} and never finished. `
                + `Choose the same ${stalled.length === 1 ? "file" : "files"} again and ${stalled.length === 1 ? "it carries" : "they carry"} on, or remove ${stalled.length === 1 ? "it" : "them"} to start over.`}</p>
            </Callout>}
            {space.uploads.length > 0 ? <ul className="mb-6 divide-y rounded-xl border bg-card shadow-xs" aria-label="Uploaded files">{space.uploads.map(upload => {
              const Icon = fileIcon(upload.name);
              return <li key={upload.id} className="flex items-center gap-3 px-3 py-2.5 text-sm animate-in fade-in sm:px-4">
                <span className="grid size-9 shrink-0 place-items-center rounded-md border bg-muted/50 text-muted-foreground" aria-hidden="true"><Icon className="size-4" /></span>
                <span className="grid min-w-0 flex-1 gap-0.5">
                  <span className="font-medium [overflow-wrap:anywhere]">{upload.name}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">{formatBytes(upload.size)}{upload.stalled ? ", stopped" : upload.status === "uploading" ? ", incomplete" : ""}</span>
                </span>
                {(editable || upload.status === "uploading") && <RemoveUpload name={upload.name} onConfirm={() => void remove(upload.id)} />}
              </li>;
            })}</ul> : !editable && <p className="text-sm text-muted-foreground">No files.</p>}
            {editable && complete.length > 0 && !uploading && <form className="grid max-w-2xl gap-4" onSubmit={submit}>
              {notesField("Capture device, what the space is, anything we should know")}
              <div><Button type="submit" className="group/button" disabled={busy}>{busy && <Spinner aria-hidden="true" />}{space.status === "ready" ? "Reprocess with these files" : "Start processing"}{!busy && arrow}</Button></div>
              {runsHint}
            </form>}
          </section>}
        </div>

        <aside className="grid gap-4 lg:sticky lg:top-20" aria-label="Details">
          <AsideCard title="Status" delay={90}>
            <p className="text-pretty text-muted-foreground">{detail}</p>
            {waiting && space.job?.progress && <p className="grid gap-1 rounded-lg border bg-muted/40 p-3" aria-live="polite">
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Spinner aria-hidden="true" className="size-3" />Latest step</span>
              <span key={space.job.progress} className="animate-in fade-in slide-in-from-bottom-1">{space.job.progress}</span>
            </p>}
            {space.message && !waiting && <blockquote className="rounded-lg border-l-2 border-foreground/70 bg-muted/40 px-3 py-2 whitespace-pre-wrap">{space.message}</blockquote>}
            {space.status === "unpaid" && account.preview?.available && <Button type="button" className="group/button w-full justify-between" disabled={busy}
              onClick={() => void startPreview()}>Try it free first{arrow}</Button>}
            {space.status === "unpaid" && <Button asChild variant={account.preview?.available ? "outline" : "default"} className="group/button w-full justify-between">
              <a href="/account/plan">Complete payment{arrow}</a>
            </Button>}
            {space.status === "unpaid" && account.preview?.available && <p className="text-xs text-muted-foreground">A free preview lets you upload now. Up to {account.preview.maxFiles} files and {formatBytes(account.preview.maxBytes)}, private to you, and you pay only to publish it or keep it past {days(account.preview.days)}.</p>}
          </AsideCard>
          {space.scene && <AsideCard title="Sharing" delay={130}>
            <ToggleGroup type="single" variant="outline" value={visibility} disabled={busy || !space.hosted} role="radiogroup" aria-label="Visibility" className="w-full"
              onValueChange={value => { if (value && value !== visibility) void patch({ public: value === "public" }, value === "public" ? "Anyone with the link can now open this space." : "Only you can open this space now."); }}>
              {(["private", "public"] as const).map(value => <ToggleGroupItem key={value} value={value}
                className="flex-1 gap-1.5 transition-colors data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:hover:bg-primary/90 data-[state=on]:hover:text-primary-foreground">
                {value === "public" ? <Globe aria-hidden="true" /> : <Lock aria-hidden="true" />}{value === "public" ? "Public" : "Private"}
              </ToggleGroupItem>)}
            </ToggleGroup>
            <p className="text-xs text-muted-foreground">{previewing ? "A free preview stays private. Public links and embeds come with hosting."
              : space.scene.public ? "Anyone with the link can open it. To put it on a website, open the space and choose Share for a link or embed code that starts at the view you pick."
              : "Only you can open it while it is private."}</p>
            {!previewing && <div className="flex items-start gap-2.5 pt-1">
              <Checkbox id="builders" className="mt-0.5" checked={space.scene.builders} disabled={busy || !space.hosted}
                onCheckedChange={value => {
                  const checked = value === true;
                  void patch({ builders: checked }, checked
                    ? space.scene!.public ? "Anyone who opens this space can now build on it." : "Others can build on this space once it is public."
                    : "Only you can build on this space now. Tours others made on it are offline until you allow building again.");
                }} />
              <Label htmlFor="builders" className="leading-snug">Allow others to build on this space</Label>
            </div>}
            {!previewing && <p className="text-xs text-muted-foreground">{space.scene.builders && !space.scene.public ? "This starts once the space is public. "
              : ""}People who open it can make their own guided tours and scavenger hunts on it, with their own effects, models and sound. Your space itself never changes.</p>}
            {((usable || !space.previewed) || space.hosted) && <Separator className="my-1" />}
            {(usable || !space.previewed) && <Button asChild variant="outline" className="w-full justify-start"><a href={`/account/spaces/${space.id}/edit`}><Pencil aria-hidden="true" />Edit title and start view</a></Button>}
            {space.hosted && <Button asChild variant="outline" className="w-full justify-start"><a href={`/account/tours/new?scene=${space.scene.sceneId}`}><Route aria-hidden="true" />Make a tour or scavenger hunt</a></Button>}
          </AsideCard>}
          {space.scene && <AsideCard title="Keep a copy" delay={150}>
            <p className="text-pretty text-muted-foreground">Download everything in this space as one zip file. Its photos, mesh or splats come as they are stored, with its tours, tags and details
              and a README that says what each file is.</p>
            <Button type="button" variant="outline" className="w-full justify-start" disabled={downloading || !downloadable} onClick={() => void downloadEverything()}>
              {downloading ? <Spinner aria-hidden="true" /> : <Download aria-hidden="true" />}{downloading ? "Preparing…" : "Download everything"}</Button>
            {!downloadable && <p className="text-xs text-muted-foreground">Downloads come with hosting.</p>}
          </AsideCard>}
          <AsideCard title="Settings" delay={170}>
            {!space.scene && space.status !== "processing" && <form className="grid gap-3" onSubmit={event => { event.preventDefault(); void patch({ title: new FormData(event.currentTarget).get("title") }, "Title saved."); }}>
              <Field>
                <FieldLabel htmlFor="title">Title</FieldLabel>
                <Input id="title" name="title" defaultValue={space.title} key={space.title} required maxLength={200} />
              </Field>
              <div><Button type="submit" variant="outline" size="sm" disabled={busy}>Save title</Button></div>
            </form>}
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button type="button" variant="ghost" className="-mx-2 w-fit text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={busy}><Trash2 aria-hidden="true" />Delete this space</Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle className="[overflow-wrap:anywhere]">Delete {space.title}?</AlertDialogTitle>
                  <AlertDialogDescription>It goes offline immediately, billing for it stops, and its uploaded files are deleted. This cannot be undone.{spent}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Keep it</AlertDialogCancel>
                  <AlertDialogAction variant="destructive" onClick={() => void destroy()}>Delete space</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </AsideCard>
        </aside>
      </div>
    </SiteMain>
    <SiteFooter brand={brand} links={legalLinks} />
    <UploadModal open={modal} onClose={() => { setModal(false); void refresh(); }} uploads={uploads} batchKey={batch ? batchKey : null}
      onBatch={key => setBatchKey(key)} existing={space} maxBytes={previewing ? preview!.bytes : account.maxSpaceBytes} />
  </SiteShell>;
}

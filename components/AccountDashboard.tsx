"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ArrowRight, ArrowUpRight, Bot, CircleAlert, CreditCard, Eye, Info, MailWarning, Plus, Users } from "lucide-react";
import { googleEvent, track } from "./Analytics";
import { accountRequest } from "./AccountAuth";
import SiteHeader from "./site/SiteHeader";
import { ConstructionDrawing, SiteFooter, StatusMark } from "./site/Chrome";
import { PageHeader, SiteMain, SiteShell } from "./site/Page";
import UploadModal, { awaitingPaymentKey, batchActive, uploadsChannel, useUploadBatches, type Batch } from "./UploadModal";
import { cheaperPlan, currentPlan, hostingActive, periodTotal } from "./PlanPicker";
import { getJson } from "./uploads";
import ConnectAgents from "./ConnectAgents";
import { formatBytes } from "@/lib/bytes";
import type { AccountView, SpaceView } from "@/lib/server/customer-spaces";
import type { AgentToken } from "@/lib/server/accounts-store";
import type { TourView } from "@/lib/server/user-tours";
import { accountNav } from "@/lib/account-nav";
import type { ProfileCard, SharedTour } from "@/lib/server/profiles";
import type { Plan } from "@/lib/server/billing";
import type { ImportSummary } from "@/lib/server/imports";
import { formatMoney, formatPeriod } from "@/lib/price";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader,
  AlertDialogTitle, AlertDialogTrigger
} from "@/components/ui/alert-dialog";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemSeparator, ItemTitle } from "@/components/ui/item";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

export const legalLinks = [{ href: "/pricing", label: "Pricing" }, { href: "/terms", label: "Terms" }, { href: "/privacy", label: "Privacy" }];

function formatDate(seconds: number | null) {
  return seconds ? new Date(seconds * 1000).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) : "";
}

function shortDate(value: string) {
  return new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Stripe's billing portal: payment methods, invoices and cancellation. */
export async function openPortal() {
  const { url } = await accountRequest("/api/account/billing/portal");
  window.location.assign(url);
}

/** The account's pages; the plan page is listed once there is billing to manage. */
/** The account pages' navigation, also used by server-rendered pages (it lives in a shared module). */
export { accountNav };

/** The status a space shows on its card. A free preview that is still open is not offline: it is private to its owner. */
export function spaceStatus(space: SpaceView) {
  if (!space.hosted && space.status !== "unpaid" && !space.preview?.open) return "offline";
  if (space.status === "ready" && space.scene) return space.scene.public ? "public" : "private";
  return space.status;
}

/* ---- Pieces shared by the account pages (plan, team, profile) ---- */

/**
 * A notice that asks for something, with its button on the right (under it on phones). Without a `role` it is
 * read in place; pass role="status" for one that appears after the page loads.
 */
export function Callout({ icon, children, action, tone = "default", role, className }:
  { icon?: ReactNode; children: ReactNode; action?: ReactNode; tone?: "default" | "warning" | "brand"; role?: string; className?: string }) {
  return <Alert role={role} className={cn("flex flex-col gap-3 px-4 py-3.5 shadow-xs animate-rise sm:flex-row sm:items-center sm:justify-between sm:gap-6",
    tone === "warning" && "border-amber-500/40 bg-amber-50/70", tone === "brand" && "border-foreground/15 bg-muted/40", className)}>
    <div className="flex min-w-0 items-start gap-3">
      {icon && <span className={cn("mt-0.5 shrink-0 text-muted-foreground [&_svg]:size-4", tone === "warning" && "text-amber-600")} aria-hidden="true">{icon}</span>}
      <div className="min-w-0 text-sm leading-relaxed text-pretty text-foreground [&_strong]:font-semibold">{children}</div>
    </div>
    {action && <div className="flex shrink-0 [&>*]:w-full sm:[&>*]:w-auto">{action}</div>}
  </Alert>;
}

/** Messages after an action: a status line and an error, announced as they change. Empty, it takes no room. */
export function Feedback({ message, error, className }: { message?: string; error?: string; className?: string }) {
  return <div aria-live="polite" className={cn("grid gap-3 empty:hidden", (message || error) && "mb-6", className)}>
    {message && <Alert role="status" className="animate-in fade-in slide-in-from-top-1 duration-200"><Info aria-hidden="true" /><AlertDescription className="text-foreground">{message}</AlertDescription></Alert>}
    {error && <Alert variant="destructive" className="animate-in fade-in slide-in-from-top-1 duration-200"><CircleAlert aria-hidden="true" /><AlertDescription>{error}</AlertDescription></Alert>}
  </div>;
}

/** A button that asks first, in a dialog, before doing something that can't be taken back. */
export function ConfirmAction({ trigger, title, description, action, destructive = false, onConfirm }:
  { trigger: ReactNode; title: ReactNode; description: ReactNode; action: string; destructive?: boolean; onConfirm: () => void }) {
  return <AlertDialog>
    <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{description}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        <AlertDialogAction variant={destructive ? "destructive" : "default"} onClick={onConfirm}>{action}</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}

/** A section of an account page: its heading, a line under it and an action on the right. */
export function Section({ id, title, description, action, children, className }:
  { id: string; title: ReactNode; description?: ReactNode; action?: ReactNode; children?: ReactNode; className?: string }) {
  return <section aria-labelledby={id} className={cn("mt-14", className)}>
    <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 space-y-1">
        <h2 id={id} className="text-2xl font-semibold tracking-tight">{title}</h2>
        {description && <p className="max-w-2xl text-pretty text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
    {children}
  </section>;
}

/** Thumbnails of spaces and tours, in rows that fill the page. */
export const tileGrid = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,260px),1fr))] gap-x-5 gap-y-8";

/** The 3:2 frame of a tile's picture; interactive frames lift on hover. */
export const tileFrame = "relative block aspect-[3/2] w-full overflow-hidden rounded-xl border bg-muted p-0 text-left shadow-xs outline-none transition-[translate,box-shadow,border-color] duration-200 focus-visible:ring-[3px] focus-visible:ring-ring/50";
export const tileLift = "hover:-translate-y-0.5 hover:border-foreground/15 hover:shadow-md";

/** A space, tour or capture: its picture above, its title and a line or two under it. */
export function Tile({ media, title, children, index = 0, className }: { media: ReactNode; title: ReactNode; children?: ReactNode; index?: number; className?: string }) {
  return <article className={cn("group/tile min-w-0 animate-rise", className)} style={{ animationDelay: `${Math.min(index, 10) * 45}ms` }}>
    {media}
    <div className="grid gap-1 px-0.5 pt-3">
      <h3 className="text-sm font-medium leading-snug break-words [&_a]:rounded-sm [&_a]:outline-none [&_a]:underline-offset-4 [&_a]:decoration-foreground/30 [&_a:hover]:underline [&_a:focus-visible]:ring-[3px] [&_a:focus-visible]:ring-ring/50">{title}</h3>
      {children}
    </div>
  </article>;
}

/** A tile's thumbnail, which drifts in a little on hover. */
export function TileImage({ src }: { src: string }) {
  return <img src={src} alt="" loading="lazy" width={960} height={640} className="size-full object-cover transition-transform duration-500 ease-out group-hover/tile:scale-[1.03]" />;
}

/** The construction drawing on graph paper, for tiles without a picture yet. While an agent works a light passes over it. */
export function TileArt({ working = false, strong = false, children }: { working?: boolean; strong?: boolean; children?: ReactNode }) {
  return <span className="absolute inset-0 grid place-items-center bg-[linear-gradient(to_right,var(--border)_1px,transparent_1px),linear-gradient(to_bottom,var(--border)_1px,transparent_1px)] bg-[size:16px_16px] bg-center" aria-hidden="true">
    <ConstructionDrawing className={cn("h-[62%] w-auto transition-transform duration-500 group-hover/tile:scale-[1.04]", working || strong ? "opacity-80" : "opacity-45", working && "animate-pulse")} />
    {working && <span className="absolute inset-y-0 left-0 w-2/5 animate-shimmer bg-gradient-to-r from-transparent via-background/80 to-transparent" />}
    {children}
  </span>;
}

/** A badge in the corner of a tile's picture. */
export function TileBadge({ children }: { children: ReactNode }) {
  return <span className="absolute top-2.5 left-2.5 max-w-[calc(100%-1.25rem)] [&>[data-slot=badge]]:bg-background/95 [&>[data-slot=badge]]:shadow-xs [&>[data-slot=badge]]:backdrop-blur">{children}</span>;
}

/** What a click on a tile's picture does ("Open space ↗"), shown on hover and focus. */
export function TileHint({ children }: { children: ReactNode }) {
  return <span className="absolute bottom-2.5 left-2.5 inline-flex translate-y-1 items-center gap-1 rounded-md bg-background/95 px-2.5 py-1 text-xs font-medium text-foreground opacity-0 shadow-sm backdrop-blur transition-all duration-200 group-focus-within/tile:translate-y-0 group-focus-within/tile:opacity-100 group-hover/tile:translate-y-0 group-hover/tile:opacity-100 [&_svg]:size-3.5">{children}</span>;
}

/* ---- The dashboard ---- */

/**
 * The plan, the spaces it holds, its price and renewal date for subscribers, and a call to action
 * when billing needs attention. Choosing a plan and paying happen on the plan page.
 */
function BillingBar({ account, spaces, plans }: { account: AccountView; spaces: SpaceView[]; plans: Plan[] }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const subscription = account.subscription;
  const active = hostingActive(account);
  const unpaid = spaces.some(space => space.status === "unpaid");
  const team = account.team;
  const canManageBilling = (!team || team.role === "owner") && !team?.invoiced;
  async function portal() {
    setBusy(true); setError("");
    try { await openPortal(); } catch (failure) { setError((failure as Error).message); setBusy(false); }
  }
  let alert = "", action: ["plan" | "portal" | "team", string] | undefined;
  if (subscription && ["unpaid", "incomplete", "paused"].includes(subscription.status)) {
    alert = canManageBilling
      ? "Hosting is paused until a payment goes through. Update your payment method to bring your spaces back online."
      : `Hosting for ${team?.name ?? "your team"} is paused until the team owner updates the payment method.`;
    action = canManageBilling ? ["portal", "Update payment method"] : ["team", "Team"];
  } else if (!active && spaces.length && (unpaid || subscription)) {
    alert = canManageBilling
      ? (subscription ? "Hosting is paused because billing ended. Restart billing to bring your spaces back online." : "Complete payment to start uploading.")
      : `Hosting for ${team?.name ?? "your team"} requires the team owner to complete billing.`;
    action = canManageBilling ? ["plan", subscription ? "Restart billing" : "Complete payment"] : ["team", "Team"];
  } else if (subscription?.status === "past_due") {
    alert = canManageBilling
      ? "Your last payment did not go through. Update your payment method to keep your spaces online."
      : `The last payment for ${team?.name ?? "your team"} did not go through. Ask the team owner to update the payment method.`;
    action = canManageBilling ? ["portal", "Update payment method"] : ["team", "Team"];
  }
  if ((!account.billing && !team?.invoiced) || (!alert && !(active && subscription))) return null;
  const plan = currentPlan(plans, subscription);
  const planName = plan?.name ?? team?.planName ?? (subscription?.plan?.spaces === null ? "Pay as you go" : "Enterprise");
  const hosted = spaces.filter(space => space.status !== "unpaid").length;
  const covers = subscription?.plan?.spaces ?? null;
  const total = subscription && periodTotal(subscription);
  const better = active && covers === null && canManageBilling ? cheaperPlan(plans, hosted) : undefined;
  return <>
    {alert && <Callout role="status" tone="warning" icon={<CreditCard />} className="mb-4"
      action={action && (action[0] === "plan" ? <Button asChild className="group/button"><a href="/account/plan">{action[1]}<ArrowRight aria-hidden="true" className="transition-transform group-hover/button:translate-x-0.5" /></a></Button>
        : action[0] === "team" ? <Button asChild variant="outline"><a href="/account/team">{action[1]}</a></Button>
        : <Button type="button" disabled={busy} onClick={portal}>{busy ? "Opening…" : action[1]}</Button>)}>
      <p>{alert}</p>
    </Callout>}
    {!alert && active && subscription && <div className="mb-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-xl border bg-card px-4 py-2.5 text-sm shadow-xs animate-rise">
      <p className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground">
        <strong className="inline-flex items-center gap-2 font-medium text-foreground"><span className="size-1.5 rounded-full bg-emerald-500" aria-hidden="true" />{team ? `${team.name} · ${planName}` : planName}</strong>
        <span className="inline-flex items-center gap-2 tabular-nums">{covers === null ? `${hosted} ${hosted === 1 ? "space" : "spaces"}` : `${hosted} of ${covers} spaces`}
          {covers !== null && covers > 0 && <Progress value={Math.min(100, hosted / covers * 100)} className="h-1.5 w-16" aria-hidden="true" />}</span>
        {total && <span className="tabular-nums">{total}</span>}
        {team?.invoiced ? <span>Billed by invoice</span> : null}
        {subscription.periodEnd ? <span>{subscription.cancelAtPeriodEnd ? "Ends" : "Renews"} {formatDate(subscription.periodEnd)}</span> : null}
        {better && <a className="font-medium text-foreground underline decoration-foreground/30 underline-offset-4 transition-colors hover:decoration-foreground" href="/account/plan">{better.name} covers up to {better.spaces} spaces for {formatMoney(better.amount, better.currency)} {formatPeriod(better.interval, better.intervalCount)}</a>}</p>
      <span className="-mr-2 flex flex-wrap items-center">
        {team && <Button asChild variant="ghost" size="sm"><a href="/account/team"><Users aria-hidden="true" />Team ({team.memberCount})</a></Button>}
        {canManageBilling && <>
          <Button asChild variant="ghost" size="sm"><a href="/account/plan">Change plan</a></Button>
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={portal}>{busy ? "Opening…" : "Billing and invoices"}</Button>
        </>}
      </span>
    </div>}
    <Feedback error={error} />
  </>;
}

/**
 * What to see first once a free preview is ready: it is private, and hosting publishes it or keeps it. The space's
 * own page has the button that opens payment; this points there. After the window it says the space is offline.
 */
function PreviewBar({ spaces }: { spaces: SpaceView[] }) {
  const ready = spaces.find(space => !space.hosted && space.preview?.open && space.status === "ready" && space.scene);
  const lapsed = spaces.find(space => !space.hosted && space.preview?.expired);
  const left = ready?.preview?.daysLeft ?? 0;
  useEffect(() => { if (ready) track("publish_gate_shown", { surface: "dashboard", left }); }, [ready?.id, left]); // eslint-disable-line react-hooks/exhaustive-deps -- once per preview
  const until = (iso: string | null) => iso ? new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" }) : "";
  const go = (href: string, label: string) => <Button asChild className="group/button"><a href={href}>{label}<ArrowRight aria-hidden="true" className="transition-transform group-hover/button:translate-x-0.5" /></a></Button>;
  if (ready) return <Callout role="status" tone="brand" icon={<Eye />} className="mb-4" action={go(`/account/spaces/${ready.id}`, "Publish or keep it")}>
    <p>Your preview of <strong>{ready.title}</strong> is ready. Only you can open it, until {until(ready.preview!.until)}. Start hosting to make it public or to keep it.</p>
  </Callout>;
  if (lapsed) return <Callout role="status" tone="warning" icon={<Eye />} className="mb-4" action={go(`/account/plan?space=${lapsed.id}`, "Start hosting")}>
    <p><strong>{lapsed.title}</strong> is offline because its free preview ended. Start hosting to bring it back, with the same link.</p>
  </Callout>;
  return null;
}

/** Lists of Matterport spaces still coming over, each with a link to its progress page. */
function ImportsBar({ imports }: { imports: ImportSummary[] }) {
  const open = imports.filter(item => !item.finished);
  if (!open.length) return null;
  return <div className="mb-4 grid gap-3">{open.map(item => <Callout key={item.id} role="status" tone="brand" icon={<Spinner />}
    action={<Button asChild variant="outline" className="group/button"><a href={`/account/import/${item.id}`}>Follow the progress<ArrowRight aria-hidden="true" className="transition-transform group-hover/button:translate-x-0.5" /></a></Button>}>
    <p>Bringing over <strong>{item.total} Matterport {item.total === 1 ? "space" : "spaces"}</strong>. {item.ready} ready, {item.working + item.waiting} on the way
      {item.failed ? `, ${item.failed} ${item.failed === 1 ? "needs" : "need"} attention` : ""}.</p>
  </Callout>)}</div>;
}

function batchLine(batch: Batch) {
  const count = batch.transfers.length;
  const total = batch.transfers.reduce((sum, item) => sum + item.size, 0);
  const sent = batch.transfers.reduce((sum, item) => sum + Math.min(item.sent, item.size), 0);
  const percent = total ? Math.floor(sent / total * 100) : 0;
  if (batch.phase === "creating") return { tag: "Setting up", line: batch.link ? "Matterport space" : `${count} ${count === 1 ? "file" : "files"}, ${formatBytes(total)}`, percent };
  if (batch.phase === "payment") return { tag: "Waiting for payment", line: batch.link ? "Finish checkout and processing starts" : "Finish checkout and the upload starts", percent: 0 };
  if (batch.phase === "countdown") return { tag: "Uploaded", line: `Processing starts in ${batch.countdown} s`, percent: 100 };
  if (batch.phase === "held") return { tag: "Uploaded", line: "Ready to process", percent: 100 };
  if (batch.phase === "submitting") return { tag: "Uploaded", line: "Starting processing", percent: 100 };
  const failed = batch.transfers.some(item => item.state === "failed");
  return { tag: failed ? "Upload stopped" : "Uploading", line: `${formatBytes(sent)} of ${formatBytes(total)}`, percent };
}

const tileLine = "line-clamp-2 text-sm text-muted-foreground";

function SpaceCard({ space, batch, onOpenBatch, index }: { space: SpaceView; batch?: Batch; onOpenBatch: (key: string) => void; index: number }) {
  const manage = `/account/spaces/${space.id}`;
  const status = spaceStatus(space);
  const files = space.uploads.filter(upload => upload.status === "complete");
  const bytes = files.reduce((sum, upload) => sum + upload.size, 0);
  const unfinished = space.uploads.filter(upload => upload.status === "uploading");
  const stalled = unfinished.filter(upload => upload.stalled).length;

  if (batch && batchActive(batch)) {
    const { tag, line, percent } = batchLine(batch);
    return <Tile index={index} title={<a href={manage}>{batch.title}</a>} media={
      <button type="button" className={cn(tileFrame, tileLift, "cursor-pointer")} onClick={() => onOpenBatch(batch.key)} aria-label={`Show the upload for ${space.title}`}>
        <TileArt strong><b className="absolute right-4 bottom-3.5 text-3xl font-semibold tracking-tight tabular-nums text-foreground">{percent}%</b></TileArt>
        <TileBadge><StatusMark status="processing" label={tag} /></TileBadge>
        <Progress value={percent} className="absolute inset-x-0 bottom-0 h-1 rounded-none bg-foreground/10" aria-hidden="true" />
      </button>}>
      <p className={cn(tileLine, "tabular-nums")}>{line}</p>
    </Tile>;
  }

  const working = space.status === "queued" || space.status === "processing";
  const previewing = !space.hosted && Boolean(space.preview?.open);
  const ready = space.status === "ready" && space.scene && (space.hosted || previewing);
  let line = `Added ${shortDate(space.created)}`;
  if (space.status === "unpaid") line = "Complete payment to start uploading";
  else if (space.status === "draft") line = space.source ? "Matterport space, ready to process"
    : stalled ? `${stalled} ${stalled === 1 ? "file" : "files"} did not finish uploading. Open the space to choose ${stalled === 1 ? "it" : "them"} again`
    : files.length ? `${files.length} ${files.length === 1 ? "file" : "files"}, ${formatBytes(bytes)}` : "No files yet";
  else if (space.status === "queued") line = "Waiting for an agent";
  else if (space.status === "processing") line = space.job?.progress ?? "An agent is working on it";
  else if (space.status === "failed") line = space.message?.split("\n")[0] ?? "Processing could not finish";
  else if (previewing && space.status === "ready") line = `Free preview, private to you${space.preview?.daysLeft ? `. ${space.preview.daysLeft} ${space.preview.daysLeft === 1 ? "day" : "days"} left` : ""}`;
  else if (!space.hosted && space.preview?.expired) line = "Preview ended. Start hosting to bring it back";
  else if (!space.hosted) line = "Offline until billing restarts";
  // A draft whose files all arrived is waiting for its owner to start processing (a page that broke after the upload never counted down).
  const tag = status === "draft" ? space.source ? "Ready to process" : stalled ? "Upload stopped" : files.length && !unfinished.length ? "Ready to process" : "Add files"
    : status === "queued" ? "In the queue"
    : previewing && space.status === "ready" ? "Private preview" : !space.hosted && space.preview?.expired ? "Preview ended" : undefined;

  const media = <>
    {ready ? <TileImage src={space.scene!.thumbnail} /> : <TileArt working={working} />}
    <TileBadge><StatusMark status={status} label={tag} /></TileBadge>
    {ready && <TileHint>Open space<ArrowUpRight aria-hidden="true" /></TileHint>}
  </>;

  return <Tile index={index} title={<a href={manage}>{space.title}</a>} media={ready
    ? <a className={cn(tileFrame, tileLift)} href={space.scene!.path} target="_blank" rel="noreferrer" aria-label={`Open ${space.title}`}
      onClick={() => { if (previewing) track("preview_opened", { from: "card" }); }}>{media}</a>
    : <a className={cn(tileFrame, tileLift)} href={manage} aria-label={`Manage ${space.title}`} tabIndex={-1}>{media}</a>}>
    <p className={cn(tileLine, (working || space.status === "failed") && "text-foreground", space.status === "failed" && "text-destructive")} aria-live={working ? "polite" : undefined}>{line}</p>
  </Tile>;
}

function TourCard({ tour, onDelete, index }: { tour: TourView; onDelete: (tour: TourView) => void; index: number }) {
  const hunt = tour.kind === "hunt";
  const count = tour.stops ? `${tour.stops} ${hunt ? (tour.stops === 1 ? "clue" : "clues") : (tour.stops === 1 ? "stop" : "stops")}` : "Not started yet";
  const media = <>
    {tour.space ? <TileImage src={tour.space.thumbnail} /> : <TileArt />}
    <TileBadge><StatusMark status={!tour.available ? "offline" : tour.public ? "public" : "private"} label={hunt ? "Scavenger hunt" : "Guided tour"} /></TileBadge>
    {tour.available && <TileHint>Edit<ArrowRight aria-hidden="true" /></TileHint>}
  </>;
  return <Tile index={index} title={tour.available ? <a href={tour.editor}>{tour.title}</a> : tour.title}
    media={tour.available ? <a className={cn(tileFrame, tileLift)} href={tour.editor} aria-label={`Edit ${tour.title}`}>{media}</a> : <span className={cn(tileFrame, "opacity-70 grayscale")}>{media}</span>}>
    <p className={tileLine}>{!tour.available ? "Its space is no longer available." : `${count} in ${tour.space?.title}. ${tour.public ? "Anyone with the link can open it." : "Only you can open it."}`}</p>
    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      {tour.available && <a className="group/open inline-flex items-center gap-0.5 rounded-sm font-medium outline-none underline-offset-4 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50" href={tour.path} target="_blank" rel="noreferrer">
        Open<ArrowUpRight aria-hidden="true" className="size-3.5 transition-transform group-hover/open:translate-x-0.5 group-hover/open:-translate-y-0.5" /></a>}
      {!tour.available && <ConfirmAction title={`Delete ${tour.title}?`} description="The tour and its link are removed. This can't be undone." action="Delete" destructive
        onConfirm={() => onDelete(tour)}
        trigger={<button type="button" className="rounded-sm font-medium text-destructive outline-none underline-offset-4 hover:underline focus-visible:ring-[3px] focus-visible:ring-destructive/30">Delete</button>} />}
    </div>
  </Tile>;
}

type FollowingTour = SharedTour & { by: ProfileCard };

/** Tours lately shared by the people the customer follows. */
function FollowingTours({ tours }: { tours: FollowingTour[] }) {
  return <Section id="following-title" title="From people you follow">
    <div className={tileGrid}>{tours.map((tour, index) => <Tile key={tour.id} index={index} title={<a href={tour.path}>{tour.title}</a>}
      media={<a className={cn(tileFrame, tileLift)} href={tour.path} aria-label={`Open ${tour.title}`}>{tour.thumbnail ? <TileImage src={tour.thumbnail} /> : <TileArt />}</a>}>
      <p className={tileLine}><a className="font-medium text-foreground underline-offset-4 hover:underline" href={tour.by.path}>{tour.by.name}</a>{tour.space ? ` in ${tour.space}` : ""}</p>
    </Tile>)}</div>
  </Section>;
}

/** Guided tours and scavenger hunts the customer built on their spaces or on Spacery's. */
function Tours({ initial }: { initial: TourView[] }) {
  const [tours, setTours] = useState(initial);
  const [error, setError] = useState("");
  async function remove(tour: TourView) {
    try { await accountRequest(`/api/account/tours/${tour.id}`, {}, "DELETE"); setTours(current => current.filter(item => item.id !== tour.id)); }
    catch (failure) { setError((failure as Error).message); }
  }
  return <Section id="tours-title" title="Tours and scavenger hunts"
    description="Build a guided tour or a scavenger hunt on one of your spaces or on one of ours, then share its link."
    action={<Button asChild variant="outline" className="group/button"><a href="/account/tours/new"><Plus aria-hidden="true" className="transition-transform duration-300 group-hover/button:rotate-90" />Make a tour or hunt</a></Button>}>
    <Feedback error={error} />
    {tours.length > 0 && <div className={tileGrid}>{tours.map((tour, index) => <TourCard key={tour.id} index={index} tour={tour} onDelete={tour => void remove(tour)} />)}</div>}
  </Section>;
}

/** Agents on the customer's own computers that can add spaces and upload for them, each of which can be unlinked. */
function LinkedAgents({ initial }: { initial: AgentToken[] }) {
  const [agents, setAgents] = useState(initial);
  const [error, setError] = useState("");
  async function unlink(id: string) {
    setError("");
    try { await accountRequest(`/api/account/agents/${id}`, undefined, "DELETE"); setAgents(list => list.filter(agent => agent.id !== id)); }
    catch (failure) { setError((failure as Error).message); }
  }
  if (!agents.length) return null;
  return <Section id="linked-agents-title" title="Linked agents" className="mt-10">
    <Feedback error={error} />
    <Card className="gap-0 py-1">
      <ItemGroup>{agents.map((agent, index) => <div key={agent.id} role="listitem" className="animate-rise" style={{ animationDelay: `${index * 40}ms` }}>
        {index > 0 && <ItemSeparator />}
        <Item className="rounded-none px-5 py-3.5">
          <ItemMedia variant="icon"><Bot aria-hidden="true" /></ItemMedia>
          <ItemContent className="min-w-0">
            <ItemTitle className="wrap-anywhere"><strong className="font-medium">{agent.client}</strong></ItemTitle>
            <ItemDescription>{`Linked ${shortDate(agent.created)}${agent.used ? `, last used ${shortDate(agent.used)}` : ""}`}</ItemDescription>
          </ItemContent>
          <ItemActions>
            <ConfirmAction title={`Unlink ${agent.client}?`} description="It can no longer add spaces or upload files to your account. You can link it again from the agent." action="Unlink" destructive
              onConfirm={() => void unlink(agent.id)} trigger={<Button type="button" variant="outline" size="sm">Unlink</Button>} />
          </ItemActions>
        </Item>
      </div>)}</ItemGroup>
    </Card>
  </Section>;
}

export default function AccountDashboard({ account: initialAccount, spaces: initial, plans, notice, fromCheckout, openUpload = false, brand, agents = [], tours = [], following = [], imports = [] }:
  { account: AccountView; spaces: SpaceView[]; plans: Plan[]; notice?: string; fromCheckout?: boolean;
    /** Arrived from "Upload a capture" on another page: the upload sheet opens at once. */ openUpload?: boolean;
    brand: string; agents?: AgentToken[]; tours?: TourView[]; following?: FollowingTour[];
    /** Lists of Matterport spaces the account is bringing over. */ imports?: ImportSummary[] }) {
  const [spaces, setSpaces] = useState(initial);
  const [account, setAccount] = useState(initialAccount);
  const [error, setError] = useState("");
  const [message, setMessage] = useState(notice ?? "");
  const [modal, setModal] = useState(false);
  const [batchKey, setBatchKey] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    const result = await getJson("/api/account/spaces").catch(() => undefined);
    if (result?.spaces) setSpaces(result.spaces);
    if (result?.account) setAccount(result.account);
  }, []);
  const uploads = useUploadBatches(refresh);
  const blocked = !account.emailVerified;

  async function resend() {
    setError(""); setMessage("");
    try { await accountRequest("/api/account/verify/resend"); setMessage(`We sent a new link to ${account.email}.`); }
    catch (failure) { setError((failure as Error).message); }
  }

  // Checkout opened from the upload sheet lands here in a new tab; the upload goes on in the first one.
  useEffect(() => {
    if (!fromCheckout) return;
    // Google Analytics counts the payment once per Checkout session; the server records it for the site's own numbers.
    const plan = account.subscription?.plan;
    if (hostingActive(account) && plan) googleEvent("purchase", { transaction_id: new URLSearchParams(window.location.search).get("checkout") ?? "",
      currency: plan.currency.toUpperCase(), value: ((plan.amount ?? 0) * (plan.spaces ? 1 : account.subscription?.quantity ?? 1)) / 100 });
    // Ask the tab where the space was added whether it still holds the files. A phone may have
    // suspended or discarded it, so the answer decides what to tell the customer.
    let holding = false;
    const channel = typeof BroadcastChannel === "undefined" ? undefined : new BroadcastChannel(uploadsChannel);
    if (channel) channel.onmessage = event => { if (event.data?.type === "has-files") holding = true; };
    channel?.postMessage({ type: "who-has-files" });
    const timer = setTimeout(() => {
      channel?.close();
      let waiting = false;
      try {
        const marker = JSON.parse(localStorage.getItem(awaitingPaymentKey) ?? "null") as { at: number } | null;
        waiting = Boolean(marker && Date.now() - marker.at < 30 * 60 * 1000);
      } catch { /* The usual notice stays. */ }
      if (holding) setMessage("Payment received. Your files are uploading in the tab where you added the space. Keep that tab open until they finish.");
      else if (waiting) setMessage("Payment received. Go back to the tab where you added the space so your files can upload. If you closed it, add the files again below.");
    }, 1500);
    return () => { clearTimeout(timer); channel?.close(); };
  }, [fromCheckout]); // eslint-disable-line react-hooks/exhaustive-deps -- once, on arrival from Checkout

  // Cards follow the agent's progress.
  const working = spaces.some(space => space.status === "queued" || space.status === "processing");
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => { void refresh(); }, 5000);
    return () => clearInterval(timer);
  }, [working, refresh]);

  // Confirming the email on another device (often a phone) unlocks this page without a reload.
  useEffect(() => {
    if (account.emailVerified) return;
    const check = () => { if (document.visibilityState === "visible") void refresh(); };
    const timer = setInterval(check, 5000);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => { clearInterval(timer); window.removeEventListener("focus", check); document.removeEventListener("visibilitychange", check); };
  }, [account.emailVerified, refresh]);

  const current = uploads.batches.find(batch => batch.key === batchKey);
  // Every new sheet starts a new space; batches already running carry on in their cards.
  const openFresh = useCallback(() => {
    if (blocked) return;
    setBatchKey(null);
    setModal(true);
  }, [blocked]);

  // The header's "Upload a capture" opens the sheet here, and says why when the email is not confirmed yet.
  const upload = useCallback(() => {
    if (blocked) { setError("Confirm your email address first, then add your capture. The link is in your inbox, or in spam or junk."); return; }
    openFresh();
  }, [blocked, openFresh]);
  useEffect(() => {
    if (!openUpload) return;
    window.history.replaceState(null, "", window.location.pathname);
    upload();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, on arrival from "Upload a capture"

  // Files dragged anywhere over the page open the sheet to receive them.
  useEffect(() => {
    const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes("Files");
    const enter = (event: DragEvent) => { if (hasFiles(event) && !modal) openFresh(); };
    const over = (event: DragEvent) => { if (hasFiles(event)) event.preventDefault(); };
    // Files dropped before the email is confirmed would otherwise vanish without a word.
    const dropped = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (blocked) setError("Confirm your email address first, then drop your files again. The link is in your inbox, or in spam or junk.");
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", dropped);
    return () => { window.removeEventListener("dragenter", enter); window.removeEventListener("dragover", over); window.removeEventListener("drop", dropped); };
  }, [modal, openFresh, blocked]);

  const active = hostingActive(account);
  const plan = currentPlan(plans, account.subscription);
  const perSpace = plans.find(item => item.spaces === null);
  const covers = active ? account.subscription?.plan?.spaces ?? null : null;
  const perSpacePrice = perSpace && `${formatMoney(perSpace.amount, perSpace.currency)} ${formatPeriod(perSpace.interval, perSpace.intervalCount)}`;
  const priceHint = !account.billing ? undefined
    : !active ? account.preview?.available
      ? `Your first space is a free private preview. It is processed and opened for you before you pay anything, and holds up to ${account.preview.maxFiles} files and ${formatBytes(account.preview.maxBytes)}.${perSpacePrice ? ` Hosting it, to make it public or keep it past ${account.preview.days} days, is ${perSpacePrice} for each space.` : ""}`
      : perSpace && `You start on pay as you go at ${perSpacePrice} for each space, and you can choose a plan before paying.`
    : covers !== null ? `${plan?.name ?? "Your plan"} covers ${covers} spaces and you have ${account.spaceCount}.`
    : account.subscription?.plan?.amount ? `Each space adds ${formatMoney(account.subscription.plan.amount, account.subscription.plan.currency)} ${formatPeriod(account.subscription.plan.interval, account.subscription.plan.intervalCount)}, prorated for this period.`
    : undefined;
  const bySpace = new Map(uploads.batches.filter(batch => batch.spaceId).map(batch => [batch.spaceId!, batch]));
  // A space that is still being created has no card yet.
  const pending = uploads.batches.filter(batch => !batch.spaceId && batchActive(batch));

  return <SiteShell>
    <SiteHeader brand={brand} nav={accountNav(account, "spaces")} account={account.email} signOut="account" upload={upload} />
    <SiteMain>
      <PageHeader title="Your spaces" description="Drop a capture anywhere on this page and it becomes a space you can share." className="max-sm:[&>div:last-child]:w-full"
        actions={<Button type="button" variant="brand" size="lg" className="group/button w-full sm:w-auto" onClick={openFresh} disabled={blocked}>
          <Plus aria-hidden="true" className="transition-transform duration-300 group-hover/button:rotate-90" />Add a space
        </Button>} />
      <Feedback message={message} error={error} />
      {blocked && <Callout tone="warning" icon={<MailWarning />} className="mb-4"
        action={<Button type="button" variant="outline" onClick={resend}>Send a new link</Button>}>
        <p>Confirm your email address to add spaces. We sent a link to <strong>{account.email}</strong>. If it is not in your inbox, look in spam or junk.</p>
      </Callout>}
      {account.matchingTeam && <Callout tone="brand" icon={<Users />} className="mb-4"
        action={<Button asChild className="group/button"><a href={`/account/join/${account.matchingTeam.joinCode}`}>Join {account.matchingTeam.name}<ArrowRight aria-hidden="true" className="transition-transform group-hover/button:translate-x-0.5" /></a></Button>}>
        <p>Your <strong>@{account.matchingTeam.joinDomain}</strong> email address can join <strong>{account.matchingTeam.name}</strong>.</p>
      </Callout>}
      <BillingBar account={account} spaces={spaces} plans={plans} />
      <PreviewBar spaces={spaces} />
      <ImportsBar imports={imports} />

      {spaces.length || pending.length ? <section aria-label="Spaces" className={cn(tileGrid, "mt-2")}>
        <div className="min-w-0 animate-rise"><button type="button" onClick={openFresh} disabled={blocked}
          className="group/add flex w-full min-w-0 items-center gap-4 rounded-xl border border-dashed p-4 text-left outline-none transition-[background-color,border-color] duration-200 hover:border-foreground/40 hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 sm:aspect-[3/2] sm:flex-col sm:justify-center sm:gap-2 sm:text-center">
          <span className="grid size-12 shrink-0 place-items-center rounded-lg border bg-background shadow-xs transition-transform duration-200 group-hover/add:scale-105 group-active/add:scale-95 sm:mb-2" aria-hidden="true">
            <Plus className="size-5 transition-transform duration-300 group-hover/add:rotate-90" />
          </span>
          <span className="grid gap-0.5">
            <span className="text-sm font-medium">Add a space</span>
            <span className="text-sm text-muted-foreground">Drop files or a folder</span>
          </span>
        </button></div>
        {pending.map((batch, index) => <Tile key={batch.key} index={index + 1} title={batch.title} media={
          <button type="button" className={cn(tileFrame, tileLift, "cursor-pointer")} onClick={() => { setBatchKey(batch.key); setModal(true); }}>
            <TileArt working={batch.phase !== "full"} />
            <TileBadge><StatusMark status="processing" label={batch.phase === "full" ? "Plan full" : "Setting up"} /></TileBadge>
          </button>}>
          <p className={tileLine}>{batch.phase === "full" ? "Change plans to add it" : "Creating the space"}</p>
        </Tile>)}
        {spaces.map((space, index) => <SpaceCard key={space.id} index={index + pending.length + 1} space={space} batch={bySpace.get(space.id)} onOpenBatch={key => { setBatchKey(key); setModal(true); }} />)}
      </section>
      : <div className="mt-2 animate-rise"><button type="button" onClick={openFresh} disabled={blocked}
        className="group/empty flex w-full flex-col items-center gap-6 rounded-xl border border-dashed bg-[radial-gradient(var(--border)_1px,transparent_1px)] bg-[size:18px_18px] p-6 text-center outline-none transition-[border-color,box-shadow] duration-200 hover:border-foreground/40 hover:shadow-sm focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-60 sm:p-10 md:flex-row md:gap-10 md:text-left">
        <ConstructionDrawing className="w-44 shrink-0 transition-transform duration-500 ease-out group-hover/empty:scale-[1.03] group-hover/empty:-rotate-1 md:w-60" />
        <span className="grid max-w-xl justify-items-center gap-3 md:justify-items-start">
          <strong className="text-2xl font-semibold tracking-tight">Add your first space</strong>
          <span className="leading-relaxed text-muted-foreground">Drop capture files or a whole folder anywhere on this page. The title comes from the file names, and an agent turns the files into a space you can share.{account.preview?.available ? " Your first one is a free private preview, so you see the result before you pay." : ""}</span>
          <span className={cn(buttonVariants({ variant: "brand" }), "mt-2 group-hover/empty:bg-brand/90")} aria-hidden="true"><Plus className="transition-transform duration-300 group-hover/empty:rotate-90" />Add a space</span>
        </span>
      </button></div>}
      <Tours initial={tours} />
      {following.length > 0 && <FollowingTours tours={following} />}
      <ConnectAgents />
      <LinkedAgents initial={agents} />
    </SiteMain>
    <SiteFooter brand={brand} links={legalLinks} />
    <UploadModal open={modal} onClose={() => setModal(false)} uploads={uploads} batchKey={current ? batchKey : null}
      onBatch={key => setBatchKey(key)} maxBytes={account.maxSpaceBytes} priceHint={priceHint}
      billing={account.billing ? { plans, current: active ? plan?.id ?? null : null, spaces: account.spaceCount, brand, sourceUrl: account.sourceUrl, salesEmail: account.salesEmail } : undefined} />
  </SiteShell>;
}


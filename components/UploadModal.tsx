"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, ArrowUpRight, Check, CircleAlert, CircleCheck, CloudUpload, CreditCard, FolderOpen, FolderUp, Info, Link2, Pencil, RotateCw, Upload, WifiOff, X } from "lucide-react";
import { accountRequest } from "./AccountAuth";
import { reportError, track } from "./Analytics";
import { ConstructionDrawing } from "./site/Chrome";
import PlanPicker, { EnterpriseNote, OpenSourceNote } from "./PlanPicker";
import { formatBytes } from "@/lib/bytes";
import { formatMoney, formatPeriod } from "@/lib/price";
import { fileIcon, fromList, getJson, keepCaptures, readDrop, titleFromFiles, uploadFile, type PickedFile, type Transfer } from "./uploads";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { captureKinds, documentsRefusal, onlyDocuments } from "@/lib/capture-files";
import type { Plan } from "@/lib/server/billing";
import type { SpaceView } from "@/lib/server/customer-spaces";

/*
 * Adding a space: a sheet (a dialog, full screen on phones) that takes dropped files or folders. The space is
 * created at once with a title taken from the file names. An account's first space is a
 * free private preview, so its files upload and are processed before any payment, and
 * payment publishes it or keeps it (the space's page asks once the result is ready). When
 * the free preview is not on offer for the capture (used, too large, or the day's budget
 * gone), the sheet shows the plans with pay as you go chosen and payment opens in a new
 * tab. When the customer's plan is full, the files wait while they change plans. The
 * files upload while this page stays open, even after the sheet is closed, and
 * processing starts on its own shortly after the upload. A Matterport space comes from its
 * link instead of files: the link is checked, the space is made with it, and processing
 * starts as soon as the space is paid for or is the free preview.
 */

export type BatchPhase = "creating" | "payment" | "full" | "uploading" | "countdown" | "held" | "submitting" | "processing" | "error";

export type Batch = {
  key: string;
  spaceId?: string;
  title: string;
  phase: BatchPhase;
  transfers: Transfer[];
  checkoutUrl?: string;
  checkoutOpened?: boolean;
  /** The plan chosen for payment, or null for pay as you go. */
  plan?: string | null;
  /** A new payment link is on its way after the plan changed. */
  preparing?: boolean;
  countdown?: number;
  error?: string;
  /** New files count down to processing; files added to a hosted space wait for a click. */
  autoStart: boolean;
  /** What the customer chose to build; unset leaves it to the default for the files. */
  output?: Output;
  /** The space is the account's free preview: no payment comes before the files. */
  preview?: boolean;
  /** Why the free preview was not given, when payment comes first for this capture. */
  note?: string;
  /** The account's free preview, when it was started and never processed: the space the person may have meant. */
  previewSpace?: { id: string; title: string };
  /** A Matterport space brought over from its link, with the number of 360 photos when Matterport said. */
  link?: MatterportLink;
};

export type MatterportLink = { url: string; name: string; sweeps: number | null };

export type Output = "splat" | "tour";

/** A splat unless the upload is an E57 scan. The agent applies the same rule when the choice is left alone,
 *  which also catches an E57 inside a ZIP. */
export const defaultOutput = (batch: Batch): Output => batch.transfers.some(entry => /\.e57$/i.test(entry.name)) ? "tour" : "splat";

const AUTO_START_SECONDS = 10;
export const awaitingPaymentKey = "sphr-awaiting-payment";
export const uploadsChannel = "sphr-uploads";

const busyPhases = new Set<BatchPhase>(["creating", "payment", "full", "uploading", "countdown", "held", "submitting"]);
const openPhases = ["creating", "payment", "full", "uploading", "countdown", "held"];
export const batchActive = (batch: Batch) => busyPhases.has(batch.phase);
const moving = (transfer: Transfer) => transfer.state === "waiting" || transfer.state === "uploading" || transfer.state === "retrying";

function remember(spaceId: string | null) {
  try {
    if (spaceId) localStorage.setItem(awaitingPaymentKey, JSON.stringify({ spaceId, at: Date.now() }));
    else localStorage.removeItem(awaitingPaymentKey);
  } catch { /* Private windows may refuse storage; the other tab then shows its usual notice. */ }
}

/** Runs upload batches for this page. Uploads continue while the page stays open. */
export function useUploadBatches(onChange: () => void) {
  const [batches, setBatches] = useState<Batch[]>([]);
  const queues = useRef(new Map<string, Array<PickedFile & { key: string }>>());
  const picked = useRef(new Map<string, PickedFile & { key: string }>());
  const running = useRef(new Map<string, number>());
  // Kept outside React state: uploads start before the next render has stored the space.
  const spaceOf = useRef(new Map<string, string>());
  const linkOf = useRef(new Map<string, MatterportLink>());
  const change = useRef(onChange);
  change.current = onChange;
  const latest = useRef(batches);
  latest.current = batches;

  const patch = useCallback((key: string, update: Partial<Batch> | ((batch: Batch) => Partial<Batch>)) => {
    setBatches(items => items.map(item => item.key === key ? { ...item, ...(typeof update === "function" ? update(item) : update) } : item));
  }, []);
  const patchTransfer = useCallback((key: string, transfer: string, update: Partial<Transfer>) => {
    setBatches(items => items.map(item => item.key !== key ? item
      : { ...item, transfers: item.transfers.map(entry => entry.key === transfer ? { ...entry, ...update } : entry) }));
  }, []);

  /** Two files at a time keeps the connection busy without starving either upload. */
  const pump = useCallback((key: string) => {
    const spaceId = spaceOf.current.get(key);
    if (!spaceId) return;
    const queue = queues.current.get(key) ?? [];
    while ((running.current.get(key) ?? 0) < 2 && queue.length) {
      const next = queue.shift()!;
      const transferKey = next.key;
      running.current.set(key, (running.current.get(key) ?? 0) + 1);
      void uploadFile(spaceId, next.file, update => patchTransfer(key, transferKey, update))
        .catch(failure => {
          const { message, data, lost } = failure as Error & { data?: { gate?: string; plan?: string }; lost?: boolean };
          track("upload_error", { step: "upload", message, ...(lost ? { lost: true } : {}) });
          patchTransfer(key, transferKey, { state: "failed", error: message, lost, gate: data?.gate ? data.plan : undefined });
        })
        .finally(() => {
          running.current.set(key, (running.current.get(key) ?? 1) - 1);
          pump(key);
          if (!(running.current.get(key) ?? 0) && !(queues.current.get(key)?.length)) {
            // Every file has settled: count down to processing unless something failed.
            setBatches(items => items.map(item => {
              if (item.key !== key || item.phase !== "uploading") return item;
              if (!item.transfers.length || item.transfers.some(entry => entry.state === "failed")) return item;
              return item.autoStart ? { ...item, phase: "countdown", countdown: AUTO_START_SECONDS } : { ...item, phase: "held" };
            }));
            change.current();
          }
        });
    }
  }, [patchTransfer]);

  const enqueue = useCallback((key: string, files: PickedFile[]) => {
    // A file chosen again after it failed (a lost file, a dropped connection) takes the failed one's place, and the
    // server carries on from what storage kept.
    const failed = (latest.current.find(item => item.key === key)?.transfers ?? []).filter(entry => entry.state === "failed");
    const again = new Map<string, Transfer>();
    const stamped = files.map((item, index) => {
      const earlier = failed.find(entry => !again.has(entry.key) && entry.name === item.file.name && entry.size === item.file.size);
      if (earlier) again.set(earlier.key, earlier);
      return { ...item, key: earlier?.key ?? `${Date.now()}-${index}-${item.path}` };
    });
    for (const item of stamped) picked.current.set(item.key, item);
    queues.current.set(key, [...(queues.current.get(key) ?? []), ...stamped]);
    const transfers: Transfer[] = stamped.filter(item => !again.has(item.key))
      .map(item => ({ key: item.key, name: item.file.name, size: item.file.size, sent: 0, state: "waiting" }));
    setBatches(items => items.map(item => item.key !== key ? item : {
      ...item, transfers: [...item.transfers.map(entry => again.has(entry.key) ? { ...entry, state: "waiting" as const, sent: 0, error: undefined, lost: undefined } : entry), ...transfers],
      // New files during the countdown mean the customer is still adding: wait for them.
      phase: item.phase === "countdown" || item.phase === "held" ? "uploading" : item.phase, countdown: undefined
    }));
  }, []);

  const submit = useCallback(async (key: string) => {
    const spaceId = spaceOf.current.get(key);
    if (!spaceId) return;
    patch(key, { phase: "submitting", countdown: undefined, error: undefined });
    try {
      const output = linkOf.current.has(key) ? "tour" : latest.current.find(item => item.key === key)?.output ?? "auto";
      await accountRequest(`/api/account/spaces/${spaceId}/submit`, { notes: "", output });
      patch(key, { phase: "processing" });
      remember(null);
    } catch (failure) {
      track("upload_error", { step: "submit", message: (failure as Error).message });
      patch(key, { phase: "error", error: (failure as Error).message });
    }
    change.current();
  }, [patch]);

  /** Paid for or free: files start uploading, and a Matterport space starts processing. */
  const begin = useCallback((key: string) => {
    if (linkOf.current.has(key)) { patch(key, { checkoutUrl: undefined }); void submit(key); return; }
    patch(key, { phase: "uploading", checkoutUrl: undefined });
    // State settles before the pump reads the space ID.
    setTimeout(() => pump(key), 0);
  }, [patch, pump, submit]);

  /**
   * Creates the space, then pays (if needed) and uploads. A full plan holds the files until the plan changes.
   * `files` is what is about to upload, so the server can say whether the free preview fits it.
   */
  const create = useCallback(async (key: string, title: string, files?: { count: number; bytes: number }) => {
    patch(key, { phase: "creating", error: undefined });
    try {
      const link = linkOf.current.get(key);
      // A Matterport space carries its link and the customer's confirmation that they may bring it over.
      const result = await accountRequest("/api/account/spaces", { title, ...(files ? { files } : {}), ...(link ? { matterport: link.url, permission: true } : {}) });
      spaceOf.current.set(key, result.space.id);
      patch(key, { spaceId: result.space.id });
      change.current();
      const checkout = result.checkout ?? result.portal;
      if (result.space.status === "unpaid") {
        // An open payment keeps the plan chosen for it. A capture the free preview did not take says why.
        patch(key, { phase: "payment", checkoutUrl: checkout, plan: result.plan ?? null, error: result.error, previewSpace: result.previewSpace,
          note: result.previewDeclined === "large" || result.previewDeclined === "busy" || result.previewSpace ? result.previewNote : undefined });
        remember(result.space.id);
      } else {
        patch(key, { preview: Boolean(result.preview) });
        begin(key);
      }
    } catch (failure) {
      const { message, data } = failure as Error & { data?: { planFull?: boolean } };
      track(data?.planFull ? "plan_full" : "upload_error", { step: "create", message });
      patch(key, { phase: data?.planFull ? "full" : "error", error: message });
    }
  }, [begin, patch]);

  /** Starts a space from a checked Matterport link, titled after the Matterport space. */
  const startLink = useCallback(async (link: MatterportLink) => {
    const key = `batch-${Date.now()}`;
    const title = link.name || "Matterport space";
    linkOf.current.set(key, link);
    setBatches(items => [...items, { key, title, phase: "creating", transfers: [], autoStart: true, link, output: "tour" }]);
    await create(key, title);
    return key;
  }, [create]);

  /** Starts a space titled after the files. */
  const startNew = useCallback(async (files: PickedFile[]) => {
    const key = `batch-${Date.now()}`;
    const title = titleFromFiles(files);
    setBatches(items => [...items, { key, title, phase: "creating", transfers: [], autoStart: true }]);
    enqueue(key, files);
    await create(key, title, { count: files.length, bytes: files.reduce((total, item) => total + item.file.size, 0) });
    return key;
  }, [create, enqueue]);

  /**
   * Chooses how a first space is paid for. Payment opens from a plain link, so a new link
   * is prepared as soon as the plan changes rather than after the click.
   */
  const choosePlan = useCallback(async (key: string, plan: string) => {
    const batch = latest.current.find(item => item.key === key);
    if (!batch || batch.phase !== "payment") return;
    patch(key, { plan, preparing: true, checkoutOpened: false, error: undefined });
    track("plan_chosen", { plan });
    try {
      const result = await accountRequest("/api/account/billing/checkout", { plan });
      if (result.paid) { begin(key); change.current(); return; }
      patch(key, item => item.plan === plan ? { checkoutUrl: result.url, preparing: false } : {});
    } catch (failure) {
      patch(key, item => item.plan === plan ? { preparing: false, checkoutUrl: undefined, error: (failure as Error).message } : {});
    }
  }, [begin, patch]);

  /** Moves a full plan to one with room, then creates the waiting space. */
  const switchPlan = useCallback(async (key: string, plan: string) => {
    const batch = latest.current.find(item => item.key === key);
    if (!batch || batch.phase !== "full") return;
    patch(key, { preparing: true, error: undefined });
    try {
      await accountRequest("/api/account/billing/plan", { plan });
      change.current();
      patch(key, { preparing: false });
      await create(key, batch.title, batch.link ? undefined : { count: batch.transfers.length, bytes: batch.transfers.reduce((total, item) => total + item.size, 0) });
    } catch (failure) {
      patch(key, { preparing: false, error: (failure as Error).message });
    }
  }, [create, patch]);

  /** Adds files to a space that already exists. A hosted space is reprocessed only on request. */
  const startExisting = useCallback((space: { id: string; title: string; status: string }, files: PickedFile[]) => {
    const key = `batch-${Date.now()}`;
    spaceOf.current.set(key, space.id);
    setBatches(items => [...items, { key, spaceId: space.id, title: space.title, phase: "uploading", transfers: [], autoStart: space.status !== "ready" }]);
    enqueue(key, files);
    setTimeout(() => pump(key), 0);
    return key;
  }, [enqueue, pump]);

  const addFiles = useCallback((key: string, files: PickedFile[]) => {
    const batch = latest.current.find(item => item.key === key);
    if (!batch || !openPhases.includes(batch.phase)) return;
    enqueue(key, files);
    if (!["creating", "payment", "full"].includes(batch.phase)) setTimeout(() => pump(key), 0);
  }, [enqueue, pump]);

  const hold = useCallback((key: string) => patch(key, { phase: "held", countdown: undefined }), [patch]);
  const chooseOutput = useCallback((key: string, output: Output) => patch(key, { output }), [patch]);

  /** Sends the failed files again, except files the browser lost, which only choosing them again can bring back. */
  const retry = useCallback((key: string) => {
    const batch = latest.current.find(item => item.key === key);
    if (!batch) return;
    const failed = batch.transfers.filter(entry => entry.state === "failed" && !entry.lost);
    queues.current.set(key, [...(queues.current.get(key) ?? []), ...failed.map(entry => picked.current.get(entry.key)!).filter(Boolean)]);
    patch(key, item => ({ phase: "uploading", error: undefined,
      transfers: item.transfers.map(entry => entry.state === "failed" && !entry.lost ? { ...entry, state: "waiting" as const, sent: 0, error: undefined } : entry) }));
    setTimeout(() => pump(key), 0);
  }, [patch, pump]);

  /** Drops the failed files (and their unfinished records, which would hold up processing) and carries on with the rest. */
  const skipFailed = useCallback((key: string) => {
    for (const entry of latest.current.find(item => item.key === key)?.transfers ?? []) {
      if (entry.state === "failed" && entry.uploadId) void accountRequest(`/api/account/uploads/${entry.uploadId}`, undefined, "DELETE").catch(() => undefined);
    }
    setBatches(items => items.map(item => {
      if (item.key !== key) return item;
      const transfers = item.transfers.filter(entry => entry.state !== "failed");
      const settled = transfers.length > 0 && transfers.every(entry => entry.state === "done");
      return { ...item, transfers, phase: settled ? (item.autoStart ? "countdown" : "held") : item.phase, countdown: settled && item.autoStart ? AUTO_START_SECONDS : undefined };
    }));
  }, []);

  const rename = useCallback(async (key: string, title: string) => {
    const batch = latest.current.find(item => item.key === key);
    const clean = title.trim().slice(0, 200);
    if (!batch || !clean) return;
    patch(key, { title: clean });
    const spaceId = spaceOf.current.get(key);
    if (!spaceId) return;
    try { await accountRequest(`/api/account/spaces/${spaceId}`, { title: clean }, "PATCH"); change.current(); }
    catch (failure) { patch(key, { error: (failure as Error).message }); }
  }, [patch]);

  /** Gives up before paying: the empty space is removed again. */
  const cancel = useCallback(async (key: string) => {
    const batch = latest.current.find(item => item.key === key);
    track("upload_cancelled", { phase: batch?.phase ?? "unknown", paymentOpened: Boolean(batch?.checkoutOpened) });
    queues.current.delete(key);
    setBatches(items => items.filter(item => item.key !== key));
    remember(null);
    // A Matterport space that could not start processing keeps its link: its page can start it again.
    if (batch?.spaceId && (batch.phase === "payment" || (batch.phase === "error" && !batch.link)) && !batch.transfers.some(entry => entry.state === "done")) {
      await accountRequest(`/api/account/spaces/${batch.spaceId}`, undefined, "DELETE").catch(() => undefined);
    }
    change.current();
  }, []);

  const dismiss = useCallback((key: string) => setBatches(items => items.filter(item => item.key !== key)), []);

  const markCheckoutOpened = useCallback((key: string) => {
    track("checkout_opened", { plan: latest.current.find(item => item.key === key)?.plan ?? "" });
    patch(key, { checkoutOpened: true });
  }, [patch]);

  // Countdown to processing.
  const counting = batches.some(batch => batch.phase === "countdown");
  useEffect(() => {
    if (!counting) return;
    const timer = setInterval(() => {
      for (const batch of latest.current) {
        if (batch.phase !== "countdown") continue;
        if ((batch.countdown ?? 0) <= 1) void submit(batch.key);
        else patch(batch.key, { countdown: (batch.countdown ?? AUTO_START_SECONDS) - 1 });
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [counting, patch, submit]);

  // Leaving during the countdown starts processing at once instead of never.
  useEffect(() => {
    if (!counting) return;
    const leave = () => {
      for (const batch of latest.current) {
        const spaceId = spaceOf.current.get(batch.key);
        if (batch.phase !== "countdown" || !spaceId) continue;
        void fetch(`/api/account/spaces/${spaceId}/submit`, { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ notes: "", output: batch.output ?? "auto" }) }).catch(() => undefined);
      }
    };
    window.addEventListener("pagehide", leave);
    return () => window.removeEventListener("pagehide", leave);
  }, [counting]);

  // Payment happens in another tab; watch for the space to leave "unpaid".
  const paying = batches.filter(batch => batch.phase === "payment" && batch.spaceId).map(batch => `${batch.key}:${batch.spaceId}`).join(",");
  useEffect(() => {
    if (!paying) return;
    const timer = setInterval(async () => {
      for (const batch of latest.current) {
        if (batch.phase !== "payment" || !batch.spaceId) continue;
        const result = await getJson(`/api/account/spaces/${batch.spaceId}`).catch(() => undefined);
        // The marker stays until processing starts, so the checkout tab can still read it.
        if (result?.space && result.space.status !== "unpaid") { begin(batch.key); change.current(); }
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [paying, begin]);

  // Leaving the page stops uploads that are still running.
  const unfinished = batches.some(batch => batch.phase === "payment" || batch.phase === "full" || batch.transfers.some(moving));
  useEffect(() => {
    if (!unfinished) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unfinished]);

  // The tab Checkout returns to asks whether this one still holds files waiting to upload, so it
  // can say honestly where the upload is (a phone may have suspended or discarded this tab).
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(uploadsChannel);
    channel.onmessage = event => {
      if (event.data?.type === "who-has-files" && latest.current.some(batch => batchActive(batch) && batch.transfers.some(entry => entry.state !== "done"))) {
        channel.postMessage({ type: "has-files" });
      }
    };
    return () => channel.close();
  }, []);

  return { batches, startNew, startLink, startExisting, addFiles, submit, hold, chooseOutput, retry, skipFailed, rename, cancel, dismiss, markCheckoutOpened, choosePlan, switchPlan };
}

export type Uploads = ReturnType<typeof useUploadBatches>;

/** Bytes sent and an estimate of the time left, from the last few seconds of progress. */
function useRate(sent: number, total: number, active: boolean) {
  const samples = useRef<Array<[number, number]>>([]);
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!active) { samples.current = []; setLeft(null); return; }
    const now = Date.now();
    samples.current = [...samples.current.filter(([time]) => now - time < 12000), [now, sent]];
    const [first] = samples.current;
    if (!first || now - first[0] < 3000) return;
    const rate = (sent - first[1]) / ((now - first[0]) / 1000);
    setLeft(rate > 0 ? (total - sent) / rate : null);
  }, [sent, total, active]);
  return left;
}

function timeLeft(seconds: number | null) {
  if (seconds === null || !Number.isFinite(seconds)) return "";
  if (seconds < 50) return "Less than a minute left";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `About ${minutes} ${minutes === 1 ? "minute" : "minutes"} left`;
  const hours = Math.round(minutes / 6) / 10;
  return `About ${hours} ${hours === 1 ? "hour" : "hours"} left`;
}


function Pickers({ onFiles, compact = false }: { onFiles: (files: PickedFile[]) => void; compact?: boolean }) {
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  const take = (list: FileList | null) => { if (list?.length) onFiles(keepCaptures(fromList(list))); };
  // Phones and tablets ignore folder picking and would show the ordinary file picker under a misleading label.
  const [folders, setFolders] = useState(true);
  useEffect(() => setFolders(!/iPhone|iPad|iPod|Android/i.test(navigator.userAgent) && !(/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)), []);
  return <div className={cn("flex flex-wrap gap-2", compact ? "justify-start" : "justify-center max-sm:w-full max-sm:flex-col")}>
    <Button type="button" variant={compact ? "outline" : "default"} size={compact ? "sm" : "default"} onClick={() => files.current?.click()}>
      <Upload aria-hidden="true" />Upload files</Button>
    {folders && <Button type="button" variant="outline" size={compact ? "sm" : "default"} onClick={() => folder.current?.click()}><FolderUp aria-hidden="true" />Upload a folder</Button>}
    <input ref={files} type="file" multiple hidden onChange={event => { take(event.target.files); event.target.value = ""; }} />
    <input ref={folder} type="file" multiple hidden {...{ webkitdirectory: "" }} onChange={event => { take(event.target.files); event.target.value = ""; }} />
  </div>;
}

/** One button that opens the file picker, for files the browser lost and the person chooses again. */
function ChooseAgain({ onFiles, count }: { onFiles: (files: PickedFile[]) => void; count: number }) {
  const input = useRef<HTMLInputElement>(null);
  return <>
    <Button type="button" onClick={() => input.current?.click()}><FolderOpen aria-hidden="true" />{count === 1 ? "Choose the file again" : "Choose the files again"}</Button>
    <input ref={input} type="file" multiple hidden onChange={event => { if (event.target.files?.length) onFiles(keepCaptures(fromList(event.target.files))); event.target.value = ""; }} />
  </>;
}

/**
 * A Matterport space brought over from its link. The link is checked first, so the space is made with the
 * Matterport space's name, and only once the customer confirms they own it or have the owner's permission.
 */
function LinkForm({ onLink }: { onLink: (link: MatterportLink) => Promise<unknown> }) {
  const [value, setValue] = useState("");
  const [allowed, setAllowed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      const result = await accountRequest("/api/account/matterport", { url: value });
      track("matterport_link", { checked: Boolean(result.checked), sweeps: result.sweeps ?? 0 });
      await onLink({ url: result.link.url, name: result.name ?? "", sweeps: result.sweeps ?? null });
    } catch (failure) {
      track("matterport_link_refused", { message: (failure as Error).message.slice(0, 120) });
      setError((failure as Error).message);
    } finally { setBusy(false); }
  }
  return <form className="grid gap-3" onSubmit={add}>
    <div className="grid gap-1">
      <Label htmlFor="matterport-link" className="text-base font-semibold">Or bring over a Matterport space</Label>
      <p className="text-sm text-pretty text-muted-foreground">Paste its link and we copy its 360 photos, where each was taken, the dollhouse and its tags. No E57 needed.</p>
    </div>
    <InputGroup>
      <InputGroupAddon><Link2 aria-hidden="true" /></InputGroupAddon>
      <InputGroupInput id="matterport-link" type="text" inputMode="url" autoComplete="off" spellCheck={false} maxLength={2000}
        placeholder="https://my.matterport.com/show/?m=…" value={value} onChange={event => setValue(event.target.value)} />
    </InputGroup>
    <div className="flex items-center gap-2.5">
      <Checkbox id="matterport-permission" checked={allowed} onCheckedChange={checked => setAllowed(checked === true)} />
      <Label htmlFor="matterport-permission" className="leading-snug font-normal">I own this space or have the owner&apos;s permission</Label>
    </div>
    {error && <Alert variant="destructive" className="animate-in fade-in slide-in-from-top-1"><CircleAlert aria-hidden="true" /><AlertDescription>{error}</AlertDescription></Alert>}
    <div><Button type="submit" variant="secondary" className="max-sm:w-full" disabled={busy || !allowed || !value.trim()}>{busy ? <><Spinner aria-hidden="true" />Checking the link…</> : "Bring it over"}</Button></div>
    <p className="text-sm text-muted-foreground">Bringing over many spaces? <a href="/account/import" className="font-medium text-foreground underline underline-offset-4 transition-colors hover:text-foreground/70">Paste a list of links or choose a CSV file</a>.</p>
  </form>;
}

/** A progress bar that eases to each new value, with a shimmer running through it while bytes are moving. */
function Meter({ value, label, active = false, className, indicator }: { value: number; label: string; active?: boolean; className?: string; indicator?: string }) {
  const clamped = Math.max(0, Math.min(100, value || 0));
  return <div className={cn("relative", className)}>
    <Progress value={clamped} aria-label={label} aria-valuenow={Math.round(clamped)}
      className={cn("h-1.5 bg-muted [&>[data-slot=progress-indicator]]:duration-500 [&>[data-slot=progress-indicator]]:ease-out", indicator)} />
    {active && clamped > 0 && <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 overflow-hidden rounded-full transition-[width] duration-500 ease-out" style={{ width: `${clamped}%` }}>
      <span className="absolute inset-y-0 left-0 w-2/5 animate-shimmer bg-linear-to-r from-transparent via-white/60 to-transparent" />
    </span>}
  </div>;
}

/** How new spaces are paid for, shown when they are created. */
export type PlanChoice = {
  plans: Plan[];
  /** The plan the account is on, if hosting is active. */
  current: string | null;
  /** Spaces the account has, which a plan must cover. */
  spaces: number;
  brand: string;
  sourceUrl: string | null;
  salesEmail: string | null;
};

export default function UploadModal({ open, onClose, uploads, batchKey, onBatch, existing, maxBytes, priceHint, billing }: {
  open: boolean;
  onClose: () => void;
  uploads: Uploads;
  batchKey: string | null;
  onBatch: (key: string) => void;
  /** Adding files to this space instead of creating one. */
  existing?: SpaceView;
  maxBytes: number;
  priceHint?: string;
  billing?: PlanChoice;
}) {
  const [dragging, setDragging] = useState(false);
  const [reading, setReading] = useState(false);
  // Files that cannot become a space, said before one is made (and before a free preview is spent on them).
  const [refused, setRefused] = useState("");
  const dialog = useRef<HTMLDivElement>(null);
  const previous = useRef<HTMLElement | null>(null);
  const batch = uploads.batches.find(item => item.key === batchKey);
  const close = useCallback(() => {
    track("upload_closed", { phase: batch?.phase ?? "empty", files: batch?.transfers.length ?? 0, paymentOpened: Boolean(batch?.checkoutOpened) });
    onClose();
  }, [batch, onClose]);
  useEffect(() => { if (open) { track("upload_opened", { existing: Boolean(existing) }); setRefused(""); } }, [open, existing]);

  const receive = useCallback(async (files: PickedFile[]) => {
    const usable = keepCaptures(files);
    const kinds = [...new Set(files.map(item => item.file.name.split(".").pop()?.toLowerCase() ?? ""))].filter(Boolean).slice(0, 10).join(",");
    const documents = !batch && !existing && onlyDocuments(usable.map(item => item.file.name));
    track(usable.length && !documents ? "files_chosen" : "files_rejected", { count: usable.length, skipped: files.length - usable.length, kinds,
      bytes: usable.reduce((total, item) => total + item.file.size, 0), ...(documents ? { reason: "documents" } : {}) });
    setRefused(documents ? documentsRefusal : "");
    if (!usable.length || documents) return;
    if (batch && openPhases.includes(batch.phase)) uploads.addFiles(batch.key, usable);
    else onBatch(existing ? uploads.startExisting(existing, usable) : await uploads.startNew(usable));
  }, [batch, existing, onBatch, uploads]);
  const latestReceive = useRef(receive);
  latestReceive.current = receive;

  // A Matterport space takes no files.
  const canAdd = !batch || (!batch.link && openPhases.includes(batch.phase));

  // The sheet takes files dropped anywhere while it is open, over the dialog or the page behind it.
  useEffect(() => {
    if (!open || !canAdd) { setDragging(false); return; }
    let depth = 0;
    const hasFiles = (event: globalThis.DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes("Files");
    const enter = (event: globalThis.DragEvent) => { if (hasFiles(event)) { depth++; setDragging(true); } };
    const over = (event: globalThis.DragEvent) => { if (hasFiles(event)) { event.preventDefault(); setDragging(true); } };
    const leave = (event: globalThis.DragEvent) => { if (hasFiles(event) && --depth <= 0) { depth = 0; setDragging(false); } };
    const end = () => { depth = 0; setDragging(false); };
    const drop = (event: globalThis.DragEvent) => {
      if (!event.dataTransfer || !hasFiles(event)) return;
      event.preventDefault();
      end();
      setReading(true);
      readDrop(event.dataTransfer).then(files => latestReceive.current(files)).catch(failure => reportError("drop", failure)).finally(() => setReading(false));
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragend", end);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragend", end);
      window.removeEventListener("drop", drop);
    };
  }, [open, canAdd]);

  const transfers = batch?.transfers ?? [];
  const total = transfers.reduce((sum, item) => sum + item.size, 0);
  const sent = transfers.reduce((sum, item) => sum + Math.min(item.sent, item.size), 0);
  const done = transfers.filter(item => item.state === "done").length;
  const failed = transfers.filter(item => item.state === "failed");
  const uploadingNow = transfers.some(item => item.state === "uploading" || item.state === "retrying");
  const left = useRate(sent, total, uploadingNow);

  const heading = existing ? `Add files to ${existing.title}` : batch?.phase === "processing" ? "Space added" : "Add a space";
  const closeLabel = batch && !batch.link && batchActive(batch) && batch.phase !== "payment" && batch.phase !== "full" ? "Close, keep uploading" : "Close";

  return <Dialog open={open} onOpenChange={next => { if (!next) close(); }}>
    <DialogContent ref={dialog} tabIndex={-1} showCloseButton={false} aria-describedby={undefined}
      // The sheet itself takes focus, as before, so its title is read first; closing returns focus to where it was.
      onOpenAutoFocus={event => { event.preventDefault(); previous.current = document.activeElement as HTMLElement | null; dialog.current?.focus(); }}
      onCloseAutoFocus={event => { event.preventDefault(); previous.current?.focus?.(); }}
      // Uploads and payment are not lost to a stray click beside the sheet; Escape and Close still close it.
      onPointerDownOutside={event => event.preventDefault()}
      className={cn("flex max-h-[min(920px,calc(100dvh-2rem))] flex-col gap-0 overflow-hidden p-0 transition-[max-width] duration-300 ease-out sm:max-w-2xl",
        batch && canAdd && "lg:max-w-5xl", batch && !canAdd && "lg:max-w-3xl",
        "max-sm:top-0 max-sm:left-0 max-sm:h-dvh max-sm:max-h-none max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0")}>
      <div className="flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3 sm:px-6">
        <DialogTitle className="min-w-0 truncate text-base font-semibold tracking-tight">{heading}</DialogTitle>
        <Button type="button" variant="ghost" size="sm" className="-mr-2 shrink-0 text-muted-foreground" onClick={close}>
          <span className="max-sm:sr-only">{closeLabel}</span><X aria-hidden="true" /></Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {!batch ? <div className="grid gap-6 p-4 sm:p-6">
          <div className={cn("flex flex-col items-center gap-5 rounded-xl border-2 border-dashed px-4 py-8 text-center transition-all duration-200 ease-out sm:px-8 sm:py-10",
            dragging ? "scale-[1.01] border-primary bg-accent shadow-sm ring-4 ring-primary/10" : "border-border bg-muted/30")}>
            <div className={cn("relative transition-transform duration-300 ease-out", dragging && "-translate-y-1 scale-105")}>
              <ConstructionDrawing className="w-32 sm:w-40" />
              <span className={cn("absolute -right-1 bottom-1 grid size-10 place-items-center rounded-full border bg-background text-foreground shadow-sm transition-all duration-200",
                dragging && "border-primary bg-primary text-primary-foreground")} aria-hidden="true">
                {reading ? <Spinner className="size-4" /> : <CloudUpload className={cn("size-4", dragging && "animate-bounce")} />}
              </span>
            </div>
            <p className="text-lg font-semibold tracking-tight text-balance sm:text-xl">{reading ? "Reading your files…" : dragging ? "Drop to add them" : "Drop capture files or a folder here"}</p>
            <Pickers onFiles={files => void receive(files)} />
            {refused && <Alert variant="destructive" className="max-w-md text-left animate-in fade-in slide-in-from-top-1"><CircleAlert aria-hidden="true" /><AlertDescription>{refused}</AlertDescription></Alert>}
            <p className="max-w-md text-sm text-pretty text-muted-foreground">E57 and Matterport exports, Gaussian splats, 360 photos and video, phone video and photos, point clouds and meshes, up to {formatBytes(maxBytes)} per space.
              {existing ? "" : " The title comes from your file names."}</p>
            <p className="max-w-md text-xs text-pretty text-muted-foreground">{captureKinds}</p>
            {priceHint && <p className="max-w-md text-sm text-pretty text-muted-foreground">{priceHint}</p>}
          </div>
          {!existing && <>
            <Separator />
            <LinkForm onLink={async link => onBatch(await uploads.startLink(link))} />
          </>}
        </div>

        : <div className={cn("grid items-start gap-6 p-4 sm:p-6", canAdd && "lg:grid-cols-[minmax(0,1fr)_280px]")}>
          <div className="grid min-w-0 gap-5">
            {!existing && <div className="grid gap-1">
              <Label htmlFor="upload-title" className="text-xs font-medium text-muted-foreground">Title</Label>
              <Input id="upload-title" defaultValue={batch.title} key={batch.key} maxLength={200}
                className="h-auto rounded-none border-0 border-b border-transparent px-0 py-1 text-2xl font-semibold tracking-tight shadow-none transition-colors hover:border-border focus-visible:border-foreground focus-visible:ring-0 md:text-3xl"
                onBlur={event => { if (event.target.value.trim() && event.target.value.trim() !== batch.title) void uploads.rename(batch.key, event.target.value); }}
                onKeyDown={event => { if (event.key === "Enter") (event.target as HTMLInputElement).blur(); }} />
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Pencil aria-hidden="true" className="size-3" />{batch.link ? "Taken from the Matterport space." : "Taken from your file names."} You can change it any time.</p>
            </div>}

            <Status batch={batch} uploads={uploads} total={total} sent={sent} done={done} failed={failed.length} left={left} onClose={close} existing={Boolean(existing)}
              billing={billing} onFiles={files => void receive(files)} />

            {batch.link && <ul className="overflow-hidden rounded-xl border" aria-label="Matterport space">
              <li className="flex items-center gap-3 px-3 py-3 text-sm sm:px-4">
                <span className="grid size-9 shrink-0 place-items-center rounded-md border bg-muted/50 text-muted-foreground" aria-hidden="true"><Link2 className="size-4" /></span>
                <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{batch.link.url}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{batch.link.sweeps ? `${batch.link.sweeps} scan points` : "Matterport space"}</span>
              </li>
            </ul>}

            {transfers.length > 0 && <ul className="divide-y overflow-hidden rounded-xl border" aria-label="Files">
              {transfers.map(item => {
                const Icon = fileIcon(item.name);
                const settled = item.state === "done" || item.state === "failed";
                return <li key={item.key} className="grid gap-2.5 px-3 py-3 animate-in fade-in slide-in-from-bottom-1 duration-300 sm:px-4" data-state={item.state}>
                  <div className="flex items-start gap-3">
                    <span className={cn("grid size-9 shrink-0 place-items-center rounded-md border bg-muted/50 text-muted-foreground transition-colors duration-300",
                      item.state === "done" && "border-success/30 bg-success/10 text-success", item.state === "failed" && "border-destructive/30 bg-destructive/10 text-destructive")} aria-hidden="true">
                      {item.state === "done" ? <Check className="size-4 animate-pop" /> : item.state === "failed" ? <CircleAlert className="size-4 animate-pop" />
                        : item.state === "retrying" ? <WifiOff className="size-4 animate-pulse" /> : <Icon className="size-4" />}
                    </span>
                    <span className="grid min-w-0 flex-1 gap-0.5 pt-0.5">
                      <span className="text-sm font-medium [overflow-wrap:anywhere]">{item.name}</span>
                      <span className={cn("text-xs tabular-nums", item.state === "failed" ? "text-destructive" : "text-muted-foreground")}>{item.state === "failed" ? item.error
                        : item.state === "done" ? formatBytes(item.size)
                        : item.state === "waiting" ? `${formatBytes(item.size)}, waiting`
                        : `${item.state === "retrying" ? "Reconnecting, " : ""}${Math.floor(item.sent / item.size * 100)}%`}</span>
                    </span>
                  </div>
                  <Meter value={item.sent / item.size * 100} label={`${item.name} upload progress`} active={item.state === "uploading"}
                    className={cn("transition-opacity duration-300", item.state === "waiting" && "opacity-50", settled && "opacity-70")}
                    indicator={item.state === "failed" ? "[&>[data-slot=progress-indicator]]:bg-destructive" : item.state === "done" ? "[&>[data-slot=progress-indicator]]:bg-success" : undefined} />
                </li>;
              })}
            </ul>}
          </div>

          {canAdd && <aside className="lg:sticky lg:top-0">
            <div className={cn("grid gap-3 rounded-xl border-2 border-dashed p-4 transition-all duration-200 ease-out",
              dragging ? "scale-[1.02] border-primary bg-accent ring-4 ring-primary/10" : "bg-muted/20")}>
              <span className={cn("grid size-9 place-items-center rounded-full border bg-background text-muted-foreground shadow-xs transition-all duration-200",
                dragging && "-translate-y-0.5 border-primary bg-primary text-primary-foreground")} aria-hidden="true"><Upload className="size-4" /></span>
              <p className="text-sm text-muted-foreground"><strong className="mb-0.5 block font-semibold text-foreground">Add more files</strong>Drop them anywhere on this sheet, or choose them.</p>
              <Pickers compact onFiles={files => void receive(files)} />
            </div>
          </aside>}
        </div>}
      </div>

      {batch && canAdd && dragging && <div aria-hidden="true"
        className="pointer-events-none absolute inset-2 z-10 grid place-items-center rounded-xl border-2 border-dashed border-primary bg-background/85 backdrop-blur-sm animate-in fade-in zoom-in-[0.98] duration-150">
        <div className="flex flex-col items-center gap-3">
          <span className="grid size-12 place-items-center rounded-full bg-primary text-primary-foreground shadow-md"><CloudUpload className="size-5 animate-bounce" /></span>
          <p className="text-lg font-semibold tracking-tight">Drop to add them</p>
        </div>
      </div>}
    </DialogContent>
  </Dialog>;
}

/** Cancelling before the space is paid for or created, after a confirmation. */
function ConfirmCancel({ onConfirm, text }: { onConfirm: () => void; text: string }) {
  return <AlertDialog>
    <AlertDialogTrigger asChild><Button type="button" variant="ghost">Cancel</Button></AlertDialogTrigger>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Cancel this space?</AlertDialogTitle>
        <AlertDialogDescription>{text}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>Keep going</AlertDialogCancel>
        <AlertDialogAction variant="destructive" onClick={onConfirm}>Cancel the space</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}

/** The sheet's status block: an icon, a heading and what comes next. It eases in each time the step changes. */
function Panel({ icon, title, tone = "default", wide = false, children }: { icon: ReactNode; title: string; tone?: "default" | "done" | "error"; wide?: boolean; children: ReactNode }) {
  return <div className={cn("grid gap-3 rounded-xl border p-4 animate-in fade-in slide-in-from-bottom-1 duration-300 sm:p-5", wide && "gap-4",
    tone === "done" ? "border-success/30 bg-success/5" : tone === "error" ? "border-destructive/30 bg-destructive/5" : "bg-muted/30")}>
    <div className="flex items-center gap-3">
      <span className={cn("grid size-8 shrink-0 place-items-center rounded-full border bg-background shadow-xs [&_svg]:size-4",
        tone === "done" && "border-success/30 text-success", tone === "error" && "border-destructive/30 text-destructive")} aria-hidden="true">{icon}</span>
      <h3 className="text-base font-semibold tracking-tight">{title}</h3>
    </div>
    {children}
  </div>;
}

const statusText = "text-sm text-pretty text-muted-foreground tabular-nums";
const hint = "text-xs text-pretty text-muted-foreground";
const actions = "flex flex-wrap items-center gap-2";
const arrow = <ArrowRight aria-hidden="true" className="transition-transform duration-200 group-hover/button:translate-x-0.5" />;

/** A new space the current plan has no room for: the files wait while the customer picks a plan with room. */
function PlanFull({ batch, uploads, billing }: { batch: Batch; uploads: Uploads; billing?: PlanChoice }) {
  const plans = billing?.plans ?? [];
  const needed = (billing?.spaces ?? 0) + 1;
  // The cheapest plan with room comes chosen.
  const cost = (plan: Plan) => plan.spaces === null ? plan.amount * needed : plan.amount;
  const fits = plans.filter(plan => plan.id !== billing?.current && (plan.spaces === null || plan.spaces >= needed)).sort((a, b) => cost(a) - cost(b));
  const [choice, setChoice] = useState<string | null>(null);
  const selected = choice ?? fits[0]?.id ?? null;
  const target = plans.find(plan => plan.id === selected);
  const current = plans.find(plan => plan.id === billing?.current);
  return <Panel icon={<CircleAlert className="text-amber-600" />} title="Your plan is full" wide>
    <p className={statusText}>{current?.spaces ? `${current.name} covers ${current.spaces} spaces and all of them are in use.` : batch.error}
      {" "}Pick a plan with room and your files upload right after.</p>
    {plans.length > 0 && <PlanPicker plans={plans} selected={selected} needed={needed} current={billing?.current} name={`switch-${batch.key}`}
      label="Plans with room" disabled={batch.preparing} onSelect={id => { if (id !== billing?.current) setChoice(id); }} />}
    <div className={actions}>
      {target && <Button type="button" className="group/button" disabled={batch.preparing}
        onClick={() => void uploads.switchPlan(batch.key, target.id)}>{batch.preparing && <Spinner aria-hidden="true" />}{batch.preparing ? "Changing plans…" : `Switch to ${target.spaces === null ? "pay as you go" : target.name}`}
        {!batch.preparing && arrow}</Button>}
      <ConfirmCancel text="The files you chose won't upload." onConfirm={() => void uploads.cancel(batch.key)} />
    </div>
    <p className={hint}>The change applies now, and your next invoice is prorated for the rest of this period.</p>
  </Panel>;
}

const outputOptions: { value: Output; name: string; text: string; example: string }[] = [
  { value: "splat", name: "3DGS", text: "A 3D Gaussian splat visitors move through freely.", example: "/examples/3dgs" },
  { value: "tour", name: "360 tour", text: "Visitors step between 360 photos. Needs 360 photos, 360 video or an E57 scan.", example: "/examples/360-tour" }
];

/** Whether the capture becomes a 3D Gaussian splat or a tour of 360 panoramas, each shown by a looping example. */
function OutputChoice({ batch, uploads }: { batch: Batch; uploads: Uploads }) {
  const chosen = batch.output ?? defaultOutput(batch);
  return <FieldSet className="mt-1 min-w-0 gap-2">
    <FieldLegend variant="label" className="mb-1 text-foreground">Build as</FieldLegend>
    <RadioGroup value={chosen} onValueChange={value => uploads.chooseOutput(batch.key, value as Output)} className="grid grid-cols-2 gap-2 sm:gap-3">
      {outputOptions.map(option => {
        const id = `output-${batch.key}-${option.value}`;
        return <label key={option.value} htmlFor={id} className={cn("group/option grid min-w-0 cursor-pointer content-start gap-2 rounded-lg border bg-background p-2 pb-3 transition-all duration-200 hover:bg-accent/40 has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50",
          chosen === option.value && "border-primary ring-1 ring-primary")}>
          <picture className="block overflow-hidden rounded-md bg-muted">
            <source srcSet={`${option.example}.jpg`} media="(prefers-reduced-motion: reduce)" />
            <img src={`${option.example}.gif`} alt="" width={240} height={150} loading="lazy" className="aspect-[8/5] w-full object-cover transition-transform duration-500 ease-out group-hover/option:scale-[1.03]" />
          </picture>
          <span className="flex items-center gap-2 px-1 text-sm font-medium"><RadioGroupItem id={id} value={option.value} />{option.name}</span>
          <span className="px-1 text-xs leading-snug text-muted-foreground">{option.text}</span>
        </label>;
      })}
    </RadioGroup>
  </FieldSet>;
}

function Status({ batch, uploads, total, sent, done, failed, left, onClose, existing, billing, onFiles }: {
  batch: Batch; uploads: Uploads; total: number; sent: number; done: number; failed: number; left: number | null; onClose: () => void; existing: boolean;
  billing?: PlanChoice; onFiles: (files: PickedFile[]) => void;
}) {
  const count = batch.transfers.length;
  const files = `${count} ${count === 1 ? "file" : "files"}`;
  // A failure a free preview cannot get past: hosting lifts it.
  const gate = batch.transfers.find(entry => entry.state === "failed" && entry.gate)?.gate;
  // What the space is made from, in a few words.
  const what = batch.link ? `Matterport space${batch.link.sweeps ? `, ${batch.link.sweeps} scan points` : ""}` : `${files}, ${formatBytes(total)}`;
  const after = batch.link ? "Processing starts here" : "Your files start uploading here";
  if (batch.phase === "creating") return <Panel key="creating" icon={<Spinner />} title="Setting up the space"><p className={statusText}>{what}</p></Panel>;

  if (batch.phase === "payment") {
    const plans = billing?.plans ?? [];
    const plan = plans.find(item => item.id === batch.plan) ?? plans[0];
    const price = plan && `${formatMoney(plan.amount, plan.currency)} ${formatPeriod(plan.interval, plan.intervalCount)}`;
    return <Panel key="payment" icon={batch.checkoutOpened ? <Spinner /> : <CreditCard />} title={batch.checkoutOpened ? "Waiting for payment" : "Start hosting"} wide>
      {plan && <p className={statusText}>{plan.spaces === null ? `You're on pay as you go, so each space you upload adds ${price}.${plans.length > 1 ? " A plan covers a set number of spaces for one price." : ""}`
        : `${plan.name} covers up to ${plan.spaces} spaces for ${price}.`}</p>}
      {batch.note && <Alert role="status"><Info aria-hidden="true" /><AlertDescription className="text-foreground">{batch.note}</AlertDescription></Alert>}
      {batch.previewSpace && <Button asChild variant="outline" className="group/button w-fit max-w-full">
        <a href={`/account/spaces/${batch.previewSpace.id}`} onClick={event => { event.preventDefault(); const href = event.currentTarget.href; void uploads.cancel(batch.key).then(() => window.location.assign(href)); }}>
          <span className="truncate">Open {batch.previewSpace.title}</span>{arrow}</a>
      </Button>}
      {plans.length > 1 && <PlanPicker plans={plans} selected={plan?.id ?? null} needed={billing?.spaces || 1} name={`plan-${batch.key}`}
        label="How you pay" disabled={batch.preparing} onSelect={id => void uploads.choosePlan(batch.key, id)} />}
      {billing && <EnterpriseNote email={billing.salesEmail} />}
      {billing && <OpenSourceNote brand={billing.brand} sourceUrl={billing.sourceUrl} />}
      {batch.error && <Alert variant="destructive"><CircleAlert aria-hidden="true" /><AlertDescription>{batch.error}</AlertDescription></Alert>}
      <div className={actions}>
        {batch.preparing ? <Button type="button" disabled><Spinner aria-hidden="true" />Preparing payment…</Button>
          : batch.checkoutUrl ? <Button asChild className="group/button"><a href={batch.checkoutUrl} target="_blank" rel="noopener" onClick={() => uploads.markCheckoutOpened(batch.key)}>
            {batch.checkoutOpened ? "Open payment again" : "Continue to payment"}<ArrowUpRight aria-hidden="true" className="transition-transform duration-200 group-hover/button:translate-x-0.5 group-hover/button:-translate-y-0.5" /></a></Button>
          : <Button type="button" onClick={() => void uploads.choosePlan(batch.key, plan?.id ?? "")}><RotateCw aria-hidden="true" />Try payment again</Button>}
        <ConfirmCancel text="The space you started is removed, and nothing is uploaded or charged." onConfirm={() => void uploads.cancel(batch.key)} />
      </div>
      <p className={hint}>{batch.checkoutOpened ? `Finish paying in the other tab. ${after} as soon as payment goes through.`
        : `Payment opens in a new tab. ${after} as soon as it goes through.`}</p>
    </Panel>;
  }

  if (batch.phase === "full") return <PlanFull key="full" batch={batch} uploads={uploads} billing={billing} />;

  if (batch.phase === "uploading" && !count) return <Panel key="empty" icon={<Upload />} title="Add your files"><p className={statusText}>Drop them on this sheet or choose them below.</p></Panel>;

  // Files the browser lost: trying again sends nothing, choosing them again carries on where they stopped.
  const lost = batch.phase === "uploading" ? batch.transfers.filter(entry => entry.state === "failed" && entry.lost).length : 0;
  if (batch.phase === "uploading") return <Panel key="uploading" icon={failed ? <CircleAlert /> : <Spinner />} title={failed ? `${failed} ${failed === 1 ? "file" : "files"} did not upload` : `Uploading ${files}`}
    tone={failed ? "error" : "default"} wide>
    <div className="grid gap-2">
      <p className={cn(statusText, "flex flex-wrap justify-between gap-x-3")}>
        <span>{formatBytes(sent)} of {formatBytes(total)}{left !== null && !failed ? `. ${timeLeft(left)}` : ""}</span>
        {total > 0 && <span className="font-medium text-foreground">{Math.floor(sent / total * 100)}%</span>}
      </p>
      <Meter value={total ? sent / total * 100 : 0} label="Upload progress" active={!failed && sent < total} indicator={failed ? "[&>[data-slot=progress-indicator]]:bg-destructive" : undefined} className="[&_[data-slot=progress]]:h-2" />
    </div>
    {lost > 0 && <Alert role="status"><Info aria-hidden="true" /><AlertDescription className="text-foreground">{lost === 1
      ? "Your browser can no longer read one file, so trying again can't send it. Choose the same file again and it carries on where it stopped."
      : `Your browser can no longer read ${lost} files, so trying again can't send them. Choose the same files again and they carry on where they stopped.`}</AlertDescription></Alert>}
    <OutputChoice batch={batch} uploads={uploads} />
    {failed ? <div className={actions}>
      {gate ? <Button asChild variant="brand" className="group/button"><a href={gate}>Start hosting{arrow}</a></Button>
        : lost ? <ChooseAgain onFiles={onFiles} count={lost} />
        : <Button type="button" onClick={() => uploads.retry(batch.key)}><RotateCw aria-hidden="true" />Try again</Button>}
      {lost > 0 && lost < failed && <Button type="button" variant="outline" onClick={() => uploads.retry(batch.key)}><RotateCw aria-hidden="true" />Try the others again</Button>}
      {done > 0 && <Button type="button" variant="ghost" onClick={() => uploads.skipFailed(batch.key)}>Leave {failed === 1 ? "it" : "them"} out</Button>}
    </div> : <p className={hint}>You can close this sheet. Uploads keep going while this page stays open.</p>}
  </Panel>;

  if (batch.phase === "countdown" || batch.phase === "held") return <Panel key="complete" icon={<Check className="animate-pop" />} title="Upload complete" tone="done" wide>
    <p className={statusText}>{batch.phase === "countdown" ? `Processing starts in ${batch.countdown} s.` : existing && !batch.autoStart
      ? "The space stays as it is until you process it again with these files." : "Start processing when every file is here."}</p>
    {batch.phase === "countdown" && <div className="h-1 overflow-hidden rounded-full bg-success/15" aria-hidden="true">
      <div className="h-full rounded-full bg-success transition-[width] duration-1000 ease-linear" style={{ width: `${Math.max(0, ((batch.countdown ?? 1) - 1) / AUTO_START_SECONDS) * 100}%` }} />
    </div>}
    <OutputChoice batch={batch} uploads={uploads} />
    <div className={actions}>
      <Button type="button" className="group/button" onClick={() => void uploads.submit(batch.key)}>{batch.phase === "countdown" ? "Start now"
        : existing && !batch.autoStart ? "Reprocess with these files" : "Start processing"}{arrow}</Button>
      {batch.phase === "countdown" && <Button type="button" variant="ghost" onClick={() => uploads.hold(batch.key)}>Wait, I am adding more files</Button>}
    </div>
  </Panel>;

  if (batch.phase === "submitting") return <Panel key="submitting" icon={<Spinner />} title="Starting processing"><p className={statusText}>{what}</p></Panel>;

  if (batch.phase === "processing") return <Panel key="processing" icon={<CircleCheck className="animate-pop" />} title="Processing started" tone="done">
    <p className={statusText}>{`${batch.link ? "An agent is bringing over your Matterport space." : "An agent is turning your files into a space."} ${batch.preview
      ? "It stays private to you, and we will email you when it is ready to open. Then you can start hosting to publish it, so you can close this sheet."
      : "We will email you when it is ready, so you can close this sheet."}`}</p>
    <div className={actions}>
      <Button type="button" onClick={() => { uploads.dismiss(batch.key); onClose(); }}>Done</Button>
      {!existing && batch.spaceId && <Button asChild variant="ghost" className="group/button"><a href={`/account/spaces/${batch.spaceId}`}>Open the space page{arrow}</a></Button>}
    </div>
  </Panel>;

  return <Panel key="error" icon={<CircleAlert />} title="Something went wrong" tone="error">
    <Alert variant="destructive"><CircleAlert aria-hidden="true" /><AlertDescription>{batch.error ?? "Try again."}</AlertDescription></Alert>
    <div className={actions}>
      {batch.spaceId && (done > 0 || batch.link) && <Button type="button" onClick={() => void uploads.submit(batch.key)}>Start processing</Button>}
      <Button type="button" variant="ghost" onClick={() => void uploads.cancel(batch.key)}>Close</Button>
    </div>
  </Panel>;
}

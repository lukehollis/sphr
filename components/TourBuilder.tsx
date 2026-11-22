"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type CSSProperties, type ReactNode } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, ArrowUpRight, Box, Camera, ChartBar, Check, ChevronDown, CircleAlert, Copy, Crosshair, Eye, Gem, Globe, Info, Lock, Mail, Moon, Move3d, Play, Plus, RefreshCw, Rotate3d, Route, Scale3d, Search, Send, Sparkles, Sun, Trash2, TriangleAlert, X } from "lucide-react";
import { toast } from "sonner";
import SphrApp from "./SphrApp";
import ThemeScope from "./ThemeScope";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@/components/ui/input-group";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Toggle } from "@/components/ui/toggle";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { SceneListing } from "@/lib/scene-types";
import type { SceneEdits } from "@/lib/scene-edits";
import type { ObjectTransform, RuntimeState } from "@/lib/types";
import type { ViewerSession } from "@/lib/viewer/ViewerSession";
import type { GizmoMode, ViewCamera } from "@/lib/three/SphrRuntime";
import { stopToTourPoint } from "@/lib/experience/apply";
import { effectEntries, effectEntry, lookEntries, lookEntry, shapeEntries, shapeEntry, skyEntries, skyEntry, soundEntries } from "@/lib/experience/packs";
import { resolveParams, skyTurnToward, waitsForCue, type ParamSpec, type SkyKind, type SkyMeta } from "@/lib/experience/registry";
import { EARTH_RANGE, LOOK_TRANSITIONS, newId, SKY_RANGES, type EarthPlace, type EffectInstance, type Experience, type ExperienceKind, type ExperienceStop, type LookTransition, type PlacedObject, type StopLook, type StopSky, type Vec3 } from "@/lib/experience/types";
import { parseExperience } from "@/lib/experience/validate";
import { farFinds, placeObjectAt } from "@/lib/experience/placement";
import { matchModel, stem } from "@/lib/experience/library-search";
import type { LibraryModel } from "@/lib/experience/library";

type Props = {
  scene: SceneListing;
  edits: Pick<SceneEdits, "title" | "startView"> & { variants?: string | null; reconstruction?: string | null };
  initial: Experience;
  saved: { experience: Experience | null; revision: number };
  library: LibraryModel[];
  agentReady: boolean;
  /** Drafts the agent makes free each month, for an account without a plan (building by hand is always free). */
  freeDrafts?: number;
  back: { href: string; label: string };
  api: string;
  /** A customer's own tour of the space, with its own title, link and sharing. */
  tour?: { id: string; title: string; public: boolean; path: string; spaceTitle: string };
};

type Turn = { prompt: string; reply: string };
type Anchor = { nodeId?: string; face?: number; view?: string; x: number; y: number };
type Tab = "stops" | "objects" | "effects" | "look" | "sky" | "map";

const STARTER_PROMPTS: Record<ExperienceKind, { label: string; prompt: string }[]> = {
  hunt: [
    {
      label: "7-clue classroom hunt",
      prompt: "Create a 7-clue classroom scavenger hunt around this space where each hidden object has a clever clue, a directional hint, and reveals a real historical or architectural fact when found."
    },
    {
      label: "Riddle & mystery hunt",
      prompt: "Hide 7 mysterious artifacts around this space with rhyming riddles as clues, a helpful hint for each, and atmospheric background music."
    },
    {
      label: "Kids treasure hunt",
      prompt: "Hide 7 playful treasures around this space for kids, with fun clues, encouraging hints, and celebratory sound effects."
    }
  ],
  tour: [
    {
      label: "7-stop highlight tour",
      prompt: "Walk visitors through this space in 7 stops starting at the entrance, pointing out key architectural and historical details with warm narration and calm background music."
    },
    {
      label: "Story & atmosphere tour",
      prompt: "Build a 7-stop atmospheric story tour through this space using dramatic sky lighting, visual looks at key moments, and immersive sound."
    },
    {
      label: "Student field trip",
      prompt: "Create a 7-stop interactive field trip for students explaining how this place was built, who used it, and what details to look closely at."
    }
  ]
};

const ALL_STARTER_TEXTS = new Set(
  [...STARTER_PROMPTS.hunt, ...STARTER_PROMPTS.tour].map((item) => item.prompt)
);

function updateFor(draft: Experience, standalone: boolean) {
  return { kind: draft.kind, objects: draft.objects, effects: draft.effects, points: draft.stops.map(stopToTourPoint), finale: draft.finale, look: draft.look, sky: draft.sky, place: draft.place, standalone };
}

export default function TourBuilder({ scene, edits, initial, saved: initialSaved, library, agentReady, freeDrafts, back, api, tour }: Props) {
  const session = useRef<ViewerSession | null>(null);
  const views = useRef(new Map<string, ViewCamera>());
  const [draft, setDraftState] = useState<Experience>(initial);
  const [saved, setSaved] = useState(initialSaved);
  const [baseline, setBaseline] = useState(() => JSON.stringify(initial));
  const [meta, setMeta] = useState({ title: tour?.title ?? "", public: tour?.public ?? false });
  const [savedMeta, setSavedMeta] = useState(meta);
  const [link, setLink] = useState(tour?.path ?? scene.scenePath);
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<RuntimeState | null>(null);
  const [tab, setTab] = useState<Tab>("stops");
  const [openStop, setOpenStop] = useState<string | null>(initial.stops[0]?.id ?? null);
  const [selected, setSelected] = useState<string | null>(null);
  const [gizmo, setGizmo] = useState<GizmoMode>("translate");
  const [preview, setPreview] = useState(false);
  const [prompt, setPrompt] = useState(() =>
    tour && initial.stops.length === 0 ? STARTER_PROMPTS[initial.kind][0].prompt : ""
  );
  const [turns, setTurns] = useState<Turn[]>([]);
  const [thinking, setThinking] = useState(false);
  const [agentLogs, setAgentLogs] = useState<{ text: string; at: number }[]>([]);
  const [logOpen, setLogOpen] = useState(true);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [justUpdated, setJustUpdated] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Where to choose a plan once the free drafts are used.
  const [planLink, setPlanLink] = useState("");
  const [message, setMessage] = useState("");
  const [revision, setRevision] = useState(0);
  const [adding, setAdding] = useState(false);
  const pushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const logListRef = useRef<HTMLOListElement | null>(null);
  const leaving = useRef(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  const standalone = Boolean(tour);
  // Stops can show the site's reconstruction once the space has one that loads.
  const hasReconstruction = Boolean(state?.reconstruction ? state.reconstruction.available : edits.reconstruction);
  const viewerEdits = useMemo(() => ({ ...edits, experience: initial, standalone }), [edits, initial, standalone]);
  const editor = useMemo(() => ({
    mode: "tour" as const,
    onReady: (runtime: ViewerSession | null) => { session.current = runtime; setReady(Boolean(runtime)); },
    onState: setState,
    onObjectSelect: (id: string | null) => { setSelected(id); if (id) setTab("objects"); },
    onObjectTransform: (id: string, transform: ObjectTransform) => {
      setDraftState((current) => ({ ...current, objects: current.objects.map((object) => object.id === id ? { ...object, ...transform } : object) }));
    }
  }), []);

  /** Live-apply edits to the viewer, a moment after typing stops. */
  const setDraft = useCallback((next: Experience | ((current: Experience) => Experience), immediate = false) => {
    setDraftState((current) => {
      const value = typeof next === "function" ? next(current) : next;
      if (pushTimer.current) clearTimeout(pushTimer.current);
      pushTimer.current = setTimeout(() => {
        void session.current?.setExperience(updateFor(draftRef.current, standalone)).then(() => setRevision((count) => count + 1));
      }, immediate ? 0 : 250);
      return value;
    });
  }, [standalone]);

  /** A result worth a moment's notice: a toast, and any older note in the footer clears. */
  const notify = (text: string) => { setMessage(""); toast.success(text); };

  const dirty = JSON.stringify(draft) !== baseline || meta.title !== savedMeta.title || meta.public !== savedMeta.public;
  // A "Saved" note is out of date as soon as something changes again.
  useEffect(() => { if (dirty) setMessage((current) => current.startsWith("Saved") ? "" : current); }, [dirty]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { if (leaving.current) return; event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // Unsaved drafts and the agent conversation survive a reload of the page.
  const storageKey = `sphr-tour-draft:${tour ? `tour-${tour.id}` : scene.sceneId}`;
  const restored = useRef(false);
  useEffect(() => {
    if (!ready || restored.current) return;
    restored.current = true;
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) ?? "null");
      if (stored?.revision !== saved.revision) return;
      if (Array.isArray(stored.turns)) setTurns(stored.turns.slice(-12));
      if (stored.draft && JSON.stringify(stored.draft) !== baseline) {
        setDraft(parseExperience(stored.draft, { lenient: true }), true);
        toast("Your unsaved changes were restored.");
      }
    } catch { /* storage unavailable or stale */ }
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!restored.current) return;
    const timer = setTimeout(() => {
      try {
        if (!dirty && !turns.length) localStorage.removeItem(storageKey);
        else localStorage.setItem(storageKey, JSON.stringify({ revision: saved.revision, draft: dirty ? draft : null, turns }));
      } catch { /* storage full or blocked */ }
    }, 400);
    return () => clearTimeout(timer);
  }, [draft, turns, dirty, saved.revision, storageKey]);

  // Preview plays the tour from its first stop the way visitors see it.
  useEffect(() => {
    const viewer = session.current;
    if (!viewer) return;
    viewer.setEditing(!preview);
    if (preview) {
      viewer.restartHunt();
      viewer.dismissFinale();
      viewer.start(draftRef.current.stops.length > 0);
      if (draftRef.current.stops.length) void viewer.goToStop(0);
    } else viewer.start(draftRef.current.stops.length > 0);
  }, [preview, ready]);
  useEffect(() => { session.current?.setGizmoMode(gizmo); }, [gizmo, ready]);

  // Keep the agent log scrolled to the newest entry as steps stream in.
  useEffect(() => {
    const el = logListRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [agentLogs, logOpen]);

  // Live elapsed timer and progressive status updates while the agent works.
  useEffect(() => {
    if (!thinking) return;
    const started = Date.now();
    const interval = setInterval(() => {
      const sec = Math.max(0, Math.floor((Date.now() - started) / 1000));
      setElapsedSec(sec);
      setAgentLogs((current) => {
        const last = current[current.length - 1];
        if (!last || sec - last.at < 7) return current;
        const fallbacks = [
          "Evaluating 3D sightlines and camera angles across locations…",
          "Matching 3D models and composing clues for each stop…",
          "Checking object visibility and floor placements…",
          "Finalizing stop sequence and camera headings…"
        ];
        const nextText = fallbacks.find((line) => !current.some((item) => item.text === line));
        return nextText ? [...current, { text: nextText, at: sec }] : current;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [thinking]);

  const activeStop = state ? draft.stops[state.activePointIndex] : undefined;
  // Clues whose find stands so far from where they start that players may never get past them.
  const farAway = new Map(state && draft.kind === "hunt" ? farFinds(draft, (nodeId) => session.current?.nodePosition(nodeId)).map((item) => [item.stopId, item.distance]) : []);

  // ---- Agent ----
  async function askAgent() {
    const text = prompt.trim();
    if (!text || thinking) return;
    const startedAt = Date.now();
    const elapsed = () => Math.max(0, Math.round((Date.now() - startedAt) / 1000));
    const pushLog = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      setAgentLogs((current) => current[current.length - 1]?.text === trimmed ? current : [...current, { text: trimmed, at: elapsed() }]);
    };
    setThinking(true);
    setLogOpen(true);
    setElapsedSec(0);
    setAgentLogs([{ text: "Capturing current camera view and preparing 3D space…", at: 0 }]);
    setError("");
    setMessage(tour ? "We'll email you a link when your agent finishes — you can safely leave this page." : "");
    if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "default") {
      void Notification.requestPermission().catch(() => {});
    }
    try {
      const capture = session.current?.captureView();
      const viewList = capture ? [{ id: "current", image: capture.image, nodeId: capture.view.nodeId, rotation: capture.view.rotation, fov: capture.view.fov }] : [];
      if (capture) views.current.set("current", capture.camera);
      const response = await fetch(`${api}/agent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/x-ndjson, application/json" },
        body: JSON.stringify({ prompt: text, experience: draftRef.current, kind: draftRef.current.kind, history: turns, views: viewList, stream: true })
      });
      type AgentResponse = {
        ok?: boolean;
        experience?: Experience;
        placed?: Experience;
        anchors?: { objects: Record<string, Anchor>; stops: Record<string, Anchor>; effects: Record<string, Anchor> };
        tour?: { id: string; title: string; kind: ExperienceKind; public: boolean; revision: number; path: string; editor: string; experience: Experience | null };
        reply?: string;
        error?: string;
        plan?: string;
      };
      let finalResult: AgentResponse | null = null;
      if (response.ok && response.headers.get("content-type")?.includes("application/x-ndjson") && response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let idx: number;
          while ((idx = buffer.indexOf("\n")) >= 0) {
            const line = buffer.slice(0, idx).trim();
            buffer = buffer.slice(idx + 1);
            if (!line) continue;
            let event: Record<string, unknown> | null = null;
            try { event = JSON.parse(line); } catch { continue; }
            if (event?.type === "log" && typeof event.text === "string") {
              pushLog(event.text);
            } else if (event?.type === "error") {
              if (event.status === 402 && typeof event.plan === "string") {
                setPlanLink(event.plan);
                return;
              }
              throw new Error(typeof event.error === "string" && event.error ? event.error : "The agent could not finish. Try again.");
            } else if (event?.type === "done") {
              finalResult = event as unknown as AgentResponse;
            }
          }
        }
      } else {
        const rawText = await response.text();
        try {
          finalResult = JSON.parse(rawText);
        } catch {
          throw new Error(response.status === 504 || response.status === 524
            ? "The server connection timed out while the agent was working. Please try again."
            : "The agent could not finish right now. Please try again.");
        }
        if (response.status === 402 && typeof finalResult?.plan === "string") {
          setPlanLink(finalResult.plan);
          return;
        }
        if (!response.ok) throw new Error(finalResult?.error || "The agent could not finish. Try again.");
      }
      const rawExperience = finalResult?.experience ?? finalResult?.tour?.experience;
      if (!rawExperience) throw new Error(finalResult?.error || "The agent could not finish. Try again.");
      pushLog("Placing 3D objects and aiming camera stops in the viewer…");
      const hasClientViewAnchors = [
        ...Object.values(finalResult?.anchors?.objects ?? {}),
        ...Object.values(finalResult?.anchors?.stops ?? {}),
        ...Object.values(finalResult?.anchors?.effects ?? {})
      ].some((anchor) => Boolean(anchor?.view && views.current.has(anchor.view)));
      const placed = finalResult?.tour?.experience && !hasClientViewAnchors
        ? finalResult.tour.experience
        : placeAnchors(rawExperience, finalResult?.anchors ?? { objects: {}, stops: {}, effects: {} });
      setDraft(placed, true);
      if (finalResult?.tour) {
        const nextMeta = { title: finalResult.tour.title, public: finalResult.tour.public };
        setMeta(nextMeta);
        setSavedMeta(nextMeta);
        setSaved({ experience: finalResult.tour.experience, revision: finalResult.tour.revision });
        setBaseline(JSON.stringify(placed));
        setLink(finalResult.tour.path);
        try { localStorage.removeItem(storageKey); } catch { /* storage blocked */ }
        notify("Draft saved — we also emailed you a link.");
        if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted" && document.visibilityState === "hidden") {
          try {
            new Notification(`${finalResult.tour.title || "Your tour"} is ready`, {
              body: `We saved your ${draftRef.current.kind === "hunt" ? "scavenger hunt" : "guided tour"} and emailed you a link.`
            });
          } catch { /* notification unavailable */ }
        }
      }
      setTurns((current) => [...current, { prompt: text, reply: finalResult?.reply ?? "" }]);
      setPrompt("");
      pushLog(`Ready — ${placed.stops.length} ${draftRef.current.kind === "hunt" ? "clue" : "stop"}${placed.stops.length === 1 ? "" : "s"} and ${placed.objects.length} 3D object${placed.objects.length === 1 ? "" : "s"} placed${finalResult?.tour ? " and saved" : ""}.`);
      setJustUpdated(true);
      setTimeout(() => setJustUpdated(false), 2400);
      if (placed.stops[0]) { setOpenStop(placed.stops[0].id); setTimeout(() => void session.current?.goToStop(0), 400); }
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setThinking(false);
    }
  }

  /** Turn the agent's pixel placements into positions and headings in the space. */
  function placeAnchors(experience: Experience, anchors: { objects: Record<string, Anchor>; stops: Record<string, Anchor>; effects: Record<string, Anchor> }): Experience {
    const resolve = (anchor: Anchor) => session.current?.resolveAnchor({
      nodeId: anchor.view ? undefined : anchor.nodeId, face: anchor.face, x: anchor.x, y: anchor.y,
      camera: anchor.view ? views.current.get(anchor.view) : undefined
    }) ?? null;
    // The same rules place agents' drafts on the server (lib/server/tour-placement.ts).
    const objects = experience.objects.map((object) => {
      const anchor = anchors?.objects?.[object.id];
      const spot = anchor ? resolve(anchor) : null;
      return spot ? placeObjectAt(object, spot) : object;
    });
    const effects = experience.effects.map((effect) => {
      const anchor = anchors?.effects?.[effect.id];
      const spot = anchor ? resolve(anchor) : null;
      return spot && effect.target.kind === "point" ? { ...effect, target: { kind: "point" as const, position: spot.position } } : effect;
    });
    // A stop looks from where it stands toward the spot the agent pointed at, even
    // when that spot was picked in a photo taken somewhere else.
    const stops = experience.stops.map((stop) => {
      const anchor = anchors?.stops?.[stop.id];
      const spot = anchor ? resolve(anchor) : null;
      if (!spot) return stop;
      const aimed = stop.view.nodeId && spot.hit ? session.current?.aimFrom(stop.view.nodeId, spot.position) : null;
      const rotation = aimed ?? { azimuth: Number(spot.rotation.azimuth.toFixed(2)), polar: Number(spot.rotation.polar.toFixed(2)) };
      return { ...stop, view: { ...stop.view, rotation } };
    });
    try { return parseExperience({ ...experience, objects, effects, stops }, { lenient: true }); }
    catch { return { ...experience, objects, effects, stops }; }
  }

  // ---- Save ----
  async function save(remove = false) {
    setBusy(true); setError(""); setMessage("");
    try {
      const response = await fetch(api, {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(tour ? { revision: saved.revision, experience: draft, title: meta.title, public: meta.public }
          : { revision: saved.revision, experience: remove ? null : draft })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to save. Try again.");
      setSaved({ experience: result.tour.experience, revision: result.tour.revision });
      setBaseline(JSON.stringify(remove ? draft : result.tour.experience ?? draft));
      if (tour) {
        const next = { title: result.tour.title, public: result.tour.public };
        setMeta(next); setSavedMeta(next); setLink(result.tour.path);
        notify(next.public ? "Saved. Anyone with the link sees this version." : "Saved. Only you can open it until you share it.");
      } else notify(remove ? "The authored tour was removed. Visitors see the original space." : "Saved. Visitors see this tour now.");
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }

  /** Confirmed first in the footer's alert dialog. */
  async function deleteTour() {
    setBusy(true); setError("");
    try {
      const response = await fetch(api, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: "{}" });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Unable to delete. Try again.");
      try { localStorage.removeItem(storageKey); } catch { /* storage blocked */ }
      leaving.current = true;
      window.location.assign(back.href);
    } catch (failure) { setError((failure as Error).message); setBusy(false); }
  }

  async function setSharing(nextPublic: boolean) {
    setMeta((current) => ({ ...current, public: nextPublic }));
    if (!tour) return;
    try {
      const response = await fetch(api, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ public: nextPublic })
      });
      const result = await response.json().catch(() => ({}));
      if (response.ok && result?.tour) {
        const next = { title: result.tour.title, public: result.tour.public };
        setMeta(next);
        setSavedMeta(next);
        setLink(result.tour.path);
        notify(next.public ? "Anyone with the link can now open it." : "Private — only you can open it.");
      }
    } catch { /* fallback to Save button if offline */ }
  }

  async function copyLink(shareFirst = false) {
    let targetPath = link;
    if (shareFirst && tour && !savedMeta.public) {
      try {
        const response = await fetch(api, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ public: true })
        });
        const result = await response.json().catch(() => ({}));
        if (response.ok && result?.tour) {
          const next = { title: result.tour.title, public: result.tour.public };
          setMeta(next);
          setSavedMeta(next);
          targetPath = result.tour.path;
          setLink(targetPath);
        }
      } catch { /* ignore */ }
    }
    const fullUrl = new URL(targetPath, window.location.href).href;
    try {
      await navigator.clipboard.writeText(fullUrl);
      notify("Playable link copied — anyone with the link can open it.");
    } catch {
      // Shown in the footer to copy by hand.
      setMessage(fullUrl);
    }
  }

  // ---- Stops ----
  function patchStop(id: string, patch: Partial<ExperienceStop>) {
    setDraft((current) => ({ ...current, stops: current.stops.map((stop) => stop.id === id ? { ...stop, ...patch } : stop) }));
  }
  function addStop() {
    const view = session.current?.cameraView();
    if (!view) return;
    const id = newId("stop", draft.stops.map((stop) => stop.id));
    const stop: ExperienceStop = { id, title: `Stop ${draft.stops.length + 1}`, text: "", view, objects: [], effects: [] };
    setDraft((current) => ({ ...current, stops: [...current.stops, stop] }), true);
    setOpenStop(id);
  }
  function moveStop(index: number, direction: -1 | 1) {
    setDraft((current) => {
      const stops = [...current.stops];
      const target = index + direction;
      if (target < 0 || target >= stops.length) return current;
      [stops[index], stops[target]] = [stops[target], stops[index]];
      return { ...current, stops };
    }, true);
  }
  function toggle(list: string[], id: string) { return list.includes(id) ? list.filter((item) => item !== id) : [...list, id]; }

  // ---- Objects ----
  function addObject(source: PlacedObject["source"], name: string) {
    const spot = session.current?.resolveAnchor({ x: 0.5, y: 0.62 });
    const id = newId("object", draft.objects.map((object) => object.id));
    const object: PlacedObject = {
      id, name, source,
      position: spot?.position ?? [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1],
      ...(draft.kind === "tour" && !activeStop ? { always: true } : {})
    };
    setDraft((current) => ({
      ...current,
      objects: [...current.objects, object],
      stops: activeStop && !object.always ? current.stops.map((stop) => stop.id === activeStop.id ? { ...stop, objects: [...stop.objects, id] } : stop) : current.stops
    }), true);
    setAdding(false);
    setTimeout(() => session.current?.selectObject(id), 600);
  }
  function patchObject(id: string, patch: Partial<PlacedObject>) {
    setDraft((current) => ({ ...current, objects: current.objects.map((object) => object.id === id ? { ...object, ...patch } : object) }));
  }
  function removeObject(id: string) {
    setDraft((current) => ({
      ...current,
      objects: current.objects.filter((object) => object.id !== id),
      effects: current.effects.filter((effect) => !(effect.target.kind === "object" && effect.target.id === id)),
      stops: current.stops.map((stop) => ({ ...stop, objects: stop.objects.filter((item) => item !== id), find: stop.find?.objectId === id ? undefined : stop.find }))
    }), true);
    if (selected === id) session.current?.selectObject(null);
  }

  // ---- Effects ----
  function addEffect(type: string) {
    const entry = effectEntry(type);
    if (!entry) return;
    const id = newId(type, draft.effects.map((effect) => effect.id));
    const target: EffectInstance["target"] = selected && entry.targets.includes("object") ? { kind: "object", id: selected }
      : entry.targets.includes("scene") ? { kind: "scene" }
      : { kind: "point", position: session.current?.resolveAnchor({ x: 0.5, y: 0.6 })?.position ?? [0, 0, 0] };
    const effect: EffectInstance = { id, type, target, params: resolveParams(entry, {}), ...(activeStop ? {} : { always: true }) };
    setDraft((current) => ({
      ...current,
      effects: [...current.effects, effect],
      stops: activeStop ? current.stops.map((stop) => stop.id === activeStop.id ? { ...stop, effects: [...stop.effects, id] } : stop) : current.stops
    }), true);
  }
  function patchEffect(id: string, patch: Partial<EffectInstance>) {
    setDraft((current) => ({ ...current, effects: current.effects.map((effect) => effect.id === id ? { ...effect, ...patch } : effect) }));
  }
  function removeEffect(id: string) {
    setDraft((current) => ({ ...current, effects: current.effects.filter((effect) => effect.id !== id), stops: current.stops.map((stop) => ({ ...stop, effects: stop.effects.filter((item) => item !== id) })) }), true);
  }

  const setKind = (kind: ExperienceKind) => {
    setDraft((current) => ({ ...current, kind }), true);
    if (tour && draftRef.current.stops.length === 0) {
      setPrompt((current) => (!current.trim() || ALL_STARTER_TEXTS.has(current.trim()) ? STARTER_PROMPTS[kind][0].prompt : current));
    }
  };
  const objectName = (id: string) => draft.objects.find((object) => object.id === id)?.name ?? id;
  const selectedObject = draft.objects.find((object) => object.id === selected) ?? null;
  const canEdit = ready && state?.loading.ready;
  const splatSpace = scene.sourceType === "splat";
  const hunt = draft.kind === "hunt";
  const starters = STARTER_PROMPTS[draft.kind];

  return <div className="dark grid h-dvh grid-cols-1 grid-rows-[minmax(260px,46dvh)_minmax(0,1fr)] overflow-hidden bg-background text-foreground [color-scheme:dark] min-[901px]:grid-cols-[minmax(0,1fr)_420px] min-[901px]:grid-rows-1">
    <ThemeScope theme="dark" />
    <section aria-label="Space" className="relative min-h-0 min-w-0 overflow-hidden bg-neutral-950 [&_.sphr-root]:absolute">
      <SphrApp configUrl={scene.bootstrapUrl} edits={viewerEdits} editor={editor} chrome={preview} revision={revision} preview={{ title: scene.title, image: scene.thumbnail }} />
      {canEdit && <div role="toolbar" aria-label="Viewer tools" data-preview={preview}
        className={cn("viewer-glass absolute z-26 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-1 rounded-xl p-1 animate-in fade-in zoom-in-95 duration-200",
          preview ? "right-3 bottom-3 sm:right-4 sm:bottom-4" : "top-3 left-3 sm:top-4 sm:left-4")}>
        <Button type="button" variant={null} size="sm" className={TOOL} aria-pressed={preview} onClick={() => setPreview((value) => !value)}>
          <Eye aria-hidden="true" /> {preview ? "Back to editing" : "Preview as a visitor"}
        </Button>
        {!preview && selectedObject && <>
          <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-white/15 animate-in fade-in" />
          <ToolButton label="Move" pressed={gizmo === "translate"} onClick={() => setGizmo("translate")}><Move3d aria-hidden="true" /></ToolButton>
          <ToolButton label="Turn" pressed={gizmo === "rotate"} onClick={() => setGizmo("rotate")}><Rotate3d aria-hidden="true" /></ToolButton>
          <ToolButton label="Size" pressed={gizmo === "scale"} onClick={() => setGizmo("scale")}><Scale3d aria-hidden="true" /></ToolButton>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button type="button" variant={null} size="icon-sm" className={cn(TOOL, "size-9 px-0 animate-in fade-in zoom-in-95")} aria-label="Deselect" onClick={() => session.current?.selectObject(null)}><X aria-hidden="true" /></Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">Deselect</TooltipContent>
          </Tooltip>
        </>}
      </div>}
    </section>

    {/* On phones the whole panel scrolls under the space, its tabs and Save pinned; on wider screens only its body scrolls. */}
    <aside className="thin-scroll flex min-h-0 scroll-pt-14 flex-col overflow-y-auto overscroll-contain border-t bg-background min-[901px]:overflow-hidden min-[901px]:border-t-0 min-[901px]:border-l">
      <header className="flex flex-none flex-col gap-2 border-b px-4 pt-2.5 pb-3.5 sm:px-5 sm:pt-3 sm:pb-4">
        <nav aria-label="Builder" className="-mx-2 flex items-center gap-1">
          <Button asChild variant="ghost" size="sm" className="group/back text-muted-foreground hover:text-foreground">
            <a href={back.href}><ArrowLeft aria-hidden="true" className="transition-transform duration-200 group-hover/back:-translate-x-0.5" />{back.label}</a>
          </Button>
          <span className="ml-auto flex items-center gap-1">
            {tour && <Button asChild variant="ghost" size="sm" className="text-muted-foreground hover:text-foreground">
              <a href={`/account/tours/${tour.id}/results`}><ChartBar aria-hidden="true" className="max-sm:hidden" />Class results</a>
            </Button>}
            <Button asChild variant="outline" size="sm" className="group/open">
              <a href={link} target="_blank" rel="noreferrer">{tour ? (hunt ? "Open hunt" : "Open tour") : "View space"}<ArrowUpRight aria-hidden="true" className="transition-transform duration-200 group-hover/open:translate-x-0.5 group-hover/open:-translate-y-0.5" /></a>
            </Button>
          </span>
        </nav>
        <div className="min-w-0 animate-rise">
          <h1 className="truncate text-lg leading-tight font-semibold tracking-tight">{tour ? meta.title || "Untitled" : scene.title}</h1>
          {tour && <p className="mt-1 truncate text-sm text-muted-foreground">On {tour.spaceTitle}</p>}
        </div>
      </header>

      <div className="thin-scroll flex-1 min-[901px]:min-h-0 min-[901px]:scroll-pt-14 min-[901px]:overflow-y-auto min-[901px]:overscroll-contain">
        <div className="flex flex-col gap-6 px-4 pt-4 pb-6 sm:px-5 sm:pt-5">
          <Segmented label="What to make" options={[
            { label: <><Route aria-hidden="true" />Guided tour</>, checked: !hunt, onSelect: () => setKind("tour") },
            { label: <><Gem aria-hidden="true" />Scavenger hunt</>, checked: hunt, onSelect: () => setKind("hunt") }
          ]} />

          {tour && <div className="flex flex-col gap-4 rounded-xl border bg-card/40 p-4">
            <LabeledField label="Title"><Input value={meta.title} maxLength={200} onChange={(event) => setMeta((current) => ({ ...current, title: event.target.value }))} /></LabeledField>
            <div className="flex flex-col gap-2">
              <span aria-hidden="true" className="text-sm font-medium">Who can open it</span>
              <Segmented label="Who can open it" options={[
                { label: <><Lock aria-hidden="true" />Only you</>, checked: !meta.public, onSelect: () => void setSharing(false) },
                { label: <><Globe aria-hidden="true" />Anyone with the link</>, checked: meta.public, onSelect: () => void setSharing(true) }
              ]} />
              {meta.public !== savedMeta.public
                ? <p className="text-xs leading-relaxed text-muted-foreground animate-in fade-in">{meta.public ? "Save to let anyone with the link open it." : "Save to make it private again."}</p>
                : savedMeta.public && <Button type="button" variant="link" size="sm" className="h-auto self-start px-0 text-muted-foreground hover:text-foreground has-[>svg]:px-0" onClick={() => void copyLink()}><Copy aria-hidden="true" />Copy the link</Button>}
            </div>
          </div>}

          <form className="flex flex-col gap-3" onSubmit={(event) => { event.preventDefault(); void askAgent(); }}>
            <label htmlFor="agent-prompt" className="flex items-center gap-2 text-sm font-medium"><Sparkles aria-hidden="true" className="size-4 text-muted-foreground" />Tell your agent what to make</label>
            {draft.stops.length === 0 && !thinking && agentReady && <div className="flex flex-wrap gap-1.5" role="group" aria-label="Starter prompts">
              {starters.map((item, index) => <Button key={item.label} type="button" variant={null} size={null} className={cn(CHIP, "animate-rise")} style={{ animationDelay: `${index * 50}ms` }}
                aria-pressed={prompt.trim() === item.prompt}
                onClick={() => setPrompt(item.prompt)}><Sparkles aria-hidden="true" className="size-3.5" /> {item.label}</Button>)}
            </div>}
            <InputGroup data-thinking={thinking || undefined} className="relative transition-[color,box-shadow,border-color] duration-300 data-[thinking]:border-info/40 data-[thinking]:ring-[3px] data-[thinking]:ring-info/10">
              <InputGroupTextarea id="agent-prompt" value={prompt} rows={6} maxLength={6000} disabled={thinking || !agentReady}
                className="max-h-72 min-h-28 leading-relaxed sm:min-h-36"
                placeholder={hunt
                  ? "Hide seven small treasures around this space for kids, with clues that rhyme, a hint for each and playful music."
                  : "Walk visitors through this space in seven stops, starting at the entrance. Sweep a scan of light across everything at the start, play calm music, and let sparkles follow the pointer."}
                onChange={(event) => setPrompt(event.target.value)}
                onKeyDown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void askAgent(); } }} />
              <InputGroupAddon align="block-end" className="cursor-default gap-2">
                {!thinking && <ShortcutHint />}
                <Button type="submit" size="sm" data-thinking={thinking || undefined} disabled={thinking || !prompt.trim() || !agentReady || !canEdit || Boolean(planLink)}
                  className={cn("group/send ml-auto", thinking && "ml-0 min-w-0 flex-1 cursor-progress justify-start gap-2.5 bg-transparent px-0 font-normal text-foreground hover:bg-transparent disabled:opacity-100 has-[>svg]:px-0")}>
                  {thinking ? <>
                    <Spinner aria-hidden="true" className="text-info" />
                    <span className="min-w-0 flex-1 truncate text-left">{agentLogs[agentLogs.length - 1]?.text || "Your agent is working on it…"}</span>
                    <Badge variant="secondary" className="font-mono tabular-nums" aria-label={`${elapsedSec} seconds elapsed`}>{Math.floor(elapsedSec / 60)}:{String(elapsedSec % 60).padStart(2, "0")}</Badge>
                  </> : <><Send aria-hidden="true" className="transition-transform duration-200 group-hover/send:translate-x-0.5 group-hover/send:-translate-y-0.5" /> {draft.stops.length === 0 ? (hunt ? "Generate scavenger hunt" : "Generate guided tour") : "Send"}</>}
                </Button>
              </InputGroupAddon>
              {thinking && <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 overflow-hidden rounded-b-md">
                <span className="block h-full w-2/5 animate-shimmer bg-linear-to-r from-transparent via-info to-transparent" />
              </span>}
            </InputGroup>
            {!agentReady && <p className={NOTE}>No agent is connected to this site yet. You can still build the tour by hand below.</p>}
            {agentReady && freeDrafts && !planLink ? <p className={NOTE}>The agent drafts {freeDrafts} times a month for free. Building by hand below is always free.</p> : null}
            {planLink && <Alert role="status" className="animate-in fade-in slide-in-from-bottom-1 duration-300">
              <Info aria-hidden="true" />
              <AlertDescription className="text-foreground/80">
                <p>You&apos;ve used this month&apos;s free drafts. Keep building by hand below, or <a href={planLink} className="font-medium text-foreground underline underline-offset-4">choose a plan</a> to keep drafting with the agent.</p>
              </AlertDescription>
            </Alert>}
            {Boolean(tour) && (thinking || (turns.length > 0 && !error)) && <Alert data-state={thinking ? "running" : "done"} role="status" aria-live="polite"
              className={cn("animate-in fade-in slide-in-from-bottom-1 duration-300", thinking ? "border-info/30 bg-info/5 [&>svg]:text-info" : "border-success/30 bg-success/5 [&>svg]:text-success")}>
              <Mail aria-hidden="true" />
              <AlertTitle className="line-clamp-none"><strong className="font-medium">{thinking ? "We'll email you when your agent finishes" : "Draft saved & ready to share"}</strong></AlertTitle>
              <AlertDescription>
                <span>{thinking
                  ? "Your tour is saved automatically when the agent finishes — you can safely switch tabs or close this page."
                  : "We saved your draft, enabled link sharing, and emailed you a link."}</span>
                {!thinking && <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Button type="button" size="sm" onClick={() => void copyLink(true)}><Copy aria-hidden="true" />Copy playable link</Button>
                  <Button asChild variant="outline" size="sm" className="group/open">
                    <a href={link} target="_blank" rel="noreferrer">{hunt ? "Play hunt" : "Open tour"}<ArrowUpRight aria-hidden="true" className="transition-transform duration-200 group-hover/open:translate-x-0.5 group-hover/open:-translate-y-0.5" /></a>
                  </Button>
                </div>}
              </AlertDescription>
            </Alert>}
            {agentLogs.length > 0 && <div data-state={thinking ? "running" : error ? "error" : "done"}
              className="overflow-hidden rounded-lg border bg-card/40 text-sm transition-colors duration-300 animate-in fade-in data-[state=error]:border-destructive/40 data-[state=running]:border-info/30">
              <div className="flex min-h-10 items-center justify-between gap-2 bg-muted/40 px-3 py-1.5 text-xs font-medium text-muted-foreground">
                <span className="inline-flex items-center gap-2 tabular-nums">
                  <span aria-hidden="true" className="relative flex size-2">
                    {thinking && <span className="absolute inline-flex size-full animate-ping rounded-full bg-info opacity-60" />}
                    <span className={cn("relative inline-flex size-2 rounded-full transition-colors", thinking ? "bg-info" : error ? "bg-destructive" : "bg-success")} />
                  </span>
                  {thinking
                    ? `Live agent log · Step ${agentLogs.length}`
                    : error
                      ? `Stopped after ${elapsedSec}s · ${agentLogs.length} step${agentLogs.length === 1 ? "" : "s"}`
                      : `Drafted in ${elapsedSec}s · ${agentLogs.length} steps`}
                </span>
                {!thinking && <Button type="button" variant="ghost" size="xs" className="text-muted-foreground hover:text-foreground" aria-expanded={logOpen} onClick={() => setLogOpen((open) => !open)}>
                  {logOpen ? "Hide log" : "Show log"}<ChevronDown aria-hidden="true" className={cn("transition-transform duration-200", logOpen && "rotate-180")} />
                </Button>}
              </div>
              <Collapsible open={thinking || logOpen}>
                <CollapsibleContent className={COLLAPSE}>
                  <ol className="thin-scroll flex max-h-46 flex-col gap-1.5 overflow-y-auto scroll-smooth border-t px-3 py-2.5" role="log" aria-live="polite" aria-label="Agent progress" ref={logListRef}>
                    {agentLogs.map((entry, index) => {
                      const active = thinking && index === agentLogs.length - 1;
                      const stopped = !thinking && Boolean(error) && index === agentLogs.length - 1;
                      return <li key={index} data-active={active || undefined}
                        className="grid grid-cols-[1rem_minmax(0,1fr)_auto] items-start gap-2 leading-5 text-muted-foreground animate-in fade-in slide-in-from-bottom-1 duration-200 data-[active]:font-medium data-[active]:text-foreground">
                        <span className="flex h-5 items-center justify-center" aria-hidden="true">
                          {active ? <span className="size-1.5 animate-pulse rounded-full bg-info shadow-[0_0_0_3px] shadow-info/25" />
                            : stopped ? <X className="size-3.5 text-destructive" /> : <Check className="size-3.5 text-success" />}
                        </span>
                        <span className="min-w-0 [overflow-wrap:anywhere]">{entry.text.split(/("[^"]+")/g).map((part, i) =>
                          part.startsWith('"') && part.endsWith('"') && part.length > 2
                            ? <code key={i} className="rounded-sm border border-info/30 bg-info/10 px-1 py-px font-mono text-[0.85em] text-info">{part.slice(1, -1)}</code>
                            : part
                        )}</span>
                        <span className="text-[11px] tabular-nums text-muted-foreground/70">+{entry.at}s</span>
                      </li>;
                    })}
                  </ol>
                </CollapsibleContent>
              </Collapsible>
            </div>}
            {turns.length > 0 && <ol className="flex flex-col gap-4 pt-1" aria-label="Conversation">
              {turns.map((turn, index) => <li key={index} className="flex flex-col gap-2 animate-in fade-in slide-in-from-bottom-1 duration-300">
                <p className="ml-auto max-w-[88%] rounded-xl rounded-br-sm bg-secondary px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap text-secondary-foreground [overflow-wrap:anywhere]">{turn.prompt}</p>
                <p className="text-sm leading-relaxed text-foreground/90 [overflow-wrap:anywhere] empty:hidden">{turn.reply}</p>
              </li>)}
            </ol>}
          </form>
        </div>

        <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)} className="gap-0">
          <div className="sticky top-0 z-10 border-b bg-background/95 px-2 backdrop-blur-sm supports-[backdrop-filter]:bg-background/80 sm:px-3">
            <TabsList variant="line" aria-label="Tour parts" className="w-full justify-start gap-0 overflow-x-auto overflow-y-hidden p-0 [scrollbar-width:none] group-data-[orientation=horizontal]/tabs:h-11 [&::-webkit-scrollbar]:hidden">
              {(["stops", "objects", "effects", "look", "sky", "map"] as Tab[]).map((value) => {
                const count = value === "stops" ? draft.stops.length : value === "objects" ? draft.objects.length : value === "effects" ? draft.effects.length : null;
                const label = value === "stops" ? (hunt ? "Clues" : "Stops") : value === "objects" ? "Objects" : value === "effects" ? "Effects" : value === "look" ? "Look" : value === "sky" ? "Sky" : "Map";
                const updated = justUpdated && count !== null && count > 0;
                return <TabsTrigger key={value} value={value} data-updated={updated ? "true" : undefined}
                  className="h-full gap-1 px-1.5 max-sm:text-[13px] group-data-[orientation=horizontal]/tabs:after:-bottom-px">
                  {label}{count !== null && <> <span className={cn("inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1 text-[10px] leading-none font-semibold tabular-nums transition-colors duration-300",
                    updated ? "animate-pop bg-info text-neutral-950" : tab === value ? "bg-foreground/15 text-foreground" : "bg-muted text-muted-foreground")}>{count}</span></>}
                </TabsTrigger>;
              })}
            </TabsList>
          </div>

          <TabsContent value="stops" className={PANEL}>
            {draft.stops.map((stop, index) => {
              const open = openStop === stop.id;
              const current = state?.activePointIndex === index;
              return <Collapsible key={stop.id} open={open} asChild>
                <article data-current={current || undefined} className={cn(CARD, "animate-rise")} style={{ animationDelay: `${Math.min(index, 12) * 30}ms` }}>
                  {current && <span aria-hidden="true" className="absolute inset-y-2.5 left-0 w-0.5 rounded-full bg-info animate-in fade-in" />}
                  <header className="flex items-center gap-1 pr-1.5">
                    <button type="button" className={ROW_BUTTON} aria-expanded={open} onClick={() => { setOpenStop(open ? null : stop.id); void session.current?.goToStop(index); }}>
                      <span className={cn(MEDIA, "text-xs font-semibold tabular-nums", current && "bg-info text-neutral-950 group-data-[state=open]/card:bg-info group-data-[state=open]/card:text-neutral-950")}>{index + 1}</span>
                      <span className="min-w-0 flex-1 truncate">{stop.title || (hunt ? "Untitled clue" : "Untitled stop")}</span>
                      {farAway.has(stop.id) && <Badge variant="outline" className="shrink-0 border-amber-500/40 bg-amber-500/10 text-amber-300 tabular-nums">{farAway.get(stop.id)} m away</Badge>}
                      <ChevronDown aria-hidden="true" className={CHEVRON} />
                    </button>
                    <span className="flex">
                      <IconButton label="Move up" disabled={index === 0} onClick={() => moveStop(index, -1)}><ArrowUp aria-hidden="true" /></IconButton>
                      <IconButton label="Move down" disabled={index === draft.stops.length - 1} onClick={() => moveStop(index, 1)}><ArrowDown aria-hidden="true" /></IconButton>
                    </span>
                  </header>
                  <CollapsibleContent className={COLLAPSE}>
                    <div className={BODY}>
                      <LabeledField label="Title"><Input value={stop.title} maxLength={200} onChange={(event) => patchStop(stop.id, { title: event.target.value })} /></LabeledField>
                      <LabeledField label={hunt ? "Clue" : "Text"}><Textarea rows={5} className="min-h-28" value={stop.text} maxLength={4000} onChange={(event) => patchStop(stop.id, { text: event.target.value })} /></LabeledField>
                      {!hunt && <LabeledField label="More detail"><Textarea rows={2} className="min-h-16" value={stop.detail ?? ""} maxLength={4000} onChange={(event) => patchStop(stop.id, { detail: event.target.value })} /></LabeledField>}
                      {hunt && <>
                        <LabeledField label="Object to find">
                          <Choice value={stop.find?.objectId ?? ""} onChange={(value) => patchStop(stop.id, { find: value ? { ...stop.find, objectId: value } : undefined })}
                            items={[{ value: "", label: "Choose an object" }, ...draft.objects.map((object) => ({ value: object.id, label: object.name }))]} />
                        </LabeledField>
                        {farAway.has(stop.id) && <p role="note" className="flex gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs leading-relaxed text-amber-200 animate-in fade-in">
                          <TriangleAlert aria-hidden="true" className="mt-px size-3.5 shrink-0" />This object is {farAway.get(stop.id)} meters from where the clue starts, so players may never find it. Move it nearer, or start the clue closer to it.</p>}
                        <LabeledField label="Hint"><Textarea rows={2} className="min-h-16" value={stop.find?.hint ?? ""} maxLength={1000} disabled={!stop.find} onChange={(event) => stop.find && patchStop(stop.id, { find: { ...stop.find, hint: event.target.value } })} /></LabeledField>
                        <LabeledField label="When it is found"><Textarea rows={3} className="min-h-20" value={stop.find?.found ?? ""} maxLength={4000} disabled={!stop.find} onChange={(event) => stop.find && patchStop(stop.id, { find: { ...stop.find, found: event.target.value } })} /></LabeledField>
                      </>}
                      {draft.objects.length > 0 && <Group legend="Objects shown here"><div className="flex flex-wrap gap-1.5">
                        {draft.objects.filter((object) => !object.always).map((object) => <ChipToggle key={object.id} pressed={stop.objects.includes(object.id)} onPressedChange={() => patchStop(stop.id, { objects: toggle(stop.objects, object.id) })}>{object.name}</ChipToggle>)}
                      </div></Group>}
                      <Group legend="From above">
                        <CheckRow checked={Boolean(stop.view.earth)} disabled={!draft.place}
                          onChange={(checked) => {
                            patchStop(stop.id, { view: { ...stop.view, earth: checked ? { range: EARTH_RANGE.default } : undefined } });
                            setTimeout(() => void session.current?.goToStop(index), 400);
                          }}>Fly up over the map at this stop</CheckRow>
                        {!draft.place && <p className={NOTE}>Put the space on the map first, in the Map tab.</p>}
                        {stop.view.earth && <LabeledField label={`Height above the ground, ${stop.view.earth.range} m`} className="mt-1"><Range min={100} max={5000} step={50} value={Math.min(5000, stop.view.earth.range)}
                          onChange={(event) => patchStop(stop.id, { view: { ...stop.view, earth: { range: Number(event.target.value) } } })}
                          onPointerUp={() => void session.current?.goToStop(index)} /></LabeledField>}
                      </Group>
                      {hasReconstruction && <Group legend="Reconstruction">
                        {/* A guided tour shows it only at the stops that ask for it. */}
                        <CheckRow checked={stop.view.reconstruction === true}
                          onChange={(checked) => {
                            patchStop(stop.id, { view: { ...stop.view, reconstruction: checked } });
                            setTimeout(() => void session.current?.goToStop(index), 400);
                          }}>Show the reconstruction here</CheckRow>
                        {stop.view.reconstruction && Boolean(state?.reconstruction?.variants?.length) &&
                          <LabeledField label="Period"><Choice value={stop.view.reconstructionVariant ?? state?.reconstruction?.variants?.[0]?.id ?? ""}
                            onChange={(value) => patchStop(stop.id, { view: { ...stop.view, reconstructionVariant: value } })}
                            items={(state?.reconstruction?.variants ?? []).map((variant) => ({ value: variant.id, label: variant.title }))} /></LabeledField>}
                      </Group>}
                      {draft.effects.length > 0 && <Group legend="Effects here"><div className="flex flex-wrap gap-1.5">
                        {draft.effects.filter((effect) => !effect.always).map((effect) => <ChipToggle key={effect.id} pressed={stop.effects.includes(effect.id)} onPressedChange={() => patchStop(stop.id, { effects: toggle(stop.effects, effect.id) })}>{effect.name || effectEntry(effect.type)?.label || effect.type}</ChipToggle>)}
                      </div></Group>}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <Button type="button" variant="outline" size="sm" onClick={() => { const view = session.current?.cameraView(); if (view) patchStop(stop.id, { view }); notify("This stop now opens on the current view."); }}><Camera aria-hidden="true" /> Use the current view</Button>
                        <Button type="button" variant="ghost" size="sm" className={cn(DANGER, "ml-auto")} onClick={() => setDraft((current) => ({ ...current, stops: current.stops.filter((item) => item.id !== stop.id) }), true)}><Trash2 aria-hidden="true" /> Remove</Button>
                      </div>
                    </div>
                  </CollapsibleContent>
                </article>
              </Collapsible>;
            })}
            <Button type="button" variant="outline" className={ADD} disabled={!canEdit} onClick={addStop}><Plus aria-hidden="true" className="transition-transform duration-200 group-hover/add:rotate-90" /> {hunt ? "Add a clue at the current view" : "Add a stop at the current view"}</Button>
            <LabeledField label={hunt ? "When everything is found" : "After the last stop"} className="mt-4"><Textarea rows={3} className="min-h-20" value={draft.finale ?? ""} maxLength={4000} onChange={(event) => setDraft((current) => ({ ...current, finale: event.target.value }))} /></LabeledField>
          </TabsContent>

          <TabsContent value="objects" className={PANEL}>
            <Button type="button" variant="outline" className={ADD} disabled={!canEdit} aria-expanded={adding} onClick={() => setAdding((value) => !value)}><Plus aria-hidden="true" className={cn("transition-transform duration-200", adding ? "rotate-45" : "group-hover/add:rotate-90")} /> Add an object where you are looking</Button>
            {adding && <div className="flex flex-col gap-5 rounded-lg border bg-card/40 p-3 animate-in fade-in slide-in-from-top-1 duration-200">
              <div className="flex flex-col gap-2">
                <p className={HEADING}>Shapes</p>
                <div className={GRID}>{shapeEntries().map((entry) => <Button type="button" variant="outline" size="sm" className={TILE} key={entry.shape} onClick={() => addObject({ kind: "shape", shape: entry.shape, ...(entry.text ? { text: "Your text here" } : {}) }, entry.label)}><span className="size-4 flex-none rounded-sm ring-1 ring-white/20" style={{ background: entry.color }} /><span className="line-clamp-2">{entry.label}</span></Button>)}</div>
              </div>
              {library.length > 0 && <LibraryPicker library={library} onAdd={(model) => addObject({ kind: "model", url: model.url }, model.name)} />}
              <ModelUrl onAdd={(url) => addObject({ kind: "model", url }, url.split("/").pop()?.replace(/\.(glb|gltf)(\?.*)?$/i, "") || "Model")} />
              {tour && <ModelUpload api={api} onAdd={(url, name) => addObject({ kind: "model", url }, name)} onError={setError} />}
            </div>}
            {draft.objects.map((object) => {
              const open = selected === object.id;
              return <Collapsible key={object.id} open={open} asChild>
                <article className={cn(CARD, "animate-rise")}>
                  <header className="flex items-center gap-1 pr-1.5"><button type="button" className={ROW_BUTTON} onClick={() => {
                    if (selected === object.id) { session.current?.selectObject(null); return; }
                    session.current?.selectObject(object.id);
                    session.current?.lookAtObject(object.id);
                  }}>
                    <span aria-hidden="true" className={MEDIA}>{object.source.kind === "shape"
                      ? <span className="size-3 rounded-[3px] ring-1 ring-white/20" style={{ background: object.source.color ?? shapeEntry(object.source.shape)?.color }} />
                      : <Box className="size-3.5" />}</span>
                    <span className="min-w-0 flex-1 truncate">{object.name}</span>
                  </button>
                    <IconButton label={`Remove ${object.name}`} className={DANGER} onClick={() => removeObject(object.id)}><Trash2 aria-hidden="true" /></IconButton></header>
                  <CollapsibleContent className={COLLAPSE}>
                    <div className={BODY}>
                      <LabeledField label="Name"><Input value={object.name} maxLength={120} onChange={(event) => patchObject(object.id, { name: event.target.value })} /></LabeledField>
                      {object.source.kind === "shape" && <ColorField label="Color" value={object.source.color ?? shapeEntry(object.source.shape)?.color ?? "#ffffff"} onChange={(color) => patchObject(object.id, { source: { ...object.source as Extract<PlacedObject["source"], { kind: "shape" }>, color } })} />}
                      {object.source.kind === "shape" && shapeEntry(object.source.shape)?.text && <LabeledField label="Sign text"><Textarea rows={2} className="min-h-16" maxLength={300} value={object.source.text ?? ""} onChange={(event) => patchObject(object.id, { source: { ...object.source as Extract<PlacedObject["source"], { kind: "shape" }>, text: event.target.value } })} /></LabeledField>}
                      <LabeledField label="Label on hover"><Input value={object.label ?? ""} maxLength={300} onChange={(event) => patchObject(object.id, { label: event.target.value })} /></LabeledField>
                      <div className="grid grid-cols-2 items-end gap-3">
                        <LabeledField label="Motion"><Choice value={object.idle ?? "none"} onChange={(value) => patchObject(object.id, { idle: value as PlacedObject["idle"] })}
                          items={[{ value: "none", label: "Still" }, { value: "spin", label: "Spin" }, { value: "bob", label: "Bob" }, { value: "float", label: "Float" }]} /></LabeledField>
                        <CheckRow checked={Boolean(object.always)} onChange={(checked) => patchObject(object.id, { always: checked })}>Always shown</CheckRow>
                      </div>
                      {(() => {
                        const source = object.source;
                        const clips = source.kind === "model" ? library.find((model) => model.url === source.url)?.animations ?? [] : [];
                        return clips.length > 1 && <LabeledField label="Animation"><Choice value={object.animation ?? ""} onChange={(value) => patchObject(object.id, { animation: value || undefined })}
                          items={[{ value: "", label: "Default" }, ...clips.map((clip) => ({ value: clip, label: clip }))]} /></LabeledField>;
                      })()}
                      <Transform label="Position (m)" value={object.position} step={0.05} onChange={(position) => patchObject(object.id, { position })} />
                      <Transform label="Turn (degrees)" value={object.rotation} step={5} onChange={(rotation) => patchObject(object.id, { rotation })} />
                      <Transform label="Size" value={object.scale} step={0.1} onChange={(scale) => patchObject(object.id, { scale: scale.map((value) => Math.max(0.001, value)) as Vec3 })} />
                      <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => { const spot = session.current?.resolveAnchor({ x: 0.5, y: 0.62 }); if (spot) patchObject(object.id, { position: spot.position }); }}><Crosshair aria-hidden="true" />Drop it where I am looking</Button>
                    </div>
                  </CollapsibleContent>
                </article>
              </Collapsible>;
            })}
            {!draft.objects.length && <p className={EMPTY}>Place shapes, library models or your own glTF models. Select one in the space to move, turn or resize it.</p>}
          </TabsContent>

          <TabsContent value="look" className={PANEL}>
            <LookPanel draft={draft} stop={activeStop ?? null} splatSpace={splatSpace} ready={Boolean(canEdit)}
              thumbnails={(ids) => session.current?.lookThumbnails(ids, 200) ?? {}}
              onChange={(look, stopId) => {
                if (stopId) patchStop(stopId, { look });
                else setDraft((current) => ({ ...current, look }));
              }} />
          </TabsContent>

          <TabsContent value="sky" className={PANEL}>
            <SkyPanel draft={draft} stop={activeStop ?? null} ready={Boolean(canEdit)} upload={tour ? `${api}/skies` : null}
              heading={() => session.current?.cameraView()?.rotation.azimuth ?? null}
              support={() => session.current?.skySupport() ?? Promise.resolve({ panoramas: false, outlines: false })} onError={setError}
              onChange={(sky, stopId) => {
                if (stopId) patchStop(stopId, { sky });
                else setDraft((current) => ({ ...current, sky }), true);
              }} />
          </TabsContent>

          <TabsContent value="map" className={PANEL}>
            <MapPanel place={draft.place} nodeId={state?.activeNodeId} ready={Boolean(canEdit)}
              onChange={(place) => setDraft((current) => ({ ...current, place }), true)}
              onShow={() => {
                void session.current?.showEarth().then((shown) => { if (!shown) setError("The map could not load here. Check the coordinates, then try again."); });
              }} />
          </TabsContent>

          <TabsContent value="effects" className={PANEL}>
            <LabeledField label="Add an effect" className="mb-2">
              <Choice value="" placeholder="Choose an effect" disabled={!canEdit} onChange={(value) => { if (value) addEffect(value); }}
                items={effectEntries().filter((entry) => !entry.retired).map((entry) => ({ value: entry.type, disabled: entry.requires === "splats" && !splatSpace, label: `${entry.label}${entry.requires === "splats" && !splatSpace ? " (splat spaces)" : ""}` }))} />
            </LabeledField>
            {draft.effects.map((effect) => <EffectCard key={effect.id} effect={effect} objects={draft.objects} objectName={objectName}
              onPreview={(source) => void session.current?.previewSound(source)} onPlay={() => session.current?.previewEffect(effect.id)}
              onChange={(patch) => patchEffect(effect.id, patch)} onRemove={() => removeEffect(effect.id)}
              onHere={() => { const spot = session.current?.resolveAnchor({ x: 0.5, y: 0.6 }); if (spot) patchEffect(effect.id, { target: { kind: "point", position: spot.position } }); }} />)}
            {!draft.effects.length && <p className={EMPTY}>Effects added while a stop is open run at that stop. Effects added with no stops run all the time.</p>}
          </TabsContent>
        </Tabs>
      </div>

      <footer className="sticky bottom-0 z-10 flex flex-none flex-col border-t bg-background px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5 sm:pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div className="flex flex-col gap-2 text-sm [&:not(:empty)]:mb-3" aria-live="polite">
          {message && <p role="status" className="leading-relaxed text-muted-foreground [overflow-wrap:anywhere] animate-in fade-in slide-in-from-bottom-1 duration-200">{message}</p>}
          {error && <Alert variant="destructive" className="py-2.5 animate-in fade-in slide-in-from-bottom-1 duration-200"><CircleAlert aria-hidden="true" /><AlertDescription className="[overflow-wrap:anywhere]">{error}</AlertDescription></Alert>}
        </div>
        <div className="flex items-center gap-2">
          {tour ? <ConfirmButton label="Delete" disabled={busy} title={`Delete ${meta.title || "this tour"}?`} description="Its link stops working. The space itself is not changed." action="Delete" onConfirm={() => void deleteTour()} />
            : saved.experience && <ConfirmButton label="Remove tour" disabled={busy} title="Remove the authored tour?" description="Visitors will see the space as it was." action="Remove tour" onConfirm={() => void save(true)} />}
          <Button type="button" size="lg" className="flex-1 max-sm:h-9" disabled={busy || !dirty} onClick={() => void save()}>{busy ? <><Spinner aria-hidden="true" /> Saving…</> : dirty ? "Save" : <><Check aria-hidden="true" /> Saved</>}</Button>
        </div>
      </footer>
    </aside>
  </div>;
}

// ---- Shared pieces of the panel ----

/** Toolbar buttons floating over the space: quiet on the glass, solid when pressed. */
const TOOL = "h-9 rounded-lg px-3 text-neutral-200 hover:bg-white/10 hover:text-white aria-pressed:bg-neutral-50 aria-pressed:text-neutral-950 aria-pressed:shadow-sm aria-pressed:hover:bg-neutral-200 aria-pressed:hover:text-neutral-950 focus-visible:ring-white/40";
/** Small rounded toggles, such as the agent's starter prompts. */
const CHIP = "h-7 gap-1.5 rounded-full border border-input bg-input/30 px-3 text-xs text-muted-foreground shadow-xs transition-[color,background-color,border-color,box-shadow,transform] duration-150 hover:border-ring hover:bg-input/60 hover:text-foreground active:scale-[0.97] aria-pressed:border-primary/70 aria-pressed:bg-primary/10 aria-pressed:text-foreground aria-pressed:hover:bg-primary/15";
const HELP = "text-sm leading-relaxed text-muted-foreground";
const NOTE = "text-xs leading-relaxed text-muted-foreground";
const HEADING = "text-xs font-medium text-muted-foreground";
const PANEL = "flex flex-col gap-2 px-4 pt-4 pb-6 animate-in fade-in duration-200 sm:px-5";
/** A stop, object or effect: a row that opens into its settings. */
const CARD = "group/card relative rounded-lg border bg-card/30 transition-[background-color,border-color,box-shadow] duration-200 hover:border-foreground/15 data-[state=open]:border-foreground/15 data-[state=open]:bg-card data-[state=open]:shadow-sm";
const ROW_BUTTON = "flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg py-2 pl-3 text-left text-sm font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";
const MEDIA = "flex size-6 flex-none items-center justify-center rounded-md bg-muted text-muted-foreground transition-colors duration-200 group-data-[state=open]/card:bg-primary group-data-[state=open]/card:text-primary-foreground";
const CHEVRON = "size-4 flex-none text-muted-foreground transition-transform duration-200 group-data-[state=open]/card:rotate-180";
const COLLAPSE = "overflow-hidden data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down";
const BODY = "flex flex-col gap-4 border-t px-3 pt-3.5 pb-4";
const ADD = "group/add h-11 w-full border-dashed text-muted-foreground hover:text-foreground dark:hover:border-foreground/30";
const DANGER = "text-destructive hover:bg-destructive/10 hover:text-destructive dark:hover:bg-destructive/15";
const EMPTY = "rounded-lg border border-dashed px-4 py-6 text-center text-sm leading-relaxed text-balance text-muted-foreground";
const GRID = "grid grid-cols-[repeat(auto-fill,minmax(7.25rem,1fr))] gap-1.5";
const TILE = "h-auto min-h-10 min-w-0 justify-start gap-2 px-2 py-1.5 text-left text-xs font-normal whitespace-normal has-[>svg]:px-2";
const FILE = "cursor-pointer font-normal text-muted-foreground file:mr-2 file:rounded-sm file:bg-secondary file:px-2.5 file:text-secondary-foreground";
const RANGE = [
  "h-5 w-full cursor-pointer appearance-none bg-transparent outline-none disabled:cursor-not-allowed disabled:opacity-50",
  "[&::-webkit-slider-runnable-track]:h-1.5 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-[linear-gradient(to_right,var(--color-primary)_var(--fill),var(--color-muted)_var(--fill))]",
  "[&::-webkit-slider-thumb]:-mt-[5px] [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-primary [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow-sm [&::-webkit-slider-thumb]:transition-[box-shadow]",
  "hover:[&::-webkit-slider-thumb]:ring-4 hover:[&::-webkit-slider-thumb]:ring-ring/50 focus-visible:[&::-webkit-slider-thumb]:ring-4 focus-visible:[&::-webkit-slider-thumb]:ring-ring/50",
  "[&::-moz-range-track]:h-1.5 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-muted [&::-moz-range-progress]:h-1.5 [&::-moz-range-progress]:rounded-full [&::-moz-range-progress]:bg-primary",
  "[&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border [&::-moz-range-thumb]:border-primary [&::-moz-range-thumb]:bg-white [&::-moz-range-thumb]:shadow-sm"
].join(" ");
const COLOR = "h-8 w-12 flex-none cursor-pointer rounded-md border border-input bg-transparent p-1 shadow-xs outline-none dark:bg-input/30 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 [&::-webkit-color-swatch]:rounded-[3px] [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-moz-color-swatch]:rounded-[3px] [&::-moz-color-swatch]:border-0";

/** A label above its control, laid out like shadcn's Field; the label wraps the control, which names it. */
function LabeledField({ label, aside, className, children }: { label: ReactNode; aside?: ReactNode; className?: string; children: ReactNode }) {
  return <label className={cn("group/field flex min-w-0 flex-col gap-2 text-sm", className)}>
    <span className="flex items-baseline justify-between gap-3 leading-snug font-medium group-has-[:disabled]/field:opacity-50">{label}{aside}</span>
    {children}
  </label>;
}

/** A titled group of settings. */
function Group({ legend, children }: { legend: string; children: ReactNode }) {
  return <fieldset className="flex min-w-0 flex-col gap-1.5">
    <legend className="mb-1.5 text-sm font-medium">{legend}</legend>
    {children}
  </fieldset>;
}

/** A checkbox beside its label. */
function CheckRow({ checked, disabled, onChange, children }: { checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void; children: ReactNode }) {
  return <label className="flex min-h-9 cursor-pointer items-center gap-2.5 text-sm select-none has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50">
    <Checkbox checked={checked} disabled={disabled} onCheckedChange={(value) => onChange(value === true)} />
    <span>{children}</span>
  </label>;
}

/** A color well beside its label. */
function ColorField({ label, value, onChange }: { label: ReactNode; value: string; onChange: (value: string) => void }) {
  return <label className="flex items-center justify-between gap-3 text-sm font-medium">{label}<input type="color" className={COLOR} value={value} onChange={(event) => onChange(event.target.value)} /></label>;
}

/** A native range input drawn as shadcn's slider, its track filled up to the value. */
function Range({ value, min, max, className, style, ...props }: Omit<ComponentProps<"input">, "type" | "value" | "min" | "max"> & { value: number; min: number; max: number }) {
  const fill = max > min ? Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100)) : 0;
  return <input type="range" value={value} min={min} max={max} className={cn(RANGE, className)} style={{ ...style, "--fill": `${fill}%` } as CSSProperties} {...props} />;
}

/** One choice of a few, as a segmented control (radio buttons, like the tabs in shadcn's dark theme). */
function Segmented({ label, options }: { label: string; options: { label: ReactNode; checked: boolean; disabled?: boolean; onSelect: () => void }[] }) {
  return <div role="radiogroup" aria-label={label} className="grid h-9 auto-cols-fr grid-flow-col rounded-lg bg-muted p-[3px] text-muted-foreground">
    {options.map((option, index) => <button key={index} type="button" role="radio" aria-checked={option.checked} disabled={option.disabled} onClick={option.onSelect}
      className="inline-flex min-w-0 items-center justify-center gap-1.5 rounded-md border border-transparent px-2 text-sm font-medium whitespace-nowrap transition-all duration-200 outline-none hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-checked:border-input aria-checked:bg-input/30 aria-checked:text-foreground aria-checked:shadow-sm [&_svg]:size-4 [&_svg]:shrink-0 max-[420px]:[&_svg]:hidden">
      {option.label}
    </button>)}
  </div>;
}

/** A pressable chip that shows a check while on. */
function ChipToggle({ className, children, ...props }: ComponentProps<typeof Toggle>) {
  return <Toggle variant="outline" size="sm" className={cn("group/chip h-7 max-w-full min-w-0 gap-1 rounded-full px-2.5 text-xs font-normal text-muted-foreground hover:text-foreground active:scale-[0.97] data-[state=on]:border-primary/60 data-[state=on]:bg-primary/10 data-[state=on]:text-foreground data-[state=on]:hover:bg-primary/15", className)} {...props}>
    <Check aria-hidden="true" className="hidden size-3 group-data-[state=on]/chip:block group-data-[state=on]/chip:animate-in group-data-[state=on]/chip:zoom-in-50" />
    <span className="truncate">{children}</span>
  </Toggle>;
}

/** An icon-only button, named for assistive technology and shown in a tooltip. */
function IconButton({ label, className, children, ...props }: ComponentProps<typeof Button> & { label: string }) {
  return <Tooltip>
    <TooltipTrigger asChild>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={label} className={cn("text-muted-foreground hover:text-foreground", className)} {...props}>{children}</Button>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>;
}

/** A gizmo mode in the floating toolbar; on phones only its icon shows, and a tooltip names it. */
function ToolButton({ label, pressed, onClick, children }: { label: string; pressed: boolean; onClick: () => void; children: ReactNode }) {
  return <Tooltip>
    <TooltipTrigger asChild>
      <Button type="button" variant={null} size="sm" className={cn(TOOL, "animate-in fade-in zoom-in-95")} aria-pressed={pressed} onClick={onClick}>{children}<span className="max-sm:sr-only">{label}</span></Button>
    </TooltipTrigger>
    <TooltipContent side="bottom" className="sm:hidden">{label}</TooltipContent>
  </Tooltip>;
}

/** The keys that send the prompt, for this platform. */
function ShortcutHint() {
  const [mod, setMod] = useState("⌘");
  useEffect(() => { if (!/Mac|iPhone|iPad|iPod/.test(navigator.platform)) setMod("Ctrl"); }, []);
  return <KbdGroup aria-hidden="true" className="max-sm:hidden"><Kbd>{mod}</Kbd><Kbd>↵</Kbd></KbdGroup>;
}

/** A destructive action behind a confirmation. */
function ConfirmButton({ label, title, description, action, disabled, onConfirm }: { label: string; title: string; description: string; action: string; disabled?: boolean; onConfirm: () => void }) {
  return <AlertDialog>
    <AlertDialogTrigger asChild>
      <Button type="button" variant="ghost" size="lg" className="text-muted-foreground hover:text-destructive max-sm:h-9 dark:hover:bg-destructive/10" disabled={disabled}>{label}</Button>
    </AlertDialogTrigger>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{description}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        <AlertDialogAction variant="destructive" onClick={onConfirm}>{action}</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}

/** Radix's select can't hold an empty value, so an empty choice travels under this name. */
const EMPTY_CHOICE = "__none__";
type ChoiceItem = { value: string; label: string; disabled?: boolean; title?: string };

/** shadcn's select for a list of string values, where "" can be one of them. */
function Choice({ value, onChange, items, groups, placeholder, disabled }: {
  value: string; onChange: (value: string) => void; items?: ChoiceItem[]; groups?: { label: string; items: ChoiceItem[] }[]; placeholder?: string; disabled?: boolean;
}) {
  const all = [...(items ?? []), ...(groups ?? []).flatMap((group) => group.items)];
  const shown = value === "" ? (all.some((item) => item.value === "") ? EMPTY_CHOICE : "") : value;
  const option = (item: ChoiceItem) => <SelectItem key={item.value || EMPTY_CHOICE} value={item.value || EMPTY_CHOICE} disabled={item.disabled} title={item.title}>{item.label}</SelectItem>;
  return <Select value={shown} disabled={disabled} onValueChange={(next) => onChange(next === EMPTY_CHOICE ? "" : next)}>
    <SelectTrigger className="w-full min-w-0"><SelectValue placeholder={placeholder} /></SelectTrigger>
    <SelectContent>
      {items?.map(option)}
      {groups?.map((group, index) => group.label
        ? <SelectGroup key={group.label}><SelectLabel>{group.label}</SelectLabel>{group.items.map(option)}</SelectGroup>
        : <SelectGroup key={`group-${index}`}>{index > 0 && <SelectSeparator />}{group.items.map(option)}</SelectGroup>)}
    </SelectContent>
  </Select>;
}

/** "30.3216, 35.4520" as copied from Google Maps, or two numbers in any common form. */
function parseCoordinates(text: string) {
  const numbers = text.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  if (numbers.length !== 2) return null;
  const [lat, lon] = numbers;
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

/**
 * Where the space is on Google's 3D map: the coordinates of the panorama the
 * builder stands at, and the turn that lines the capture up with the map.
 */
function MapPanel({ place, nodeId, ready, onChange, onShow }: {
  place?: EarthPlace; nodeId?: string; ready: boolean;
  onChange: (place: EarthPlace | undefined) => void; onShow: () => void;
}) {
  const [coordinates, setCoordinates] = useState(place ? `${place.lat}, ${place.lon}` : "");
  const parsed = parseCoordinates(coordinates);
  return <div className="flex flex-col gap-4">
    <p className={HELP}>Put this space on Google&apos;s 3D map, and any stop can fly up to show the site from above, then dive back down into the next one.</p>
    <LabeledField label="Coordinates of where you are standing"><Input value={coordinates} inputMode="decimal" placeholder="30.3216, 35.4520" className="tabular-nums" onChange={(event) => setCoordinates(event.target.value)} /></LabeledField>
    <p className={NOTE}>In Google Maps, right-click the same spot and click the numbers at the top of the menu to copy them.</p>
    <Button type="button" variant="secondary" className="self-start" disabled={!parsed || !ready} onClick={() => parsed && onChange({ heading: 0, ...place, lat: parsed.lat, lon: parsed.lon, ...(nodeId ? { nodeId } : {}) })}>
      <Globe aria-hidden="true" /> {place ? "Move it to these coordinates" : "Put it on the map here"}</Button>
    {place && <div className="flex flex-col gap-4 border-t pt-4 animate-in fade-in slide-in-from-top-1 duration-200">
      <Button type="button" variant="outline" className="self-start" disabled={!ready} onClick={onShow}><Eye aria-hidden="true" /> See it from above</Button>
      <LabeledField label={`Turn the map, ${place.heading}°`}><Range min={0} max={359.5} step={0.5} value={place.heading} onChange={(event) => onChange({ ...place, heading: Number(event.target.value) })} /></LabeledField>
      <LabeledField label="Exact turn in degrees"><Input type="number" min={0} max={359.99} step={0.1} value={place.heading} onChange={(event) => onChange({ ...place, heading: Number(event.target.value) || 0 })} /></LabeledField>
      <p className={NOTE}>Seen from above, turn the map until the dots for the panoramas follow the paths and walls under them.</p>
      <LabeledField label="Raise or lower the map, in meters"><Input type="number" step={0.5} value={place.elevation ?? 0} onChange={(event) => onChange({ ...place, elevation: Number(event.target.value) || 0 })} /></LabeledField>
      <Button type="button" variant="ghost" className={cn(DANGER, "self-start")} onClick={() => onChange(undefined)}><Trash2 aria-hidden="true" /> Take it off the map</Button>
    </div>}
  </div>;
}

const TRANSITION_LABELS: Record<LookTransition, string> = {
  cut: "Cut", fade: "Fade", dissolve: "Dissolve", wipe: "Wipe", iris: "Iris", sweep: "Sweep through the space", glitch: "Glitch"
};

/** A picture to choose: a look or a sky, with its name under it. */
function LookTile({ pressed, disabled, title, wide, image, label, onClick }: {
  pressed: boolean; disabled?: boolean; title?: string; wide?: boolean; image: ReactNode; label: ReactNode; onClick: () => void;
}) {
  return <button type="button" aria-pressed={pressed} disabled={disabled} title={title} onClick={onClick}
    className="group/tile flex min-w-0 flex-col gap-1.5 rounded-md text-left text-xs text-muted-foreground transition-colors duration-150 outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40 aria-pressed:text-foreground">
    <span className={cn("relative block overflow-hidden rounded-md bg-muted ring-1 ring-border transition-[box-shadow] duration-200 group-hover/tile:ring-foreground/30 group-aria-pressed/tile:ring-2 group-aria-pressed/tile:ring-primary", wide ? "aspect-[10/3]" : "aspect-[16/10]")}>
      {image}
      {pressed && <span aria-hidden="true" className="absolute top-1 right-1 flex size-4 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm animate-pop"><Check className="size-3" /></span>}
    </span>
    <span className="line-clamp-2 leading-snug">{label}</span>
  </button>;
}

/** The words on a tile that stands for no picture of its own. */
function TileText({ children }: { children: ReactNode }) {
  return <span className="flex size-full items-center justify-center p-1.5 text-center text-[11px] leading-tight text-muted-foreground">{children}</span>;
}

const TILE_IMAGE = "block size-full object-cover transition-transform duration-300 group-hover/tile:scale-105";

/**
 * The look of the whole frame, for the tour or for the stop in view: previews of
 * the current view in every look, the transition into it, and its settings.
 */
function LookPanel({ draft, stop, splatSpace, ready, thumbnails, onChange }: {
  draft: Experience; stop: ExperienceStop | null; splatSpace: boolean; ready: boolean;
  thumbnails: (ids: string[]) => Record<string, string>;
  onChange: (look: StopLook | undefined, stopId: string | null) => void;
}) {
  const [scope, setScope] = useState<"stop" | "tour">(stop ? "stop" : "tour");
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const looks = lookEntries();
  const forStop = scope === "stop" && stop;
  const current = forStop ? stop.look : draft.look;
  const selected = current?.look ?? (forStop ? "inherit" : "color");
  const entry = current && current.look !== "color" ? lookEntry(current.look) : null;
  const refresh = useCallback(() => {
    if (ready) setPreviews(thumbnails(["color", ...lookEntries().filter((look) => splatSpace || look.requires !== "splats").map((look) => look.id)]));
  }, [ready, splatSpace, thumbnails]);
  useEffect(() => { refresh(); }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (id: string) => {
    const target = forStop ? stop.id : null;
    if (id === "inherit") { onChange(undefined, target); return; }
    if (id === "color" && !forStop) { onChange(undefined, null); return; }
    const look = id === "color" ? null : lookEntry(id);
    onChange({ look: id, ...(look?.params.length ? { params: resolveParams(look, {}) } : {}),
      transition: current?.transition ?? (look?.variant ? "sweep" : "fade"), ...(current?.duration ? { duration: current.duration } : {}) }, target);
  };
  const patch = (next: Partial<StopLook>) => { if (current) onChange({ ...current, ...next }, forStop ? stop.id : null); };

  return <div className="flex flex-col gap-4">
    <Segmented label="Look for" options={[
      { label: "Whole tour", checked: scope === "tour", onSelect: () => setScope("tour") },
      { label: stop ? `This stop` : "No stop open", checked: scope === "stop", disabled: !stop, onSelect: () => setScope("stop") }
    ]} />
    <p className={HELP}>{forStop ? `"${stop.title || "This stop"}" changes to its look as visitors arrive.` : "Every stop without its own look, and free exploration, use this."}</p>
    <div className="grid grid-cols-3 gap-x-2 gap-y-3">
      {forStop && <LookTile pressed={selected === "inherit"} onClick={() => choose("inherit")}
        image={<TileText>Same as the tour</TileText>} label={draft.look ? lookEntry(draft.look.look)?.label ?? "Color" : "Color"} />}
      {[{ id: "color", label: "Color", requires: undefined }, ...looks].map((look) => {
        const disabled = look.requires === "splats" && !splatSpace;
        return <LookTile key={look.id} pressed={selected === look.id} disabled={disabled} title={"description" in look ? look.description : "The capture as it is."} onClick={() => choose(look.id)}
          image={previews[look.id] ? <img src={previews[look.id]} alt="" className={TILE_IMAGE} /> : null} label={look.label} />;
      })}
    </div>
    <Button type="button" variant="ghost" size="sm" className="group/refresh self-start text-muted-foreground hover:text-foreground" disabled={!ready} onClick={refresh}>
      <RefreshCw aria-hidden="true" className="transition-transform duration-500 group-hover/refresh:rotate-180" />Refresh previews from this view</Button>
    {current && selected !== "inherit" && <div className="flex flex-col gap-4 border-t pt-4 animate-in fade-in slide-in-from-top-1 duration-200">
      <div className="grid grid-cols-2 items-end gap-3">
        <LabeledField label="Transition"><Choice value={current.transition ?? "fade"} onChange={(value) => patch({ transition: value as LookTransition })}
          items={LOOK_TRANSITIONS.map((value) => ({ value, label: TRANSITION_LABELS[value] }))} /></LabeledField>
        <LabeledField label="Seconds"><Input type="number" min={0} max={8} step={0.1} value={current.duration ?? ""} placeholder="Auto"
          onChange={(event) => patch({ duration: event.target.value === "" ? undefined : Math.max(0, Math.min(8, Number(event.target.value))) })} /></LabeledField>
      </div>
      {entry && <p className={HELP}>{entry.description}</p>}
      {entry?.params.map((param) => <Param key={param.key} spec={param} value={current.params?.[param.key]} onPreview={() => {}}
        onChange={(value) => patch({ params: { ...resolveParams(entry, current.params), [param.key]: value } })} />)}
    </div>}
  </div>;
}

const SKY_GROUPS: { label: string; kinds: SkyKind[] }[] = [
  { label: "Day", kinds: ["day"] },
  { label: "Clouds and storms", kinds: ["cloudy", "storm"] },
  { label: "Sunrise and sunset", kinds: ["sunrise", "sunset"] },
  { label: "Dusk and night", kinds: ["dusk", "night"] }
];

/** A small picture of a sky: its thumbnail, or its drawn colors. */
function SkySwatch({ sky }: { sky: SkyMeta }) {
  if (sky.thumb) return <img src={sky.thumb} alt="" loading="lazy" className={TILE_IMAGE} />;
  const gradient = sky.gradient;
  return <span className="block size-full transition-transform duration-300 group-hover/tile:scale-105" style={gradient ? { background: `linear-gradient(${gradient.zenith}, ${gradient.horizon} 72%, ${gradient.ground})` } : undefined} />;
}

/**
 * The sky behind the space, for the tour or the stop in view: the capture's own sky,
 * a sky from the packs, or the customer's own 360 image; how it turns, how bright it
 * is and how much of its light the space takes on.
 */
function SkyPanel({ draft, stop, ready, upload, heading, support, onChange, onError }: {
  draft: Experience; stop: ExperienceStop | null; ready: boolean; upload: string | null; heading: () => number | null;
  support: () => Promise<{ panoramas: boolean; outlines: boolean }>;
  onChange: (sky: StopSky | undefined, stopId: string | null) => void; onError: (message: string) => void;
}) {
  const [scope, setScope] = useState<"stop" | "tour">(stop?.sky ? "stop" : "tour");
  const [supported, setSupported] = useState<{ panoramas: boolean; outlines: boolean } | null>(null);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (ready) void support().then(setSupported); }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps
  const forStop = scope === "stop" && stop;
  const current = forStop ? stop.sky : draft.sky;
  const selected = current?.sky ?? (forStop ? "inherit" : "none");
  const entry = current && current.sky !== "none" && current.sky !== "custom" ? skyEntry(current.sky) : null;
  const skies = skyEntries();
  const target = forStop ? stop.id : null;
  const choose = (id: string, custom?: string) => {
    if (id === "inherit") { onChange(undefined, target); return; }
    if (id === "none" && !forStop) { onChange(undefined, null); return; }
    const keep = current && current.sky !== "none" ? { ...(current.turn !== undefined ? { turn: current.turn } : {}), ...(current.brightness !== undefined ? { brightness: current.brightness } : {}), ...(current.light !== undefined ? { light: current.light } : {}), ...(current.duration !== undefined ? { duration: current.duration } : {}) } : {};
    onChange(id === "none" ? { sky: "none" } : { sky: id, ...(custom ? { url: custom } : {}), ...keep }, target);
  };
  const patch = (next: Partial<StopSky>) => { if (current) onChange({ ...current, ...next }, target); };
  const inherited = draft.sky ? (draft.sky.sky === "custom" ? "Your own sky" : skyEntry(draft.sky.sky)?.label ?? "The capture's own") : "The capture's own";
  const validUrl = /^https:\/\/\S+$/i.test(url.trim());

  return <div className="flex flex-col gap-4">
    <Segmented label="Sky for" options={[
      { label: "Whole tour", checked: scope === "tour", onSelect: () => setScope("tour") },
      { label: stop ? "This stop" : "No stop open", checked: scope === "stop", disabled: !stop, onSelect: () => setScope("stop") }
    ]} />
    <p className={HELP}>{forStop ? `"${stop.title || "This stop"}" fades to its sky as visitors arrive.` : "Every stop without its own sky, and free exploration, use this. The space takes on the sky's light, so a night sky darkens it and a sunset warms it."}</p>
    {supported?.panoramas && !supported.outlines && <p className="flex gap-2 rounded-lg border border-amber-400/25 bg-amber-400/10 px-3 py-2.5 text-xs leading-relaxed text-amber-100 animate-in fade-in">
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-3.5 flex-none text-amber-300" /><span>This space&apos;s 360 photos have no sky outline yet, so a new sky changes their light but cannot show through them. It shows behind 3D models and splats.</span></p>}
    <div className="grid grid-cols-2 gap-x-2 gap-y-3">
      {forStop && <LookTile wide pressed={selected === "inherit"} onClick={() => choose("inherit")} image={<TileText>Same as the tour</TileText>} label={inherited} />}
      <LookTile wide pressed={selected === "none"} title="The sky as it was captured." onClick={() => choose("none")} image={<TileText>As captured</TileText>} label="The capture's own" />
    </div>
    {SKY_GROUPS.map((group) => {
      const items = skies.filter((sky) => group.kinds.includes(sky.kind));
      if (!items.length) return null;
      return <div key={group.label} className="flex flex-col gap-2">
        <p className={HEADING}>{group.label}</p>
        <div className="grid grid-cols-2 gap-x-2 gap-y-3">{items.map((sky) => <LookTile key={sky.id} wide pressed={selected === sky.id}
          title={[sky.description, sky.place].filter(Boolean).join(" ")} onClick={() => choose(sky.id)} image={<SkySwatch sky={sky} />} label={sky.label} />)}</div>
      </div>;
    })}
    <div className="flex flex-col gap-3 border-t pt-4">
      <p className={HEADING}>Your own sky</p>
      {upload && <LabeledField label="Upload a 360 sky image (twice as wide as tall, up to 20 MB)">
        <Input type="file" className={FILE} accept="image/jpeg,image/png,image/webp" disabled={busy || !ready} onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          setBusy(true); onError("");
          try {
            const response = await fetch(upload, { method: "POST", headers: { "Content-Type": file.type || "application/octet-stream" }, body: file });
            const result = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(result.error || "Unable to upload that sky.");
            choose("custom", result.url);
          } catch (failure) { onError((failure as Error).message); }
          finally { setBusy(false); }
        }} />
        {busy && <span className={cn(NOTE, "inline-flex items-center gap-1.5 font-normal")}><Spinner aria-hidden="true" className="size-3" />Uploading</span>}
      </LabeledField>}
      <form className="flex flex-col gap-2" onSubmit={(event) => { event.preventDefault(); if (validUrl) { choose("custom", url.trim()); setUrl(""); } }}>
        <label htmlFor="sky-url" className="text-sm font-medium">Or the address of a 360 image</label>
        <div className="flex gap-2"><Input id="sky-url" type="url" placeholder="https://example.com/sky.jpg" value={url} onChange={(event) => setUrl(event.target.value)} /><Button type="submit" variant="secondary" disabled={!validUrl}>Use</Button></div>
      </form>
    </div>
    {current && current.sky !== "none" && <div className="flex flex-col gap-4 border-t pt-4 animate-in fade-in slide-in-from-top-1 duration-200">
      {entry && <p className={HELP}>{entry.description}{entry.place ? ` ${entry.place}.` : ""}{entry.credit ? ` From ${entry.credit}.` : ""}</p>}
      {current.sky === "custom" && <p className={HELP}>Your own sky.</p>}
      {entry?.sun && <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => { const facing = heading(); if (facing !== null) patch({ turn: skyTurnToward(entry, facing) }); }}>
        {entry.kind === "night" ? <Moon aria-hidden="true" /> : <Sun aria-hidden="true" />}
        Put its {entry.kind === "night" ? "moon" : "sun"} where I am looking</Button>}
      <LabeledField label="Turn the sky"><Range min={SKY_RANGES.turn.min} max={SKY_RANGES.turn.max} step={1} value={current.turn ?? 0} onChange={(event) => patch({ turn: Number(event.target.value) })} /></LabeledField>
      <LabeledField label="Sky brightness"><Range min={SKY_RANGES.brightness.min} max={SKY_RANGES.brightness.max} step={0.05} value={current.brightness ?? 1} onChange={(event) => patch({ brightness: Number(event.target.value) })} /></LabeledField>
      <LabeledField label="Light on the space"><Range min={0} max={1} step={0.05} value={current.light ?? 1} onChange={(event) => patch({ light: Number(event.target.value) })} /></LabeledField>
      <LabeledField label="Seconds to fade in"><Input type="number" min={0} max={10} step={0.5} value={current.duration ?? SKY_RANGES.duration.default} onChange={(event) => patch({ duration: Math.max(0, Math.min(10, Number(event.target.value) || 0)) })} /></LabeledField>
    </div>}
  </div>;
}

function Transform({ label, value, step, onChange }: { label: string; value: Vec3; step: number; onChange: (value: Vec3) => void }) {
  return <fieldset className="flex min-w-0 flex-col">
    <legend className="mb-2 text-sm font-medium">{label}</legend>
    <div className="grid grid-cols-3 gap-1.5">
      {(["x", "y", "z"] as const).map((axis, index) => <label key={axis} className="flex h-8 min-w-0 items-center rounded-md border border-input shadow-xs transition-[color,box-shadow] dark:bg-input/30 has-[input:focus-visible]:border-ring has-[input:focus-visible]:ring-[3px] has-[input:focus-visible]:ring-ring/50"><span className="pl-2.5 font-mono text-xs text-muted-foreground">{axis}</span>
        <input type="number" className="h-full w-full min-w-0 bg-transparent px-2 text-sm tabular-nums outline-none" step={step} value={Number(value[index].toFixed(3))} onChange={(event) => {
          const number = Number(event.target.value);
          if (!Number.isFinite(number)) return;
          const next = [...value] as Vec3; next[index] = number; onChange(next);
        }} /></label>)}
    </div>
  </fieldset>;
}

/** Library models grouped by category, with a search across names, categories and tags. */
function LibraryPicker({ library, onAdd }: { library: LibraryModel[]; onAdd: (model: LibraryModel) => void }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string[]>([]);
  // Every word must start a word of the model (it is typed as you go), plurals included.
  const words = (query.toLowerCase().match(/[a-z0-9]+/g) ?? []).map(stem);
  const matches = words.length ? library.filter((model) => matchModel(model, words, true).all) : library;
  const categories = [...new Set(matches.map((model) => model.category))];
  return <div className="flex flex-col gap-3">
    <label className={HEADING} htmlFor="library-search">Library</label>
    <div className="relative">
      <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input id="library-search" type="search" className="pl-8" placeholder="Search pyramids, coins, dogs, statues" value={query} onChange={(event) => setQuery(event.target.value)} />
    </div>
    {categories.map((category) => {
      const models = matches.filter((model) => model.category === category);
      // Large libraries show a few of each category until searched or opened.
      const shown = words.length || open.includes(category) ? models : models.slice(0, 8);
      return <div key={category} className="flex flex-col gap-2">
        <p className={HEADING}>{category}</p>
        <div className={GRID}>{shown.map((model) => <Button type="button" variant="outline" size="sm" className={TILE} key={model.id} title={`${model.name}, about ${model.height < 1 ? `${Math.round(model.height * 100)} cm` : `${model.height.toFixed(1)} m`} tall${model.credit ? `, by ${model.credit}` : ""}`} onClick={() => onAdd(model)}>
          {model.thumbnail ? <img src={model.thumbnail} alt="" width={36} height={36} loading="lazy" className="size-9 flex-none rounded-sm bg-muted object-contain" /> : <span className="size-9 flex-none rounded-sm bg-muted" />}<span className="line-clamp-2">{model.name}</span></Button>)}
          {shown.length < models.length && <Button type="button" variant="ghost" size="sm" className="h-auto min-h-10 text-muted-foreground hover:text-foreground" onClick={() => setOpen([...open, category])}>All {models.length}</Button>}</div>
      </div>;
    })}
    {!matches.length && <p className={EMPTY}>No models match. Try another word, use a shape, or upload your own model below.</p>}
  </div>;
}

function ModelUrl({ onAdd }: { onAdd: (url: string) => void }) {
  const [url, setUrl] = useState("");
  const valid = /^https:\/\/\S+\.(glb|gltf)(\?\S*)?$/i.test(url.trim());
  return <form className="flex flex-col gap-2" onSubmit={(event) => { event.preventDefault(); if (valid) { onAdd(url.trim()); setUrl(""); } }}>
    <label htmlFor="model-url" className="text-sm font-medium">Your own model (a glTF or GLB address)</label>
    <div className="flex gap-2"><Input id="model-url" type="url" placeholder="https://example.com/statue.glb" value={url} onChange={(event) => setUrl(event.target.value)} /><Button type="submit" variant="secondary" disabled={!valid}>Add</Button></div>
  </form>;
}

/** A .glb from this computer (for example exported from Blender), kept with the tour. */
function ModelUpload({ api, onAdd, onError }: { api: string; onAdd: (url: string, name: string) => void; onError: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  return <LabeledField label="Upload a model (.glb, up to 25 MB)">
    <Input type="file" className={FILE} accept=".glb,model/gltf-binary" disabled={busy} onChange={async (event) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (!file) return;
      setBusy(true); onError("");
      try {
        const response = await fetch(`${api}/models`, { method: "POST", headers: { "Content-Type": "model/gltf-binary" }, body: file });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "Unable to upload that model.");
        onAdd(result.url, file.name.replace(/\.glb$/i, "") || "Model");
      } catch (failure) { onError((failure as Error).message); }
      finally { setBusy(false); }
    }} />
    {busy && <span className={cn(NOTE, "inline-flex items-center gap-1.5 font-normal")}><Spinner aria-hidden="true" className="size-3" />Uploading</span>}
  </LabeledField>;
}

function EffectCard({ effect, objects, objectName, onChange, onRemove, onHere, onPreview, onPlay }: {
  effect: EffectInstance; objects: PlacedObject[]; objectName: (id: string) => string;
  onChange: (patch: Partial<EffectInstance>) => void; onRemove: () => void; onHere: () => void; onPreview: (source: string) => void; onPlay: () => void;
}) {
  const entry = effectEntry(effect.type);
  const [open, setOpen] = useState(false);
  if (!entry) return null;
  const targetValue = effect.target.kind === "object" ? `object:${effect.target.id}` : effect.target.kind;
  return <Collapsible open={open} asChild>
    <article className={cn(CARD, "animate-rise")}>
      <header className="flex items-center gap-1 pr-1.5"><button type="button" className={ROW_BUTTON} aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <span aria-hidden="true" className={MEDIA}><Sparkles className="size-3.5" /></span>
        <span className="min-w-0 flex-1 truncate">{effect.name || entry.label}</span><span className="max-w-[40%] flex-none truncate text-xs font-normal text-muted-foreground">{effect.target.kind === "object" ? objectName(effect.target.id) : effect.target.kind === "point" ? "at a spot" : "whole space"}</span>
        <ChevronDown aria-hidden="true" className={CHEVRON} /></button>
        <IconButton label={`Remove ${entry.label}`} className={DANGER} onClick={onRemove}><Trash2 aria-hidden="true" /></IconButton></header>
      <CollapsibleContent className={COLLAPSE}>
        <div className={BODY}>
          <p className={HELP}>{entry.description}</p>
          <LabeledField label="Applies to"><Choice value={targetValue} onChange={(value) => {
            if (value === "scene") onChange({ target: { kind: "scene" } });
            else if (value === "point") onHere();
            else onChange({ target: { kind: "object", id: value.slice(7) } });
          }} items={[
            ...(entry.targets.includes("scene") ? [{ value: "scene", label: "The whole space" }] : []),
            ...(entry.targets.includes("point") ? [{ value: "point", label: effect.target.kind === "point" ? "This spot" : "Where I am looking" }] : []),
            ...(entry.targets.includes("object") ? objects.map((object) => ({ value: `object:${object.id}`, label: object.name })) : [])
          ]} /></LabeledField>
          {effect.target.kind === "point" && <Button type="button" variant="outline" size="sm" className="self-start" onClick={onHere}><Crosshair aria-hidden="true" />Move it where I am looking</Button>}
          {entry.params.map((param) => <Param key={param.key} spec={param} value={effect.params[param.key]} onPreview={onPreview} onChange={(value) => onChange({ params: { ...effect.params, [param.key]: value } })} />)}
          {effect.type !== "sound" && waitsForCue(effect.params) && <Button type="button" variant="secondary" size="sm" className="self-start" onClick={onPlay}><Play aria-hidden="true" />Play it now</Button>}
          <CheckRow checked={Boolean(effect.always)} onChange={(checked) => onChange({ always: checked })}>Runs the whole time</CheckRow>
        </div>
      </CollapsibleContent>
    </article>
  </Collapsible>;
}

/** A sound from the packs, grouped by kind, or the address of an audio file, with a play button. */
function SoundParam({ spec, value, onChange, onPreview }: { spec: Extract<ParamSpec, { type: "sound" }>; value: string; onChange: (value: string) => void; onPreview: (source: string) => void }) {
  const sounds = soundEntries().filter((sound) => spec.kinds.includes(sound.kind));
  const custom = !sounds.some((sound) => sound.id === value);
  const [address, setAddress] = useState(custom ? value : "");
  const groups: [string, string][] = [["music", "Music"], ["ambient", "Ambient"], ["sfx", "Sound effects"]];
  return <div className="flex flex-col gap-2">
    <LabeledField label={spec.label}><div className="flex gap-2">
      <Choice value={custom ? "custom" : value} onChange={(next) => { if (next !== "custom") onChange(next); else setAddress(""); }} groups={[
        ...groups.filter(([kind]) => spec.kinds.includes(kind as never)).map(([kind, name]) => ({
          label: name,
          items: sounds.filter((sound) => sound.kind === kind).map((sound) => ({ value: sound.id, label: sound.label, title: sound.description }))
        })),
        { label: "", items: [{ value: "custom", label: "Your own audio file" }] }
      ]} />
      <Tooltip>
        <TooltipTrigger asChild>
          <Button type="button" variant="outline" size="icon" aria-label="Play" className="group/play flex-none" onClick={() => onPreview(value)}><Play aria-hidden="true" className="transition-transform duration-150 group-hover/play:scale-110" /></Button>
        </TooltipTrigger>
        <TooltipContent>Play</TooltipContent>
      </Tooltip>
    </div></LabeledField>
    {custom && <Input type="url" placeholder="https://example.com/music.mp3" value={address} onChange={(event) => {
      setAddress(event.target.value);
      if (/^https:\/\/\S+$/.test(event.target.value.trim())) onChange(event.target.value.trim());
    }} />}
  </div>;
}

function Param({ spec, value, onChange, onPreview }: { spec: ParamSpec; value: unknown; onChange: (value: number | string | boolean) => void; onPreview: (source: string) => void }) {
  if (spec.type === "sound") return <SoundParam spec={spec} value={typeof value === "string" ? value : spec.default} onChange={onChange} onPreview={onPreview} />;
  if (spec.type === "number") {
    const number = typeof value === "number" ? value : spec.default;
    return <LabeledField label={spec.label} aside={<span className="font-normal text-muted-foreground tabular-nums">{number}</span>}>
      <Range min={spec.min} max={spec.max} step={spec.step ?? (spec.max - spec.min) / 100} value={number} onChange={(event) => onChange(Number(event.target.value))} /></LabeledField>;
  }
  if (spec.type === "color") return <ColorField label={spec.label} value={typeof value === "string" ? value : spec.default} onChange={onChange} />;
  if (spec.type === "boolean") return <CheckRow checked={typeof value === "boolean" ? value : spec.default} onChange={onChange}>{spec.label}</CheckRow>;
  return <LabeledField label={spec.label}><Choice value={typeof value === "string" ? value : spec.default} onChange={onChange} items={spec.options.map((option) => ({ value: option.value, label: option.label }))} /></LabeledField>;
}

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { loadBootstrapData, normalizeTour } from "@/lib/bootstrap";
import type { RuntimeCallbacks, RuntimeState, SphrBootstrap, SphrSpace, TagHover } from "@/lib/types";
import { ViewerSession, type ViewerEntry } from "@/lib/viewer/ViewerSession";
import { startFailure } from "@/lib/start-failure";
import HudControls, { type SpaceDetails, type TourHeart } from "@/components/HudControls";
import type { SpaceInfo } from "@/lib/space-info";
import type { ProfileCard } from "@/lib/server/profiles";
import LoadingScreen from "@/components/LoadingScreen";
import { reportError, track } from "@/components/Analytics";
import ViewLoadingIndicator from "@/components/ViewLoadingIndicator";
import TourOverlay, { TourFinale } from "@/components/TourOverlay";
import PlayerName from "@/components/PlayerName";
import { savedPlay, sendProgress, startPlay } from "@/lib/play-report";
import type { ViewerHost } from "@/lib/host-link";
import { applySceneEdits, editorBootstrap, openingSpace, startViewEditingIssue, tagEditingIssue, tourEditorBootstrap, type ViewerEdits } from '@/lib/scene-edits';
import { vrAvailable, xrPanelFor } from "@/lib/xr-panel";
import { opensCard, readableTags, type SpaceTag } from "@/lib/space-tags";
import TagCard, { TagPreview } from "@/components/TagCard";
import ThemeScope from "@/components/ThemeScope";
import { cn } from "@/lib/utils";
import { TriangleAlert } from "lucide-react";
import { readLinkEntry, type ShareView } from "@/lib/share-link";
import { navigateContinue } from "@/lib/same-origin";

const initialRuntimeState: RuntimeState = {
  loading: {
    label: "Loading",
    progress: 0,
    ready: false
  },
  activeSpaceIndex: 0,
  activePointIndex: 0,
  viewMode: "FPV",
  guided: false,
  muted: false,
  showText: true,
  debug: false,
  navigating: false
};

// A few recovered contexts a page are enough to count; one caught in a loop sent one a frame.
const MAX_RESTORED_REPORTS = 3;
let restoredReports = 0;

type Props = { configUrl?: string; preview?: { title: string; image: string; added?: string };
  /** The operator's site, credited in a corner. */
  host?: ViewerHost;
  /** What the owner or operator wrote about the space (location, who captured it, contact). */
  info?: SpaceInfo;
  /** On a customer's tour: who made it, and its hearts. */
  social?: { creator: ProfileCard; heart: TourHeart };
  /** Where visitors start their own tour or scavenger hunt on this space, when they may. */
  build?: string;
  /** A shared customer tour that keeps class results: the player's name is asked, and their progress kept. */
  play?: { tourId: string; kind: "tour" | "hunt" };
  /** The page's own address, for links and embed codes that open at a view, and whether others can open it. */
  share?: { url: string; public: boolean; publish?: { href: string; label: string } };
  edits?: ViewerEdits;
  editor?: {
    onReady: (session: ViewerSession | null, issue: string | null) => void;
    onState: (state: RuntimeState) => void;
    /** "tour" opens the tour builder: objects can be selected and moved. */
    mode?: "start" | "tour";
    onObjectSelect?: (id: string | null) => void;
    onObjectTransform?: RuntimeCallbacks["onObjectTransform"];
    /** Tags: the ones the capture came with, and why they can't be edited here (an embedded Matterport viewer). */
    onTags?: (imported: SpaceTag[], issue: string | null) => void;
    /** A tag was clicked in the space; editors choose it rather than open its card. */
    onTagSelect?: RuntimeCallbacks["onTagSelect"];
    onTagPlace?: RuntimeCallbacks["onTagPlace"];
  };
  /** The tour builder shows visitor controls only while previewing. */
  chrome?: boolean;
  /** Bumped by the tour builder after live edits so overlays re-read the tour. */
  revision?: number;
};

/** How the space was captured, in a visitor's words. */
function captureKind(space: SphrSpace) {
  const data = space.space_data;
  if (/e57/i.test(space.space_custom ?? "")) return "E57 scan";
  if (space.type === "splat" || data.splats?.length) return "3DGS";
  if (space.type === "iiif" || data.iiif) return "Image";
  if (space.type === "matterport") return "Matterport scan";
  if (data.nodes?.length) return "360 photos";
  return undefined;
}

function monthOf(value?: string) {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toLocaleDateString(undefined, { month: "long", year: "numeric" }) : undefined;
}

/**
 * With `?frame` (alongside `?stop=N`) the page shows only the view, without controls, text or
 * location rings, and sets `data-frame-ready` on the viewer once the stop's effects, look and sky
 * have settled, so a browser can take the tour's thumbnail.
 */
async function markFrameReady(runtime: ViewerSession) {
  if (!new URLSearchParams(window.location.search).has("frame")) return;
  runtime.setNavigationHidden(true);
  await new Promise(resolve => setTimeout(resolve, 3500));
  runtime.setNavigationHidden(true);
  document.querySelector(".sphr-root")?.setAttribute("data-frame-ready", "true");
}

function activePointOf(tour: NonNullable<ReturnType<typeof normalizeTour>>, state: RuntimeState) {
  return tour.spaces[state.activeSpaceIndex]?.tourpoints[state.activePointIndex] ?? null;
}

/**
 * Where the page's link asks to open: ?stop=3 for the third tour stop, ?at=pano-024&look=95,-19
 * (heading and tilt in degrees, optionally &fov=60) to stand at a panorama looking that way, or
 * ?pos=x,y,z&look=… in a space without panoramas (see lib/share-link.ts).
 */
function linkEntry(data: SphrBootstrap): ViewerEntry {
  if (typeof window === "undefined") return {};
  const nodes = data.space.space_data.nodes ?? data.space.space_data.navPoints ?? [];
  return readLinkEntry(new URLSearchParams(window.location.search), { nodes: nodes.map((node) => node.uuid),
    stops: normalizeTour(data).spaces[0]?.tourpoints.length ?? 0, free: Boolean(data.space.space_data.noPanos) || nodes.length === 0 });
}

export default function SphrApp({ configUrl, preview, host, info, social, build, play, share, edits, editor, chrome: withChrome = !editor, revision = 0 }: Props) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const runtimeRef = useRef<ViewerSession | null>(null);
  const [bootstrap, setBootstrap] = useState<SphrBootstrap | null>(null);
  const [runtimeState, setRuntimeState] = useState<RuntimeState>(initialRuntimeState);
  const [started, setStarted] = useState(false);
  // The tag whose card is open, and whether tags show at all (an embed can hide them with ?tags=0, or Matterport's ?mt=0).
  const [openTag, setOpenTag] = useState<string | null>(null);
  const [tagsShown, setTagsShown] = useState(true);
  // The tag under the pointer, previewed beside it.
  const [tagHover, setTagHover] = useState<TagHover | null>(null);
  // The showing space's tags, for the runtime's click callbacks (made once, when the space loads).
  const tagsRef = useRef<SpaceTag[]>([]);
  // In another site's frame the page that frames it does the sharing.
  const [framed, setFramed] = useState(false);
  useEffect(() => { setFramed(window.self !== window.top); }, []);
  // A frame for a thumbnail (?frame): the view alone, without controls or the tour's text.
  const [frame, setFrame] = useState(false);
  useEffect(() => { setFrame(new URLSearchParams(window.location.search).has("frame")); }, []);
  const chrome = withChrome && !frame;
  // A headset can show the space where the browser offers VR (Quest Browser, Vision Pro and others).
  const [vr, setVr] = useState(false);
  const [vrError, setVrError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    const check = () => { void vrAvailable().then((available) => { if (live) setVr(available); }); };
    check();
    // A headset plugged into a computer later can still be offered.
    navigator.xr?.addEventListener?.("devicechange", check);
    return () => { live = false; navigator.xr?.removeEventListener?.("devicechange", check); };
  }, []);
  useEffect(() => {
    if (!vrError) return;
    const timer = setTimeout(() => setVrError(null), 6000);
    return () => clearTimeout(timer);
  }, [vrError]);
  // Buttons on the tour panel in the headset, and its controllers' A/B buttons, come here.
  const xrAction = useRef<(id: string) => void>(() => {});

  useEffect(() => {
    let cancelled = false;
    setStarted(false);
    setBootstrap(null);
    setRuntimeState(initialRuntimeState);

    async function boot() {
      try {
        const source = await loadBootstrapData(configUrl);
        const edited = edits ? applySceneEdits(source, edits) : source;
        const tourEditor = editor?.mode === "tour";
        const issue = editor && !tourEditor ? startViewEditingIssue(edited) : null;
        const data = tourEditor ? tourEditorBootstrap(edited) : editor ? editorBootstrap(edited) : edited;
        if (cancelled) return;
        setBootstrap(data);
        setOpenTag(null);
        editor?.onTags?.(readableTags(openingSpace(source).space_data.tags), tagEditingIssue(edited));

        if (!viewportRef.current) return;
        const runtime = new ViewerSession(viewportRef.current, data, {
          onState: state => { setRuntimeState(state); editor?.onState(state); },
          onObjectSelect: editor?.onObjectSelect,
          onObjectTransform: editor?.onObjectTransform,
          onLoading: (loading) => {
            setRuntimeState((current) => ({ ...current, loading }));
          },
          onContextLost: (details, loop) => reportError("webgl", new Error(loop ? "WebGL context lost in a loop" : "WebGL context lost"), details),
          // The tour went on without it, so the visitor isn't stuck, but it is counted with the errors.
          onPartMissing: (part, details) => reportError(part, new Error(`The ${part} did not load`), details),
          onXrAction: (id) => xrAction.current(id),
          // Recovered, so not an error: kept with the analytics to show how often it happens.
          onContextRestored: (details) => { if (restoredReports++ < MAX_RESTORED_REPORTS) track("graphics_restored", { details }); },
          onTagHover: editor ? undefined : setTagHover,
          onTagSelect: editor ? editor.onTagSelect : (id) => {
            setTagHover(null);
            const tag = id ? tagsRef.current.find(item => item.id === id) : undefined;
            // A label with nothing more to say turns the view toward it instead of opening a card.
            if (tag && !opensCard(tag)) { setOpenTag(null); runtimeRef.current?.focusTag(tag.id); return; }
            setOpenTag(id);
            if (id) track("tag_open", { from: "space" });
          },
          onTagPlace: editor?.onTagPlace
        });
        runtimeRef.current = runtime;
        const query = new URLSearchParams(window.location.search);
        const hideTags = !editor && (query.get("tags") === "0" || query.get("mt") === "0");
        setTagsShown(!hideTags);
        if (hideTags) runtime.setTagsShown(false);
        if (process.env.NODE_ENV !== "production") {
          (window as Window & { __SPHR_RUNTIME__?: ViewerSession }).__SPHR_RUNTIME__ = runtime;
        }
        if (tourEditor) runtime.setEditing(true);
        const entry = editor ? {} : linkEntry(data);
        await runtime.init(entry);
        if (cancelled) return;
        runtime.start(!entry.view && normalizeTour(data).hasGuidedTour);
        setStarted(true);
        editor?.onReady(runtime, issue);
        if (!editor) await markFrameReady(runtime);
      } catch (error) {
        if (cancelled) return;
        console.error(error);
        // The space never opened, so nothing else reports it. Every way that can happen is counted with why
        // (lib/start-failure.ts).
        const failure = startFailure(error);
        reportError(failure.kind, failure.kind === "startup" && error instanceof Error ? error : new Error(failure.reason), failure.details);
        editor?.onReady(null, error instanceof Error ? error.message : 'Unable to load scene.');
        // A page framing this one (mused.com's tours) shows its own help instead, and keeps the reason with it.
        if (!editor && window.parent !== window) window.parent.postMessage({ type: "spacery:error", page: window.location.pathname, reason: failure.reason }, "*");
        setRuntimeState((current) => ({
          ...current,
          loading: {
            label: "Unable to load scene",
            progress: current.loading.progress,
            ready: false,
            error: error instanceof Error ? error.message : "Unknown runtime error"
          }
        }));
      }
    }

    void boot();

    return () => {
      cancelled = true;
      editor?.onReady(null, null);
      if (process.env.NODE_ENV !== "production") {
        delete (window as Window & { __SPHR_RUNTIME__?: ViewerSession }).__SPHR_RUNTIME__;
      }
      runtimeRef.current?.dispose();
      runtimeRef.current = null;
    };
  }, [configUrl, edits, editor]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const tour = useMemo(() => (bootstrap ? normalizeTour(bootstrap) : null), [bootstrap, revision]);
  const hunt = tour?.kind === "hunt" ? tour : null;
  const huntSteps = hunt ? hunt.spaces.flatMap((space) => space.tourpoints).filter((point) => point.find) : [];
  const huntStep = hunt && activePointOf(hunt, runtimeState) ? huntSteps.indexOf(activePointOf(hunt, runtimeState)!) + 1 : 0;
  const activePoint = tour?.spaces[runtimeState.activeSpaceIndex]?.tourpoints[runtimeState.activePointIndex] ?? null;
  const activeSpace = tour?.spaces[runtimeState.activeSpaceIndex] ?? null;
  const viewerSpace = bootstrap?.orderedSpaces?.find(space => String(space.id) === String(activeSpace?.id)) ?? bootstrap?.space;
  const tags = useMemo(() => readableTags(viewerSpace?.space_data.tags), [viewerSpace]);
  tagsRef.current = tags;
  const cardTags = useMemo(() => tags.filter(opensCard), [tags]);
  const tagCard = openTag ? cardTags.find(tag => tag.id === openTag) : undefined;
  const hovered = tagHover && tagHover.id !== openTag ? tags.find(tag => tag.id === tagHover.id && opensCard(tag)) : undefined;
  const closeTag = useCallback(() => { setOpenTag(null); runtimeRef.current?.selectTag(null); }, []);
  const openTagById = useCallback((id: string, from: "list" | "step" | "link") => {
    if (!tagsShown) { setTagsShown(true); runtimeRef.current?.setTagsShown(true); }
    setTagHover(null);
    setOpenTag(id);
    runtimeRef.current?.focusTag(id);
    track("tag_open", { from });
  }, [tagsShown]);
  const stepTag = useCallback((step: 1 | -1) => {
    const index = cardTags.findIndex(tag => tag.id === openTag);
    const next = cardTags[(index + step + cardTags.length) % cardTags.length];
    if (next) openTagById(next.id, "step");
  }, [cardTags, openTag, openTagById]);
  // Another space of the tour has its own tags.
  useEffect(() => { setOpenTag(null); setTagHover(null); }, [runtimeState.activeSpaceIndex]);
  // ?tag=<id> opens that tag's card once the space is showing (Matterport's links to a tag work the same way).
  const linkedTag = useRef(false);
  useEffect(() => {
    if (linkedTag.current || editor || !started || !runtimeState.loading.ready || !tags.length) return;
    linkedTag.current = true;
    const id = new URLSearchParams(window.location.search).get("tag");
    const tag = id ? tags.find(item => item.id === id) : undefined;
    if (!tag) return;
    if (opensCard(tag)) openTagById(tag.id, "link");
    else runtimeRef.current?.focusTag(tag.id);
  }, [editor, started, runtimeState.loading.ready, tags, openTagById]);
  const hasAudio = Object.values(tour?.audio ?? {}).some((audio) => Boolean(audio.url?.trim())) || Boolean(tour?.effects.some((effect) => effect.type === "sound" || effect.type === "music"));
  const details = useMemo((): SpaceDetails | undefined => {
    const space = bootstrap?.space;
    if (!space) return undefined;
    const stops = tour?.hasGuidedTour ? tour.spaces.reduce((total, item) => total + item.tourpoints.length, 0) : 0;
    return {
      description: info?.description || space.description?.trim() || bootstrap?.tour?.description?.trim() || undefined,
      location: info?.location, capturedBy: info?.capturedBy, capturedOn: info?.capturedOn, contact: info?.contact, website: info?.website,
      credits: info?.credits, creator: social?.creator,
      capture: captureKind(space),
      viewpoints: space.space_data.nodes?.length,
      stops: tour?.kind === "hunt" ? { count: huntSteps.length, label: "Hunt steps" } : stops ? { count: stops, label: "Tour stops" } : undefined,
      model: Boolean(space.mesh || space.space_data.dollhouse),
      narration: hasAudio,
      added: monthOf(preview?.added)
    };
  }, [bootstrap, tour, huntSteps.length, hasAudio, preview?.added, info, social?.creator]);
  const isLastPoint =
    Boolean(tour) &&
    runtimeState.activeSpaceIndex === (tour?.spaces.length ?? 1) - 1 &&
    runtimeState.activePointIndex === ((activeSpace?.tourpoints.length ?? 1) - 1);

  // On phones the tour's text, and an open tag's card, span the bottom of the screen; the picture
  // centres what a stop or a tag looks at in the part above it instead of behind them.
  const rootRef = useRef<HTMLElement | null>(null);
  const showingCopy = Boolean(started && tour?.hasGuidedTour && runtimeState.guided && activePoint);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = () => {
      // A tag's card is a sheet over the bottom of a phone screen too; the tag it turned toward shows above it.
      const covering = [...root.querySelectorAll<HTMLElement>(showingCopy ? "[data-tour-copy], [data-tour-nav], [data-tag-card]" : "[data-tag-card]")]
        .map((element) => element.getBoundingClientRect()).filter((rect) => rect.height > 0);
      const spans = covering.some((rect) => rect.width >= window.innerWidth * 0.8);
      const top = Math.min(...covering.map((rect) => rect.top));
      runtimeRef.current?.setViewInset(spans && Number.isFinite(top) ? Math.max(0, window.innerHeight - top) : 0);
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const element of root.querySelectorAll("[data-tour-overlay], [data-tour-copy], [data-tour-nav], [data-tag-card]")) observer.observe(element);
    window.addEventListener("resize", measure);
    return () => { observer.disconnect(); window.removeEventListener("resize", measure); };
  }, [showingCopy, activePoint, runtimeState.hunt?.hint, runtimeState.hunt?.found.length, openTag, tagsShown]);

  // A page that shows this hunt in a frame (a school library keeping players' progress, say) hears
  // each find and the finish: the found objects' ids, the number of finds and whether it's finished.
  const foundKey = runtimeState.hunt?.found.join("\n") ?? "";
  useEffect(() => {
    if (!hunt || editor || !started || window.parent === window) return;
    window.parent.postMessage({
      type: "spacery:hunt", page: window.location.pathname,
      found: foundKey ? foundKey.split("\n") : [], steps: huntSteps.length, finished: runtimeState.finished
    }, "*");
  }, [hunt, editor, started, foundKey, huntSteps.length, runtimeState.finished]);

  // A page that shows a guided tour in a frame (to see how far visitors go) hears when the space is
  // ready, each stop reached (counted across the tour's spaces) and the onward link when it's taken.
  const guidedTour = tour?.hasGuidedTour && !hunt ? tour : null;
  const tourStops = guidedTour ? guidedTour.spaces.reduce((total, space) => total + space.tourpoints.length, 0) : 0;
  const tourStop = guidedTour ? guidedTour.spaces.slice(0, runtimeState.activeSpaceIndex).reduce((total, space) => total + space.tourpoints.length, 0) + runtimeState.activePointIndex + 1 : 0;
  const tourReady = started && runtimeState.loading.ready;
  useEffect(() => {
    if (!guidedTour || editor || !tourReady || window.parent === window) return;
    window.parent.postMessage({ type: "spacery:tour", page: window.location.pathname, stop: tourStop, stops: tourStops, guided: runtimeState.guided }, "*");
  }, [guidedTour, editor, tourReady, tourStop, tourStops, runtimeState.guided]);

  // Class results (lib/play-report.ts): a shared customer tour opened by its link asks the player's
  // name once a browser session, then sends each find, stop and the finish, the time the page was
  // looked at, and a last word when the page is left. Not in another site's frame: a page framing a
  // hunt (mused.com's) keeps its own players' progress from the spacery:hunt messages.
  const [askName, setAskName] = useState(false);
  const playRef = useRef<string | null>(null);
  const looked = useRef({ seconds: 0, since: 0 });
  const lookedSeconds = () => {
    const state = looked.current;
    const now = performance.now();
    if (state.since) state.seconds += (now - state.since) / 1000;
    state.since = document.visibilityState === "visible" ? now : 0;
    return state.seconds;
  };
  const playProgress = useMemo(() => ({ found: runtimeState.hunt?.found.length ?? 0, steps: huntSteps.length, stop: tourStop, stops: tourStops,
    finished: Boolean(runtimeState.finished) }), [runtimeState.hunt?.found.length, huntSteps.length, tourStop, tourStops, runtimeState.finished]);
  const progressRef = useRef(playProgress);
  progressRef.current = playProgress;
  const playTour = !editor && chrome ? play?.tourId : undefined;
  useEffect(() => {
    if (!playTour || window.parent !== window) return;
    const saved = savedPlay(playTour);
    if (saved) playRef.current = saved; else setAskName(true);
    lookedSeconds();
    const report = () => { const seconds = lookedSeconds(); if (playRef.current) sendProgress(playTour, playRef.current, progressRef.current, seconds); };
    const visibility = () => { if (document.visibilityState === "hidden") report(); else lookedSeconds(); };
    const minute = window.setInterval(() => { if (document.visibilityState === "visible") report(); }, 60000);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", report);
    return () => { window.clearInterval(minute); document.removeEventListener("visibilitychange", visibility); window.removeEventListener("pagehide", report); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playTour]);
  useEffect(() => {
    if (playTour && started && playRef.current) sendProgress(playTour, playRef.current, playProgress, lookedSeconds());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playTour, started, playProgress]);
  const nameDone = (name: string) => {
    setAskName(false);
    if (!playTour) return;
    void startPlay(playTour, name).then((id) => {
      playRef.current = id;
      if (id) sendProgress(playTour, id, progressRef.current, lookedSeconds());
    });
  };
  // The browser took the WebGL context away and kept it: open the page again where the visitor stood.
  const graphicsLost = started && Boolean(runtimeState.graphicsLost);
  const reopenHere = () => {
    const url = new URL(window.location.href);
    for (const key of ["stop", "at", "look", "fov"]) url.searchParams.delete(key);
    const view = runtimeRef.current?.cameraView();
    // A guided tour picks up at its stop (linkEntry reads stops in the first space); otherwise the
    // same panorama, looking the same way.
    if (guidedTour && runtimeState.guided && runtimeState.activeSpaceIndex === 0) url.searchParams.set("stop", String(runtimeState.activePointIndex + 1));
    else if (view?.nodeId) {
      url.searchParams.set("at", view.nodeId);
      url.searchParams.set("look", `${Math.round(view.rotation.azimuth)},${Math.round(view.rotation.polar)}`);
    }
    window.location.replace(url.toString());
  };

  const tellFrameContinue = (url: string) => {
    if (window.parent !== window) window.parent.postMessage({ type: "spacery:tour", page: window.location.pathname, stop: tourStop, stops: tourStops, continue: url }, "*");
  };

  const restartTour = () => { runtimeRef.current?.restartHunt(); runtimeRef.current?.dismissFinale(); runtimeRef.current?.start(true); void runtimeRef.current?.goTo(0, 0); };
  const enterVr = () => {
    setVrError(null);
    // Asked for inside the click, as browsers require.
    runtimeRef.current?.enterXr()
      .then(() => track("vr_enter", { tour: Boolean(tour?.hasGuidedTour) }))
      .catch((error: unknown) => setVrError(error instanceof Error && error.message ? `Unable to open VR. ${error.message}` : "Unable to open VR."));
  };
  xrAction.current = (id) => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    if (id === "next") runtime.next();
    else if (id === "previous") runtime.previous();
    else if (id === "hint") runtime.requestHint();
    else if (id === "guide") runtime.start(true);
    else if (id === "explore") runtime.dismissFinale();
    else if (id === "restart") restartTour();
    else if (id === "continue" && tour?.continueTo) {
      tellFrameContinue(tour.continueTo.url);
      // The next page opens on screen; the headset's session ends with this one.
      navigateContinue(tour.continueTo.url, window);
    }
  };

  // In a headset the tour's text and buttons show on a panel in the space instead of over the screen.
  const inVr = Boolean(runtimeState.xr);
  /** The view a shared link opens at: the guided stop on screen, or where the visitor stands in the opening space. */
  const shareView = (): ShareView | null => {
    const runtime = runtimeRef.current;
    if (!runtime || !tour || runtimeState.activeSpaceIndex !== 0) return null;
    if (runtimeState.guided && tour.hasGuidedTour) return { stop: runtimeState.activePointIndex };
    const view = runtime.cameraView();
    if (!view || view.viewMode === "ORBIT") return null;
    if (view.nodeId) return { nodeId: view.nodeId, rotation: view.rotation, fov: view.fov };
    return view.position ? { position: view.position, rotation: view.rotation, fov: view.fov } : null;
  };
  const xrPanel = useMemo(() => !inVr || !tour ? null : xrPanelFor({
    state: runtimeState,
    point: activePoint,
    hasGuidedTour: tour.hasGuidedTour,
    title: tour.title || bootstrap?.space.title,
    description: bootstrap?.tour?.description,
    ui: bootstrap?.ui,
    isLastPoint,
    stop: guidedTour && tourStops > 1 ? { index: tourStop, count: tourStops } : undefined,
    hunt: hunt ? { step: Math.max(1, huntStep), steps: huntSteps.length, found: runtimeState.hunt?.found.length ?? 0 } : undefined,
    finale: tour.finale,
    continueTo: tour.continueTo
  }), [inVr, tour, runtimeState, activePoint, bootstrap, isLastPoint, guidedTour, tourStop, tourStops, hunt, huntStep, huntSteps.length]);
  const xrPanelKey = JSON.stringify(xrPanel);
  useEffect(() => {
    runtimeRef.current?.setXrPanel(xrPanelKey === "null" ? null : JSON.parse(xrPanelKey));
  }, [xrPanelKey]);

  return (
    <main ref={rootRef} className={cn("sphr-root dark font-sans text-neutral-50", tour?.hasGuidedTour && "has-guided-tour")}>
      {/* A page that is the viewer is dark throughout, menus and toasts included; an editor keeps its page's theme. */}
      {!editor && <ThemeScope theme="dark" />}
      <div ref={viewportRef} className="sphr-viewport" onPointerLeave={() => setTagHover(null)} />
      <LoadingScreen
        loading={graphicsLost ? { ...runtimeState.loading, error: runtimeState.graphicsLoop
          ? "Your browser kept stopping the 3D graphics on this page. Quit the browser and open it again, then press Retry."
          : "Your browser stopped drawing this space. That can happen when graphics memory runs low." } : runtimeState.loading}
        visible={!started || graphicsLost}
        stopped={graphicsLost}
        onRetry={graphicsLost ? reopenHere : undefined}
        title={preview?.title || bootstrap?.space.title}
        image={preview?.image || bootstrap?.ui?.loadingImage || bootstrap?.space.space_data.loadingImage || bootstrap?.space.thumbnail || bootstrap?.space.share_image}
      />
      {askName && play && <PlayerName kind={play.kind} onDone={nameDone} />}
      <ViewLoadingIndicator busy={started && (Boolean(runtimeState.loading.busy) ||
        Boolean(runtimeState.reconstruction?.visible && runtimeState.reconstruction.loading))} />

      {started && (vrError || runtimeState.navigationError) && <div role="alert"
        className="viewer-glass absolute left-2 top-[calc(72px+env(safe-area-inset-top))] z-[25] flex max-w-[calc(100%-32px)] items-start gap-2 rounded-xl px-3 py-2.5 text-sm text-neutral-100 animate-in fade-in slide-in-from-top-2 duration-300 sm:left-6 sm:top-[84px] sm:max-w-md">
        <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-300" aria-hidden="true" />{vrError ?? runtimeState.navigationError}
      </div>}
      {started && runtimeState.earth && <div className="pointer-events-none absolute right-2 bottom-1.5 z-[19] flex max-w-[min(60%,520px)] items-center gap-2 text-[10px] leading-tight text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.85)] max-md:top-[calc(64px+env(safe-area-inset-top))] max-md:bottom-auto max-md:max-w-[calc(100%-32px)]">
        {/* Google asks for its logo and the map's data providers whenever its 3D map is in view. */}
        <img src="https://maps.gstatic.com/mapfiles/api-3/images/google_white5_hdpi.png" alt="Google" width={59} height={18} className="h-4 w-auto shrink-0" />
        {runtimeState.earth.credits && <span>{runtimeState.earth.credits}</span>}
      </div>}
      {started && runtimeState.reconstruction?.visible && (runtimeState.reconstruction.title || runtimeState.reconstruction.credit) && <div
        className="pointer-events-none absolute right-6 bottom-14 z-[19] hidden max-w-[min(60%,420px)] flex-col items-end gap-0.5 text-right text-[10px] leading-tight text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.85)] animate-in fade-in duration-500 md:flex">
        {runtimeState.reconstruction.title && <span className="text-xs font-medium">{runtimeState.reconstruction.title}</span>}
        {runtimeState.reconstruction.credit && <span>{runtimeState.reconstruction.credit}</span>}
      </div>}
      {started && chrome && runtimeState.finished && (tour?.finale || hunt) && <TourFinale
        text={tour?.finale}
        hunt={hunt ? { found: runtimeState.hunt?.found.length ?? 0, steps: huntSteps.length } : undefined}
        onExplore={() => runtimeRef.current?.dismissFinale()}
        onRestart={restartTour}
      />}
      {started && chrome && activePoint && (
        <>
          <HudControls
            title={preview?.title ?? (tour?.hasGuidedTour ? tour.title : bootstrap?.space.title)}
            details={details}
            heart={social?.heart}
            host={host}
            build={build}
            state={runtimeState}
            hasGuidedTour={tour?.hasGuidedTour ?? false}
            hasAudio={hasAudio}
            canToggleView={!viewerSpace?.space_data.noPanos || Boolean(viewerSpace.space_data.clickNavigation || viewerSpace.space_data.splats?.length)}
            onToggleView={() => runtimeRef.current?.toggleViewMode()}
            onToggleMute={() => runtimeRef.current?.toggleMute()}
            onToggleGuide={() => runtimeRef.current?.start(!runtimeState.guided)}
            onToggleReconstruction={() => runtimeRef.current?.toggleReconstruction()}
            onSelectReconstructionVariant={(id) => runtimeRef.current?.selectReconstructionVariant(id)}
            onEnterVr={vr && runtimeState.loading.ready ? enterVr : undefined}
            tags={tags.length && !inVr ? {
              list: tags,
              shown: tagsShown,
              open: openTag,
              onShown: (shown) => { setTagsShown(shown); runtimeRef.current?.setTagsShown(shown); if (!shown) { setOpenTag(null); setTagHover(null); } },
              onOpen: (id) => {
                const tag = tags.find(item => item.id === id);
                if (tag && !opensCard(tag)) {
                  if (!tagsShown) { setTagsShown(true); runtimeRef.current?.setTagsShown(true); }
                  setOpenTag(null);
                  runtimeRef.current?.focusTag(id);
                } else openTagById(id, "list");
              }
            } : undefined}
            share={share && !framed && !inVr ? { ...share, title: preview?.title ?? bootstrap?.space.title ?? "Space", tags: tags.length > 0, view: shareView } : undefined}
          />
          {hovered && tagsShown && !inVr && tagHover && <TagPreview tag={hovered} x={tagHover.x} y={tagHover.y}
            width={rootRef.current?.clientWidth ?? window.innerWidth} height={rootRef.current?.clientHeight ?? window.innerHeight} />}
          {tagCard && tagsShown && !inVr && <TagCard tag={tagCard} index={cardTags.indexOf(tagCard)} count={cardTags.length} onClose={closeTag} onStep={stepTag} />}
          {tour?.hasGuidedTour && <TourOverlay
            point={activePoint}
            description={bootstrap?.tour?.description}
            ui={bootstrap?.ui}
            state={runtimeState}
            isLastPoint={isLastPoint}
            onPrevious={() => runtimeRef.current?.previous()}
            onNext={() => runtimeRef.current?.next()}
            hunt={hunt && activePoint.find ? { step: Math.max(1, huntStep), steps: huntSteps.length, onHint: () => runtimeRef.current?.requestHint() } : undefined}
            textStyle={tour.textStyle}
            continueTo={tour.continueTo}
            onContinue={tellFrameContinue}
          />}
        </>
      )}
    </main>
  );
}

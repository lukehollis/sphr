import { normalizeTour } from '@/lib/bootstrap';
import type { RuntimeCallbacks, RuntimeState, SphrBootstrap, XrPanel } from '@/lib/types';
import type { SpaceTag } from '@/lib/space-tags';
import { SphrRuntime, type EntryView, type ExperienceUpdate, type GizmoMode, type PixelAnchor } from '@/lib/three/SphrRuntime';
import { contextBack, GraphicsUnavailable, openContext } from '@/lib/three/glContext';
import { assertNativeBootstrap } from './native';
import { nextTourLocation, tourSegment } from './segments';

type Stage = { element: HTMLDivElement; key: string; spaceIndex: number; three?: SphrRuntime };
/** Where a shared link opens a space: a tour stop (from 0), or a panorama and direction to look around from. */
export type ViewerEntry = { stop?: number; view?: EntryView };

/** Owns tour position across independent scene renderers; failed scene loads retain the last viewer. */
export class ViewerSession {
  private active?: Stage;
  private pending?: Stage;
  private disposed = false;
  private readonly closing = new AbortController();
  private viewInset = 0;
  private switching = false;
  private retiring = new Map<Stage, ReturnType<typeof setTimeout>>();
  private state: RuntimeState;
  private preferences: { guided: boolean; muted: boolean; showText: boolean };
  private xrPanel: XrPanel | null = null;

  constructor(private readonly container: HTMLElement, private readonly bootstrap: SphrBootstrap, private readonly callbacks: RuntimeCallbacks) {
    const tour = normalizeTour(bootstrap);
    this.preferences = { guided: tour.hasGuidedTour, muted: false, showText: tour.defaultShowText };
    this.state = { ...this.preferences, activeSpaceIndex: 0, activePointIndex: 0, viewMode: 'FPV', debug: false,
      navigating: false, loading: { label: 'Loading', progress: 0, ready: false } };
  }

  async init(entry: ViewerEntry = {}) {
    assertNativeBootstrap(this.bootstrap);
    // A spot opens free to look around, without a tour stop's text over it.
    if (entry.view) this.preferences.guided = false;
    await this.activate(0, entry.view ? undefined : entry.stop, entry.view);
  }

  private emit() {
    if (this.disposed) return;
    this.state = { ...this.state, ...this.preferences };
    this.container.dataset.sphrSession = JSON.stringify({ ...this.state, engine: 'three', engineKey: this.active?.key });
    this.callbacks.onState?.(this.state);
  }

  private release(stage?: Stage) {
    stage?.three?.dispose();
    stage?.element.remove();
  }

  private canvasIn(element: HTMLElement) {
    const canvas = document.createElement('canvas');
    canvas.className = 'sphr-canvas';
    canvas.setAttribute('aria-label', 'SPHR interactive scene');
    element.append(canvas);
    return canvas;
  }

  /**
   * The browser gave the space a context that was lost from the start. It may come back, or a new canvas may get one
   * that works (asking for the everyday graphics chip this time). Either way the analytics hear of it.
   */
  private async regainGraphics(element: HTMLElement, canvas: HTMLCanvasElement) {
    const started = performance.now();
    const hidden = document.hidden ? ', opened hidden' : '';
    const after = () => `${((performance.now() - started) / 1000).toFixed(1)} s`;
    if (await contextBack(canvas, this.closing.signal)) {
      this.callbacks.onContextRestored?.(`lost at start${hidden}, back after ${after()}`);
      return canvas;
    }
    canvas.remove();
    if (this.disposed) return canvas;
    const fresh = this.canvasIn(element);
    let graphics = openContext(fresh, true);
    if (graphics === 'lost' && await contextBack(fresh, this.closing.signal)) graphics = 'ready';
    if (graphics !== 'ready') throw new GraphicsUnavailable('lost', `lost at start${hidden}, a new canvas ${graphics === 'none' ? 'got none' : 'lost too'}, ${after()}`);
    this.callbacks.onContextRestored?.(`lost at start${hidden}, a new canvas drew after ${after()}`);
    return fresh;
  }

  private async activate(spaceIndex: number, pointIndex?: number, view?: EntryView) {
    const segment = tourSegment(this.bootstrap, spaceIndex, pointIndex ?? 0);
    const previous = this.active;
    const previousState = this.state;
    const element = document.createElement('div');
    element.className = 'sphr-viewer-stage';
    element.style.opacity = '0';
    element.style.pointerEvents = 'none';
    this.container.append(element);
    const stage: Stage = { element, key: segment.key, spaceIndex };
    this.pending = stage;
    this.switching = true;
    this.state = { ...this.state, navigating: true, navigationError: undefined,
      loading: { label: previous ? 'Loading next view' : 'Loading ' + segment.space.title, progress: 0, ready: Boolean(previous), busy: Boolean(previous) } };
    this.emit();
    try {
      if (segment.space.availability?.status === 'unavailable') throw new Error(segment.space.availability.message);
      let canvas = this.canvasIn(element);
      const graphics = openContext(canvas);
      if (graphics === 'none') throw new GraphicsUnavailable('none');
      if (graphics === 'lost') canvas = await this.regainGraphics(element, canvas);
      if (this.disposed) return;
      stage.three = new SphrRuntime(canvas, segment.bootstrap, {
        onState: state => {
          if (this.disposed || (this.pending ?? this.active) !== stage) return;
          // The pending renderer is hidden. Keep the outgoing stop's caption, controls
          // and view state until the new scene can actually be shown.
          if (this.switching && previous) {
            this.state = { ...this.state, loading: { label: 'Loading next view', progress: state.loading.progress, ready: true, busy: true } };
          } else {
            this.state = { ...state, activeSpaceIndex: spaceIndex, finished: this.state.finished,
              loading: this.switching ? { ...state.loading, ready: false } : state.loading };
          }
          this.emit();
        },
        onObjectSelect: id => this.callbacks.onObjectSelect?.(id),
        onObjectTransform: (id, transform) => this.callbacks.onObjectTransform?.(id, transform),
        onContextLost: (details, loop) => this.callbacks.onContextLost?.(details, loop),
        onPartMissing: (part, details) => this.callbacks.onPartMissing?.(part, details),
        onXrAction: id => this.callbacks.onXrAction?.(id),
        onContextRestored: details => this.callbacks.onContextRestored?.(details),
        onTagHover: this.callbacks.onTagHover ? hover => this.callbacks.onTagHover?.(hover) : undefined,
        onTagSelect: id => this.callbacks.onTagSelect?.(id),
        onTagPlace: (spot, loading) => this.callbacks.onTagPlace?.(spot, loading)
      });
      if (this.editing) stage.three.setEditing(true);
      if (!this.tagsShown) stage.three.setTagsShown(false);
      stage.three.setViewInset(this.viewInset);
      await stage.three.init(pointIndex, view);
      if (this.disposed) return;
      stage.three.start(this.preferences.guided);
      if (stage.three.getState().muted !== this.preferences.muted) stage.three.toggleMute();
      if (stage.three.getState().showText !== this.preferences.showText) stage.three.toggleText();
      if (this.disposed) return;
      stage.three.setXrPanel(this.xrPanel);
      // In a headset the tour goes on in it: the next space's viewer takes the session over.
      const handoff = await previous?.three?.releaseXr();
      if (handoff) await stage.three.enterXr(handoff).catch(() => handoff.session.end().catch(() => {}));
      if (this.disposed) return;
      this.active = stage;
      this.pending = undefined;
      this.switching = false;
      element.style.opacity = '1';
      element.style.pointerEvents = '';
      // Keep the outgoing canvas under the incoming canvas during its opacity fade.
      // Removing it immediately would turn that short handoff into a flash of black.
      if (previous) this.retiring.set(previous, setTimeout(() => {
        this.retiring.delete(previous);
        this.release(previous);
      }, 200));
      this.state = { ...stage.three.getState(), activeSpaceIndex: spaceIndex, finished: this.state.finished,
        navigating: false, navigationError: undefined, loading: { label: 'Ready', progress: 1, ready: true } };
      this.emit();
    } catch (error) {
      this.release(stage);
      this.pending = undefined;
      this.switching = false;
      if (!previous) throw error;
      this.state = { ...previousState, navigating: false, navigationError: error instanceof Error ? error.message : String(error) };
      this.emit();
    }
  }

  async goTo(spaceIndex: number, pointIndex: number) {
    if (this.disposed || this.switching || this.state.navigating) return;
    const segment = tourSegment(this.bootstrap, spaceIndex, pointIndex);
    if (this.active?.key !== segment.key) return this.activate(spaceIndex, pointIndex);
    await this.active.three?.goTo(0, pointIndex);
  }

  next() {
    if (!normalizeTour(this.bootstrap).hasGuidedTour || this.state.navigating) return;
    const next = nextTourLocation(this.bootstrap, this.state.activeSpaceIndex, this.state.activePointIndex, 1);
    if (next) void this.goTo(next.spaceIndex, next.pointIndex);
    else {
      this.state = { ...this.state, finished: true };
      this.start(false);
    }
  }

  previous() {
    if (this.state.navigating) return;
    const previous = nextTourLocation(this.bootstrap, this.state.activeSpaceIndex, this.state.activePointIndex, -1);
    if (previous) void this.goTo(previous.spaceIndex, previous.pointIndex);
  }

  start(guided: boolean) {
    this.preferences.guided = guided && normalizeTour(this.bootstrap).hasGuidedTour;
    if (guided) this.state = { ...this.state, finished: false };
    const tour = normalizeTour(this.bootstrap);
    const points = tour.spaces[this.state.activeSpaceIndex].tourpoints;
    if (!guided && points[this.state.activePointIndex]?.targetType === 'MODEL') {
      let index = this.state.activePointIndex - 1;
      while (index >= 0 && points[index].targetType === 'MODEL') index -= 1;
      if (index >= 0) { void this.goTo(this.state.activeSpaceIndex, index); return; }
    }
    this.active?.three?.start(this.preferences.guided);
    this.emit();
  }

  toggleMute() {
    this.preferences.muted = !this.preferences.muted;
    this.active?.three?.toggleMute();
    this.emit();
  }

  toggleText() {
    this.preferences.showText = !this.preferences.showText;
    this.active?.three?.toggleText();
    this.emit();
  }

  toggleViewMode() {
    if (this.state.navigating) return;
    this.active?.three?.toggleViewMode();
  }

  /** The site's reconstruction in place of the capture in the current view, or the capture again. */
  toggleReconstruction() { this.active?.three?.toggleReconstruction(); }
  selectReconstructionVariant(id: string) { this.active?.three?.selectReconstructionVariant(id); }

  /** Show the space in a VR headset; call from the visitor's click. */
  enterXr() { return this.active?.three?.enterXr() ?? Promise.reject(new Error('The space is still loading.')); }
  exitXr() { this.active?.three?.exitXr(); }
  /** What the tour panel in the headset shows. */
  setXrPanel(panel: XrPanel | null) {
    this.xrPanel = panel;
    this.active?.three?.setXrPanel(panel);
  }

  /** Close the closing card after a tour or hunt ends. */
  dismissFinale() { this.state = { ...this.state, finished: false }; this.emit(); }

  // ---- Tour builder ----
  private editing = false;

  setEditing(editing: boolean) {
    this.editing = editing;
    this.active?.three?.setEditing(editing);
  }

  /** Live edits from the builder; the opening space is the one being edited. */
  async setExperience(update: ExperienceUpdate) {
    const data = this.bootstrap.tour?.tour_data;
    const segment = (data?.spaces ?? data?.tourmodels)?.[0];
    if (data) {
      data.kind = update.kind;
      data.objects = update.objects;
      data.effects = update.effects;
      data.finale = update.finale;
      data.look = update.look;
      data.sky = update.sky;
      data.place = update.place;
      if (update.points.length) data.mode = 'guided';
    }
    if (segment) {
      if (update.points.length || update.standalone) segment.tourpoints = update.points;
      segment.objects = update.objects;
      segment.effects = update.effects;
    }
    if (this.state.activeSpaceIndex === 0) await this.active?.three?.setExperience(update);
  }

  selectObject(id: string | null) { this.active?.three?.selectObject(id); }
  lookAtObject(id: string) { this.active?.three?.lookAtObject(id); }
  previewSound(source: string) { return this.active?.three?.previewSound(source) ?? Promise.resolve(false); }
  previewEffect(id: string) { return this.active?.three?.previewEffect(id) ?? false; }
  lookThumbnails(ids: string[], width?: number) { return this.active?.three?.lookThumbnails(ids, width) ?? {}; }
  /** Whether a tour sky can show through the space in view (360 photos need sky outlines). */
  skySupport() { return this.active?.three?.skySupport() ?? Promise.resolve({ panoramas: false, outlines: false }); }
  setGizmoMode(mode: GizmoMode) { this.active?.three?.setGizmoMode(mode); }
  resolveAnchor(anchor: PixelAnchor) { return this.active?.three?.resolveAnchor(anchor) ?? null; }
  cameraView() { return this.active?.three?.cameraView() ?? null; }
  showEarth(range?: number) { return this.active?.three?.showEarth(range) ?? Promise.resolve(false); }
  aimFrom(nodeId: string, point: [number, number, number]) { return this.active?.three?.aimFrom(nodeId, point) ?? null; }
  nodePosition(nodeId: string) { return this.active?.three?.nodePosition(nodeId) ?? null; }
  captureView() { return this.active?.three?.captureView() ?? null; }
  setNavigationHidden(hidden: boolean) { this.active?.three?.setNavigationHidden(hidden); }
  requestHint() { this.active?.three?.requestHint(); }
  /** How much of the bottom of the screen the tour's text covers, in pixels. */
  setViewInset(bottom: number) { this.viewInset = bottom; this.active?.three?.setViewInset(bottom); }
  private tagsShown = true;
  /** Whether the visitor sees tags, in this space and the next ones of the tour. */
  setTagsShown(shown: boolean) { this.tagsShown = shown; this.active?.three?.setTagsShown(shown); }
  focusTag(id: string) { this.active?.three?.focusTag(id); }
  selectTag(id: string | null) { this.active?.three?.selectTag(id); }
  setTags(tags: SpaceTag[]) { this.active?.three?.setTags(tags); }
  startTagPlacement() { this.active?.three?.startTagPlacement(); }
  cancelTagPlacement() { this.active?.three?.cancelTagPlacement(); }
  restartHunt() { this.active?.three?.restartHunt(); }
  goToStop(index: number) { return this.goTo(0, index); }

  getState() { return this.state; }
  getDebugSnapshot() { return this.active?.three?.getDebugSnapshot() ?? this.state; }
  navigateNode(id: string) { this.active?.three?.navigateNode(id); }
  adjustFieldOfView(delta: number) { this.active?.three?.adjustFieldOfView(delta); }
  captureStartView() {
    if (this.switching || this.state.navigating || !this.active?.three) throw new Error('Wait for the native viewer to load.');
    return this.active.three.captureStartView();
  }

  dispose() {
    this.disposed = true;
    this.closing.abort();
    for (const [stage, timer] of this.retiring) { clearTimeout(timer); this.release(stage); }
    this.retiring.clear();
    this.release(this.pending);
    this.release(this.active);
    this.pending = this.active = undefined;
  }
}

import * as THREE from "three";
import { defaultTagColor, tagInk, type SpaceTag } from "@/lib/space-tags";
import { tagIconSvg } from "@/lib/tag-icons";

/** How far a disc stands off its surface along the tag's stem, in meters. */
const STEM = 0.3;
/** A disc's size on screen in CSS pixels, at any distance; the hovered and selected ones grow. */
const DISC_PX = 28;
/** A label's height on screen in CSS pixels. */
const LABEL_PX = 30;
const HOVERED = 1.18;
const SELECTED = 1.3;
/** Pixels per CSS pixel the textures are drawn at, so discs and labels stay sharp on dense screens. */
const TEXTURE_SCALE = 4;
/** How quickly sizes ease toward their targets (per second); higher is snappier. */
const EASE = 14;
/** Until the capture mesh can hide tags behind walls, only those this close to the visitor show, in meters. */
const BESIDE = 4;

type TagRecord = {
  tag: SpaceTag;
  sprite: THREE.Sprite;
  stem: THREE.Line | null;
  /** Where the sprite is in the world: off the surface along the stem, or on the point without one. */
  head: THREE.Vector3;
  /** The sprite's width over its height (1 for discs, wider for labels). */
  aspect: number;
  /** The eased size multiplier, and how far its appearing animation has come (negative while waiting its turn). */
  scale: number;
  appear: number;
  /** Labels draw their own texture; discs share one per color and icon. */
  own: boolean;
  /** Labels: whether a wall stands between the camera and them (tested a few at a time), and their eased opacity. */
  blocked: boolean;
  stale: boolean;
  fade: number;
};

/** What the layer needs from the view each frame; tags are `hidden` in a headset and in a frame for a thumbnail. */
export type TagView = { node: string | null; orbit: boolean; hidden: boolean };

const easeOutBack = (t: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};

function loadImage(svg: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

/**
 * Tags drawn like Mattertags: a disc in the tag's color (with its icon) on a short white stem from
 * the surface it stands on, and labels as text pills. They keep their size on screen at any
 * distance and draw after the capture's depth occluder (render order 30), so walls hide the ones
 * behind them. A tag placed in a panorama with nothing to stand on shows only from that panorama,
 * over the view. Sizes ease on hover and selection, tags pop in one after another when they
 * appear, and the selected disc sends out a slow pulse.
 */
export class TagLayer {
  readonly group = new THREE.Group();
  private readonly records = new Map<string, TagRecord>();
  private readonly textures = new Map<string, THREE.CanvasTexture>();
  private readonly stemMaterial = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false, fog: false });
  private readonly halo: THREE.Sprite;
  private readonly toCamera = new THREE.Vector3();
  private hovered: string | null = null;
  private selected: string | null = null;
  private shown = true;
  private ready = true;
  private wasVisible = false;
  private readonly sight = new THREE.Raycaster();
  private readonly lastCamera = new THREE.Matrix4();
  private clock = 0;
  private disposed = false;

  constructor(private readonly scene: THREE.Scene) {
    this.group.name = "tags";
    this.scene.add(this.group);
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.haloTexture(), sizeAttenuation: false, transparent: true, depthWrite: false, depthTest: false, toneMapped: false, fog: false }));
    this.halo.renderOrder = 40;
    this.halo.visible = false;
    this.group.add(this.halo);
  }

  get count() { return this.records.size; }

  get(id: string) { return this.records.get(id)?.tag ?? null; }

  /** Where a tag's disc or label is in the world. */
  head(id: string) { return this.records.get(id)?.head.clone() ?? null; }

  setTags(tags: SpaceTag[]) {
    const previous = new Map([...this.records].map(([id, record]) => [id, record]));
    for (const record of this.records.values()) this.remove(record);
    this.records.clear();
    tags.forEach((tag, index) => {
      const label = tag.kind === "label";
      const anchor = new THREE.Vector3(tag.position.x, tag.position.y, tag.position.z);
      const head = tag.normal && !tag.nodeId ? anchor.clone().addScaledVector(new THREE.Vector3(tag.normal.x, tag.normal.y, tag.normal.z), label ? STEM * 0.6 : STEM) : anchor.clone();
      const { texture, aspect } = label ? this.labelTexture(tag) : { texture: this.discTexture(tag.color ?? defaultTagColor, tag.icon), aspect: 1 };
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: texture, sizeAttenuation: false, transparent: true, depthWrite: false,
        // In a panorama with nothing to stand on, nothing can hide it either. A label faces the camera and would cut
        // into the slanting wall it hangs on, so walls hide labels by a line-of-sight test instead (see update).
        depthTest: !tag.nodeId && !label, toneMapped: false, fog: false
      }));
      // A label sits on its point like a sign on a post; a disc is centered on it.
      if (label) sprite.center.set(0.5, tag.normal && !tag.nodeId ? 0 : 0.5);
      sprite.position.copy(head);
      sprite.renderOrder = 41;
      sprite.userData.tagId = tag.id;
      this.group.add(sprite);
      let stem: THREE.Line | null = null;
      if (head.distanceToSquared(anchor) > 0) {
        stem = new THREE.Line(new THREE.BufferGeometry().setFromPoints([anchor, head]), this.stemMaterial);
        stem.renderOrder = 40;
        this.group.add(stem);
      }
      // An edited tag keeps its size; new ones pop in (one after another when many arrive at once).
      const before = previous.get(tag.id);
      this.records.set(tag.id, { tag, sprite, stem, head, aspect, scale: before?.scale ?? 0, appear: before ? before.appear : -Math.min(index, 24) * 0.035, own: label,
        blocked: before?.blocked ?? false, stale: true, fade: before?.fade ?? 1 });
    });
    if (this.hovered && !this.records.has(this.hovered)) this.hovered = null;
    if (this.selected && !this.records.has(this.selected)) this.selected = null;
  }

  setHovered(id: string | null) { this.hovered = id; }

  setSelected(id: string | null) { this.selected = id && this.records.has(id) ? id : null; }

  /** The visitor's choice to see tags or not. */
  setShown(shown: boolean) { this.shown = shown; }

  /** Until the capture mesh that hides tags behind walls has arrived, only the tags beside the visitor show. */
  setReady(ready: boolean) { this.ready = ready; }

  /** The tag under the raycaster's ray (its camera set), nearest first. */
  pick(raycaster: THREE.Raycaster) {
    if (!this.group.visible) return null;
    const sprites = [...this.records.values()].filter(record => record.sprite.visible && record.fade > 0.5).map(record => record.sprite);
    const hit = raycaster.intersectObjects(sprites, false)[0];
    return hit ? { id: hit.object.userData.tagId as string, distance: hit.distance, overView: !(hit.object as THREE.Sprite).material.depthTest } : null;
  }

  /** Where a tag is on the screen, in CSS pixels from the canvas's top left (null when behind the camera). */
  screenPosition(id: string, camera: THREE.PerspectiveCamera, width: number, height: number) {
    const record = this.records.get(id);
    if (!record) return null;
    const point = record.head.clone().project(camera);
    if (point.z > 1) return null;
    return { x: (point.x + 1) / 2 * width, y: (1 - point.y) / 2 * height };
  }

  /**
   * @param occluders the capture's surfaces; labels behind them fade out. They are tested two a frame after the camera moves,
   * since each test crosses the whole mesh.
   */
  update(camera: THREE.PerspectiveCamera, viewportHeight: number, view: TagView, delta = 1 / 60, occluders: THREE.Object3D[] = []) {
    const visible = this.shown && !view.hidden && this.records.size > 0 && viewportHeight > 0;
    this.group.visible = visible;
    // Appearing again (shown after hiding) replays the pop.
    if (visible && !this.wasVisible) {
      let index = 0;
      for (const record of this.records.values()) { record.appear = -Math.min(index++, 24) * 0.035; record.scale = 0; }
    }
    this.wasVisible = visible;
    if (!visible) { this.halo.visible = false; return; }
    this.clock += delta;
    const perPixel = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / viewportHeight;
    const ease = 1 - Math.exp(-EASE * delta);
    if (!this.lastCamera.equals(camera.matrixWorld)) {
      this.lastCamera.copy(camera.matrixWorld);
      for (const record of this.records.values()) if (record.tag.kind === "label") record.stale = true;
    }
    let tests = occluders.length ? 2 : 0;
    for (const record of this.records.values()) {
      if (record.tag.kind !== "label" || !record.stale) continue;
      record.stale = false;
      if (!occluders.length || record.tag.nodeId) { record.blocked = false; continue; }
      if (tests-- <= 0) { record.stale = true; break; }
      const toward = record.head.clone().sub(camera.position);
      const distance = toward.length();
      this.sight.set(camera.position, toward.normalize());
      this.sight.near = 0.05;
      this.sight.far = Math.max(0.05, distance - 0.25);
      record.blocked = this.sight.intersectObjects(occluders, true).length > 0;
    }
    for (const [id, record] of this.records) {
      // Until the capture mesh arrives to hide tags behind walls, only those beside the visitor show.
      const show = record.tag.nodeId ? !view.orbit && view.node === record.tag.nodeId : this.ready || record.head.distanceTo(camera.position) <= BESIDE;
      record.sprite.visible = show;
      if (record.stem) record.stem.visible = show;
      if (!show) continue;
      record.appear = Math.min(1, record.appear + delta / 0.38);
      const target = id === this.selected ? SELECTED : id === this.hovered ? HOVERED : 1;
      record.scale += (target - record.scale) * ease;
      const pop = record.appear <= 0 ? 0 : easeOutBack(record.appear);
      const label = record.tag.kind === "label";
      const height = (label ? LABEL_PX : DISC_PX) * perPixel * record.scale * pop;
      record.sprite.scale.set(height * record.aspect, height, 1);
      record.fade += ((record.blocked ? 0 : 1) - record.fade) * (1 - Math.exp(-10 * delta));
      (record.sprite.material as THREE.SpriteMaterial).opacity = Math.min(1, Math.max(0, record.appear * 2.5)) * record.fade;
      if (record.stem) (record.stem.visible = show && record.fade > 0.5);
      // A disc on its point would sink half into the surface that holds it. It moves toward the camera along
      // the line of sight by about its own radius: unseen on screen, it clears the surface for the depth test.
      if (!record.stem) {
        this.toCamera.copy(camera.position).sub(record.head);
        const distance = this.toCamera.length();
        record.sprite.position.copy(record.head).addScaledVector(this.toCamera.normalize(), Math.min(distance * 0.5, height * distance * 0.6));
      }
    }
    // The selected disc's pulse: a ring that grows and fades every 1.6 seconds.
    const selected = this.selected ? this.records.get(this.selected) : undefined;
    if (selected && selected.sprite.visible && selected.tag.kind !== "label") {
      const phase = (this.clock % 1.6) / 1.6;
      const size = DISC_PX * perPixel * (1.2 + phase * 1.3);
      this.halo.visible = true;
      this.halo.position.copy(selected.sprite.position);
      this.halo.scale.set(size, size, 1);
      const material = this.halo.material as THREE.SpriteMaterial;
      material.opacity = 0.7 * (1 - phase) * (1 - phase);
      material.color.set(selected.tag.color ?? defaultTagColor);
      material.depthTest = selected.sprite.material.depthTest;
    } else this.halo.visible = false;
  }

  dispose() {
    this.disposed = true;
    for (const record of this.records.values()) this.remove(record);
    this.records.clear();
    this.textures.forEach(texture => texture.dispose());
    this.textures.clear();
    this.stemMaterial.dispose();
    this.halo.material.map?.dispose();
    this.halo.material.dispose();
    this.scene.remove(this.group);
  }

  private remove(record: TagRecord) {
    this.group.remove(record.sprite);
    if (record.own) record.sprite.material.map?.dispose();
    record.sprite.material.dispose();
    if (record.stem) { this.group.remove(record.stem); record.stem.geometry.dispose(); }
  }

  /**
   * A disc in a color: the color ringed in white over a soft shadow, with a faint highlight, and
   * the tag's icon in the middle (drawn once the icon's image has loaded).
   */
  private discTexture(color: string, icon?: string) {
    const key = `disc:${color}:${icon ?? ""}`;
    const known = this.textures.get(key);
    if (known) return known;
    const size = DISC_PX * TEXTURE_SCALE;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    const draw = (glyph?: HTMLImageElement) => {
      const context = canvas.getContext("2d");
      if (!context) return;
      const middle = size / 2;
      context.clearRect(0, 0, size, size);
      const circle = (radius: number, fill: string | CanvasGradient) => {
        context.beginPath();
        context.arc(middle, middle, radius, 0, Math.PI * 2);
        context.fillStyle = fill;
        context.fill();
      };
      const shadow = context.createRadialGradient(middle, middle, size * 0.36, middle, middle, size * 0.5);
      shadow.addColorStop(0, "rgba(0, 0, 0, 0.45)");
      shadow.addColorStop(1, "rgba(0, 0, 0, 0)");
      circle(size * 0.5, shadow);
      circle(size * 0.42, "#ffffff");
      circle(size * 0.345, color);
      const shine = context.createLinearGradient(0, middle - size * 0.345, 0, middle + size * 0.345);
      shine.addColorStop(0, "rgba(255, 255, 255, 0.28)");
      shine.addColorStop(0.55, "rgba(255, 255, 255, 0)");
      circle(size * 0.345, shine);
      if (glyph) {
        const extent = size * 0.38;
        context.drawImage(glyph, middle - extent / 2, middle - extent / 2, extent, extent);
      }
      texture.needsUpdate = true;
    };
    draw();
    const svg = icon ? tagIconSvg(icon, tagInk(color), 96, 2.4) : null;
    if (svg) void loadImage(svg).then(image => { if (!this.disposed) draw(image); }).catch(() => {});
    this.textures.set(key, texture);
    return texture;
  }

  /** A label: its title in a dark pill with a dot in the tag's color, redrawn once the interface font has loaded. */
  private labelTexture(tag: SpaceTag) {
    const title = tag.title.length > 48 ? `${tag.title.slice(0, 47)}…` : tag.title;
    const canvas = document.createElement("canvas");
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    const scale = TEXTURE_SCALE;
    const height = LABEL_PX * scale;
    const family = typeof document !== "undefined" ? getComputedStyle(document.body).fontFamily || "system-ui, sans-serif" : "system-ui, sans-serif";
    const font = `500 ${13 * scale}px ${family}`;
    const measure = document.createElement("canvas").getContext("2d");
    if (measure) measure.font = font;
    const textWidth = Math.ceil(measure?.measureText(title).width ?? title.length * 7 * scale);
    const padding = 12 * scale;
    const dot = 8 * scale;
    const width = padding + dot + 8 * scale + textWidth + padding;
    canvas.width = width;
    canvas.height = height;
    const draw = () => {
      const context = canvas.getContext("2d");
      if (!context) return;
      context.clearRect(0, 0, width, height);
      const radius = height / 2;
      const inset = 1.5 * scale;
      context.beginPath();
      context.roundRect(inset, inset, width - inset * 2, height - inset * 2, radius - inset);
      context.fillStyle = "rgba(12, 12, 12, 0.82)";
      context.fill();
      context.lineWidth = scale;
      context.strokeStyle = "rgba(255, 255, 255, 0.22)";
      context.stroke();
      context.beginPath();
      context.arc(padding + dot / 2, height / 2, dot / 2, 0, Math.PI * 2);
      context.fillStyle = tag.color ?? defaultTagColor;
      context.fill();
      context.lineWidth = 1.5 * scale;
      context.strokeStyle = "rgba(255, 255, 255, 0.9)";
      context.stroke();
      context.font = font;
      context.fillStyle = "#fafafa";
      context.textBaseline = "middle";
      context.fillText(title, padding + dot + 8 * scale, height / 2 + scale * 0.5);
      texture.needsUpdate = true;
    };
    draw();
    void document.fonts?.ready.then(() => { if (!this.disposed) draw(); });
    return { texture, aspect: width / height };
  }

  /** A soft white ring, tinted to the selected tag's color as it pulses. */
  private haloTexture() {
    const size = 128;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const context = canvas.getContext("2d");
    if (context) {
      context.beginPath();
      context.arc(size / 2, size / 2, size * 0.44, 0, Math.PI * 2);
      context.lineWidth = size * 0.06;
      context.strokeStyle = "#ffffff";
      context.stroke();
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }
}

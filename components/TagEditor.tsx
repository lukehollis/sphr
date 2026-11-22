"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft, Check, ChevronRight, Copy, Crosshair, Eye, Film, Image as ImageIcon, Link2, MapPin, Plus, Search, Tag as TagIcon,
  Trash2, Type, Undo2, X
} from "lucide-react";
import { toast } from "sonner";
import {
  defaultTagColor, mediaAddress, newTagId, parseSpaceTags, SpaceTagError, tagColors, tagLimits, type SpaceTag, type TagKind, type TagMedia
} from "@/lib/space-tags";
import { tagIcon, tagIcons } from "@/lib/tag-icons";
import type { TagSpot } from "@/lib/types";
import type { ViewerSession } from "@/lib/viewer/ViewerSession";
import { cn } from "@/lib/utils";
import { TagSwatch } from "@/components/HudControls";
import { TagMediaView } from "@/components/TagCard";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger
} from "@/components/ui/alert-dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Kbd } from "@/components/ui/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** Where the next click in the space goes: a new tag or label, or an existing one moved there. */
export type Placing = { mode: "new"; kind: TagKind } | { mode: "move"; id: string };

/** What the space editor hands the tag editor, and the handlers it calls back on the runtime's behalf. */
export type TagEditorHandle = {
  /** A tag was clicked in the space. */
  select: (id: string | null) => void;
  /** Where the click after placement put a tag (null: nothing to stand on). */
  /** Where the visitor clicked to place a tag; `loading` while the capture that holds tags is still arriving. */
  place: (spot: TagSpot | null, loading?: boolean) => void;
};

type Saved = { tags: SpaceTag[] | null; revision: number };

const same = (a: SpaceTag[], b: SpaceTag[]) => JSON.stringify(a) === JSON.stringify(b);
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/**
 * The Tags tab of the space editor: Mattertag-style pins and floating labels. Adding one waits for
 * a click on a surface in the space; it then opens for its title, text, color, icon and a photo,
 * video or link. Every change shows in the space at once; saving publishes the list, and the
 * capture's own imported tags can be restored.
 */
export default function TagEditor({ sceneId, saved: initialSaved, imported, issue, session, ready, placing, onPlacing, handle, onDirty }: {
  sceneId: string;
  saved: Saved;
  /** The tags the capture came with (null until the space has loaded). */
  imported: SpaceTag[] | null;
  /** Why tags can't be edited here, if they can't. */
  issue: string | null;
  session: ViewerSession | null;
  ready: boolean;
  placing: Placing | null;
  onPlacing: (placing: Placing | null) => void;
  /** Filled in with the handlers the space's clicks call. */
  handle: React.RefObject<TagEditorHandle | null>;
  onDirty: (dirty: boolean) => void;
}) {
  const [saved, setSaved] = useState<Saved>(initialSaved);
  const base = useMemo(() => saved.tags ?? imported ?? [], [saved.tags, imported]);
  const [draft, setDraft] = useState<SpaceTag[] | null>(null);
  const tags = draft ?? base;
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dirty = draft !== null && !same(draft, base);
  const listRef = useRef<HTMLUListElement | null>(null);
  const titleRef = useRef<HTMLInputElement | null>(null);
  const focusTitle = useRef(false);

  useEffect(() => { onDirty(dirty); }, [dirty, onDirty]);
  // The space shows the tags as edited.
  useEffect(() => { if (ready && imported !== null) session?.setTags(tags); }, [session, ready, imported, tags]);
  useEffect(() => { session?.selectTag(selected); }, [session, selected, tags]);
  useEffect(() => {
    if (!placing) return;
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") onPlacing(null); };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [placing, onPlacing]);

  const update = (change: (tags: SpaceTag[]) => SpaceTag[]) => { setError(""); setDraft(change(tags)); };
  const patch = (id: string, change: Partial<SpaceTag>) => update(list => list.map(tag => {
    if (tag.id !== id) return tag;
    const next = { ...tag, ...change } as SpaceTag;
    for (const key of Object.keys(change) as (keyof SpaceTag)[]) if (next[key] === undefined) delete next[key];
    return next;
  }));

  handle.current = {
    select: (id) => {
      if (!id || !tags.some(tag => tag.id === id)) return;
      setSelected(id);
    },
    place: (spot, loading) => {
      if (!placing) return;
      if (loading) { toast("The space’s 3D model is still loading", { description: "Click again in a moment." }); return; }
      if (!spot) { toast("Nothing to stand on there", { description: "Click a wall, floor or object in the space." }); return; }
      if (placing.mode === "move") {
        const { position, normal, nodeId } = spot;
        update(list => list.map(tag => tag.id === placing.id ? (() => {
          const moved: SpaceTag = { ...tag, position };
          if (normal) moved.normal = normal; else delete moved.normal;
          if (nodeId) moved.nodeId = nodeId; else delete moved.nodeId;
          return moved;
        })() : tag));
        setSelected(placing.id);
        toast.success("Moved");
      } else {
        const tag: SpaceTag = { id: newTagId(tags.map(item => item.id)), title: placing.kind === "label" ? "New label" : "New tag", ...spot, color: defaultTagColor };
        if (placing.kind === "label") tag.kind = "label";
        update(list => [...list, tag]);
        setSelected(tag.id);
        focusTitle.current = true;
      }
      onPlacing(null);
    }
  };

  // A new tag's title is ready to type over.
  useEffect(() => {
    if (!focusTitle.current || !selected) return;
    focusTitle.current = false;
    requestAnimationFrame(() => { titleRef.current?.focus(); titleRef.current?.select(); });
  }, [selected]);

  const current = selected ? tags.find(tag => tag.id === selected) : undefined;
  useEffect(() => { if (selected && !current) setSelected(null); }, [selected, current]);

  async function save(restore = false) {
    setBusy(true); setError("");
    try {
      const body = restore ? null : parseSpaceTags(tags);
      const response = await fetch(`/api/admin/scenes/${sceneId}/tags`, { method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision: saved.revision, tags: body }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to save. Try again.");
      setSaved({ tags: result.tags, revision: result.revision });
      setDraft(null);
      toast.success(restore ? "The capture’s own tags are back" : "Tags published", {
        description: restore ? undefined : `Visitors see ${plural(tags.length, "tag")} in the space.`
      });
    } catch (failure) {
      const message = failure instanceof SpaceTagError || failure instanceof Error ? failure.message : "Unable to save. Try again.";
      setError(message);
      toast.error(message);
    } finally { setBusy(false); }
  }

  const start = (next: Placing) => {
    if (!ready) { toast("Wait for the space to load"); return; }
    onPlacing(next);
  };

  if (issue) return <Alert className="border-amber-500/30 bg-amber-500/10"><AlertDescription className="text-amber-100">{issue}</AlertDescription></Alert>;

  const shown = query.trim() ? tags.filter(tag => `${tag.title} ${tag.description ?? ""}`.toLowerCase().includes(query.trim().toLowerCase())) : tags;

  return <div className="flex min-h-0 flex-1 flex-col">
    {current
      ? <TagForm key={current.id} tag={current} titleRef={titleRef} placing={placing}
        onBack={() => setSelected(null)}
        onChange={(change) => patch(current.id, change)}
        onMove={() => start({ mode: "move", id: current.id })}
        onShow={() => session?.focusTag(current.id)}
        onDuplicate={() => {
          const copy: SpaceTag = { ...structuredClone(current), id: newTagId(tags.map(tag => tag.id)), title: `${current.title} copy`.slice(0, tagLimits.title) };
          const nudge = current.normal ?? { x: 0, y: 1, z: 0 };
          copy.position = { x: current.position.x + nudge.z * 0.4, y: current.position.y + 0.25, z: current.position.z - nudge.x * 0.4 };
          update(list => [...list, copy]);
          setSelected(copy.id);
          toast.success("Duplicated", { description: "Move it where it belongs." });
        }}
        onDelete={() => {
          const index = tags.findIndex(tag => tag.id === current.id);
          const removed = current;
          update(list => list.filter(tag => tag.id !== removed.id));
          setSelected(null);
          toast(`Deleted “${removed.title}”`, { action: { label: "Undo", onClick: () => setDraft(list => {
            const next = [...(list ?? base)];
            next.splice(index, 0, removed);
            return next;
          }) } });
        }} />
      : <div className="flex min-h-0 flex-1 flex-col animate-in fade-in slide-in-from-left-2 duration-200">
        <div className="flex items-center gap-2 px-4 pt-4 pb-3">
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-semibold">Tags and labels</h3>
            <p className="text-xs text-muted-foreground">{tags.length ? `${plural(tags.filter(tag => tag.kind !== "label").length, "tag")}, ${plural(tags.filter(tag => tag.kind === "label").length, "label")}` : "Pin notes, photos and links to places"}</p>
          </div>
          <AddButtons placing={placing} onAdd={(kind) => start({ mode: "new", kind })} />
        </div>
        {tags.length > 6 && <div className="px-4 pb-2">
          <InputGroup className="h-8">
            <InputGroupAddon><Search aria-hidden="true" /></InputGroupAddon>
            <InputGroupInput value={query} onChange={event => setQuery(event.target.value)} placeholder="Search tags" aria-label="Search tags" className="text-sm" />
            {query && <InputGroupAddon align="inline-end"><button type="button" aria-label="Clear search" onClick={() => setQuery("")} className="rounded-sm p-0.5 hover:bg-accent"><X className="size-3.5" /></button></InputGroupAddon>}
          </InputGroup>
        </div>}
        {tags.length === 0
          ? <Empty className="mx-4 mb-4 border border-dashed">
            <EmptyHeader>
              <EmptyMedia variant="icon" className="relative">
                <span aria-hidden="true" className="absolute inset-0 rounded-lg bg-sky-500/20 animate-pin-pulse" />
                <MapPin className="relative" />
              </EmptyMedia>
              <EmptyTitle>No tags yet</EmptyTitle>
              <EmptyDescription>Tags pin a note, photo, video or link to a spot in the space, like Mattertags. Labels name a place with floating text.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent className="flex-row justify-center">
              <Button size="sm" onClick={() => start({ mode: "new", kind: "tag" })} disabled={!ready}><TagIcon />Add a tag</Button>
              <Button size="sm" variant="outline" onClick={() => start({ mode: "new", kind: "label" })} disabled={!ready}><Type />Add a label</Button>
            </EmptyContent>
          </Empty>
          : <ul ref={listRef} className="thin-scroll min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-3" aria-label="Tags">
            {shown.map((tag, index) => <li key={tag.id} className="animate-in fade-in slide-in-from-bottom-1 fill-mode-both duration-300" style={{ animationDelay: `${Math.min(index, 12) * 25}ms` }}>
              <div className="group/row flex items-center rounded-lg transition-colors hover:bg-accent/60">
                <button type="button" onClick={() => { setSelected(tag.id); session?.focusTag(tag.id); }}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
                  <TagSwatch tag={tag} className="transition-transform duration-200 group-hover/row:scale-110" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium">{tag.title}</span>
                      {tag.source === "matterport" && <Badge variant="outline" className="h-4 shrink-0 rounded px-1 text-[10px] font-normal text-muted-foreground">Imported</Badge>}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">{tag.description || (tag.media ? { image: "Photo", video: "Video", link: "Link" }[tag.media.type] : tag.kind === "label" ? "Label" : "No description")}</span>
                  </span>
                  <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground opacity-0 transition-all duration-200 group-hover/row:translate-x-0.5 group-hover/row:opacity-100" />
                </button>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={`Show “${tag.title}” in the space`} onClick={() => session?.focusTag(tag.id)}
                      className="mr-1 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/row:opacity-100 focus-visible:opacity-100"><Eye /></Button>
                  </TooltipTrigger>
                  <TooltipContent>Show in the space</TooltipContent>
                </Tooltip>
              </div>
            </li>)}
            {shown.length === 0 && <li className="px-2 py-8 text-center text-sm text-muted-foreground">No tags match “{query}”.</li>}
          </ul>}
      </div>}

    {error && <div className="px-4 pb-3"><Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert></div>}

    <footer className="flex flex-wrap items-center gap-2 border-t bg-background/95 px-4 py-3 backdrop-blur">
      <div className="mr-auto flex min-w-0 items-center gap-2 text-xs text-muted-foreground" aria-live="polite">
        {dirty
          ? <><span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-amber-400 opacity-70" /><span className="relative inline-flex size-2 rounded-full bg-amber-400" /></span>Unsaved changes</>
          : saved.tags !== null ? <><Check className="size-3.5 text-emerald-400" aria-hidden="true" />Published</>
          : imported?.length ? <>Showing the capture’s {plural(imported.length, "tag")}</> : null}
      </div>
      {saved.tags !== null && !dirty && (imported?.length ?? 0) > 0 && <AlertDialog>
        <AlertDialogTrigger asChild><Button variant="ghost" size="sm" disabled={busy}><Undo2 />Restore imported</Button></AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Restore the capture’s own tags?</AlertDialogTitle>
            <AlertDialogDescription>Your {plural(tags.length, "tag")} will be replaced by the {plural(imported?.length ?? 0, "tag")} this space was imported with. Visitors see the change at once.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep mine</AlertDialogCancel>
            <AlertDialogAction onClick={() => void save(true)}>Restore</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>}
      {dirty && <Button variant="ghost" size="sm" disabled={busy} onClick={() => { setDraft(null); setError(""); }}>Discard</Button>}
      <Button size="sm" disabled={busy || !dirty} onClick={() => void save()} className="min-w-24">
        {busy ? <><Spinner />Saving</> : "Save tags"}
      </Button>
    </footer>
  </div>;
}

function AddButtons({ placing, onAdd }: { placing: Placing | null; onAdd: (kind: TagKind) => void }) {
  const waiting = placing?.mode === "new" ? placing.kind : null;
  return <div className="flex shrink-0 gap-1">
    <Tooltip>
      <TooltipTrigger asChild>
        <Button size="sm" variant={waiting === "label" ? "secondary" : "outline"} aria-label="Add a label" onClick={() => onAdd("label")} className="px-2.5"><Type /></Button>
      </TooltipTrigger>
      <TooltipContent>Add a label: floating text</TooltipContent>
    </Tooltip>
    <Button size="sm" variant={waiting === "tag" ? "secondary" : "default"} onClick={() => onAdd("tag")} className="group/add">
      <Plus aria-hidden="true" className="transition-transform duration-200 group-hover/add:rotate-90" />Tag
    </Button>
  </div>;
}

const mediaKinds = [
  { value: "none", label: "None", Icon: X },
  { value: "image", label: "Photo", Icon: ImageIcon },
  { value: "video", label: "Video", Icon: Film },
  { value: "link", label: "Link", Icon: Link2 }
] as const;

/** One tag's fields: kind, title, text, color, icon, media, and moving or deleting it. */
function TagForm({ tag, titleRef, placing, onBack, onChange, onMove, onShow, onDuplicate, onDelete }: {
  tag: SpaceTag;
  titleRef: React.RefObject<HTMLInputElement | null>;
  placing: Placing | null;
  onBack: () => void;
  onChange: (change: Partial<SpaceTag>) => void;
  onMove: () => void;
  onShow: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const label = tag.kind === "label";
  const [mediaType, setMediaType] = useState<"none" | TagMedia["type"]>(tag.media?.type ?? "none");
  const [mediaUrl, setMediaUrl] = useState(tag.media?.url ?? "");
  const address = mediaUrl.trim() ? mediaAddress(mediaUrl.trim()) : undefined;
  const mediaError = mediaType !== "none" && mediaUrl.trim() && !address ? "Use a web address that starts with https://" : "";
  const setMedia = (type: typeof mediaType, url: string) => {
    setMediaType(type); setMediaUrl(url);
    const valid = url.trim() ? mediaAddress(url.trim()) : undefined;
    onChange({ media: type !== "none" && valid ? { type, url: valid } : undefined });
  };
  const moving = placing?.mode === "move" && placing.id === tag.id;
  const color = tag.color ?? defaultTagColor;
  const custom = !(tagColors as readonly string[]).includes(color);
  const icon = tagIcon(tag.icon);

  return <div className="flex min-h-0 flex-1 flex-col animate-in fade-in slide-in-from-right-3 duration-200">
    <div className="flex items-center gap-1 px-2 pt-3 pb-2">
      <Button variant="ghost" size="sm" onClick={onBack} className="group/back gap-1 px-2 text-muted-foreground">
        <ArrowLeft aria-hidden="true" className="transition-transform group-hover/back:-translate-x-0.5" />All tags
      </Button>
      <div className="ml-auto flex items-center gap-0.5">
        <IconAction label="Show in the space" onClick={onShow}><Eye /></IconAction>
        <IconAction label="Duplicate" onClick={onDuplicate}><Copy /></IconAction>
        <AlertDialog>
          <Tooltip>
            <TooltipTrigger asChild>
              <AlertDialogTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Delete" className="text-muted-foreground hover:bg-destructive/15 hover:text-destructive dark:hover:bg-destructive/20"><Trash2 /></Button>
              </AlertDialogTrigger>
            </TooltipTrigger>
            <TooltipContent>Delete</TooltipContent>
          </Tooltip>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete “{tag.title}”?</AlertDialogTitle>
              <AlertDialogDescription>It leaves the space when you save. You can undo right after deleting.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={onDelete} className="bg-destructive text-white hover:bg-destructive/90">Delete</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </div>

    <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-4 pb-4">
      <FieldGroup className="gap-5">
        <ToggleGroup type="single" variant="outline" size="sm" value={label ? "label" : "tag"} aria-label="Kind"
          onValueChange={(value) => { if (value) onChange({ kind: value === "label" ? "label" : undefined, icon: value === "label" ? undefined : tag.icon }); }}
          className="w-full">
          <ToggleGroupItem value="tag" className="flex-1 gap-1.5"><TagIcon />Tag</ToggleGroupItem>
          <ToggleGroupItem value="label" className="flex-1 gap-1.5"><Type />Label</ToggleGroupItem>
        </ToggleGroup>

        <Field>
          <FieldLabel htmlFor="tag-title">Title</FieldLabel>
          <Input id="tag-title" ref={titleRef} value={tag.title} maxLength={tagLimits.title} aria-invalid={!tag.title.trim() || undefined}
            onChange={event => onChange({ title: event.target.value })} placeholder={label ? "Kitchen" : "What visitors see first"} />
          {!tag.title.trim() && <FieldError>Give it a title.</FieldError>}
        </Field>

        <Field>
          <FieldLabel htmlFor="tag-description">Description <span className="font-normal text-muted-foreground">{label ? "(optional: opens a card)" : ""}</span></FieldLabel>
          <Textarea id="tag-description" value={tag.description ?? ""} maxLength={tagLimits.description} rows={label ? 3 : 5}
            onChange={event => onChange({ description: event.target.value || undefined })} placeholder="What to notice here. Web addresses become links." className="min-h-20 resize-y" />
          {(tag.description?.length ?? 0) > tagLimits.description * 0.8 && <FieldDescription className="tabular-nums">{tag.description!.length} / {tagLimits.description}</FieldDescription>}
        </Field>

        <Field>
          <FieldLabel id="tag-color-label">Color</FieldLabel>
          <div role="radiogroup" aria-labelledby="tag-color-label" className="flex flex-wrap items-center gap-1.5">
            {tagColors.map(swatch => <button key={swatch} type="button" role="radio" aria-checked={color === swatch} aria-label={swatch} onClick={() => onChange({ color: swatch })}
              style={{ background: swatch }}
              className={cn("relative size-6 rounded-full shadow-[inset_0_0_0_1px_rgb(255_255_255/0.2)] outline-none transition-transform duration-150 hover:scale-110 focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-95",
                color === swatch && "ring-2 ring-foreground ring-offset-2 ring-offset-background")}>
              {color === swatch && <Check aria-hidden="true" className="absolute inset-0 m-auto size-3 animate-in zoom-in-50 duration-150" style={{ color: swatch === "#ffffff" || swatch === "#f7c948" ? "#111" : "#fff" }} />}
            </button>)}
            <label className={cn("relative grid size-6 cursor-pointer place-items-center overflow-hidden rounded-full bg-[conic-gradient(#f43f5e,#f59e0b,#22c55e,#06b6d4,#6366f1,#d946ef,#f43f5e)] transition-transform duration-150 hover:scale-110",
              custom && "ring-2 ring-foreground ring-offset-2 ring-offset-background")} title="Another color">
              <span className="sr-only">Another color</span>
              <input type="color" value={color} onChange={event => onChange({ color: event.target.value.toLowerCase() })} className="absolute inset-0 cursor-pointer opacity-0" />
              {custom && <span aria-hidden="true" className="size-3 rounded-full ring-2 ring-white" style={{ background: color }} />}
            </label>
          </div>
        </Field>

        {!label && <Field>
          <FieldLabel>Icon</FieldLabel>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" className="justify-start gap-2 font-normal">
                <TagSwatch tag={tag} className="size-5" />
                {icon ? icon.label : <span className="text-muted-foreground">No icon</span>}
                <ChevronRight aria-hidden="true" className="ml-auto rotate-90 text-muted-foreground" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-[296px] p-2">
              <div className="grid grid-cols-6 gap-1" role="radiogroup" aria-label="Icon">
                <IconChoice label="No icon" checked={!tag.icon} onClick={() => onChange({ icon: undefined })}><X /></IconChoice>
                {tagIcons.map(choice => <IconChoice key={choice.id} label={choice.label} checked={tag.icon === choice.id} onClick={() => onChange({ icon: choice.id })}>
                  <choice.Icon />
                </IconChoice>)}
              </div>
            </PopoverContent>
          </Popover>
        </Field>}

        <Field>
          <FieldLabel>Media</FieldLabel>
          <ToggleGroup type="single" variant="outline" size="sm" value={mediaType} aria-label="Media"
            onValueChange={(value) => { if (value) setMedia(value as typeof mediaType, value === "none" ? "" : mediaUrl); }} className="w-full">
            {mediaKinds.map(kind => <ToggleGroupItem key={kind.value} value={kind.value} className="flex-1 gap-1.5 text-xs"><kind.Icon className="size-3.5" />{kind.label}</ToggleGroupItem>)}
          </ToggleGroup>
          {mediaType !== "none" && <div className="space-y-2 animate-in fade-in slide-in-from-top-1 duration-200">
            <Input value={mediaUrl} inputMode="url" aria-label={`${mediaType} address`} aria-invalid={Boolean(mediaError) || undefined}
              placeholder={mediaType === "image" ? "https://…/photo.jpg" : mediaType === "video" ? "YouTube, Vimeo or a video file" : "https://…"}
              onChange={event => setMedia(mediaType, event.target.value)} />
            {mediaError ? <FieldError>{mediaError}</FieldError> : mediaType === "video" && <FieldDescription>YouTube and Vimeo links play in the card; other videos link out.</FieldDescription>}
            {tag.media && tag.media.type !== "link" && <div className="overflow-hidden rounded-lg border"><TagMediaView key={tag.media.url} media={tag.media} title={tag.title} /></div>}
          </div>}
        </Field>

        <Field>
          <FieldLabel>Position</FieldLabel>
          <div className="flex items-center gap-2">
            <Button variant={moving ? "secondary" : "outline"} size="sm" onClick={onMove} disabled={moving} className="flex-1">
              <Crosshair aria-hidden="true" className={cn(moving && "animate-spin [animation-duration:2.4s]")} />{moving ? "Click a surface…" : "Move to another spot"}
            </Button>
          </div>
          <FieldDescription>{tag.nodeId ? "Shown only from the 360° photo it was placed in." : tag.normal ? "Stands on a surface, hidden behind walls." : "Floats where it was placed."}</FieldDescription>
        </Field>
      </FieldGroup>
    </div>
  </div>;
}

function IconAction({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return <Tooltip>
    <TooltipTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick} className="text-muted-foreground">{children}</Button></TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>;
}

function IconChoice({ label, checked, onClick, children }: { label: string; checked: boolean; onClick: () => void; children: React.ReactNode }) {
  return <Tooltip>
    <TooltipTrigger asChild>
      <button type="button" role="radio" aria-checked={checked} aria-label={label} onClick={onClick}
        className={cn("grid size-10 place-items-center rounded-md text-muted-foreground outline-none transition-all duration-150 hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-90 [&_svg]:size-[18px]",
          checked && "bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground")}>{children}</button>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>;
}

/** Over the space while placing: what the next click does, and how to stop. */
export function PlacementBanner({ placing, onCancel }: { placing: Placing; onCancel: () => void }) {
  const text = placing.mode === "move" ? "Click a surface to move the tag there" : `Click a surface to place the ${placing.kind}`;
  return <div role="status" className="viewer-glass pointer-events-auto absolute left-1/2 top-4 z-30 flex -translate-x-1/2 items-center gap-3 rounded-full py-1.5 pr-1.5 pl-3 text-sm text-neutral-50 animate-in fade-in slide-in-from-top-3 duration-300">
    <span className="relative flex size-5 items-center justify-center">
      <span aria-hidden="true" className="absolute inset-0 rounded-full bg-sky-400/40 animate-pin-pulse" />
      <Crosshair className="relative size-4 text-sky-300" aria-hidden="true" />
    </span>
    <span className="whitespace-nowrap max-sm:text-xs">{text}</span>
    <Kbd className="hidden border-white/15 bg-white/10 text-neutral-200 sm:inline-flex">Esc</Kbd>
    <Button size="sm" variant="ghost" onClick={onCancel} className="h-7 rounded-full px-2.5 text-neutral-200 hover:bg-white/10 hover:text-white dark:hover:bg-white/10">Cancel</Button>
  </div>;
}

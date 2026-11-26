"use client";

import { useRef, useState, type ReactNode } from "react";
import { Box, Check, ChevronDown, Copy, ExternalLink, Footprints, Heart, Info, Share2, Tag, Type, Volume2, VolumeX } from "lucide-react";
import type { RuntimeState } from "@/lib/types";
import { contactHref, formatCapturedOn } from "@/lib/space-info";
import { defaultTagColor, tagInk, type SpaceTag } from "@/lib/space-tags";
import { tagIcon } from "@/lib/tag-icons";
import { embedCode, shareUrl, type ShareView } from "@/lib/share-link";
import { track } from "@/components/Analytics";
import type { ProfileCard } from "@/lib/server/profiles";
import { hostHref, trackBuildClick, trackHostClick, type ViewerHost } from "@/lib/host-link";
import { cn } from "@/lib/utils";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** What the viewer can say about the space under its title. */
export type SpaceDetails = {
  description?: string;
  capture?: string;
  viewpoints?: number;
  stops?: { count: number; label: string };
  model?: boolean;
  narration?: boolean;
  added?: string;
  location?: string;
  capturedBy?: string;
  capturedOn?: string;
  contact?: string;
  website?: string;
  credits?: string;
  /** Who made the tour being shown. */
  creator?: ProfileCard;
};

/** A tour's hearts, and whether the visitor has given one. */
export type TourHeart = { tourId: string; count: number; hearted: boolean; signedIn: boolean; loginPath: string };

/** The space's tags, listed to open from the controls, with a switch to hide them in the space. */
export type TagsControl = { list: SpaceTag[]; shown: boolean; open: string | null; onShown: (shown: boolean) => void; onOpen: (id: string) => void };

/** Sharing the page: its address, whether others can open it, and the view a link opens at (read when the panel opens). */
export type ShareControl = { url: string; public: boolean; publish?: { href: string; label: string }; title: string; tags: boolean; view: () => ShareView | null };

type Props = {
  title?: string;
  details?: SpaceDetails;
  heart?: TourHeart;
  host?: ViewerHost;
  build?: string;
  state: RuntimeState;
  hasGuidedTour: boolean;
  hasAudio: boolean;
  canToggleView?: boolean;
  onToggleView: () => void;
  onToggleMute: () => void;
  onToggleGuide: () => void;
  onToggleReconstruction?: () => void;
  onSelectReconstructionVariant?: (id: string) => void;
  /** Offered where the browser can show the space in a VR headset. */
  onEnterVr?: () => void;
  tags?: TagsControl;
  share?: ShareControl;
};

/** Menus and popovers that open from the viewer share its frosted surface. */
const glassMenu = "viewer-glass rounded-xl border-white/10 bg-neutral-950/80 text-neutral-50";

export default function HudControls({
  title,
  details,
  heart,
  host,
  build,
  state,
  hasGuidedTour,
  hasAudio,
  canToggleView = true,
  onToggleView,
  onToggleMute,
  onToggleGuide,
  onToggleReconstruction,
  onSelectReconstructionVariant,
  onEnterVr,
  tags,
  share
}: Props) {
  const reconstruction = state.reconstruction?.available && onToggleReconstruction ? state.reconstruction : null;
  const orbit = state.viewMode !== "FPV";
  return (
    <>
      {!state.guided && canToggleView && <div className="absolute bottom-[calc(1rem+env(safe-area-inset-bottom))] left-3 z-20 animate-in fade-in slide-in-from-bottom-2 duration-500 sm:bottom-6 sm:left-6" aria-label="Scene controls">
        <Tooltip>
          <TooltipTrigger asChild>
            <button type="button" aria-label={orbit ? "Switch to first-person view" : "Switch to orbit view"} onClick={onToggleView}
              className="viewer-glass group relative grid size-11 place-items-center rounded-xl outline-none transition-[transform,background-color] duration-200 hover:bg-neutral-900/80 focus-visible:ring-[3px] focus-visible:ring-white/40 active:scale-95">
              <Box aria-hidden="true" className={cn("absolute size-5 transition-all duration-300", orbit ? "scale-50 -rotate-90 opacity-0" : "scale-100 rotate-0 opacity-100 group-hover:-rotate-12")} />
              <Footprints aria-hidden="true" className={cn("absolute size-5 transition-all duration-300", orbit ? "scale-100 rotate-0 opacity-100 group-hover:-translate-y-0.5" : "scale-50 rotate-90 opacity-0")} />
            </button>
          </TooltipTrigger>
          <TooltipContent side="right">{orbit ? "Walk inside" : "Dollhouse view"}</TooltipContent>
        </Tooltip>
      </div>}
      <header className="pointer-events-none absolute inset-x-2 top-[calc(0.75rem+env(safe-area-inset-top))] z-[22] flex items-start justify-between gap-1.5 sm:inset-x-6 sm:top-6 sm:gap-3">
        <SceneHeading title={title} details={details} />
        {(hasGuidedTour || hasAudio || heart || reconstruction || onEnterVr || tags || share) && <div role="toolbar" aria-label="Viewer settings"
          className="viewer-glass pointer-events-auto flex h-11 shrink-0 items-center gap-0.5 rounded-xl p-1 animate-in fade-in slide-in-from-top-2 duration-500">
          {heart && <HeartButton heart={heart} />}
          {share && <ShareMenu share={share} orbit={state.viewMode === "ORBIT"} />}
          {tags && <TagsMenu tags={tags} />}
          {/* Guided tours set it per stop; the visitor can still compare the site then and now. */}
          {reconstruction && <ControlButton label={reconstruction.visible ? "Show the capture" : "Show the reconstruction"} active={reconstruction.visible} onClick={onToggleReconstruction!}>
            <TempleIcon />
          </ControlButton>}
          {reconstruction?.visible && (reconstruction.variants?.length ?? 0) > 1 && onSelectReconstructionVariant &&
            <Select value={reconstruction.variant} onValueChange={onSelectReconstructionVariant}>
              <SelectTrigger size="sm" aria-label="Reconstruction period" className="hidden h-9 w-[120px] border-0 bg-transparent text-xs text-neutral-100 shadow-none hover:bg-white/10 dark:bg-transparent dark:hover:bg-white/10 md:flex">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className={glassMenu}>
                {reconstruction.variants!.map((variant) => <SelectItem key={variant.id} value={variant.id}>{variant.title}</SelectItem>)}
              </SelectContent>
            </Select>}
          {hasGuidedTour && <Tooltip>
            <TooltipTrigger asChild>
              <label className="flex h-9 cursor-pointer select-none items-center gap-2 rounded-lg px-2 text-sm font-medium text-neutral-100 transition-colors hover:bg-white/10">
                <Switch checked={state.guided} onCheckedChange={() => onToggleGuide()} aria-label="Guide"
                  className="data-[state=checked]:bg-sky-500 data-[state=unchecked]:bg-white/20 dark:data-[state=unchecked]:bg-white/20" />
                <span>Guide</span>
              </label>
            </TooltipTrigger>
            <TooltipContent>{state.guided ? "Switch to free exploration" : "Switch to guided tour"}</TooltipContent>
          </Tooltip>}
          {hasAudio && <ControlButton label={state.muted ? "Unmute audio" : "Mute audio"} onClick={onToggleMute}>
            {state.muted ? <VolumeX aria-hidden="true" className="animate-in zoom-in-75 duration-200" /> : <Volume2 aria-hidden="true" className="animate-in zoom-in-75 duration-200" />}
          </ControlButton>}
          {onEnterVr && <ControlButton label="View in VR" active={state.xr} onClick={onEnterVr}>
            <HeadsetIcon />
          </ControlButton>}
        </div>}
      </header>
      {/* Google's credit takes this corner while its 3D map is in view. */}
      {(build || host) && !state.earth && <div className="absolute bottom-[calc(0.25rem+env(safe-area-inset-bottom))] right-1 z-[19] flex gap-1 [.has-guided-tour_&]:max-md:hidden">
        {/* A new tab, so the tour stays open and signing in works where the viewer is framed on another site. */}
        {build && <a href={build} target="_blank" rel="noopener" onClick={(event) => trackBuildClick(event.currentTarget.href)}
          className="viewer-glass rounded-md px-2 py-1 text-[11px] font-medium leading-none text-neutral-100 transition-colors hover:bg-neutral-800/90">Make a scavenger hunt here</a>}
        {host && <a href={hostHref(host, "badge")} target="_blank" rel="noopener" title={`Hosted on ${host.name}`}
          onClick={(event) => trackHostClick(`Hosted on ${host.name}`, event.currentTarget.href)}
          className="viewer-glass rounded-md px-2 py-1 font-pixel text-[9px] uppercase leading-none text-neutral-100 transition-colors hover:bg-neutral-800/90">{host.name}</a>}
      </div>}
    </>
  );
}

/** A temple front, a pediment over columns, drawn like the other control icons. */
function TempleIcon() {
  return (
    <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 9h18L12 4Z" />
      <path d="M6 12v6M10 12v6M14 12v6M18 12v6" />
      <path d="M3 21h18" />
    </svg>
  );
}

/** A VR headset seen from the front, its two lenses either side of the nose, drawn like the other control icons. */
function HeadsetIcon() {
  return (
    <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 7h16a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2h-4.5l-2.2-2.6a1.7 1.7 0 0 0-2.6 0L8.5 17H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z" />
      <circle cx="7.5" cy="12" r="1.5" />
      <circle cx="16.5" cy="12" r="1.5" />
    </svg>
  );
}

const controlClass = "relative size-9 rounded-lg text-neutral-100 hover:bg-white/10 hover:text-white active:scale-95 aria-pressed:bg-white/15 dark:hover:bg-white/10 [&_svg:not([class*='size-'])]:size-5";

function ControlButton({ label, active, onClick, children }: { label: string; active?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon" className={controlClass} aria-label={label} aria-pressed={active} onClick={onClick}>
          {children}
          {active && <span aria-hidden="true" className="absolute inset-x-2.5 -bottom-px h-0.5 rounded-full bg-sky-400 animate-in fade-in zoom-in-50" />}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function SceneHeading({ title, details }: { title?: string; details?: SpaceDetails }) {
  const [open, setOpen] = useState(false);
  const pill = "viewer-glass pointer-events-auto flex h-11 min-w-0 max-w-full items-center gap-2 rounded-xl px-3 text-sm font-medium text-neutral-50";
  if (!details) return <div className={cn(pill, "flex-1 sm:flex-none animate-in fade-in slide-in-from-top-2 duration-500")}><span className="truncate">{title}</span></div>;
  const rows: [string, string][] = [];
  const links: [string, string, string][] = [];
  if (details.location) rows.push(["Location", details.location]);
  if (details.capturedBy) rows.push(["Captured by", details.capturedBy]);
  if (details.capturedOn) rows.push(["Captured", formatCapturedOn(details.capturedOn)]);
  if (details.capture) rows.push(["Capture", details.capture]);
  if (details.viewpoints) rows.push(["Viewpoints", String(details.viewpoints)]);
  if (details.stops) rows.push([details.stops.label, String(details.stops.count)]);
  if (details.model) rows.push(["3D model", "Included"]);
  if (details.narration) rows.push(["Narration", "Included"]);
  if (details.added) rows.push(["Added", details.added]);
  const contact = details.contact ? contactHref(details.contact) : undefined;
  if (details.contact && contact) links.push(["Contact", details.contact, contact]);
  if (details.website) links.push(["Website", details.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, ""), details.website]);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={title ? `${title}: about this space` : "About this space"}
          className={cn(pill, "group flex-1 text-left outline-none transition-colors hover:bg-neutral-900/80 focus-visible:ring-[3px] focus-visible:ring-white/40 sm:flex-none animate-in fade-in slide-in-from-top-2 duration-500")}>
          <Info aria-hidden="true" className="size-4 shrink-0 text-neutral-400 transition-colors group-hover:text-neutral-100" />
          <span className="truncate">{title}</span>
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-neutral-400 transition-transform duration-200 group-data-[state=open]:rotate-180" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={8} collisionPadding={12} className={cn(glassMenu, "thin-scroll max-h-[calc(100dvh-140px)] w-[min(360px,calc(100vw-1rem))] overflow-y-auto p-0")}>
        <div className="space-y-4 p-4">
          {details.creator && <a href={details.creator.path} className="group/creator -m-1 flex items-center gap-3 rounded-lg p-1 transition-colors hover:bg-white/5">
            <Avatar className="size-9 ring-1 ring-white/15">
              {details.creator.avatar && <AvatarImage src={details.creator.avatar} alt="" />}
              <AvatarFallback className="bg-neutral-800 text-sm text-neutral-100">{details.creator.name.slice(0, 1).toUpperCase()}</AvatarFallback>
            </Avatar>
            <span className="min-w-0">
              <span className="block text-xs text-neutral-400">Made by</span>
              <span className="block truncate text-sm font-medium group-hover/creator:underline group-hover/creator:underline-offset-4">{details.creator.name}</span>
            </span>
          </a>}
          {title && <h2 className="text-base font-semibold leading-snug tracking-tight">{title}</h2>}
          {details.description && <p className="whitespace-pre-line text-sm leading-relaxed text-neutral-300">{details.description}</p>}
        </div>
        {(rows.length > 0 || links.length > 0) && <>
          <Separator className="bg-white/10" />
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2 p-4 text-sm">
            {rows.map(([label, value]) => <div key={label} className="contents"><dt className="text-neutral-400">{label}</dt><dd className="text-right text-neutral-100">{value}</dd></div>)}
            {links.map(([label, text, href]) => <div key={label} className="contents"><dt className="text-neutral-400">{label}</dt>
              <dd className="min-w-0 text-right"><a href={href} target="_blank" rel="noopener nofollow" className="inline-flex max-w-full items-center gap-1 text-neutral-100 underline-offset-4 hover:underline">
                <span className="truncate">{text}</span><ExternalLink aria-hidden="true" className="size-3 shrink-0 opacity-60" /></a></dd></div>)}
          </dl>
        </>}
        {details.credits && <><Separator className="bg-white/10" /><p className="whitespace-pre-line p-4 text-xs leading-relaxed text-neutral-400">{details.credits}</p></>}
      </PopoverContent>
    </Popover>
  );
}

/** A tag's disc as a small round swatch, with its icon (or a T for labels). */
export function TagSwatch({ tag, className }: { tag: Pick<SpaceTag, "color" | "icon" | "kind">; className?: string }) {
  const icon = tagIcon(tag.icon);
  const color = tag.color ?? defaultTagColor;
  const light = tagInk(color) !== "#ffffff";
  return <span aria-hidden="true" style={{ background: color }}
    className={cn("grid size-5 shrink-0 place-items-center rounded-full shadow-[0_0_0_2px_#fff,0_1px_4px_rgb(0_0_0/0.5)]", tag.kind === "label" && "rounded-md", light ? "text-neutral-900" : "text-white", className)}>
    {tag.kind === "label" ? <Type className="size-3" strokeWidth={2.5} /> : icon ? <icon.Icon className="size-3" strokeWidth={2.5} /> : null}
  </span>;
}

/** The tags button: a searchable list of the space's tags and labels, and a switch that hides them in the space. */
function TagsMenu({ tags }: { tags: TagsControl }) {
  const [open, setOpen] = useState(false);
  const count = tags.list.length;
  const pins = tags.list.filter(tag => tag.kind !== "label");
  const labels = tags.list.filter(tag => tag.kind === "label");
  const item = (tag: SpaceTag) => <CommandItem key={tag.id} value={`${tag.title} ${tag.id}`} keywords={tag.description ? [tag.description.slice(0, 200)] : undefined}
    onSelect={() => { setOpen(false); tags.onOpen(tag.id); }}
    className="group/item gap-3 rounded-lg px-2 py-2 text-neutral-100 data-[selected=true]:bg-white/10 data-[selected=true]:text-white">
    <TagSwatch tag={tag} className="transition-transform duration-200 group-data-[selected=true]/item:scale-110" />
    <span className="min-w-0 flex-1">
      <span className="block truncate text-sm font-medium">{tag.title}</span>
      {tag.description && <span className="block truncate text-xs text-neutral-400">{tag.description}</span>}
    </span>
    {tags.open === tag.id && <Badge variant="secondary" className="h-5 rounded-full bg-white/15 px-1.5 text-[10px] text-white">Open</Badge>}
  </CommandItem>;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button variant="ghost" aria-label={`Tags, ${count}`}
              className={cn(controlClass, "w-auto gap-1.5 px-2.5 aria-expanded:bg-white/15")}>
              <Tag aria-hidden="true" className={cn("transition-transform duration-300", open && "-rotate-12")} />
              <span aria-hidden="true" className="text-sm font-medium tabular-nums">{count}</span>
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>Tags in this space</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" sideOffset={10} collisionPadding={8} className={cn(glassMenu, "w-[min(340px,calc(100vw-1rem))] overflow-hidden p-0")}>
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-3 py-2.5">
          <div className="text-sm font-semibold">Tags <span className="ml-1 font-normal tabular-nums text-neutral-400">{count}</span></div>
          <label className="flex cursor-pointer select-none items-center gap-2 text-xs text-neutral-300">
            Show in space
            <Switch checked={tags.shown} onCheckedChange={tags.onShown} aria-label="Show tags in the space"
              className="data-[state=checked]:bg-sky-500 data-[state=unchecked]:bg-white/20 dark:data-[state=unchecked]:bg-white/20" />
          </label>
        </div>
        <Command className="bg-transparent text-neutral-100" loop>
          {count > 5 && <CommandInput placeholder="Search tags…" className="text-neutral-100 placeholder:text-neutral-500" />}
          <CommandList className="thin-scroll max-h-[min(360px,calc(100dvh-220px))] p-1">
            <CommandEmpty className="py-8 text-center text-sm text-neutral-400">No tags match.</CommandEmpty>
            {pins.length > 0 && <CommandGroup heading={labels.length ? "Tags" : undefined} className="[&_[cmdk-group-heading]]:text-neutral-500">{pins.map(item)}</CommandGroup>}
            {labels.length > 0 && <CommandGroup heading="Labels" className="[&_[cmdk-group-heading]]:text-neutral-500">{labels.map(item)}</CommandGroup>}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/**
 * The share button: a link and an embed code for the page, opening at the view on screen when it was
 * opened (the tour stop, or the spot and the way the visitor faces), with tags hidden if asked.
 */
function ShareMenu({ share, orbit }: { share: ShareControl; orbit: boolean }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<ShareView | null>(null);
  const [atView, setAtView] = useState(true);
  const [showTags, setShowTags] = useState(true);
  const [copied, setCopied] = useState<"link" | "embed" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const linkField = useRef<HTMLInputElement | null>(null);
  const codeField = useRef<HTMLTextAreaElement | null>(null);
  const chosen = atView ? view : null;
  const url = shareUrl(share.url, chosen, { tags: share.tags && !showTags ? false : undefined });
  const code = embedCode(url, share.title);
  function change(next: boolean) {
    if (next) { setView(share.view()); setCopied(null); }
    setOpen(next);
  }
  async function copy(kind: "link" | "embed", text: string, field: HTMLInputElement | HTMLTextAreaElement | null) {
    try { await navigator.clipboard.writeText(text); }
    catch { field?.select(); document.execCommand?.("copy"); }
    setCopied(kind);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(null), 2000);
    track("share_copy", { kind, view: chosen ? ("stop" in chosen ? "stop" : "spot") : "space" });
  }
  const copyButton = (kind: "link" | "embed", text: string, field: HTMLInputElement | HTMLTextAreaElement | null) =>
    <Button type="button" variant="secondary" size="sm" className="h-auto min-w-20 shrink-0 self-stretch bg-white text-neutral-950 hover:bg-neutral-200"
      onClick={() => void copy(kind, text, field)} aria-label={copied === kind ? "Copied" : `Copy the ${kind === "link" ? "link" : "embed code"}`}>
      {copied === kind ? <Check aria-hidden="true" className="animate-pop" /> : <Copy aria-hidden="true" />}{copied === kind ? "Copied" : "Copy"}
    </Button>;
  const switchClass = "data-[state=checked]:bg-sky-500 data-[state=unchecked]:bg-white/20 dark:data-[state=unchecked]:bg-white/20";
  const field = "min-w-0 flex-1 rounded-md border border-white/10 bg-white/5 px-2.5 py-2 font-mono text-xs text-neutral-100 outline-none focus-visible:border-sky-400 focus-visible:ring-[3px] focus-visible:ring-sky-400/30 max-md:text-base";
  return (
    <Popover open={open} onOpenChange={change}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Share or embed" className={cn(controlClass, "aria-expanded:bg-white/15")}>
              <Share2 aria-hidden="true" className={cn("transition-transform duration-300", open && "scale-110")} />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>Share or embed this space</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" sideOffset={10} collisionPadding={8} aria-label="Share this space" className={cn(glassMenu, "grid w-[min(360px,calc(100vw-1rem))] gap-3 p-3")}>
        <div className="text-sm font-semibold">Share</div>
        {!share.public && <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-white/15 bg-white/10 p-2.5">
          <p className="min-w-0 flex-1 text-xs leading-relaxed text-pretty text-neutral-200">This space is private, so the link opens only for you and your team.</p>
          {share.publish && <Button asChild size="sm" variant="secondary" className="h-auto shrink-0 bg-white px-2.5 py-1.5 text-xs text-neutral-950 hover:bg-neutral-200"
            onClick={() => track("cta_click", { label: share.publish!.label, href: share.publish!.href })}>
            <a href={share.publish.href}>{share.publish.label}</a>
          </Button>}
        </div>}
        {(view || share.tags) && <div className="grid gap-2 rounded-lg bg-white/5 p-2.5">
          {view && <label className="flex cursor-pointer select-none items-center justify-between gap-3 text-sm text-neutral-200">
            {"stop" in view ? `Open at stop ${view.stop + 1}` : "Open at this view"}
            <Switch checked={atView} onCheckedChange={setAtView} className={switchClass} />
          </label>}
          {share.tags && <label className="flex cursor-pointer select-none items-center justify-between gap-3 text-sm text-neutral-200">
            Show tags
            <Switch checked={showTags} onCheckedChange={setShowTags} className={switchClass} />
          </label>}
        </div>}
        {!view && orbit && <p className="text-xs text-neutral-400">Step inside the space to share the view from where you stand.</p>}
        <div className="grid gap-1.5">
          <label className="text-xs font-medium text-neutral-400" htmlFor="share-link">Link</label>
          <div className="flex gap-1.5">
            <input ref={linkField} id="share-link" className={field} readOnly value={url} onFocus={event => event.currentTarget.select()} />
            {copyButton("link", url, linkField.current)}
          </div>
        </div>
        <div className="grid gap-1.5">
          <label className="text-xs font-medium text-neutral-400" htmlFor="share-embed">Embed code</label>
          <div className="flex gap-1.5">
            <textarea ref={codeField} id="share-embed" className={cn(field, "resize-none leading-relaxed")} readOnly rows={3} value={code} onFocus={event => event.currentTarget.select()} />
            {copyButton("embed", code, codeField.current)}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Hearts a tour; a visitor who is not signed in is sent to sign in and back. */
function HeartButton({ heart }: { heart: TourHeart }) {
  const [state, setState] = useState({ count: heart.count, hearted: heart.hearted });
  const [busy, setBusy] = useState(false);
  async function toggle() {
    if (!heart.signedIn) { window.location.assign(heart.loginPath); return; }
    const next = !state.hearted;
    setBusy(true);
    setState(current => ({ count: current.count + (next ? 1 : -1), hearted: next }));
    try {
      const response = await fetch(`/api/hearts/${heart.tourId}`, { method: next ? "PUT" : "DELETE", headers: { "Content-Type": "application/json" }, body: "{}" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setState({ count: result.hearts, hearted: result.hearted });
    } catch { setState(current => ({ count: current.count + (next ? -1 : 1), hearted: !next })); }
    finally { setBusy(false); }
  }
  const label = state.hearted ? "Take back your heart" : "Heart this tour";
  return <Tooltip>
    <TooltipTrigger asChild>
      <Button variant="ghost" aria-pressed={state.hearted} disabled={busy} aria-label={label} onClick={() => void toggle()}
        className={cn(controlClass, "w-auto gap-1.5 px-2.5 aria-pressed:bg-transparent disabled:opacity-100")}>
        <Heart key={String(state.hearted)} aria-hidden="true" fill={state.hearted ? "currentColor" : "none"}
          className={cn(state.hearted && "animate-pop text-rose-500")} />
        <span className="text-sm font-medium tabular-nums">{state.count}</span>
      </Button>
    </TooltipTrigger>
    <TooltipContent>{state.hearted ? "You hearted this tour" : "Heart this tour"}</TooltipContent>
  </Tooltip>;
}

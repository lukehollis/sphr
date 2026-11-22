"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight, ImageOff, X } from "lucide-react";
import { textRuns, videoPlayer, type SpaceTag, type TagMedia } from "@/lib/space-tags";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { TagSwatch } from "@/components/HudControls";

/** Text with its web addresses linked, never read as markup. */
export function LinkedText({ text, className }: { text: string; className?: string }) {
  return <div className={className}>{text.split(/\n{2,}/).map((paragraph, index) => <p key={index} className="[&:not(:first-child)]:mt-3">
    {paragraph.split("\n").map((line, row) => <span key={row}>{row > 0 && <br />}{textRuns(line).map((run, part) => run.href
      ? <a key={part} href={run.href} target="_blank" rel="noopener nofollow ugc" className="font-medium text-sky-300 underline decoration-sky-300/40 underline-offset-4 transition-colors hover:decoration-sky-300">{run.text}</a>
      : <span key={part}>{run.text}</span>)}</span>)}
  </p>)}</div>;
}

export function hostOf(url: string) {
  try { return new URL(url, window.location.href).hostname.replace(/^www\./, ""); } catch { return url; }
}

/** A photo that fades in over a shimmering placeholder once it has loaded, or says it couldn't. */
function TagImage({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  return <div className={cn("relative overflow-hidden bg-neutral-900", className)}>
    {state === "loading" && <Skeleton className="absolute inset-0 rounded-none bg-white/5" />}
    {state === "failed"
      ? <div className="grid h-full min-h-28 place-items-center gap-1 text-xs text-neutral-500"><ImageOff className="size-5" aria-hidden="true" />The photo didn’t load</div>
      : <img src={src} alt={alt} loading="lazy" onLoad={() => setState("ready")} onError={() => setState("failed")}
        className={cn("block max-h-[280px] w-full object-contain transition-all duration-500", state === "ready" ? "scale-100 opacity-100 blur-0" : "scale-[1.02] opacity-0 blur-sm")} />}
  </div>;
}

/** A tag's photo, its video (a YouTube or Vimeo player, or the file), or nothing for a link, which goes under the text. */
export function TagMediaView({ media, title, className }: { media: TagMedia; title: string; className?: string }) {
  if (media.type === "image") return <TagImage src={media.url} alt={title} className={className} />;
  if (media.type !== "video") return null;
  const player = videoPlayer(media.url);
  if (player?.kind === "frame") return <div className={cn("relative aspect-video bg-black", className)}><iframe src={player.src} title={title} loading="lazy" referrerPolicy="strict-origin-when-cross-origin"
    allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowFullScreen className="absolute inset-0 size-full border-0" /></div>;
  if (player?.kind === "file") return <div className={cn("relative aspect-video bg-black", className)}><video src={player.src} controls playsInline preload="metadata" className="absolute inset-0 size-full" /></div>;
  return null;
}

/** The link a tag leads to: its link, or a video that has no player here. */
export function tagLink(tag: SpaceTag) {
  return tag.media && (tag.media.type === "link" || (tag.media.type === "video" && !videoPlayer(tag.media.url))) ? tag.media.url : null;
}

/**
 * The card a tag opens beside the view (a sheet over the bottom of a phone screen): its title,
 * photo or video, description and link, with buttons to step to the space's other tags.
 */
export default function TagCard({ tag, index, count, onClose, onStep }:
  { tag: SpaceTag; index: number; count: number; onClose: () => void; onStep?: (step: 1 | -1) => void }) {
  const root = useRef<HTMLElement | null>(null);
  useEffect(() => {
    root.current?.focus({ preventScroll: true });
    root.current?.querySelector("[data-tag-scroll]")?.scrollTo({ top: 0 });
  }, [tag.id]);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [onClose]);
  const link = tagLink(tag);
  const stepping = Boolean(onStep) && count > 1;
  return <aside ref={root} role="dialog" aria-labelledby="tag-card-title" tabIndex={-1} data-tag-card=""
    className={cn("viewer-glass absolute z-[23] flex flex-col overflow-hidden rounded-2xl text-neutral-50 outline-none",
      "inset-x-2 bottom-[calc(0.5rem+env(safe-area-inset-bottom))] max-h-[58dvh] animate-in fade-in slide-in-from-bottom-6 duration-300",
      "md:inset-x-auto md:right-6 md:bottom-auto md:top-[84px] md:max-h-[calc(100%-172px)] md:w-[380px] md:slide-in-from-bottom-0 md:slide-in-from-right-6 md:zoom-in-95")}>
    <header className="flex items-start gap-3 border-b border-white/10 px-4 pt-3.5 pb-3">
      <TagSwatch tag={tag} className="mt-0.5 size-6 animate-pop" key={`swatch-${tag.id}`} />
      <div className="min-w-0 flex-1">
        {count > 1 && <p className="mb-0.5 text-xs font-medium tabular-nums text-neutral-400">{tag.kind === "label" ? "Label" : "Tag"} {index + 1} of {count}</p>}
        <h2 id="tag-card-title" key={tag.id} className="break-words text-base font-semibold leading-snug tracking-tight animate-in fade-in slide-in-from-bottom-1 duration-300">{tag.title}</h2>
      </div>
      <div className="-mr-1.5 -mt-1 flex shrink-0 items-center">
        {stepping && <>
          <CardButton label="Previous tag" onClick={() => onStep!(-1)}><ChevronLeft /></CardButton>
          <CardButton label="Next tag" onClick={() => onStep!(1)}><ChevronRight /></CardButton>
        </>}
        <CardButton label="Close" onClick={onClose}><X /></CardButton>
      </div>
    </header>
    <div data-tag-scroll="" key={tag.id} className="thin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain animate-in fade-in duration-300">
      {tag.media && <TagMediaView key={tag.media.url} media={tag.media} title={tag.title} />}
      {tag.description && <LinkedText text={tag.description} className="px-4 pt-3.5 pb-1 text-[15px] leading-relaxed text-neutral-200 [overflow-wrap:anywhere]" />}
      {link && <div className="px-4 pt-2 pb-4">
        <Button asChild variant="secondary" size="sm" className="group/link max-w-full rounded-full bg-white text-neutral-900 hover:bg-neutral-200">
          <a href={link} target="_blank" rel="noopener nofollow ugc">
            <span className="truncate">{tag.media?.type === "video" ? "Watch on" : "Open"} {hostOf(link)}</span>
            <ArrowUpRight aria-hidden="true" className="transition-transform duration-200 group-hover/link:-translate-y-0.5 group-hover/link:translate-x-0.5" />
          </a>
        </Button>
      </div>}
      {!tag.description && !tag.media && <p className="px-4 py-4 text-sm text-neutral-400">No more about this tag.</p>}
      <div className="h-2" />
    </div>
  </aside>;
}

function CardButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return <Tooltip>
    <TooltipTrigger asChild>
      <Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick}
        className="rounded-lg text-neutral-300 hover:bg-white/10 hover:text-white active:scale-90 dark:hover:bg-white/10">{children}</Button>
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>;
}

/** A tag's card in brief beside the pointer while it hovers the tag in the space. */
export function TagPreview({ tag, x, y, width, height }: { tag: SpaceTag; x: number; y: number; width: number; height: number }) {
  const cardWidth = 256;
  const left = x + 18 + cardWidth > width - 8 ? Math.max(8, x - 18 - cardWidth) : x + 18;
  const above = y > height * 0.6;
  const image = tag.media?.type === "image" ? tag.media.url : null;
  const link = tagLink(tag);
  return <div role="tooltip" aria-hidden="true" style={{ left, top: above ? undefined : y + 14, bottom: above ? height - y + 14 : undefined, width: cardWidth }}
    className={cn("viewer-glass pointer-events-none absolute z-[24] overflow-hidden rounded-xl text-neutral-50 animate-in fade-in zoom-in-95 duration-150",
      above ? "origin-bottom-left" : "origin-top-left")}>
    {image && <img src={image} alt="" className="block h-28 w-full object-cover" />}
    <div className="space-y-1 p-3">
      <div className="flex items-center gap-2">
        <TagSwatch tag={tag} className="size-4" />
        <p className="min-w-0 flex-1 truncate text-sm font-semibold">{tag.title}</p>
      </div>
      {tag.description && <p className="line-clamp-2 text-xs leading-relaxed text-neutral-300">{tag.description}</p>}
      {!image && tag.media?.type === "video" && <p className="text-xs text-neutral-400">Video</p>}
      {link && !tag.description && <p className="truncate text-xs text-neutral-400">{hostOf(link)}</p>}
      <p className="pt-1 text-[11px] font-medium text-neutral-500">Click to open</p>
    </div>
  </div>;
}

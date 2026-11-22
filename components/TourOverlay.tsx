"use client";

import { useEffect, useMemo, useRef } from "react";
import { ArrowRight, ChevronLeft, ChevronRight, Footprints, Lightbulb, PartyPopper, RotateCcw, Trophy } from "lucide-react";
import type { RuntimeState, TourContinue, TourPoint, TourUiText } from "@/lib/types";
import { mediaImageUrl, mediaVideoUrl } from "@/lib/media";
import { sanitizeTourHtml } from "@/lib/tour-html";
import { paragraphs } from "@/lib/experience/types";
import { nextButtonLabel } from "@/lib/xr-panel";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

type Props = {
  point: TourPoint;
  ui?: TourUiText;
  description?: string;
  state: RuntimeState;
  isLastPoint: boolean;
  onPrevious: () => void;
  onNext: () => void;
  /** Scavenger hunt: step position, hint and restart. */
  hunt?: { step: number; steps: number; onHint: () => void };
  /** Text in a dark panel, or straight over the view on a gradient from its side. */
  textStyle?: "panel" | "gradient";
  /** The tour's onward page, opened by the last stop's button. */
  continueTo?: TourContinue;
  onContinue?: (url: string) => void;
};

/**
 * Another page of this site opens in place (inside a framing page's frame too);
 * a page elsewhere replaces the whole window, framing page included.
 */
function continueTarget(url: string) {
  if (typeof window === "undefined") return "_top";
  try { return new URL(url, window.location.href).origin === window.location.origin ? "_self" : "_top"; }
  catch { return "_top"; }
}

/** Authored text: paragraphs spaced, links underlined, headings no larger than the text, emphasis kept upright. */
const prose = "[&_a]:underline [&_a]:decoration-white/40 [&_a]:underline-offset-4 hover:[&_a]:decoration-white [&_em]:not-italic [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold [&_i]:not-italic [&>*:first-child]:mt-0 [&>*:last-child]:mb-0 [&_p]:mb-[0.7em] [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5";

/**
 * Text written in the tour builder is plain; older authored tours carry HTML. Either runs
 * in the direction of its first letters, so an Arabic or Hebrew stop reads right to left.
 */
function StopText({ value, plain, className }: { value?: string | null; plain: boolean; className: string }) {
  if (!value) return null;
  if (!plain) return <div className={cn(prose, className)} dir="auto" dangerouslySetInnerHTML={{ __html: value }} />;
  return <div className={cn(prose, className)} dir="auto">{paragraphs(value).map((part, index) => <p key={index}>{part}</p>)}</div>;
}

const mainText = "text-pretty text-[17px] leading-relaxed text-neutral-50 md:text-xl md:leading-relaxed";
const secondaryText = "mt-4 text-sm leading-relaxed text-neutral-300 md:text-[15px]";
/** Next: light with dark text, the one bright control over the space. */
const nextClass = "group/next h-12 w-full gap-2 rounded-xl bg-white px-6 text-sm font-semibold text-neutral-950 shadow-[0_8px_24px_-8px_rgb(0_0_0/0.7)] hover:bg-neutral-100 active:scale-[0.98] disabled:bg-neutral-300 disabled:text-neutral-600 disabled:opacity-100 md:h-11 md:w-auto md:min-w-[148px] md:rounded-full [&_svg]:transition-transform [&_svg]:duration-200 hover:[&_svg]:translate-x-0.5";

/** The closing card after the last stop of a tour or the last find of a hunt. */
export function TourFinale({ text, hunt, onExplore, onRestart }: { text?: string; hunt?: { found: number; steps: number }; onExplore: () => void; onRestart: () => void }) {
  const all = hunt ? hunt.found >= hunt.steps : true;
  return (
    <section aria-live="polite" className="pointer-events-none absolute inset-0 z-30 flex items-end justify-center p-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:items-center md:p-6">
      <div className="viewer-glass pointer-events-auto w-full max-w-[520px] rounded-2xl p-6 text-neutral-50 animate-in fade-in zoom-in-95 slide-in-from-bottom-4 duration-500 md:p-8">
        <div className="mb-4 grid size-12 place-items-center rounded-full bg-white/10 ring-1 ring-white/15 animate-pop">
          {hunt ? (all ? <Trophy className="size-6 text-amber-300" aria-hidden="true" /> : <PartyPopper className="size-6 text-sky-300" aria-hidden="true" />) : <Footprints className="size-6" aria-hidden="true" />}
        </div>
        <h2 className="mb-3 text-2xl font-semibold tracking-tight md:text-3xl">{hunt ? (all ? "You found everything" : `You found ${hunt.found} of ${hunt.steps}`) : "The end of the tour"}</h2>
        {text && <StopText value={text} plain className="text-pretty text-base leading-relaxed text-neutral-300" />}
        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:items-center">
          <Button type="button" onClick={onExplore} className={cn(nextClass, "md:w-auto")}>Explore freely<ArrowRight aria-hidden="true" /></Button>
          <Button type="button" variant="ghost" onClick={onRestart} className="group/again h-11 rounded-xl text-neutral-200 hover:bg-white/10 hover:text-white md:rounded-full dark:hover:bg-white/10">
            <RotateCcw aria-hidden="true" className="transition-transform duration-500 group-hover/again:-rotate-180" /> {hunt ? "Play again" : "Start again"}
          </Button>
        </div>
      </div>
    </section>
  );
}

function TourMedia({ file, gradient }: { file: NonNullable<TourPoint['files']>[number]; gradient: boolean }) {
  const media = gradient ? "mb-4 size-[140px] rounded-xl object-cover shadow-lg md:size-[210px]" : "mb-4 block max-h-[18vh] w-full max-w-[360px] rounded-lg object-contain object-left md:max-h-[24vh]";
  if (file.url && /^https:\/\/www\.youtube(?:-nocookie)?\.com\/embed\/[\w-]+(?:\?.*)?$/.test(file.url)) {
    return <div className="mb-4"><iframe className="mb-2 aspect-video w-full rounded-lg border-0" src={file.url} title={file.title || 'Tour video'}
      referrerPolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture" />
      <a className="text-xs text-neutral-400 underline-offset-4 hover:text-neutral-100 hover:underline" href={file.url.replace('/embed/', '/watch?v=')} target="_blank" rel="noopener noreferrer">Watch video</a></div>;
  }
  const video = (file.mime_type ?? file.mimeType ?? '').includes('video') ? mediaVideoUrl(file) : '';
  const image = video ? '' : mediaImageUrl(file, '900,');
  return video ? <video className={media} src={video} controls autoPlay loop muted playsInline preload="metadata" />
    : image ? <a href={image} target="_blank" rel="noopener noreferrer" className="group/media block w-fit overflow-hidden rounded-lg"><img className={cn(media, "transition-transform duration-500 group-hover/media:scale-[1.02]")} src={image} alt={file.title ?? ''} /></a> : null;
}

/**
 * The stop's text box: a new stop starts at the top of its text, a hint once asked for
 * scrolls into view (it comes last), and the box is marked (data-more) while more text
 * waits below, so a short panel on a phone can show that it scrolls.
 */
function useScrollHint(stop: string, hint: boolean) {
  const copy = useRef<HTMLDivElement | null>(null);
  useEffect(() => { copy.current?.scrollTo({ top: 0 }); }, [stop]);
  useEffect(() => {
    const element = copy.current;
    if (hint && element) element.scrollTo({ top: element.scrollHeight, behavior: "smooth" });
  }, [hint, stop]);
  useEffect(() => {
    const element = copy.current;
    if (!element) return;
    // Only the box's own bottom padding left below is not more text.
    const check = () => {
      const padding = parseFloat(getComputedStyle(element).paddingBottom) || 0;
      element.dataset.more = String(element.scrollHeight - element.clientHeight - element.scrollTop > padding + 2);
    };
    check();
    // Text, a found note, a hint or an image loading can each change how much there is.
    const observer = new ResizeObserver(check);
    observer.observe(element);
    for (const child of element.children) observer.observe(child);
    element.addEventListener("scroll", check, { passive: true });
    return () => { observer.disconnect(); element.removeEventListener("scroll", check); };
  });
  return copy;
}

export default function TourOverlay({ point, ui, description, state, isLastPoint, onPrevious, onNext, hunt, textStyle = "panel", continueTo, onContinue }: Props) {
  const plain = point.format === "plain";
  const huntStep = hunt && point.find ? state.hunt : undefined;
  const found = Boolean(huntStep?.stepFound);
  const locked = Boolean(hunt && point.find && !found);
  const primaryFile = point.files?.[0];
  const mapUrl = point.mapUrl && /^https:\/\/(?:www\.)?google\.com\/maps(?:\/embed\/|\?)/.test(point.mapUrl) ? point.mapUrl : '';
  // Older tours kept their opening description in a separate start screen.
  // Preserve that copy at an otherwise empty first stop when entering directly.
  const rawText = point.text || (!point.secondaryText && !primaryFile && !mapUrl
    && state.activeSpaceIndex === 0 && state.activePointIndex === 0 ? description : undefined);
  // Builder text is plain and rendered as text; older authored HTML is sanitized.
  const text = useMemo(() => plain ? rawText : sanitizeTourHtml(rawText), [rawText, plain]);
  const secondary = useMemo(() => plain ? point.secondaryText : sanitizeTourHtml(point.secondaryText), [point.secondaryText, plain]);

  const nextLabel = nextButtonLabel({ locked, hunt: Boolean(hunt), isLastPoint, ui });
  const previousLabel = ui?.previousButtonText ?? "Previous";

  const gradient = textStyle === "gradient";
  const side = point.textPosition === "right" || point.textPosition === "center" ? point.textPosition : "left";
  const stopKey = `${state.activeSpaceIndex}:${state.activePointIndex}`;
  const copy = useScrollHint(stopKey, Boolean(locked && state.hunt?.hint));
  const hasCopy = Boolean(text || secondary || primaryFile || mapUrl || hunt);
  const atStart = state.activePointIndex <= 0 && state.activeSpaceIndex <= 0;

  return (
    <section data-tour-overlay="" aria-live="polite" className={cn(
      // Phones: one panel across the bottom, its text scrolling above the buttons, within the bottom half of the screen.
      "pointer-events-none absolute inset-x-0 bottom-0 z-[18] flex max-h-[min(52dvh,calc(100%-76px-env(safe-area-inset-top)))] flex-col",
      gradient ? "bg-gradient-to-t from-black/80 via-black/50 to-transparent" : "viewer-glass rounded-t-2xl border-x-0 border-b-0",
      // Desktop: copy at the bottom left (or the authored side over a gradient), Next centered below it.
      "md:inset-x-6 md:top-[104px] md:bottom-6 md:max-h-none md:flex-row md:items-end md:rounded-none md:border-0 md:bg-none md:bg-transparent md:pb-[68px] md:shadow-none md:backdrop-blur-none md:backdrop-saturate-100",
      gradient && side === "right" && "md:justify-end",
      gradient && side === "center" && "md:justify-center",
      gradient && "md:before:pointer-events-none md:before:absolute md:before:-inset-6 md:before:-top-[104px] md:before:-z-10",
      gradient && side === "left" && "md:before:bg-[linear-gradient(to_right,rgb(0_0_0/0.62),rgb(0_0_0/0.34)_26%,transparent_52%)]",
      gradient && side === "right" && "md:before:bg-[linear-gradient(to_left,rgb(0_0_0/0.62),rgb(0_0_0/0.34)_26%,transparent_52%)]",
      gradient && side === "center" && "md:before:bg-[linear-gradient(to_top,rgb(0_0_0/0.6),rgb(0_0_0/0.28)_24%,transparent_46%)]"
    )}>
      {state.guided && hasCopy && (
        <div data-tour-copy="" ref={copy} key={stopKey} className={cn(
          "thin-scroll pointer-events-auto min-h-0 w-full flex-1 overflow-y-auto overscroll-contain px-4 pt-4 pb-3 text-start animate-in fade-in slide-in-from-bottom-2 duration-500",
          "max-md:data-[more=true]:[mask-image:linear-gradient(to_bottom,#000_calc(100%-40px),transparent)]",
          gradient ? "[text-shadow:0_1px_3px_rgb(0_0_0/0.55)] md:max-h-full md:flex-[0_1_440px] md:px-1 md:pb-3"
            : "md:viewer-glass md:max-h-full md:flex-[0_1_480px] md:rounded-2xl md:p-5",
          gradient && side === "center" && "md:flex-[0_1_640px] md:text-center"
        )}>
          {hunt && <p className="mb-3 flex flex-wrap items-center gap-2">
            <Badge className={cn("rounded-full px-2.5 font-semibold", found ? "bg-emerald-500 text-white animate-pop" : "bg-white/15 text-white")}>{found ? "Found" : `Clue ${hunt.step} of ${hunt.steps}`}</Badge>
            {point.title ? <span dir="auto" className="text-sm text-neutral-300">{point.title}</span> : null}
          </p>}
          {!hunt && point.title && plain && <p className="mb-2 text-xs font-medium uppercase tracking-wider text-neutral-400 md:text-[13px]" dir="auto">{point.title}</p>}
          {mapUrl && <div className="mb-4"><iframe className="mb-2 h-[220px] w-full rounded-lg border-0" src={mapUrl} title="Tour location map" referrerPolicy="no-referrer-when-downgrade" />
            <a className="text-xs text-neutral-400 underline-offset-4 hover:text-neutral-100 hover:underline" href={mapUrl.replace(/([?&])output=embed(&|$)/, '$1')} target="_blank" rel="noopener noreferrer">Open map</a></div>}
          {point.files?.map((file, index) => <div key={`${point.id}-${index}`} className={cn(gradient && side === "center" && "md:flex md:justify-center")}><TourMedia file={file} gradient={gradient} /></div>)}
          {found && point.find?.found
            ? <StopText value={point.find.found} plain className={cn(mainText, "animate-in fade-in slide-in-from-bottom-2 duration-500")} />
            : <StopText value={text} plain={plain} className={cn(mainText, gradient && "md:text-2xl")} />}
          {!found && <StopText value={secondary} plain={plain} className={secondaryText} />}
          {locked && state.hunt?.hint && point.find?.hint && <StopText value={point.find.hint} plain
            className={cn(secondaryText, "border-l-2 border-amber-300 pl-3 text-amber-50 animate-in fade-in slide-in-from-left-2 duration-500")} />}
          {locked && <Button type="button" variant="outline" size="sm" onClick={hunt?.onHint} disabled={state.hunt?.hint && !point.find?.hint}
            className="group/hint mt-4 h-10 rounded-full border-white/25 bg-transparent text-neutral-100 hover:bg-white/10 hover:text-white dark:border-white/25 dark:bg-transparent dark:hover:bg-white/10">
            <Lightbulb aria-hidden="true" className={cn("transition-colors", state.hunt?.hint ? "fill-amber-300 text-amber-300" : "group-hover/hint:text-amber-300")} />
            {state.hunt?.hint ? "Look for the light" : "Hint"}
          </Button>}
        </div>
      )}
      {state.guided && (
        <nav data-tour-nav="" aria-label="Guided tour navigation" className={cn(
          "pointer-events-auto relative flex flex-none flex-col items-center gap-1 px-4 pt-1 pb-[calc(0.75rem+env(safe-area-inset-bottom))]",
          // Next itself sits at the bottom center; Previous hangs to its left without moving it.
          "md:pointer-events-none md:absolute md:bottom-0 md:left-1/2 md:w-max md:-translate-x-1/2 md:flex-row md:p-0"
        )}>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button type="button" variant="ghost" aria-label={previousLabel} onClick={onPrevious} disabled={state.navigating || atStart}
                className={cn("pointer-events-auto h-10 gap-1 rounded-full px-3 text-sm text-neutral-200 hover:bg-white/10 hover:text-white disabled:opacity-40 dark:hover:bg-white/10",
                  "md:viewer-glass md:absolute md:right-[calc(100%+8px)] md:bottom-0 md:size-11 md:px-0",
                  gradient && "md:size-auto md:h-12 md:border-0 md:bg-transparent md:px-3 md:text-xs md:uppercase md:tracking-widest md:shadow-none md:backdrop-blur-none")}>
                <ChevronLeft aria-hidden="true" className="size-5" />
                <span className={cn("md:sr-only", gradient && "md:not-sr-only")}>{previousLabel}</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top" className="max-md:hidden">{previousLabel}</TooltipContent>
          </Tooltip>
          {isLastPoint && !hunt && continueTo
            ? <Button asChild className={cn(nextClass, "pointer-events-auto h-auto min-h-12 whitespace-normal py-2.5 text-center leading-tight md:min-h-11", gradient && "md:min-w-[380px] md:bg-neutral-900/70 md:text-white md:uppercase md:tracking-wider md:backdrop-blur-md md:hover:bg-neutral-800/85")}>
              <a href={continueTo.url} target={continueTarget(continueTo.url)} title={continueTo.label} onClick={() => onContinue?.(continueTo.url)}>
                <span>{continueTo.label}</span>
                <ChevronRight aria-hidden="true" className="size-5" />
              </a>
            </Button>
            : <Button type="button" aria-label={nextLabel} onClick={onNext} disabled={state.navigating || locked}
              className={cn(nextClass, "pointer-events-auto", gradient && "md:h-[52px] md:min-w-[380px] md:bg-neutral-900/70 md:font-bold md:uppercase md:tracking-wider md:text-white md:backdrop-blur-md md:hover:bg-neutral-800/85 md:[&_svg]:hidden")}>
              <span>{nextLabel}</span>
              {isLastPoint ? <Footprints aria-hidden="true" className="size-5" /> : <ChevronRight aria-hidden="true" className="size-5" />}
            </Button>}
        </nav>
      )}
    </section>
  );
}

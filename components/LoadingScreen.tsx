"use client";

import { useEffect, useState } from "react";
import { RotateCw, TriangleAlert } from "lucide-react";
import type { LoadingState } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

type Props = {
  loading: LoadingState;
  visible: boolean;
  title?: string;
  image?: string | null;
  /** The space had opened and then stopped drawing, rather than failing to open. */
  stopped?: boolean;
  onRetry?: () => void;
};

/**
 * The scene opens automatically as soon as its real assets are ready. Until then: the space's
 * photograph, blurred, behind its title, a drawing of a cube and real progress. When it is
 * ready the sheet fades away rather than vanishing.
 */
export default function LoadingScreen({ loading, visible, title, image, stopped, onRetry }: Props) {
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const [imageReady, setImageReady] = useState(false);
  // Kept a moment after the space is ready, to fade out.
  const [mounted, setMounted] = useState(visible);
  useEffect(() => {
    if (visible) { setMounted(true); return; }
    const timer = setTimeout(() => setMounted(false), 450);
    return () => clearTimeout(timer);
  }, [visible]);
  if (!mounted) return null;
  const progress = Number.isFinite(loading.progress) ? Math.round(Math.max(0, Math.min(1, loading.progress)) * 100) : 0;
  const status = loading.error ? (stopped ? "The view stopped" : "Unable to open space") : progress === 100 ? "Opening space" : "Loading space";

  return (
    <div aria-hidden={!visible || undefined} className={cn(
      "dark absolute inset-0 z-40 isolate grid place-items-center overflow-auto bg-neutral-950 px-8 py-[max(48px,env(safe-area-inset-top))] text-neutral-50 transition-opacity duration-[450ms] ease-out",
      visible ? "opacity-100" : "pointer-events-none opacity-0"
    )}>
      <div className="absolute inset-0 -z-10 overflow-hidden" aria-hidden="true">
        {image && image !== failedImage && <img
          src={image}
          alt=""
          fetchPriority="high"
          loading="eager"
          decoding="async"
          onLoad={() => setImageReady(true)}
          onError={() => setFailedImage(image)}
          className={cn("absolute -inset-10 size-[calc(100%+80px)] max-w-none object-cover blur-2xl transition-all duration-1000",
            imageReady ? "scale-100 opacity-80" : "scale-105 opacity-0", !visible && "scale-110")}
        />}
        <div className="absolute inset-0 bg-neutral-950/65" />
        <div className="absolute inset-0 bg-[radial-gradient(rgb(255_255_255/0.07)_1px,transparent_1px)] bg-[size:22px_22px] [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_80%)]" />
      </div>
      <div className={cn("w-full max-w-[420px] transition-all duration-500", visible ? "translate-y-0 scale-100" : "-translate-y-2 scale-[0.98]")}>
        <svg className="mx-auto mb-8 block h-[116px] w-[128px] animate-in fade-in zoom-in-90 duration-700 sm:h-[144px] sm:w-[160px]" viewBox="0 0 160 144" fill="none" aria-hidden="true" focusable="false">
          <path className="stroke-white/15" strokeWidth="1" d="M80 0V144 M0 72H160 M8 112L152 32 M8 32L152 112 M34 20V124 M126 20V124" />
          <path className="stroke-white/35" strokeWidth="1" strokeDasharray="3 5" d="M34 98L80 72L126 98 M80 72V20" />
          <path className="stroke-white/80 [stroke-dasharray:420] motion-safe:animate-[draw_1.6s_ease-out_both]" strokeWidth="1.25" strokeLinejoin="round" d="M80 20L126 46V98L80 124L34 98V46Z M34 46L80 72L126 46 M80 72V124" />
          <style>{"@keyframes draw{from{stroke-dashoffset:420}to{stroke-dashoffset:0}}"}</style>
        </svg>
        {title && <p className="mb-8 text-balance text-center text-2xl font-semibold tracking-tight [overflow-wrap:anywhere] animate-in fade-in slide-in-from-bottom-2 duration-700 sm:text-3xl">{title}</p>}
        <div className="flex items-baseline justify-between gap-4 text-sm">
          <span role={loading.error ? "alert" : "status"} className={cn("inline-flex items-center gap-2 font-medium", loading.error ? "text-red-300" : "text-neutral-200")}>
            {loading.error && <TriangleAlert className="size-4" aria-hidden="true" />}{status}
          </span>
          {!loading.error && <span className="font-mono text-xs tabular-nums text-neutral-400" aria-hidden="true">{progress}%</span>}
        </div>
        {loading.error ? <>
          <p className="mt-3 text-sm leading-relaxed text-neutral-400 [overflow-wrap:anywhere]">{loading.error}</p>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <Button type="button" onClick={onRetry ?? (() => window.location.reload())} className="group/retry rounded-full bg-white px-5 text-neutral-950 hover:bg-neutral-200">
              <RotateCw aria-hidden="true" className="transition-transform duration-500 group-hover/retry:rotate-180" />Retry
            </Button>
            <Button asChild variant="ghost" className="rounded-full text-neutral-200 hover:bg-white/10 hover:text-white dark:hover:bg-white/10"><a href="/">All spaces</a></Button>
          </div>
        </> : <div role="progressbar" aria-label="Loading space" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} className="mt-3">
          <div className="relative h-1 overflow-hidden rounded-full bg-white/15">
            <div className="h-full rounded-full bg-white transition-[width] duration-300 ease-out" style={{ width: `${progress}%` }} />
            {/* A light that keeps crossing the track, so a slow connection never looks stalled while a file is still coming. */}
            <div className="absolute inset-y-0 left-0 w-1/4 bg-gradient-to-r from-transparent via-white/60 to-transparent animate-shimmer" aria-hidden="true" />
          </div>
        </div>}
      </div>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { Spinner } from "@/components/ui/spinner";

/** A quiet status over the existing view; quick cached loads never flash a spinner. */
export default function ViewLoadingIndicator({ busy }: { busy: boolean }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!busy) { setShown(false); return; }
    const timer = setTimeout(() => setShown(true), 220);
    return () => clearTimeout(timer);
  }, [busy]);
  if (!busy || !shown) return null;
  return <div role="status" aria-live="polite"
    className="viewer-glass pointer-events-none absolute left-1/2 top-[calc(120px+env(safe-area-inset-top))] z-[25] flex max-w-[calc(100%-32px)] -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full py-1.5 pr-3.5 pl-2.5 text-xs font-medium text-neutral-100 animate-in fade-in slide-in-from-top-2 duration-300 md:top-[calc(88px+env(safe-area-inset-top))]">
    <Spinner className="size-3.5 text-sky-300" />
    <span>Loading next view</span>
  </div>;
}

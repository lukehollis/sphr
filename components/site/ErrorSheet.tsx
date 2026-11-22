import type { ReactNode } from "react";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";

/** Missing pages and failures: one centered message with its code and the ways onward. */
export default function ErrorSheet({ code, title, text, children }: { code: string; title: string; text: string; children: ReactNode }) {
  return <div className="fixed inset-0 grid place-items-center overflow-y-auto bg-background p-6">
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(var(--border)_1px,transparent_1px)] bg-[size:20px_20px] [mask-image:radial-gradient(ellipse_at_center,black_20%,transparent_70%)]" />
    <Empty className="relative max-w-md animate-rise border bg-background/80 shadow-sm backdrop-blur">
      <EmptyHeader>
        <EmptyMedia variant="icon" className="font-mono text-xs font-semibold">{code}</EmptyMedia>
        <EmptyTitle className="text-xl">{title}</EmptyTitle>
        <EmptyDescription>{text}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent className="flex-row flex-wrap justify-center">{children}</EmptyContent>
    </Empty>
  </div>;
}

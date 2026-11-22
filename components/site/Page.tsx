import { Fragment, type ComponentProps, type ReactNode } from "react";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { cn } from "@/lib/utils";

/**
 * The frame of every page outside the viewer. The document itself never scrolls (the viewer fills
 * it), so the shell is a fixed, scrolling, light surface; the header inside it sticks to the top.
 */
export function SiteShell({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("site-shell fixed inset-0 overflow-y-auto overscroll-contain bg-background text-base text-foreground [scrollbar-gutter:stable]", className)}>
    <div className="flex min-h-full flex-col">{children}</div>
  </div>;
}

/** The page's content column, as wide as spacery.dev's pages. */
export function SiteMain({ children, className, wide = false, ...props }: ComponentProps<"main"> & { wide?: boolean }) {
  return <main {...props} className={cn("mx-auto w-full flex-1 px-4 pt-10 pb-20 sm:px-6 lg:pt-14", wide ? "max-w-7xl" : "max-w-6xl", className)}>{children}</main>;
}

export type Crumb = { href?: string; label: ReactNode };

/** Where a page sits ("Your spaces › Team"), as spacery.dev's breadcrumbs. The last crumb is the page itself. */
export function Crumbs({ items, className }: { items: Crumb[]; className?: string }) {
  return <Breadcrumb className={cn("animate-rise", className)}>
    <BreadcrumbList>
      {items.map((item, index) => <Fragment key={index}>
        {index > 0 && <BreadcrumbSeparator />}
        <BreadcrumbItem className="min-w-0">
          {item.href && index < items.length - 1
            ? <BreadcrumbLink href={item.href}>{item.label}</BreadcrumbLink>
            : <BreadcrumbPage className="truncate">{item.label}</BreadcrumbPage>}
        </BreadcrumbItem>
      </Fragment>)}
    </BreadcrumbList>
  </Breadcrumb>;
}

/**
 * A page's title block as on spacery.dev: breadcrumbs or a small eyebrow, a large bold title, a lede, and
 * the page's actions under it (the main one in red).
 */
export function PageHeader({ eyebrow, crumbs, title, description, actions, className }:
  { eyebrow?: ReactNode; crumbs?: Crumb[]; title: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string }) {
  return <div className={cn("mb-10 flex flex-col animate-rise", className)}>
    {crumbs && <Crumbs items={crumbs} className="mb-6" />}
    {eyebrow && <div className="mb-3 text-muted-foreground">{eyebrow}</div>}
    <h1 className="max-w-4xl text-4xl font-bold tracking-tight text-balance break-words text-foreground sm:text-5xl">{title}</h1>
    {description && <p className="mt-4 max-w-3xl text-lg leading-relaxed text-pretty text-muted-foreground sm:text-xl">{description}</p>}
    {actions && <div className="mt-7 flex flex-wrap items-center gap-3">{actions}</div>}
  </div>;
}

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpDown, Route, SearchX, Search, X } from "lucide-react";
import type { SceneListing } from "@/lib/scene-types";
import SiteHeader from "./site/SiteHeader";
import { SiteFooter } from "./site/Chrome";
import { SiteMain, SiteShell } from "./site/Page";
import { AspectRatio } from "@/components/ui/aspect-ratio";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Kbd } from "@/components/ui/kbd";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

const isGuided = (scene: SceneListing) => scene.hasGuidedTour ?? scene.legacy?.kind === "tour";

const kinds = [["all", "All"], ["guided", "Guided tours"], ["spaces", "Spaces"]] as const;
const sorts = [["recent", "Recently added"], ["title", "Title A–Z"], ["locations", "Most locations"]] as const;

/** A card's photograph: a skeleton until it arrives, the title's first letter if it never does. */
function SceneThumbnail({ scene }: { scene: SceneListing }) {
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const image = useRef<HTMLImageElement>(null);
  // Images the server rendered can finish before the page hydrates, when their events are already gone.
  useEffect(() => {
    const element = image.current;
    if (element?.complete) setState(element.naturalWidth ? "ready" : "failed");
  }, []);
  if (state === "failed") return <span className="grid size-full place-items-center bg-muted text-5xl font-semibold text-muted-foreground/40" aria-hidden="true">
    {scene.title.slice(0, 1)}
  </span>;
  return <>
    {state === "loading" && <Skeleton className="absolute inset-0 rounded-none" />}
    <img ref={image} src={scene.thumbnail} alt="" loading="lazy" decoding="async" width={960} height={640}
      onLoad={() => setState("ready")} onError={() => setState("failed")}
      className="relative size-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]" />
  </>;
}

export default function SceneLibrary({ scenes, showAdminLink = false, brand, accounts = false }: { scenes: SceneListing[]; showAdminLink?: boolean; brand: string;
  /** Customer accounts are on: the header offers Log in, Sign up and Upload a capture. */ accounts?: boolean }) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("recent");
  const [kind, setKind] = useState("all");
  const search = useRef<HTMLInputElement>(null);
  const filtered = useMemo(() => {
    const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    return scenes.filter(scene => (kind === "all" || isGuided(scene) === (kind === "guided"))
      && terms.every(term => `${scene.title} ${scene.sceneId} ${scene.titleSlug}`.toLocaleLowerCase().includes(term)))
      .sort((a, b) => sort === "title" ? a.title.localeCompare(b.title)
        : sort === "locations" ? b.nodeCount - a.nodeCount || a.title.localeCompare(b.title)
        : b.createdAt.localeCompare(a.createdAt) || a.title.localeCompare(b.title));
  }, [scenes, query, sort, kind]);

  // "/" jumps to the search box from anywhere on the page, as on ui.shadcn.com.
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=true], [role=listbox]")) return;
      event.preventDefault();
      search.current?.focus();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const clear = () => { setQuery(""); search.current?.focus(); };

  return <SiteShell>
    <SiteHeader brand={brand} home="/" nav={showAdminLink ? [{ href: "/", label: "Collection", current: true }, { href: "/admin", label: "Manage spaces" }] : []}
      signOut={showAdminLink ? "admin" : undefined} signIn={accounts} upload={accounts ? undefined : false} />
    <SiteMain wide className="pt-6 lg:pt-8" aria-label="Spaces">
      <h1 className="sr-only">Spaces</h1>
      <div className="mb-8 flex animate-rise flex-col gap-3 md:flex-row md:items-center md:justify-between" role="search" aria-label="Filter collection">
        <ToggleGroup type="single" value={kind} onValueChange={value => { if (value) setKind(value); }} spacing={1} aria-label="Collection type"
          className="h-9 w-full rounded-lg bg-muted p-[3px] md:w-fit">
          {kinds.map(([value, label]) => <ToggleGroupItem key={value} value={value}
            className="h-full flex-1 rounded-md px-3 text-muted-foreground transition-all duration-200 hover:bg-transparent hover:text-foreground data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-sm md:flex-none">
            {label}
          </ToggleGroupItem>)}
        </ToggleGroup>
        <div className="flex w-full flex-wrap items-center gap-2 md:w-auto md:flex-nowrap">
          <Label htmlFor="space-search" className="sr-only">Search spaces</Label>
          <InputGroup className="min-w-44 flex-1 bg-background md:w-72 md:flex-none lg:w-80">
            <InputGroupAddon><Search aria-hidden="true" /></InputGroupAddon>
            <InputGroupInput ref={search} id="space-search" type="search" placeholder="Title or scene ID" value={query} autoComplete="off"
              onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === "Escape" && query) { event.preventDefault(); setQuery(""); } }}
              className="[&::-webkit-search-cancel-button]:appearance-none" />
            <InputGroupAddon align="inline-end">
              {query ? <Tooltip>
                <TooltipTrigger asChild>
                  <InputGroupButton size="icon-xs" aria-label="Clear search" onClick={clear} className="animate-in fade-in zoom-in-75 duration-150">
                    <X aria-hidden="true" />
                  </InputGroupButton>
                </TooltipTrigger>
                <TooltipContent>Clear search</TooltipContent>
              </Tooltip> : <Kbd className="hidden sm:inline-flex" aria-hidden="true">/</Kbd>}
            </InputGroupAddon>
          </InputGroup>
          <Label htmlFor="space-sort" className="sr-only">Sort by</Label>
          <Select value={sort} onValueChange={setSort}>
            <SelectTrigger id="space-sort" className="w-auto grow bg-background min-[360px]:grow-0 sm:w-44">
              <ArrowUpDown aria-hidden="true" className="hidden sm:block" />
              <SelectValue>{sorts.find(([value]) => value === sort)?.[1]}</SelectValue>
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              {sorts.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>
      <p className="sr-only" role="status">{filtered.length} {filtered.length === 1 ? "space" : "spaces"} found</p>
      <section className="grid grid-cols-1 gap-x-5 gap-y-8 min-[520px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-label="Available spaces">
        {filtered.map((scene, index) => <a key={scene.sceneId} href={scene.scenePath} aria-label={`Explore ${scene.title}`}
          className="group flex min-w-0 animate-rise flex-col gap-3 rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-offset-4 focus-visible:ring-offset-background"
          style={{ animationDelay: `${Math.min(index, 12) * 35}ms` }}>
          <div className="relative overflow-hidden rounded-xl border bg-muted shadow-xs transition-[transform,box-shadow] duration-200 ease-out group-hover:-translate-y-0.5 group-hover:shadow-md group-active:translate-y-0 group-active:scale-[0.99]">
            <AspectRatio ratio={3 / 2}><SceneThumbnail scene={scene} /></AspectRatio>
            {isGuided(scene) && <Badge variant="outline" className="absolute top-2.5 left-2.5 gap-1 border-transparent bg-background/90 text-foreground shadow-sm backdrop-blur-sm">
              <Route aria-hidden="true" />Guided tour
            </Badge>}
          </div>
          <h3 className="line-clamp-2 px-0.5 text-sm leading-snug font-medium text-foreground decoration-foreground/30 underline-offset-4 [overflow-wrap:anywhere] group-hover:underline">{scene.title}</h3>
        </a>)}
      </section>
      {!filtered.length && <Empty className="animate-in border fade-in zoom-in-95 duration-300">
        <EmptyHeader>
          <EmptyMedia variant="icon"><SearchX aria-hidden="true" /></EmptyMedia>
          <EmptyTitle>{scenes.length ? "No spaces found." : "No public spaces."}</EmptyTitle>
        </EmptyHeader>
        {query && <EmptyContent><Button type="button" variant="outline" size="sm" onClick={clear}>Clear search</Button></EmptyContent>}
      </Empty>}
    </SiteMain>
    <SiteFooter brand={brand} note={<>© {new Date().getFullYear()} <a href="https://mused.com/" className="transition-colors hover:text-foreground">mused.com</a></>} />
  </SiteShell>;
}

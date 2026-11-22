"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, CircleAlert, CircleCheck, MailWarning, Plus, Route, Search, SearchX, Telescope, X } from "lucide-react";
import { accountRequest } from "./AccountAuth";
import { accountNav, legalLinks } from "./AccountDashboard";
import SiteHeader from "./site/SiteHeader";
import { SectionHeader, SiteFooter } from "./site/Chrome";
import { PageHeader, SiteMain, SiteShell } from "./site/Page";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AspectRatio } from "@/components/ui/aspect-ratio";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { AccountView } from "@/lib/server/customer-spaces";
import type { PickerSpace } from "@/lib/server/user-tours";

type Kind = "tour" | "hunt";

function describe(space: PickerSpace) {
  return space.nodeCount > 1 ? `${space.nodeCount} places to stand` : space.nodeCount === 1 ? "One 360 view" : "3D capture";
}

function SpaceChoice({ space, busy, onChoose, index }: { space: PickerSpace; busy: string | null; onChoose: (sceneId: string) => void; index: number }) {
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const element = image.current;
    if (element?.complete) setState(element.naturalWidth ? "ready" : "failed");
  }, []);
  const opening = busy === space.sceneId;
  return <button type="button" disabled={busy !== null} aria-busy={opening} onClick={() => onChoose(space.sceneId)}
    className={cn("group flex min-w-0 animate-rise flex-col gap-3 rounded-xl text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-offset-4 focus-visible:ring-offset-background disabled:cursor-default",
      busy !== null && !opening && "opacity-50 transition-opacity")}
    style={{ animationDelay: `${Math.min(index, 12) * 35}ms` }}>
    <span className={cn("relative block overflow-hidden rounded-xl border bg-muted shadow-xs transition-[transform,box-shadow] duration-200 ease-out",
      busy === null && "group-hover:-translate-y-0.5 group-hover:shadow-md group-active:scale-[0.99]", opening && "ring-2 ring-primary ring-offset-2 ring-offset-background")}>
      <AspectRatio ratio={3 / 2}>
        {state === "failed" ? <span className="grid size-full place-items-center text-5xl font-semibold text-muted-foreground/40" aria-hidden="true">{space.title.slice(0, 1)}</span> : <>
          {state === "loading" && <Skeleton className="absolute inset-0 rounded-none" />}
          <img ref={image} src={space.thumbnail} alt="" loading="lazy" decoding="async" width={960} height={640} onLoad={() => setState("ready")} onError={() => setState("failed")}
            className={cn("relative size-full object-cover transition-transform duration-500 ease-out", busy === null && "group-hover:scale-[1.03]")} />
        </>}
      </AspectRatio>
      {opening && <span className="absolute inset-0 grid place-items-center bg-background/40 backdrop-blur-[2px] animate-in fade-in duration-200">
        <Badge variant="outline" className="gap-1.5 border-transparent bg-background/95 px-2.5 py-1 shadow-sm"><Spinner aria-hidden="true" className="size-3" />Opening the builder</Badge>
      </span>}
    </span>
    <span className="grid gap-0.5 px-0.5">
      <span className="line-clamp-2 text-sm leading-snug font-medium [overflow-wrap:anywhere] underline-offset-4 group-enabled:group-hover:underline">{space.title}</span>
      <span className="text-xs text-muted-foreground">{describe(space)}</span>
    </span>
  </button>;
}

const grid = "grid grid-cols-1 gap-x-5 gap-y-8 min-[520px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4";

/** Choose what to make and the space to build it on: one of the customer's own, or one of Spacery's. */
export default function TourSpacePicker({ brand, account, own, spacery, chosen, kind: initialKind, paid = false, autoStart = false, agentsUrl }:
  { brand: string; account: AccountView; own: PickerSpace[]; spacery: PickerSpace[]; chosen: PickerSpace | null; kind: Kind;
    /** Back from choosing a plan. */ paid?: boolean;
    /** Automatically open the builder when arriving from a space's "Make a scavenger hunt here" CTA. */ autoStart?: boolean;
    /** Where customers learn to connect their own agents. */ agentsUrl?: string }) {
  const [kind, setKind] = useState<Kind>(initialKind);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [resent, setResent] = useState(false);
  const startedRef = useRef(false);
  const chosenSpace = chosen;
  const filtered = useMemo(() => {
    const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    return spacery.filter(space => terms.every(term => space.title.toLocaleLowerCase().includes(term)));
  }, [spacery, query]);

  async function create(sceneId: string, as: Kind = kind) {
    setBusy(sceneId); setError("");
    try {
      const { tour } = await accountRequest("/api/account/tours", { sceneId, kind: as, reuseEmpty: true });
      window.location.assign(tour.editor);
    } catch (failure) { setError((failure as Error).message); setBusy(null); }
  }

  async function resendVerification() {
    setError("");
    try {
      await accountRequest("/api/account/verify/resend");
      setResent(true);
    } catch (failure) { setError((failure as Error).message); }
  }

  useEffect(() => {
    if (!autoStart || !chosenSpace || startedRef.current) return;
    startedRef.current = true;
    void create(chosenSpace.sceneId, initialKind);
  }, [autoStart, chosenSpace, initialKind]);

  const opening = chosenSpace && busy === chosenSpace.sceneId;
  const arrow = <ArrowRight aria-hidden="true" className="transition-transform duration-200 group-hover/button:translate-x-0.5" />;
  const primary = (as: Kind, label: string, pending: string) => <Button type="button" className="group/button" disabled={busy !== null} onClick={() => void create(chosenSpace!.sceneId, as)}>
    {opening ? <><Spinner aria-hidden="true" />{pending}</> : <>{label}{arrow}</>}
  </Button>;
  const secondary = (as: Kind, label: string) => <Button type="button" variant="outline" disabled={busy !== null} onClick={() => void create(chosenSpace!.sceneId, as)}>{label}</Button>;

  return <SiteShell>
    <SiteHeader brand={brand} nav={accountNav(account, "spaces")} account={account.email} signOut="account" />
    <SiteMain>
      <PageHeader title="Make a tour or a scavenger hunt"
        description="Choose a space to build on. Use one of your own or any of ours, and only you can open it until you share its link." />
      <div className="empty:hidden mb-6 grid gap-3" aria-live="polite">
        {paid && !error && <Alert role="status" className="animate-in fade-in slide-in-from-top-1"><CircleCheck aria-hidden="true" className="text-success" />
          <AlertDescription className="text-foreground">You're all set. The agent can draft your tours and hunts as often as you like.</AlertDescription></Alert>}
        {error && <Alert variant="destructive" className="animate-in fade-in slide-in-from-top-1"><CircleAlert aria-hidden="true" /><AlertDescription>{error}</AlertDescription></Alert>}
      </div>
      {!account.emailVerified && <Alert className="mb-6 border-amber-500/40 bg-amber-50/60">
        <MailWarning aria-hidden="true" className="text-amber-600" />
        <AlertDescription className="flex flex-wrap items-center justify-between gap-3 text-foreground">
          <p>Confirm your email address to make tours. We sent a link to <strong className="font-medium">{account.email}</strong>, and it may be in spam or junk.</p>
          {resent
            ? <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground animate-in fade-in" role="status"><CircleCheck aria-hidden="true" className="size-4 text-success" />We sent a fresh confirmation link to {account.email}.</span>
            : <Button type="button" variant="outline" size="sm" onClick={() => void resendVerification()}>Resend confirmation email</Button>}
        </AlertDescription>
      </Alert>}

      {chosenSpace && <Card className="mb-10 animate-rise gap-0 overflow-hidden p-0 md:grid md:grid-cols-[minmax(0,360px)_minmax(0,1fr)]" role="region" aria-labelledby="chosen-title">
        <div className="relative bg-muted">
          <AspectRatio ratio={3 / 2}><img src={chosenSpace.thumbnail} alt="" width={960} height={640} className="size-full object-cover" /></AspectRatio>
        </div>
        <div className="grid content-center gap-3 p-5 sm:p-6">
          <h2 id="chosen-title" className="text-xl font-semibold tracking-tight [overflow-wrap:anywhere]">{chosenSpace.title}</h2>
          <p className="text-sm text-pretty text-muted-foreground [&_a]:font-medium [&_a]:text-foreground [&_a]:underline [&_a]:underline-offset-4">Build a guided tour or a scavenger hunt on this space. Describe it in a few words and the builder drafts every stop for you to edit{agentsUrl
            ? <>, or let <a href={agentsUrl}>your own agent</a> build it</> : null}. The space itself stays as it is.</p>
          <div className="mt-1 flex flex-wrap gap-2">
            {kind === "hunt" ? <>
              {primary("hunt", "Make a scavenger hunt", "Opening scavenger hunt builder…")}
              {secondary("tour", "Make a guided tour")}
            </> : <>
              {primary("tour", "Make a guided tour", "Opening guided tour builder…")}
              {secondary("hunt", "Make a scavenger hunt")}
            </>}
          </div>
        </div>
      </Card>}

      <div className="mb-10 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5">
        <div className="grid gap-2">
          <span className="text-sm font-medium" id="tour-kind-label">What to make</span>
          <ToggleGroup type="single" value={kind} onValueChange={value => { if (value) setKind(value as Kind); }} spacing={1} role="radiogroup" aria-labelledby="tour-kind-label"
            className="h-9 w-full rounded-lg bg-muted p-[3px] sm:w-fit">
            {([["tour", "Guided tour", Route], ["hunt", "Scavenger hunt", Telescope]] as const).map(([value, label, Icon]) => <ToggleGroupItem key={value} value={value}
              className="h-full flex-1 gap-1.5 rounded-md px-3 text-muted-foreground transition-all duration-200 hover:bg-transparent hover:text-foreground data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:shadow-sm sm:flex-none">
              <Icon aria-hidden="true" className="transition-transform duration-200 in-data-[state=on]:scale-110" />{label}
            </ToggleGroupItem>)}
          </ToggleGroup>
        </div>
        <p key={kind} className="max-w-md text-sm text-pretty text-muted-foreground animate-in fade-in slide-in-from-left-1 duration-200 sm:self-end sm:pb-2">{kind === "hunt" ? "Visitors look for things you hide, with clues, hints and a reward at the end."
          : "Visitors follow stops you write, with objects, effects and sound along the way."}</p>
      </div>

      <section className="mb-12" aria-labelledby="own-spaces">
        <SectionHeader title={<span id="own-spaces">Your spaces</span>} />
        {own.length ? <div className={grid}>{own.map((space, index) => <SpaceChoice key={space.sceneId} space={space} busy={busy} index={index} onChoose={id => void create(id)} />)}</div>
          : <Empty className="border p-6 md:p-8">
            <EmptyHeader>
              <EmptyDescription>Spaces you add show up here once they are ready.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent><Button asChild variant="outline" size="sm"><a href="/account"><Plus aria-hidden="true" />Add a space</a></Button></EmptyContent>
          </Empty>}
      </section>

      <section aria-labelledby="spacery-spaces">
        <SectionHeader title={<span id="spacery-spaces">Spacery spaces</span>} />
        <div className="mb-6" role="search" aria-label="Search Spacery spaces">
          <Label htmlFor="tour-space-search" className="sr-only">Search</Label>
          <InputGroup className="sm:max-w-sm">
            <InputGroupAddon><Search aria-hidden="true" /></InputGroupAddon>
            <InputGroupInput id="tour-space-search" type="search" placeholder="Museum, temple, garden" value={query} onChange={event => setQuery(event.target.value)}
              className="[&::-webkit-search-cancel-button]:appearance-none" />
            {query && <InputGroupAddon align="inline-end">
              <Tooltip>
                <TooltipTrigger asChild><InputGroupButton size="icon-xs" aria-label="Clear search" onClick={() => setQuery("")} className="animate-in fade-in zoom-in-75 duration-150"><X aria-hidden="true" /></InputGroupButton></TooltipTrigger>
                <TooltipContent>Clear search</TooltipContent>
              </Tooltip>
            </InputGroupAddon>}
          </InputGroup>
        </div>
        <p className="sr-only" role="status">{filtered.length} {filtered.length === 1 ? "space" : "spaces"} found</p>
        <div className={grid}>{filtered.map((space, index) => <SpaceChoice key={space.sceneId} space={space} busy={busy} index={index} onChoose={id => void create(id)} />)}</div>
        {!filtered.length && <Empty className="border p-6 md:p-8">
          <EmptyHeader>
            <EmptyMedia variant="icon">{spacery.length ? <SearchX aria-hidden="true" /> : <Telescope aria-hidden="true" />}</EmptyMedia>
            <EmptyDescription>{spacery.length ? "No spaces match that search." : "No Spacery spaces are open for building yet."}</EmptyDescription>
          </EmptyHeader>
        </Empty>}
      </section>
    </SiteMain>
    <SiteFooter brand={brand} links={legalLinks} />
  </SiteShell>;
}

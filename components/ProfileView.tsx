"use client";

import { useState, type ReactNode } from "react";
import { CalendarDays, Check, Heart, MapPin, Link as LinkIcon, Pencil, Share2, UserCheck, UserPlus } from "lucide-react";
import SiteHeader from "./site/SiteHeader";
import { ConstructionDrawing, SiteFooter, type NavItem } from "./site/Chrome";
import { SiteMain, SiteShell } from "./site/Page";
import { Feedback, legalLinks, Section, Tile, TileArt, TileBadge, TileImage, tileFrame, tileGrid, tileLift } from "./AccountDashboard";
import { accountRequest } from "./AccountAuth";
import type { SharedCapture, SharedTour } from "@/lib/server/profiles";
import { Avatar as AvatarRoot, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { cn } from "@/lib/utils";

export type ProfilePageData = {
  handle: string; name: string; bio: string | null; location: string | null; website: string | null;
  avatar: string | null; cover: string | null; joined: string; path: string;
  followers: number; following: number; tours: SharedTour[]; captures: SharedCapture[];
  viewer: { signedIn: boolean; self: boolean; following: boolean };
};

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export function Avatar({ name, src, size = "large" }: { name: string; src: string | null; size?: "large" | "small" }) {
  const large = size === "large";
  return <AvatarRoot aria-hidden="true" className={cn(large ? "size-24 ring-4 ring-background shadow-md sm:size-32" : "size-8")}>
    {src && <AvatarImage src={src} alt="" width={512} height={512} className="object-cover" />}
    <AvatarFallback className={cn("bg-foreground font-semibold text-background", large ? "text-4xl sm:text-5xl" : "text-sm")}>{name.slice(0, 1).toUpperCase()}</AvatarFallback>
  </AvatarRoot>;
}

/** Copies or shares a page's address, saying when it worked. */
export function ShareButton({ title, path, label = "Share" }: { title: string; path: string; label?: string }) {
  const [done, setDone] = useState(false);
  async function share() {
    const url = new URL(path, window.location.origin).toString();
    try {
      if (navigator.share && window.matchMedia("(pointer: coarse)").matches) await navigator.share({ title, url });
      else { await navigator.clipboard.writeText(url); setDone(true); window.setTimeout(() => setDone(false), 2000); }
    } catch { /* the visitor closed the share sheet */ }
  }
  return <Button type="button" variant="outline" className="group/button" onClick={() => void share()}>
    {done ? <Check aria-hidden="true" className="text-emerald-600 animate-pop" /> : <Share2 aria-hidden="true" className="transition-transform duration-200 group-hover/button:-rotate-12" />}
    {done ? "Link copied" : label}
  </Button>;
}

/** The wide picture at the top of a profile, or graph paper until there is one. */
export function ProfileCover({ src, children }: { src: string | null; children?: ReactNode }) {
  return <div className="relative -mx-4 aspect-[3/1] overflow-hidden border-y bg-muted sm:mx-0 sm:rounded-xl sm:border animate-in fade-in duration-500">
    {src ? <img src={src} alt="" width={2400} height={800} className="size-full object-cover" />
      : <span aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(to_right,var(--border)_1px,transparent_1px),linear-gradient(to_bottom,var(--border)_1px,transparent_1px)] bg-[size:24px_24px] [mask-image:linear-gradient(to_bottom,black,transparent_120%)]" />}
    {children}
  </div>;
}

export default function ProfileView({ brand, profile, nav, account }: { brand: string; profile: ProfilePageData; nav: NavItem[]; /** The signed-in visitor's email, for the account menu. */ account?: string }) {
  const [following, setFollowing] = useState(profile.viewer.following);
  const [followers, setFollowers] = useState(profile.followers);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function follow() {
    if (!profile.viewer.signedIn) { window.location.assign(`/account/login?next=${encodeURIComponent(profile.path)}`); return; }
    setBusy(true); setError("");
    try {
      const result = await accountRequest(`/api/follows/${profile.handle}`, {}, following ? "DELETE" : "PUT");
      setFollowing(result.following); setFollowers(result.followers);
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }

  const joined = new Date(profile.joined).toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const empty = !profile.tours.length && !profile.captures.length;
  return <SiteShell>
    <SiteHeader brand={brand} home={account ? "/account" : "/"} nav={nav} account={account} signOut={account ? "account" : undefined} />
    <SiteMain className="pt-0 sm:pt-8">
      <ProfileCover src={profile.cover} />
      <div className="relative -mt-12 flex flex-wrap items-end gap-x-5 gap-y-4 sm:-mt-14 sm:px-6">
        <div className="animate-pop"><Avatar name={profile.name} src={profile.avatar} /></div>
        <div className="min-w-0 flex-1 basis-60 pb-1 animate-rise">
          <h1 className="text-2xl font-semibold tracking-tight break-words sm:text-3xl">{profile.name}</h1>
          <p className="text-muted-foreground">@{profile.handle}</p>
        </div>
        <div className="flex w-full gap-2 pb-1 animate-rise sm:w-auto [&>*]:flex-1 sm:[&>*]:flex-none" style={{ animationDelay: "60ms" }}>
          {profile.viewer.self ? <Button asChild variant="outline"><a href="/account/profile"><Pencil aria-hidden="true" />Edit profile</a></Button>
            : <Button type="button" variant={following ? "outline" : "default"} aria-pressed={following} disabled={busy} onClick={() => void follow()} className="min-w-28 transition-all active:scale-95">
              {following ? <UserCheck aria-hidden="true" className="animate-pop" /> : <UserPlus aria-hidden="true" />}
              {following ? "Following" : "Follow"}</Button>}
          <ShareButton title={`${profile.name} on ${brand}`} path={profile.path} />
        </div>
      </div>
      <div className="mt-6 grid gap-5 sm:px-6">
        <Feedback error={error} className="mb-0" />
        {profile.bio && <p className="max-w-2xl text-base leading-7 whitespace-pre-line text-pretty animate-rise" style={{ animationDelay: "90ms" }}>{profile.bio}</p>}
        <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground animate-rise [&_svg]:size-4 [&_svg]:shrink-0" style={{ animationDelay: "120ms" }}>
          {profile.location && <li className="inline-flex items-center gap-1.5"><MapPin aria-hidden="true" />{profile.location}</li>}
          {profile.website && <li className="inline-flex min-w-0 items-center gap-1.5"><LinkIcon aria-hidden="true" /><a className="truncate font-medium text-foreground underline-offset-4 hover:underline" href={profile.website} rel="noopener nofollow ugc" target="_blank">{profile.website.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}</a></li>}
          <li className="inline-flex items-center gap-1.5"><CalendarDays aria-hidden="true" />Joined {joined}</li>
        </ul>
        <dl className="grid max-w-xl grid-cols-2 overflow-hidden rounded-xl border bg-card shadow-xs animate-rise sm:grid-cols-4" style={{ animationDelay: "150ms" }}>
          {([["Tours", profile.tours.length], ["Captures", profile.captures.length], ["Followers", followers], ["Following", profile.following]] as const).map(([label, count], index) =>
            <div key={label} className={cn("flex flex-col-reverse gap-0.5 px-4 py-3", index % 2 === 1 && "border-l", index > 1 && "border-t sm:border-t-0", index === 2 && "sm:border-l")}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="text-2xl font-semibold tracking-tight tabular-nums">{count}</dd>
            </div>)}
        </dl>
      </div>

      {profile.tours.length > 0 && <Section id="profile-tours" title="Tours">
        <div className={tileGrid}>{profile.tours.map((tour, index) => <Tile key={tour.id} index={index} title={<a href={tour.path}>{tour.title}</a>}
          media={<a className={cn(tileFrame, tileLift)} href={tour.path} aria-label={`Open ${tour.title}`}>
            {tour.thumbnail ? <TileImage src={tour.thumbnail} /> : <TileArt />}
            <TileBadge><Badge variant="outline" className="rounded-full">{tour.kind === "hunt" ? "Scavenger hunt" : "Guided tour"}</Badge></TileBadge>
          </a>}>
          <p className="flex items-center justify-between gap-3 text-sm text-muted-foreground"><span className="min-w-0 truncate">{tour.space ? `In ${tour.space}` : tour.stops ? plural(tour.stops, "stop", "stops") : null}</span>
            {tour.hearts !== null && <span className="inline-flex shrink-0 items-center gap-1 tabular-nums text-foreground" aria-label={plural(tour.hearts, "heart", "hearts")}><Heart aria-hidden="true" className="size-3.5 text-brand" fill={tour.hearts ? "currentColor" : "none"} />{tour.hearts}</span>}</p>
        </Tile>)}</div>
      </Section>}

      {profile.captures.length > 0 && <Section id="profile-captures" title="Captures">
        <div className={tileGrid}>{profile.captures.map((capture, index) => <Tile key={capture.sceneId} index={index} title={<a href={capture.path}>{capture.title}</a>}
          media={<a className={cn(tileFrame, tileLift)} href={capture.path} aria-label={`Open ${capture.title}`}><TileImage src={capture.thumbnail} /></a>} />)}</div>
      </Section>}

      {empty && <Empty className="mt-12 border bg-muted/30 animate-rise">
        <EmptyHeader className="max-w-md">
          <EmptyMedia><ConstructionDrawing className="w-36 opacity-80" /></EmptyMedia>
          <EmptyTitle><h3>{profile.viewer.self ? "Share a tour or a capture to show it here" : "Nothing shared yet"}</h3></EmptyTitle>
          <EmptyDescription>{profile.viewer.self ? "Tours you share and spaces you make public appear on your profile." : `When ${profile.name} shares a tour or a capture, it appears here.`}</EmptyDescription>
        </EmptyHeader>
      </Empty>}
    </SiteMain>
    <SiteFooter brand={brand} links={legalLinks} />
  </SiteShell>;
}

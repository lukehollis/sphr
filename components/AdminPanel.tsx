"use client";

import { useState, type FormEvent } from "react";
import { CircleAlert, Download, Globe, Layers, Lock, Pencil, Search, SearchX, X } from "lucide-react";
import { toast } from "sonner";
import type { SceneListing } from "@/lib/scene-types";
import AuthShell from "./site/AuthShell";
import { Arrow, AuthHeading, FormError, PasswordInput, SubmitButton } from "./AccountAuth";
import SiteHeader from "./site/SiteHeader";
import { SectionHeader, SiteFooter, StatusMark } from "./site/Chrome";
import { PageHeader, SiteMain, SiteShell } from "./site/Page";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AspectRatio } from "@/components/ui/aspect-ratio";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/** `builders` is whether others may build tours on the space, when the site has accounts. */
type ManagedScene = SceneListing & { public: boolean; builders?: boolean };

async function request(url: string, body?: object, method = "POST") {
  const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Unable to save. Try again.");
  return data;
}

export function AdminLogin({ returnPath = "/admin", brand }: { returnPath?: string; brand: string }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true); setError("");
    try {
      await request("/api/admin/login", { username: form.get("username"), password: form.get("password") });
      window.location.assign(returnPath);
    } catch (failure) { setError((failure as Error).message); setBusy(false); }
  }
  return <AuthShell brand={brand} home="/" admin label="Manage the collection" code="M.1">
    <AuthHeading title="Admin log in.">For the people who run this site.</AuthHeading>
    <form className="mt-7" onSubmit={submit} aria-busy={busy}>
      <FieldGroup className="gap-5">
        <Field className="gap-2">
          <FieldLabel htmlFor="username">Username</FieldLabel>
          <Input id="username" name="username" autoComplete="username" required maxLength={64} disabled={busy} />
        </Field>
        <Field className="gap-2">
          <FieldLabel htmlFor="password">Password</FieldLabel>
          <PasswordInput id="password" name="password" autoComplete="current-password" required maxLength={256} disabled={busy} />
        </Field>
        {error && <FormError>{error}</FormError>}
        <SubmitButton disabled={busy} type="submit">
          {busy ? <><span>Logging in…</span><Spinner aria-hidden="true" /></> : <>Log in<Arrow /></>}
        </SubmitButton>
      </FieldGroup>
    </form>
  </AuthShell>;
}

/** A space's photograph in the list, with its first letter when the photograph is missing. */
function Thumb({ scene }: { scene: ManagedScene }) {
  const [failed, setFailed] = useState(false);
  return <div className="w-24 shrink-0 overflow-hidden rounded-md border bg-muted sm:w-28">
    <AspectRatio ratio={3 / 2}>
      {failed ? <span className="grid size-full place-items-center text-2xl font-semibold text-muted-foreground/40" aria-hidden="true">{scene.title.slice(0, 1)}</span>
        : <img src={scene.thumbnail} alt="" loading="lazy" width={960} height={640} onError={() => setFailed(true)}
          className="size-full object-cover transition-transform duration-500 ease-out group-hover/link:scale-105" />}
    </AspectRatio>
  </div>;
}

export default function AdminPanel({ scenes: initial, brand }: { scenes: ManagedScene[]; brand: string }) {
  const [scenes, setScenes] = useState(initial);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  async function visibility(scene: ManagedScene, value: boolean) {
    if (scene.public === value) return;
    setBusy(scene.sceneId); setError("");
    try {
      await request(`/api/admin/scenes/${scene.sceneId}`, { public: value }, "PATCH");
      setScenes(items => items.map(item => item.sceneId === scene.sceneId ? { ...item, public: value } : item));
      toast.success(`${scene.title} is now ${value ? "public" : "private"}.`);
    } catch (failure) { toast.error((failure as Error).message); }
    finally { setBusy(null); }
  }
  async function building(scene: ManagedScene, value: boolean) {
    setBusy(scene.sceneId); setError("");
    try {
      await request(`/api/admin/scenes/${scene.sceneId}`, { builders: value }, "PATCH");
      setScenes(items => items.map(item => item.sceneId === scene.sceneId ? { ...item, builders: value } : item));
      toast.success(value ? `People can build tours on ${scene.title} while it is public.` : `Only you can build tours on ${scene.title} now.`);
    } catch (failure) { toast.error((failure as Error).message); }
    finally { setBusy(null); }
  }
  async function password(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const element = event.currentTarget;
    const form = new FormData(element);
    setError("");
    if (form.get("replacement") !== form.get("confirm")) { setError("New passwords do not match."); return; }
    setBusy("password");
    try {
      await request("/api/admin/password", { current: form.get("current"), replacement: form.get("replacement") });
      element.reset(); toast.success("Password changed. Other sessions have been signed out.");
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(null); }
  }
  const filtered = scenes.filter(scene => `${scene.title} ${scene.sceneId}`.toLowerCase().includes(query.toLowerCase().trim()));
  const shared = scenes.filter(scene => scene.public).length;
  const stats = [["Spaces", scenes.length, Layers], ["Public", shared, Globe], ["Private", scenes.length - shared, Lock]] as const;
  return <SiteShell>
    <SiteHeader brand={brand} home="/" nav={[{ href: "/", label: "Collection" }, { href: "/admin", label: "Manage", current: true }, { href: "/admin/analytics", label: "Analytics" }]} signOut="admin" />
    <SiteMain>
      <PageHeader crumbs={[{ href: "/", label: "Collection" }, { label: "Manage spaces" }]} title="Manage spaces"
        description="Private spaces open only while you’re signed in. Public spaces open for anyone with the link." />
      <dl className="mb-10 grid grid-cols-3 gap-3 sm:gap-4">
        {stats.map(([label, value, Icon], index) => <Card key={label} className="animate-rise gap-1 px-4 py-4 sm:px-6 sm:py-5" style={{ animationDelay: `${60 + index * 50}ms` }}>
          <dt className="flex items-center justify-between gap-2 text-sm text-muted-foreground">{label}<Icon aria-hidden="true" className="hidden size-4 sm:block" /></dt>
          <dd className="text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">{value}</dd>
        </Card>)}
      </dl>

      <section className="mb-12" aria-labelledby="managed-spaces">
        <SectionHeader title={<span id="managed-spaces">Spaces</span>} code="1.0">
          {filtered.length !== scenes.length && <Badge variant="secondary" className="tabular-nums">{filtered.length} of {scenes.length}</Badge>}
        </SectionHeader>
        <div className="mb-4">
          <Label htmlFor="admin-search" className="sr-only">Search spaces</Label>
          <InputGroup className="sm:max-w-sm">
            <InputGroupAddon><Search aria-hidden="true" /></InputGroupAddon>
            <InputGroupInput id="admin-search" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Title or scene ID"
              className="[&::-webkit-search-cancel-button]:appearance-none" />
            {query && <InputGroupAddon align="inline-end">
              <Tooltip>
                <TooltipTrigger asChild><InputGroupButton size="icon-xs" aria-label="Clear search" onClick={() => setQuery("")} className="animate-in fade-in zoom-in-75 duration-150"><X aria-hidden="true" /></InputGroupButton></TooltipTrigger>
                <TooltipContent>Clear search</TooltipContent>
              </Tooltip>
            </InputGroupAddon>}
          </InputGroup>
        </div>
        {filtered.length ? <Card className="gap-0 overflow-hidden py-0">
          <ul className="divide-y" aria-labelledby="managed-spaces">{filtered.map((scene, index) => {
            const saving = busy === scene.sceneId;
            return <li key={scene.sceneId} className="flex animate-rise flex-wrap items-center gap-x-4 gap-y-3 p-3 transition-colors hover:bg-muted/40 sm:p-4"
              style={{ animationDelay: `${Math.min(index, 10) * 30}ms` }}>
              <a className="group/link flex min-w-0 flex-[1_1_260px] items-center gap-4 rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                href={scene.scenePath} aria-label={`Open ${scene.title}`}>
                <Thumb scene={scene} />
                <div className="grid min-w-0 gap-1">
                  <h3 className="line-clamp-2 text-sm font-medium underline-offset-4 [overflow-wrap:anywhere] group-hover/link:underline">{scene.title}</h3>
                  <span className="font-mono text-xs text-muted-foreground">{scene.sceneId}</span>
                  <StatusMark status={scene.public ? "public" : "private"} className="mt-0.5" />
                </div>
              </a>
              <div className="flex w-full items-center gap-2 sm:ml-auto sm:w-auto">
                {saving && <Spinner aria-hidden="true" className="text-muted-foreground" />}
                <Select value={scene.public ? "public" : "private"} disabled={Boolean(busy)} onValueChange={value => void visibility(scene, value === "public")}>
                  <SelectTrigger size="sm" className="flex-1 sm:w-32 sm:flex-none" aria-label={`Visibility for ${scene.title}`}>
                    <SelectValue>{scene.public ? <><Globe aria-hidden="true" />Public</> : <><Lock aria-hidden="true" />Private</>}</SelectValue>
                  </SelectTrigger>
                  <SelectContent position="popper" align="end">
                    <SelectItem value="private"><Lock aria-hidden="true" />Private</SelectItem>
                    <SelectItem value="public"><Globe aria-hidden="true" />Public</SelectItem>
                  </SelectContent>
                </Select>
                <Button asChild variant="outline" size="sm">
                  <a href={`/admin/scenes/${scene.sceneId}`}><Pencil aria-hidden="true" />Edit space</a>
                </Button>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button asChild variant="outline" size="icon-sm">
                      <a href={`/api/admin/scenes/${scene.sceneId}/download`} download aria-label={`Download everything in ${scene.title}`}><Download aria-hidden="true" /></a>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Download everything</TooltipContent>
                </Tooltip>
              </div>
              {scene.builders !== undefined && <div className={cn("flex basis-full items-center gap-2 sm:pl-32", busy && "opacity-60")}>
                <Checkbox id={`builders-${scene.sceneId}`} checked={scene.builders} disabled={Boolean(busy)}
                  onCheckedChange={checked => void building(scene, checked === true)} />
                <Label htmlFor={`builders-${scene.sceneId}`} className="text-xs font-normal text-muted-foreground">Others can build tours on it</Label>
              </div>}
            </li>;
          })}</ul>
        </Card> : <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon"><SearchX aria-hidden="true" /></EmptyMedia>
            <EmptyTitle>No spaces found.</EmptyTitle>
          </EmptyHeader>
        </Empty>}
      </section>

      <section aria-labelledby="admin-password">
        <SectionHeader title={<span id="admin-password">Password</span>} code="2.0" />
        <Card className="py-5 sm:py-6">
          <CardContent className="px-5 sm:px-6">
            <form className="grid items-end gap-4 md:grid-cols-[repeat(3,minmax(0,1fr))_auto]" onSubmit={password}>
              <Field>
                <FieldLabel htmlFor="current-password">Current password</FieldLabel>
                <Input id="current-password" name="current" type="password" autoComplete="current-password" required maxLength={256} />
              </Field>
              <Field>
                <FieldLabel htmlFor="new-password">New password</FieldLabel>
                <Input id="new-password" name="replacement" type="password" autoComplete="new-password" minLength={8} maxLength={256} required />
              </Field>
              <Field>
                <FieldLabel htmlFor="confirm-password">Confirm password</FieldLabel>
                <Input id="confirm-password" name="confirm" type="password" autoComplete="new-password" minLength={8} maxLength={256} required />
              </Field>
              <Button variant="outline" type="submit" disabled={Boolean(busy)}>{busy === "password" ? <><Spinner aria-hidden="true" />Saving…</> : "Save password"}</Button>
            </form>
            {error && <Alert variant="destructive" className="mt-4 animate-in fade-in slide-in-from-top-1"><CircleAlert aria-hidden="true" /><AlertDescription>{error}</AlertDescription></Alert>}
            <p className="mt-4 text-sm text-muted-foreground">Saving signs out every other admin session.</p>
          </CardContent>
        </Card>
      </section>
    </SiteMain>
    <SiteFooter brand={brand} />
  </SiteShell>;
}

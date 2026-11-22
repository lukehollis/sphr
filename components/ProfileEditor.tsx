"use client";

import { useRef, useState, type FormEvent } from "react";
import { Camera, ExternalLink, ImagePlus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import SiteHeader from "./site/SiteHeader";
import { SiteFooter, type NavItem } from "./site/Chrome";
import { PageHeader, SiteMain, SiteShell } from "./site/Page";
import { Feedback, legalLinks } from "./AccountDashboard";
import { accountRequest } from "./AccountAuth";
import { Avatar, ProfileCover, ShareButton } from "./ProfileView";
import type { Profile } from "@/lib/server/profiles";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

type Limits = { name: number; bio: number; location: number; website: number };

export default function ProfileEditor({ brand, nav, email, host, profile: initial, limits }:
  { brand: string; nav: NavItem[]; email: string; host: string; profile: Profile; limits: Limits }) {
  const [profile, setProfile] = useState(initial);
  const [form, setForm] = useState({ name: initial.name ?? "", handle: initial.handle, bio: initial.bio ?? "", location: initial.location ?? "", website: initial.website ?? "" });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const avatarInput = useRef<HTMLInputElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);
  const set = (key: keyof typeof form) => (event: { target: { value: string } }) => setForm(current => ({ ...current, [key]: event.target.value }));
  const dirty = form.name !== (profile.name ?? "") || form.handle !== profile.handle || form.bio !== (profile.bio ?? "")
    || form.location !== (profile.location ?? "") || form.website !== (profile.website ?? "");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("save"); setError("");
    try {
      const result = await accountRequest("/api/account/profile", form, "PATCH");
      setProfile(result.profile);
      setForm({ name: result.profile.name ?? "", handle: result.profile.handle, bio: result.profile.bio ?? "", location: result.profile.location ?? "", website: result.profile.website ?? "" });
      toast.success("Profile saved.");
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(null); }
  }

  async function upload(kind: "avatar" | "cover", file: File | undefined) {
    if (!file) return;
    setBusy(kind); setError("");
    try {
      const response = await fetch(`/api/account/profile/image?kind=${kind}`, { method: "POST", body: file, headers: { "Content-Type": file.type || "application/octet-stream" } });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Unable to upload the picture. Try again.");
      setProfile(current => ({ ...current, [kind]: result.url }));
      toast.success(kind === "avatar" ? "Profile picture updated." : "Cover updated.");
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(null); if (avatarInput.current) avatarInput.current.value = ""; if (coverInput.current) coverInput.current.value = ""; }
  }

  async function removeImage(kind: "avatar" | "cover") {
    setBusy(kind); setError("");
    try {
      const response = await fetch(`/api/account/profile/image?kind=${kind}`, { method: "DELETE" });
      if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || "Unable to remove the picture.");
      setProfile(current => ({ ...current, [kind]: null }));
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(null); }
  }

  const path = `/u/${profile.handle}`;
  const shownName = form.name.trim() || form.handle;
  const overlay = "bg-background/90 shadow-sm backdrop-blur hover:bg-background";
  return <SiteShell>
    <SiteHeader brand={brand} nav={nav} account={email} signOut="account" />
    <SiteMain>
      <PageHeader title="Your profile" actions={<>
        <Button asChild variant="ghost" className="group/button"><a href={path}>View your profile<ExternalLink aria-hidden="true" className="transition-transform group-hover/button:translate-x-0.5 group-hover/button:-translate-y-0.5" /></a></Button>
        <ShareButton title={`${shownName} on ${brand}`} path={path} label="Share profile" />
      </>} />

      <ProfileCover src={profile.cover}>
        <div className="absolute right-3 bottom-3 flex gap-2">
          <Button type="button" size="sm" variant="outline" className={overlay} disabled={Boolean(busy)} onClick={() => coverInput.current?.click()}>
            {busy === "cover" ? <Spinner aria-hidden="true" /> : <ImagePlus aria-hidden="true" />}{busy === "cover" ? "Uploading…" : profile.cover ? "Change cover" : "Add a cover"}</Button>
          {profile.cover && <Button type="button" size="sm" variant="outline" className={overlay} disabled={Boolean(busy)} onClick={() => void removeImage("cover")}><Trash2 aria-hidden="true" />Remove</Button>}
        </div>
        <input ref={coverInput} type="file" accept="image/*" hidden onChange={event => void upload("cover", event.target.files?.[0])} />
      </ProfileCover>
      <div className="relative -mt-12 flex flex-wrap items-end gap-x-5 gap-y-3 sm:-mt-14 sm:px-6">
        <div className="relative animate-pop">
          <Avatar name={shownName} src={profile.avatar} />
          <Tooltip>
            <TooltipTrigger asChild>
              <Button type="button" size="icon" className="absolute right-0.5 bottom-0.5 rounded-full shadow-md ring-[3px] ring-background transition-transform hover:scale-105 active:scale-95 sm:right-1.5 sm:bottom-1.5"
                aria-label={profile.avatar ? "Change profile picture" : "Add a profile picture"} disabled={Boolean(busy)}
                onClick={() => avatarInput.current?.click()}>{busy === "avatar" ? <Spinner aria-hidden="true" /> : <Camera aria-hidden="true" />}</Button>
            </TooltipTrigger>
            <TooltipContent>{profile.avatar ? "Change profile picture" : "Add a profile picture"}</TooltipContent>
          </Tooltip>
          <input ref={avatarInput} type="file" accept="image/*" hidden onChange={event => void upload("avatar", event.target.files?.[0])} />
        </div>
        <div className="min-w-0 flex-1 basis-60 pb-1">
          <h2 className="text-2xl font-semibold tracking-tight break-words sm:text-3xl">{shownName}</h2>
          <p className="flex flex-wrap items-center gap-x-3 text-muted-foreground">@{form.handle}
            {profile.avatar && <button type="button" className="rounded-sm text-sm text-muted-foreground underline underline-offset-4 outline-none transition-colors hover:text-destructive focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50" disabled={Boolean(busy)} onClick={() => void removeImage("avatar")}>Remove picture</button>}</p>
        </div>
      </div>
      <p className="mt-4 max-w-2xl text-sm text-muted-foreground sm:px-6">The cover is shown wide, about three times as wide as it is tall. Pictures are cropped to fit and their location data is removed.</p>

      <form onSubmit={save} className="mt-8 max-w-3xl">
        <Card className="animate-rise" style={{ animationDelay: "80ms" }}>
          <CardContent>
            <FieldGroup className="gap-6">
              <div className="grid gap-6 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="profile-name">Name</FieldLabel>
                  <Input id="profile-name" value={form.name} maxLength={limits.name} placeholder="How people see you" onChange={set("name")} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="profile-handle">Handle</FieldLabel>
                  <InputGroup>
                    <InputGroupAddon>@</InputGroupAddon>
                    <InputGroupInput id="profile-handle" value={form.handle} maxLength={30} autoCapitalize="off" spellCheck={false}
                      onChange={event => setForm(current => ({ ...current, handle: event.target.value.toLowerCase().replace(/^@/, "") }))} />
                  </InputGroup>
                  <FieldDescription className="wrap-anywhere">Your profile is at {host}/u/{form.handle || "…"}</FieldDescription>
                </Field>
              </div>
              <Field>
                <div className="flex items-baseline justify-between gap-3">
                  <FieldLabel htmlFor="profile-bio">Bio</FieldLabel>
                  <span className="text-xs tabular-nums text-muted-foreground" aria-hidden="true">{form.bio.length}/{limits.bio}</span>
                </div>
                <Textarea id="profile-bio" rows={4} className="min-h-24" value={form.bio} maxLength={limits.bio} placeholder="What you capture, where, and why" onChange={set("bio")} />
              </Field>
              <div className="grid gap-6 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="profile-location">Location</FieldLabel>
                  <Input id="profile-location" value={form.location} maxLength={limits.location} placeholder="City, country" onChange={set("location")} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="profile-website">Website</FieldLabel>
                  <Input id="profile-website" value={form.website} maxLength={limits.website} inputMode="url" placeholder="example.com" onChange={set("website")} />
                </Field>
              </div>
              <Feedback error={error} className="mb-0" />
            </FieldGroup>
          </CardContent>
          <CardFooter className="flex-wrap justify-between gap-3 border-t">
            <span className="text-sm text-muted-foreground" aria-live="polite">{dirty ? <span className="inline-flex items-center gap-2 animate-in fade-in"><span className="size-1.5 rounded-full bg-amber-500" aria-hidden="true" />Unsaved changes</span> : null}</span>
            <Button type="submit" disabled={Boolean(busy) || !dirty}>{busy === "save" ? <><Spinner aria-hidden="true" />Saving…</> : "Save profile"}</Button>
          </CardFooter>
        </Card>
      </form>
    </SiteMain>
    <SiteFooter brand={brand} links={legalLinks} />
  </SiteShell>;
}

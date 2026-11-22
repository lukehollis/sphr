"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, Building2, Check, Copy, Crown, Link2, LogOut, RefreshCw, Shield, User, UserMinus, Users } from "lucide-react";
import { toast } from "sonner";
import SiteHeader from "./site/SiteHeader";
import { RefCode, SiteFooter } from "./site/Chrome";
import { PageHeader, SiteMain, SiteShell } from "./site/Page";
import { accountNav, Callout, ConfirmAction, Feedback, legalLinks, openPortal } from "./AccountDashboard";
import { accountRequest } from "./AccountAuth";
import type { Team, TeamRole } from "@/lib/server/accounts-store";
import type { AccountView } from "@/lib/server/customer-spaces";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemSeparator, ItemTitle } from "@/components/ui/item";
import { Progress } from "@/components/ui/progress";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

function shortDate(value: string) {
  return new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function extractJoinCode(value: string) {
  return value.trim().replace(/^.*\/account\/join\//i, "").replace(/[/?#].*$/, "").trim().toLowerCase();
}

const arrow = <ArrowRight aria-hidden="true" className="transition-transform duration-200 group-hover/button:translate-x-0.5" />;

/** A card for one part of the team page, with its title, a line under it and a reference code on the right. */
function Panel({ id, code, title, description, children, className, delay = 0 }:
  { id: string; code: string; title: ReactNode; description?: ReactNode; children: ReactNode; className?: string; delay?: number }) {
  return <section aria-labelledby={id} className={cn("animate-rise", className)} style={{ animationDelay: `${delay}ms` }}>
    <Card className="h-full">
      <CardHeader>
        <CardTitle><h2 id={id} className="text-base font-semibold">{title}</h2></CardTitle>
        {description && <CardDescription className="text-pretty">{description}</CardDescription>}
        <CardAction><RefCode>{code}</RefCode></CardAction>
      </CardHeader>
      {children}
    </Card>
  </section>;
}

/** The label of a button that is working: a spinner and what it is doing. */
const working = (label: string) => <><Spinner aria-hidden="true" />{label}</>;

export default function TeamPage({
  brand,
  origin,
  userId,
  account: initialAccount,
  team: initialTeam,
  role: initialRole,
  operator,
  allTeams: initialAllTeams = [],
}: {
  brand: string;
  origin: string;
  userId: string;
  account: AccountView;
  team: Team | null;
  role: TeamRole | null;
  operator: boolean;
  allTeams?: Team[];
}) {
  const [account, setAccount] = useState(initialAccount);
  const [team, setTeam] = useState<Team | null>(initialTeam);
  const [role, setRole] = useState<TeamRole | null>(initialRole);
  const [allTeams, setAllTeams] = useState<Team[]>(initialAllTeams);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const [createForm, setCreateForm] = useState({ name: "", joinDomain: "" });
  const [joinCodeInput, setJoinCodeInput] = useState("");
  const [settingsForm, setSettingsForm] = useState({
    name: initialTeam?.name ?? "",
    joinDomain: initialTeam?.joinDomain ?? "",
  });
  const [provisionForm, setProvisionForm] = useState({
    name: "",
    ownerEmail: "",
    joinDomain: "",
    planName: "Enterprise",
    planSpaces: "200",
  });

  function syncSettings(next: Team | null) {
    setTeam(next);
    if (next) {
      setSettingsForm({ name: next.name, joinDomain: next.joinDomain ?? "" });
    }
  }

  async function copyJoinLink(code: string) {
    const url = `${origin}/account/join/${code}`;
    await navigator.clipboard.writeText(url);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(current => (current === code ? null : current)), 2200);
  }

  async function handleCreateTeam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("create"); setError(""); setMessage("");
    try {
      const result = await accountRequest("/api/account/team", {
        name: createForm.name,
        joinDomain: createForm.joinDomain.trim() || null,
      });
      setAccount(result.account);
      syncSettings(result.team);
      setRole(result.role);
      if (result.allTeams) setAllTeams(result.allTeams);
      toast.success(`Created ${result.team.name}. Share the invite link below with your team.`);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function handleJoinTeam(code: string) {
    const normalized = extractJoinCode(code);
    if (!normalized) {
      setError("Enter a team invite link or code.");
      return;
    }
    setBusy("join"); setError(""); setMessage("");
    try {
      const result = await accountRequest("/api/account/team/join", { code: normalized });
      setAccount(result.account);
      syncSettings(result.team);
      setRole(result.role);
      setJoinCodeInput("");
      toast.success(`You joined ${result.team.name}.`);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function handleSaveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!team) return;
    setBusy("settings"); setError(""); setMessage("");
    try {
      const result = await accountRequest("/api/account/team", {
        teamId: team.id,
        name: settingsForm.name,
        joinDomain: settingsForm.joinDomain.trim() || null,
      }, "PATCH");
      setAccount(result.account);
      syncSettings(result.team);
      if (result.allTeams) setAllTeams(result.allTeams);
      toast.success("Team settings saved.");
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(null);
    }
  }

  /** Asked first in a dialog: the previous link stops working. */
  async function handleResetLink() {
    if (!team) return;
    setBusy("reset-link"); setError(""); setMessage("");
    try {
      const result = await accountRequest("/api/account/team", {
        teamId: team.id,
        regenerateJoinCode: true,
      }, "PATCH");
      setAccount(result.account);
      syncSettings(result.team);
      if (result.allTeams) setAllTeams(result.allTeams);
      toast.success("Invite link reset.");
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(null);
    }
  }

  /** Asked first in a dialog. */
  async function handleMakeOwner(targetUserId: string, email: string) {
    if (!team) return;
    setBusy(`owner:${targetUserId}`); setError(""); setMessage("");
    try {
      const result = await accountRequest(`/api/account/team/members/${targetUserId}`, {
        teamId: team.id,
        role: "owner",
      }, "PATCH");
      setAccount(result.account);
      syncSettings(result.team);
      setRole(result.role);
      toast.success(`${email} is now the team owner.`);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(null);
    }
  }

  /** Asked first in a dialog. */
  async function handleRemoveMember(targetUserId: string, label: string) {
    const isSelf = targetUserId === userId;
    if (!team) return;
    setBusy(`remove:${targetUserId}`); setError(""); setMessage("");
    try {
      const result = isSelf
        ? await accountRequest("/api/account/team", {}, "DELETE")
        : await accountRequest(`/api/account/team/members/${targetUserId}`, { teamId: team.id }, "DELETE");
      setAccount(result.account);
      syncSettings(result.team);
      setRole(result.role);
      if (result.allTeams) setAllTeams(result.allTeams);
      toast.success(isSelf ? "You left the team." : `Removed ${label} from ${team.name}.`);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function handleProvisionEnterprise(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("provision"); setError(""); setMessage("");
    try {
      const result = await accountRequest("/api/account/team", {
        provision: true,
        name: provisionForm.name,
        ownerEmail: provisionForm.ownerEmail.trim() || undefined,
        joinDomain: provisionForm.joinDomain.trim() || null,
        planName: provisionForm.planName.trim() || "Enterprise",
        planSpaces: provisionForm.planSpaces.trim() ? Number(provisionForm.planSpaces) : null,
      });
      setAccount(result.account);
      if (result.team) {
        syncSettings(result.team);
        setRole(result.role);
      }
      if (result.allTeams) setAllTeams(result.allTeams);
      setProvisionForm({ name: "", ownerEmail: "", joinDomain: "", planName: "Enterprise", planSpaces: "200" });
      // Kept on the page, not in a toast: the operator copies the link from it.
      setMessage(`Provisioned ${result.provisioned.name} (${origin}/account/join/${result.provisioned.joinCode}).`);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const canManageTeam = Boolean(team && (role === "owner" || operator));
  const joinUrl = team ? `${origin}/account/join/${team.joinCode}` : "";
  const settingsDirty = Boolean(team && (settingsForm.name !== team.name || settingsForm.joinDomain !== (team.joinDomain ?? "")));
  const planSpaces = account.subscription?.plan?.spaces;

  return <SiteShell>
    <SiteHeader brand={brand} nav={accountNav(account, "team")} account={account.email} signOut="account" />
    <SiteMain>
      <PageHeader crumbs={[{ href: "/account", label: "Your spaces" }, { label: "Team" }]} title={team ? team.name : "Team"}
        description={team
          ? "Everyone on your team shares spaces, guided tours, scavenger hunts, and one hosting plan."
          : "Create a team to share spaces, tours, and billing across your organization, or join an existing team with an invite link."}
        actions={team && <Badge variant={role === "owner" ? "default" : "secondary"} className="gap-1.5 rounded-full px-3 py-1 text-sm animate-pop">
          {role === "owner" ? <Crown aria-hidden="true" className="size-3.5" /> : <User aria-hidden="true" className="size-3.5" />}
          {role === "owner" ? "Team owner" : "Team member"}
        </Badge>} />

      <Feedback message={message} error={error} />

      {!team && account.matchingTeam && <Callout role="status" tone="brand" icon={<Users />} className="mb-6"
        action={<Button type="button" className="group/button" disabled={Boolean(busy)} onClick={() => void handleJoinTeam(account.matchingTeam!.joinCode)}>
          {busy === "join" ? working("Joining…") : <>{`Join ${account.matchingTeam.name}`}{arrow}</>}
        </Button>}>
        <p>Your <strong>@{account.matchingTeam.joinDomain}</strong> email address is eligible to join <strong>{account.matchingTeam.name}</strong>.</p>
      </Callout>}

      {!team ? <div className="grid gap-6 md:grid-cols-2">
        <Panel id="team-create-title" code="T.1" title="Create a team"
          description="As team owner, your plan covers every space your team hosts, and you can invite members with a link or an email domain.">
          <form className="flex flex-1 flex-col gap-6" onSubmit={handleCreateTeam}>
            <CardContent className="flex-1">
              <FieldGroup className="gap-5">
                <Field>
                  <FieldLabel htmlFor="team-name">Team or organization name</FieldLabel>
                  <Input id="team-name" required maxLength={80} placeholder="Acme Museum"
                    value={createForm.name} onChange={event => setCreateForm(current => ({ ...current, name: event.target.value }))} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="team-domain">Allowed email domain (optional)</FieldLabel>
                  <Input id="team-domain" maxLength={253} autoCapitalize="off" spellCheck={false} placeholder="example.org"
                    value={createForm.joinDomain} onChange={event => setCreateForm(current => ({ ...current, joinDomain: event.target.value }))} />
                  <FieldDescription>Leave blank so anyone with your invite link can join, or enter a domain (like <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">example.org</code>) so only verified addresses on that domain can join.</FieldDescription>
                </Field>
              </FieldGroup>
            </CardContent>
            <CardFooter className="border-t">
              <Button type="submit" className="group/button" disabled={Boolean(busy) || !createForm.name.trim()}>
                {busy === "create" ? working("Creating…") : <>Create team{arrow}</>}
              </Button>
            </CardFooter>
          </form>
        </Panel>

        <Panel id="team-join-title" code="T.2" title="Join a team" description="Paste the invite link or code shared by your team owner." delay={60}>
          <form className="flex flex-1 flex-col gap-6" onSubmit={event => { event.preventDefault(); void handleJoinTeam(joinCodeInput); }}>
            <CardContent className="flex-1">
              <Field>
                <FieldLabel htmlFor="team-join-code">Invite link or code</FieldLabel>
                <Input id="team-join-code" required placeholder={`${origin}/account/join/...`}
                  value={joinCodeInput} onChange={event => setJoinCodeInput(event.target.value)} />
              </Field>
            </CardContent>
            <CardFooter className="border-t">
              <Button type="submit" variant="outline" className="group/button" disabled={Boolean(busy) || !joinCodeInput.trim()}>
                {busy === "join" ? working("Joining…") : <>Join team{arrow}</>}
              </Button>
            </CardFooter>
          </form>
        </Panel>
      </div> : <div className="grid gap-6">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Panel id="team-invite-title" code="T.1" title="Invite link"
            description={team.joinDomain
              ? `Open to anyone with a confirmed @${team.joinDomain} email address.`
              : "Anyone with this link can join your team."}>
            <CardContent className="grid gap-3">
              <div className="flex min-w-0 items-center gap-2 rounded-md border bg-muted/50 px-3 py-2">
                <Link2 aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                <code className="min-w-0 flex-1 font-mono text-sm wrap-anywhere">{joinUrl}</code>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" onClick={() => void copyJoinLink(team.joinCode)} className="min-w-40">
                  {copiedCode === team.joinCode ? <Check aria-hidden="true" className="animate-pop" /> : <Copy aria-hidden="true" />}
                  {copiedCode === team.joinCode ? "Copied" : "Copy invite link"}
                </Button>
                {canManageTeam && <ConfirmAction title="Reset the invite link?" description="The previous link will stop working." action="Reset link"
                  onConfirm={() => void handleResetLink()}
                  trigger={<Button type="button" variant="outline" className="group/button" disabled={Boolean(busy)}>
                    {busy === "reset-link" ? working("Resetting…") : <><RefreshCw aria-hidden="true" className="transition-transform duration-500 group-hover/button:rotate-180" />Reset link</>}
                  </Button>} />}
              </div>
            </CardContent>
          </Panel>

          <Panel id="team-billing-title" code="T.2" title="Plan and billing" delay={60}>
            <CardContent className="grid gap-3">
              <p className="grid gap-1">
                <strong className="text-lg font-semibold tracking-tight">{team.planName ?? (account.subscription?.plan?.spaces ? `Up to ${account.subscription.plan.spaces} spaces` : account.subscription ? "Pay as you go" : "No active plan")}</strong>
                <span className="text-sm tabular-nums text-muted-foreground">
                  {account.subscription?.plan?.spaces
                    ? `${account.spaceCount} of ${account.subscription.plan.spaces} spaces used`
                    : `${account.spaceCount} ${account.spaceCount === 1 ? "space" : "spaces"}`}
                </span>
              </p>
              {planSpaces ? <Progress value={Math.min(100, account.spaceCount / planSpaces * 100)} className="h-1.5" aria-hidden="true" /> : null}
              {account.team?.invoiced ? <Badge variant="secondary" className="gap-1.5"><Building2 aria-hidden="true" />Enterprise · billed by invoice</Badge> : null}
            </CardContent>
            {role === "owner" && !account.team?.invoiced && account.billing && <CardFooter className="mt-auto flex-wrap gap-2 border-t">
              <Button asChild variant="outline" size="sm"><a href="/account/plan">{account.subscription ? "Change plan" : "Choose a plan"}</a></Button>
              {account.subscription && <Button type="button" variant="ghost" size="sm" disabled={Boolean(busy)}
                onClick={() => { setBusy("portal"); void openPortal().catch(err => { setError((err as Error).message); setBusy(null); }); }}>
                {busy === "portal" ? working("Opening…") : "Billing and invoices"}
              </Button>}
            </CardFooter>}
          </Panel>
        </div>

        <Panel id="team-members-title" code="T.3" title={<>Members ({team.members.length})</>} delay={90}>
          <CardContent className="px-0">
            <ItemGroup className="border-t">
              {team.members.map((member, index) => <div key={member.userId} role="listitem" className="animate-rise" style={{ animationDelay: `${120 + index * 35}ms` }}>
                {index > 0 && <ItemSeparator />}
                <Item className="rounded-none px-6 py-3.5">
                  <ItemMedia>
                    <Avatar className="size-9"><AvatarFallback className={cn("text-sm font-medium uppercase", member.role === "owner" && "bg-foreground text-background")}>{(member.name || member.email).slice(0, 1)}</AvatarFallback></Avatar>
                  </ItemMedia>
                  <ItemContent className="min-w-[min(100%,13rem)]">
                    <ItemTitle className="w-full min-w-0"><strong className="font-medium wrap-anywhere">{member.name ? `${member.name} (${member.email})` : member.email}</strong></ItemTitle>
                    <ItemDescription className="line-clamp-none text-pretty">
                      {member.role === "owner" ? <Crown aria-hidden="true" className="mr-1.5 inline size-3.5 align-[-2px]" /> : null}
                      <span>{member.role === "owner" ? "Owner · bills for the team" : "Member"} · Joined {shortDate(member.created)}</span>
                    </ItemDescription>
                  </ItemContent>
                  <ItemActions className="flex-wrap max-sm:basis-full max-sm:pl-[3.25rem]">
                    {canManageTeam && member.role !== "owner" && (
                      <ConfirmAction title={`Make ${member.email} the owner of ${team.name}?`} description="The owner manages the team's members and settings, and bills for the team." action="Make owner"
                        onConfirm={() => void handleMakeOwner(member.userId, member.email)}
                        trigger={<Button type="button" variant="outline" size="sm" disabled={Boolean(busy)}>
                          {busy === `owner:${member.userId}` ? working("Updating…") : <><Shield aria-hidden="true" />Make owner</>}
                        </Button>} />
                    )}
                    {(canManageTeam || member.userId === userId) && !(member.role === "owner" && team.members.length > 1) && (() => {
                      const self = member.userId === userId;
                      const label = self ? (team.members.length === 1 && !team.planSpaces ? "Delete team" : "Leave team") : "Remove";
                      return <ConfirmAction title={self ? `Leave ${team.name}?` : `Remove ${member.email} from ${team.name}?`}
                        description={self ? "You will no longer share the team's spaces, tours and hosting plan." : "They will no longer share the team's spaces, tours and hosting plan."}
                        action={label} destructive onConfirm={() => void handleRemoveMember(member.userId, member.email)}
                        trigger={<Button type="button" variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive" disabled={Boolean(busy)}>
                          {busy === `remove:${member.userId}` ? working("Removing…") : <>{self ? <LogOut aria-hidden="true" /> : <UserMinus aria-hidden="true" />}{label}</>}
                        </Button>} />;
                    })()}
                  </ItemActions>
                </Item>
              </div>)}
            </ItemGroup>
          </CardContent>
        </Panel>

        {canManageTeam && <Panel id="team-settings-title" code="T.4" title="Team settings" delay={120}>
          <form className="flex flex-col gap-6" onSubmit={handleSaveSettings}>
            <CardContent>
              <div className="grid gap-6 md:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="settings-team-name">Team name</FieldLabel>
                  <Input id="settings-team-name" required maxLength={80}
                    value={settingsForm.name} onChange={event => setSettingsForm(current => ({ ...current, name: event.target.value }))} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="settings-team-domain">Allowed email domain</FieldLabel>
                  <Input id="settings-team-domain" maxLength={253} autoCapitalize="off" spellCheck={false} placeholder="Anyone with the invite link"
                    value={settingsForm.joinDomain} onChange={event => setSettingsForm(current => ({ ...current, joinDomain: event.target.value }))} />
                  <FieldDescription>When set (for example <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs wrap-anywhere">newalexandriafoundation.org</code>), only confirmed addresses at that domain can join with the invite link.</FieldDescription>
                </Field>
              </div>
            </CardContent>
            <CardFooter className="justify-end border-t">
              <Button type="submit" disabled={Boolean(busy) || !settingsDirty}>
                {busy === "settings" ? working("Saving…") : "Save team settings"}
              </Button>
            </CardFooter>
          </form>
        </Panel>}
      </div>}

      {operator && <Panel id="operator-teams-title" code="OP" title={<>Enterprise &amp; team provisioning (Operator)</>} className="mt-10"
        description="Provision or update an invoiced enterprise team with an optional domain-restricted join link.">
        <form className="flex flex-col gap-6" onSubmit={handleProvisionEnterprise}>
          <CardContent>
            <FieldGroup className="grid gap-6 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="prov-name">Team name</FieldLabel>
                <Input id="prov-name" required maxLength={80} placeholder="New Alexandria Foundation"
                  value={provisionForm.name} onChange={event => setProvisionForm(current => ({ ...current, name: event.target.value }))} />
              </Field>
              <Field>
                <FieldLabel htmlFor="prov-domain">Allowed email domain (optional)</FieldLabel>
                <Input id="prov-domain" maxLength={253} autoCapitalize="off" spellCheck={false} placeholder="newalexandriafoundation.org"
                  value={provisionForm.joinDomain} onChange={event => setProvisionForm(current => ({ ...current, joinDomain: event.target.value }))} />
              </Field>
              <Field>
                <FieldLabel htmlFor="prov-owner">Owner email (optional)</FieldLabel>
                <Input id="prov-owner" type="email" placeholder="First member to join becomes owner if blank"
                  value={provisionForm.ownerEmail} onChange={event => setProvisionForm(current => ({ ...current, ownerEmail: event.target.value }))} />
              </Field>
              <Field>
                <FieldLabel htmlFor="prov-spaces">Included plan spaces</FieldLabel>
                <Input id="prov-spaces" type="number" min={1} max={10000}
                  value={provisionForm.planSpaces} onChange={event => setProvisionForm(current => ({ ...current, planSpaces: event.target.value }))} />
              </Field>
            </FieldGroup>
          </CardContent>
          <CardFooter className="justify-end border-t">
            <Button type="submit" disabled={Boolean(busy) || !provisionForm.name.trim()}>
              {busy === "provision" ? working("Provisioning…") : "Provision enterprise team"}
            </Button>
          </CardFooter>
        </form>

        {allTeams.length > 0 && <CardContent className="border-t px-0 pt-2">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-6">Team</TableHead>
                <TableHead>Plan</TableHead>
                <TableHead>Joining</TableHead>
                <TableHead className="text-right">Members</TableHead>
                <TableHead className="pr-6"><span className="sr-only">Join link</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {allTeams.map(item => <TableRow key={item.id}>
                <TableCell className="max-w-72 min-w-56 pl-6 whitespace-normal">
                  <strong className="font-medium">{item.name}</strong>
                  <div className="font-mono text-xs wrap-anywhere text-muted-foreground">{`${origin}/account/join/${item.joinCode}`}</div>
                </TableCell>
                <TableCell>{item.planName ?? "Standard"}{item.planSpaces ? <span className="text-muted-foreground">{` · ${item.planSpaces} spaces`}</span> : ""}</TableCell>
                <TableCell>{item.joinDomain ? <Badge variant="outline">{`@${item.joinDomain}`}</Badge> : <span className="text-muted-foreground">Open link</span>}</TableCell>
                <TableCell className="text-right tabular-nums">{`${item.members.length} ${item.members.length === 1 ? "member" : "members"}`}</TableCell>
                <TableCell className="pr-6 text-right">
                  <Button type="button" variant="outline" size="sm" onClick={() => void copyJoinLink(item.joinCode)}>
                    {copiedCode === item.joinCode ? <Check aria-hidden="true" className="animate-pop" /> : <Copy aria-hidden="true" />}
                    {copiedCode === item.joinCode ? "Copied" : "Copy join link"}
                  </Button>
                </TableCell>
              </TableRow>)}
            </TableBody>
          </Table>
        </CardContent>}
      </Panel>}
    </SiteMain>
    <SiteFooter brand={brand} links={legalLinks} />
  </SiteShell>;
}

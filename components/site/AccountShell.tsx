"use client";

import { useLayoutEffect, useState, type CSSProperties, type ReactNode } from "react";
import { BookOpen, Bot, ChevronsUpDown, CreditCard, Import, LayoutGrid, LogOut, Receipt, Route, UserRound, Users } from "lucide-react";
import SiteHeader, { useSignOut } from "./SiteHeader";
import { SiteFooter } from "./Chrome";
import { SiteShell } from "./Page";
import { accountNav } from "@/lib/account-nav";
import type { AccountView } from "@/lib/server/customer-spaces";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader, SidebarInset, SidebarMenu,
  SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarRail, useSidebar
} from "@/components/ui/sidebar";

/** Which part of the account a page belongs to, so the sidebar marks it. */
export type AccountSection = "spaces" | "space" | "tours" | "import" | "team" | "profile" | "plan";

type Account = Pick<AccountView, "email" | "name" | "billing" | "subscription" | "spaceCount" | "team">;

const legalLinks = [{ href: "/pricing", label: "Pricing" }, { href: "/terms", label: "Terms" }, { href: "/privacy", label: "Privacy" }];

/**
 * The frame of every account page: the site header across the top (with the sidebar's toggle), the account's
 * sidebar on the left (an icon rail when collapsed with the toggle or ⌘B, a sheet on phones), and the page
 * to its right. Pages pass their own <SiteMain> as children.
 */
export default function AccountShell({ brand, account, current, upload, children }:
  { brand: string; account: Account; current: AccountSection; upload?: string | (() => void); children: ReactNode }) {
  // The sidebar stays as the visitor left it (shadcn keeps that in a cookie), read before the first paint.
  const [open, setOpen] = useState(true);
  useLayoutEffect(() => { if (/(?:^|;\s*)sidebar_state=false/.test(document.cookie)) setOpen(false); }, []);
  return <SiteShell>
    <SidebarProvider open={open} onOpenChange={setOpen} className="min-h-0 flex-1 flex-col" style={{ "--header-height": "3.5rem" } as CSSProperties}>
      <SiteHeader brand={brand} account={account.email} signOut="account" upload={upload} sidebar />
      <div className="flex flex-1">
        <AccountSidebar account={account} current={current} />
        <SidebarInset className="min-w-0">
          {children}
          <SiteFooter brand={brand} links={legalLinks} />
        </SidebarInset>
      </div>
    </SidebarProvider>
  </SiteShell>;
}

type Link = { href: string; label: string; icon: typeof LayoutGrid; active?: boolean; badge?: ReactNode };

function Links({ label, links }: { label: string; links: Link[] }) {
  const { isMobile, setOpenMobile } = useSidebar();
  return <SidebarGroup>
    <SidebarGroupLabel>{label}</SidebarGroupLabel>
    <SidebarGroupContent>
      <SidebarMenu>
        {links.map(link => <SidebarMenuItem key={link.href}>
          <SidebarMenuButton asChild isActive={link.active} tooltip={link.label}
            className="transition-colors data-[active=true]:font-semibold [&>svg]:transition-transform hover:[&>svg]:scale-110">
            <a href={link.href} aria-current={link.active ? "page" : undefined} onClick={() => { if (isMobile) setOpenMobile(false); }}>
              <link.icon aria-hidden="true" /><span>{link.label}</span>
            </a>
          </SidebarMenuButton>
          {link.badge !== undefined && <SidebarMenuBadge className="tabular-nums text-muted-foreground">{link.badge}</SidebarMenuBadge>}
        </SidebarMenuItem>)}
      </SidebarMenu>
    </SidebarGroupContent>
  </SidebarGroup>;
}

/** The account's sidebar: whose account it is, its spaces and tours, its settings, help, and the signed-in person. */
function AccountSidebar({ account, current }: { account: Account; current: AccountSection }) {
  const showPlan = accountNav(account, current === "plan" ? "plan" : "spaces").some(item => item.href === "/account/plan");
  const owner = account.team?.name ?? account.name ?? "Your account";
  const caption = account.team ? `Team · ${account.team.memberCount} ${account.team.memberCount === 1 ? "member" : "members"}`
    : `${account.spaceCount} ${account.spaceCount === 1 ? "space" : "spaces"}`;
  return <Sidebar collapsible="icon" className="top-(--header-height) h-[calc(100svh-var(--header-height))]!">
    <SidebarHeader>
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton asChild size="lg" tooltip={owner}>
            <a href={account.team ? "/account/team" : "/account/profile"}>
              <span aria-hidden="true" className="grid aspect-square size-8 shrink-0 place-items-center rounded-lg bg-brand font-pixel text-sm text-brand-foreground">
                {owner.slice(0, 1).toUpperCase()}
              </span>
              <span className="grid min-w-0 flex-1 text-left leading-tight">
                <span className="truncate text-sm font-semibold">{owner}</span>
                <span className="truncate text-xs text-muted-foreground">{caption}</span>
              </span>
            </a>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarHeader>
    <SidebarContent>
      <Links label="Your work" links={[
        { href: "/account", label: "Your spaces", icon: LayoutGrid, active: current === "spaces" || current === "space", badge: account.spaceCount || undefined },
        { href: "/account#tours-title", label: "Tours and hunts", icon: Route, active: current === "tours" },
        { href: "/account/import", label: "Bring over Matterport", icon: Import, active: current === "import" },
        { href: "/account#connect-title", label: "Agents", icon: Bot }
      ]} />
      <Links label="Account" links={[
        { href: "/account/team", label: "Team", icon: Users, active: current === "team", badge: account.team ? account.team.memberCount : undefined },
        { href: "/account/profile", label: "Profile", icon: UserRound, active: current === "profile" },
        ...(showPlan ? [{ href: "/account/plan", label: "Plan and billing", icon: CreditCard, active: current === "plan" }] : [])
      ]} />
      <div className="mt-auto">
        <Links label="Help" links={[
          { href: "/learn", label: "How it works", icon: BookOpen },
          { href: "/pricing", label: "Pricing", icon: Receipt }
        ]} />
      </div>
    </SidebarContent>
    <SidebarFooter>
      <AccountMenu account={account} />
    </SidebarFooter>
    <SidebarRail />
  </Sidebar>;
}

/** The signed-in person at the foot of the sidebar, with their profile, team and sign-out. */
function AccountMenu({ account }: { account: Account }) {
  const { isMobile } = useSidebar();
  const { leaving, leave } = useSignOut("account");
  const name = account.name || account.email;
  const avatar = <Avatar className="size-8 rounded-lg">
    <AvatarFallback className="rounded-lg bg-foreground text-xs font-bold uppercase text-background">{name.slice(0, 1)}</AvatarFallback>
  </Avatar>;
  return <SidebarMenu>
    <SidebarMenuItem>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <SidebarMenuButton size="lg" tooltip={account.email} className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground">
            {avatar}
            <span className="grid min-w-0 flex-1 text-left text-sm leading-tight">
              <span className="truncate font-semibold">{name}</span>
              {account.name && <span className="truncate text-xs text-muted-foreground">{account.email}</span>}
            </span>
            <ChevronsUpDown aria-hidden="true" className="ml-auto size-4" />
          </SidebarMenuButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent side={isMobile ? "bottom" : "right"} align="end" sideOffset={6} className="w-(--radix-dropdown-menu-trigger-width) min-w-60 rounded-lg">
          <DropdownMenuLabel className="flex items-center gap-2 p-1.5 font-normal">
            {avatar}
            <span className="grid min-w-0 flex-1 text-sm leading-tight">
              <span className="truncate font-semibold">{name}</span>
              <span className="truncate text-xs text-muted-foreground">{account.email}</span>
            </span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem asChild><a href="/account/profile"><UserRound aria-hidden="true" />Profile</a></DropdownMenuItem>
            <DropdownMenuItem asChild><a href="/account/team"><Users aria-hidden="true" />Team</a></DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={event => { event.preventDefault(); void leave(); }} disabled={leaving}>
            <LogOut aria-hidden="true" />{leaving ? "Signing out…" : "Sign out"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  </SidebarMenu>;
}

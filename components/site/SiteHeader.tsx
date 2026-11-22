"use client";

import { useState } from "react";
import { LogOut, Menu } from "lucide-react";
import { toast } from "sonner";
import { Wordmark, type NavItem } from "./Chrome";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";
import { NavigationMenu, NavigationMenuItem, NavigationMenuLink, NavigationMenuList, navigationMenuTriggerStyle } from "@/components/ui/navigation-menu";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/** Where "Upload a capture" goes from any page: the account page, which opens the upload sheet (signing in first if needed). */
export const uploadHref = "/account?upload=1";

/** Signing out of a customer or admin session, then on to its sign-in page. */
export function useSignOut(kind?: "account" | "admin") {
  const [leaving, setLeaving] = useState(false);
  async function leave() {
    setLeaving(true);
    try {
      const response = await fetch(kind === "admin" ? "/api/admin/logout" : "/api/account/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      if (!response.ok) throw new Error();
      window.location.assign(kind === "admin" ? "/admin/login" : "/account/login");
    } catch {
      setLeaving(false);
      toast.error("Sign-out failed. Try again.");
    }
  }
  return { leaving, leave };
}

/**
 * Top of every page outside the viewer, laid out like spacery.dev's header: the wordmark, the page links, then
 * sign-in links or the account menu and the red "Upload a capture". Phones get the links in a sheet.
 * `upload` is a link, a function (the account page opens its sheet in place) or false to leave the button out;
 * by default customer pages and signed-out pages show it and admin pages do not. With `sidebar` (account pages, inside
 * AccountShell) the links and the account menu live in the sidebar, and the header carries its toggle instead.
 */
export default function SiteHeader({ brand, home = "/account", nav = [], account, signOut, upload, signIn = true, sidebar = false }:
  { brand: string; home?: string; nav?: NavItem[]; account?: string; signOut?: "account" | "admin"; upload?: string | (() => void) | false;
    /** Signed out: show Log in and Sign up (false where the site has no customer accounts). */ signIn?: boolean;
    /** Inside AccountShell: a toggle for its sidebar, which holds the links and the account menu. */ sidebar?: boolean }) {
  const [menu, setMenu] = useState(false);
  const { leaving, leave } = useSignOut(signOut);
  const who = account ?? (signOut === "admin" ? "Administrator" : undefined);
  const action = upload ?? (signOut === "admin" ? false : uploadHref);
  const uploadButton = (className?: string) => action === false ? null : typeof action === "function"
    ? <Button type="button" variant="brand" size="sm" className={className} onClick={() => { setMenu(false); action(); }}>Upload a capture</Button>
    : <Button asChild variant="brand" size="sm" className={className}><a href={action}>Upload a capture</a></Button>;
  const signedOut = !signOut && signIn;
  const sheet = !sidebar && (nav.length > 0 || signedOut || action !== false || Boolean(signOut));

  return <header className="sticky top-0 z-40 border-b bg-background/95 text-foreground backdrop-blur supports-[backdrop-filter]:bg-background/80">
    <div className="flex h-14 items-center gap-4 px-4 sm:px-6 lg:gap-6 xl:px-[clamp(20px,5vw,72px)]">
      {sidebar && <div className="-ml-1.5 flex items-center gap-3">
        <Tooltip>
          <TooltipTrigger asChild><SidebarTrigger className="text-muted-foreground hover:text-foreground" /></TooltipTrigger>
          <TooltipContent className="flex items-center gap-2">Toggle the sidebar <Kbd className="hidden md:inline-flex">⌘B</Kbd></TooltipContent>
        </Tooltip>
        <Separator orientation="vertical" className="data-[orientation=vertical]:h-4" />
      </div>}
      <Wordmark brand={brand} href={home} />
      {!sidebar && nav.length > 0 && <NavigationMenu viewport={false} aria-label="Main" className="hidden flex-none md:flex">
        <NavigationMenuList className="gap-0.5">
          {nav.map(item => <NavigationMenuItem key={item.href}>
            <NavigationMenuLink asChild active={item.current}
              className={cn(navigationMenuTriggerStyle(), "bg-transparent aria-[current=page]:bg-accent aria-[current=page]:text-foreground")}>
              <a href={item.href} aria-current={item.current ? "page" : undefined}>{item.label}</a>
            </NavigationMenuLink>
          </NavigationMenuItem>)}
        </NavigationMenuList>
      </NavigationMenu>}
      <div className="ml-auto flex items-center gap-2">
        {signedOut && <div className="hidden items-center gap-1 sm:flex">
          <Button asChild variant="ghost" size="sm"><a href="/account/login">Log in</a></Button>
          <Button asChild variant="outline" size="sm"><a href="/account/signup">Sign up</a></Button>
        </div>}
        {uploadButton(sidebar ? undefined : "hidden sm:inline-flex")}
        {signOut && !sidebar && <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="hidden shrink-0 rounded-full md:inline-flex" aria-label="Account menu">
              <Avatar className="size-8 transition-transform duration-200 hover:scale-105">
                <AvatarFallback className="bg-foreground text-xs font-bold uppercase text-background">{(who ?? "?").slice(0, 1)}</AvatarFallback>
              </Avatar>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            {who && <DropdownMenuLabel className="font-normal">
              <div className="text-xs text-muted-foreground">Signed in as</div>
              <div className="truncate text-sm font-bold" title={who}>{who}</div>
            </DropdownMenuLabel>}
            {who && <DropdownMenuSeparator />}
            <DropdownMenuItem onSelect={(event) => { event.preventDefault(); void leave(); }} disabled={leaving}>
              <LogOut aria-hidden="true" />{leaving ? "Signing out…" : "Sign out"}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>}
        {sheet && <Sheet open={menu} onOpenChange={setMenu}>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" className="md:hidden" aria-label="Open menu"><Menu className="size-5" /></Button>
          </SheetTrigger>
          <SheetContent side="right" className="w-full gap-0 overflow-y-auto sm:max-w-sm">
            <SheetHeader className="border-b">
              <SheetTitle className="font-pixel text-base font-normal tracking-wide">{brand}</SheetTitle>
              <SheetDescription className={who ? "truncate" : "sr-only"}>{who ? `Signed in as ${who}` : "Menu"}</SheetDescription>
            </SheetHeader>
            {nav.length > 0 && <nav aria-label="Menu" className="px-4 py-2">
              {nav.map(item => <a key={item.href} href={item.href} aria-current={item.current ? "page" : undefined}
                className="flex items-center justify-between border-b py-4 text-sm font-medium text-foreground last:border-b-0 aria-[current=page]:font-bold">
                {item.label}
                {item.current && <span className="size-1.5 rounded-full bg-brand" aria-hidden="true" />}
              </a>)}
            </nav>}
            <Separator />
            <div className="flex flex-col gap-2 p-4">
              {uploadButton("h-9 w-full")}
              {signedOut ? <div className="grid grid-cols-2 gap-2">
                <Button asChild variant="outline"><a href="/account/login">Log in</a></Button>
                <Button asChild variant="outline"><a href="/account/signup">Sign up</a></Button>
              </div> : signOut && <Button type="button" variant="outline" disabled={leaving} onClick={() => void leave()}>
                <LogOut aria-hidden="true" />{leaving ? "Signing out…" : "Sign out"}
              </Button>}
            </div>
          </SheetContent>
        </Sheet>}
      </div>
    </div>
  </header>;
}

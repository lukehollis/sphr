"use client";

import { useState } from "react";
import { ArrowRight, ArrowUpRight, CircleAlert, CircleCheck, Download, Trash2, UserRound } from "lucide-react";
import { toast } from "sonner";
import { accountRequest } from "./AccountAuth";
import { accountNav, legalLinks } from "./AccountDashboard";
import SiteHeader from "./site/SiteHeader";
import { SiteFooter } from "./site/Chrome";
import { PageHeader, SiteMain, SiteShell } from "./site/Page";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { AccountView } from "@/lib/server/customer-spaces";

type Row = { id: string; name: string; started: string; progress: string; finished: boolean; time: string };

/**
 * A tour's class results for its owner: who played and how far each got. Without a plan the
 * first players show and the rest are counted, with a way to choose a plan; with one, all of
 * them show and download as a spreadsheet. The owner can stop asking for names, and delete them.
 */
export default function ClassResults({ brand, account, tour, asking: initiallyAsking, players, finished, rows, hidden, all, paid }: {
  brand: string; account: AccountView; tour: { id: string; title: string; kind: "tour" | "hunt"; public: boolean; path: string };
  asking: boolean; players: number; finished: number; rows: Row[]; hidden: number; all: boolean; paid: boolean;
}) {
  const [asking, setAsking] = useState(initiallyAsking);
  const [list, setList] = useState(rows);
  const [counts, setCounts] = useState({ players, finished, hidden });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState(paid ? "You're all set. Every player shows now." : "");
  const hunt = tour.kind === "hunt";

  async function run(work: () => Promise<void>) {
    setBusy(true); setError(""); setMessage("");
    try { await work(); } catch (failure) { setError((failure as Error).message); } finally { setBusy(false); }
  }
  const toggle = () => run(async () => {
    const result = await accountRequest(`/api/account/tours/${tour.id}/results`, { asking: !asking }, "PATCH");
    setAsking(result.asking);
    toast.success(result.asking ? "Players are asked for their name again." : "Players aren't asked for their name any more.");
  });
  // Confirmed in the dialog first.
  const clear = () => {
    void run(async () => {
      await accountRequest(`/api/account/tours/${tour.id}/results`, {}, "DELETE");
      setList([]);
      setCounts({ players: 0, finished: 0, hidden: 0 });
      toast.success("The results are deleted.");
    });
  };

  return <SiteShell>
    <SiteHeader brand={brand} nav={accountNav(account, "spaces")} account={account.email} signOut="account" />
    <SiteMain>
      <PageHeader crumbs={[{ href: "/account", label: "Your spaces" }, { href: `/account/tours/${tour.id}`, label: tour.title }, { label: "Class results" }]} title="Class results" description={tour.title} className="mb-4" />
      <p className="mb-8 max-w-2xl animate-rise text-pretty text-foreground/90 [animation-delay:60ms]">
        {counts.players === 0 ? (tour.public ? `No one has played it yet. Share the ${hunt ? "hunt" : "tour"}'s link with your class, and each player shows here.`
          : `Only you can open it for now. Choose Anyone with the link in the builder and share the link with your class, and each player shows here.`)
          : `${counts.players} ${counts.players === 1 ? "player" : "players"}, ${counts.finished} finished.`}
      </p>
      <div className="empty:hidden mb-6 grid gap-3" aria-live="polite">
        {message && <Alert className="animate-in fade-in slide-in-from-top-1" role="status"><CircleCheck aria-hidden="true" className="text-success" /><AlertDescription className="text-foreground">{message}</AlertDescription></Alert>}
        {error && <Alert variant="destructive" className="animate-in fade-in slide-in-from-top-1"><CircleAlert aria-hidden="true" /><AlertDescription>{error}</AlertDescription></Alert>}
      </div>

      {list.length > 0 && <Card className="animate-rise gap-0 overflow-hidden py-0 [animation-delay:90ms]">
        <div className="[&_table]:min-w-[560px]"><Table>
          <TableHeader><TableRow className="hover:bg-transparent">
            <TableHead scope="col" className="h-10 pl-5 text-xs text-muted-foreground">Name</TableHead><TableHead scope="col" className="text-xs text-muted-foreground">Started</TableHead>
            <TableHead scope="col" className="text-xs text-muted-foreground">{hunt ? "Finds" : "Stops"}</TableHead><TableHead scope="col" className="text-xs text-muted-foreground">Finished</TableHead>
            <TableHead scope="col" className="pr-5 text-xs text-muted-foreground">Time</TableHead>
          </TableRow></TableHeader>
          <TableBody>{list.map(row => <TableRow key={row.id}>
            <TableHead scope="row" className="py-3 pl-5 font-medium">
              <span className="inline-flex items-center gap-2.5">
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold text-muted-foreground uppercase" aria-hidden="true">
                  {row.name ? row.name.slice(0, 1) : <UserRound className="size-3.5" />}
                </span>
                {row.name || "No name"}
              </span>
            </TableHead>
            <TableCell className="text-muted-foreground tabular-nums" suppressHydrationWarning>{new Date(row.started).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</TableCell>
            <TableCell className="tabular-nums">{row.progress}</TableCell>
            <TableCell>{row.finished ? <Badge variant="secondary" className="gap-1"><CircleCheck aria-hidden="true" className="text-success" />Yes</Badge>
              : <Badge variant="outline" className="text-muted-foreground">Not yet</Badge>}</TableCell>
            <TableCell className="pr-5 tabular-nums">{row.time}</TableCell>
          </TableRow>)}</TableBody>
        </Table></div>
      </Card>}

      {counts.hidden > 0 && <Card className="mt-4 animate-rise flex-row flex-wrap items-center justify-between gap-4 bg-muted/40 px-5 py-5 [animation-delay:120ms]">
        <p className="max-w-xl text-sm text-pretty"><strong className="font-semibold">{counts.hidden} more {counts.hidden === 1 ? "player" : "players"}.</strong> Without a plan you see the first {list.length}. Every plan shows all your players and lets you download them.</p>
        <Button asChild className="group/button"><a href={`/account/plan?results=${tour.id}`}>Choose a plan<ArrowRight aria-hidden="true" className="transition-transform duration-200 group-hover/button:translate-x-0.5" /></a></Button>
      </Card>}

      <div className="mt-6 flex flex-wrap items-center gap-3">
        {all && list.length > 0 && <Button asChild><a href={`/api/account/tours/${tour.id}/results.csv`}><Download aria-hidden="true" />Download as a spreadsheet</a></Button>}
        <Button asChild variant="outline" className="group/button">
          <a href={tour.path} target="_blank" rel="noreferrer">Open the {hunt ? "hunt" : "tour"}<ArrowUpRight aria-hidden="true" className="transition-transform duration-200 group-hover/button:translate-x-0.5 group-hover/button:-translate-y-0.5" /></a>
        </Button>
      </div>

      <Card className="mt-12 max-w-2xl gap-4" aria-labelledby="results-settings-title" role="region">
        <CardHeader>
          <CardTitle><h2 id="results-settings-title" className="text-base">Names</h2></CardTitle>
          <CardDescription className="text-pretty">{asking ? `Players type a name before they start, or play without one. We keep how far each one gets for a year, for you only.`
            : `Players aren't asked for a name, and nothing new is kept.`}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={() => void toggle()}>{busy && <Spinner aria-hidden="true" />}{asking ? "Stop asking for names" : "Ask for names again"}</Button>
          {counts.players > 0 && <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button type="button" variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" disabled={busy}><Trash2 aria-hidden="true" />Delete these results</Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete the results of all {counts.players} players?</AlertDialogTitle>
                <AlertDialogDescription>This can&apos;t be undone.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Keep them</AlertDialogCancel>
                <AlertDialogAction variant="destructive" onClick={clear}>Delete results</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>}
        </CardContent>
      </Card>
    </SiteMain>
    <SiteFooter brand={brand} links={legalLinks} />
  </SiteShell>;
}

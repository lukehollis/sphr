import type { CSSProperties, ReactNode } from "react";
import { ChevronRight, CreditCard, Eye, Info, UserPlus, Users } from "lucide-react";
import SiteHeader from "./site/SiteHeader";
import LocalTime from "./LocalTime";
import { SectionHeader, SiteFooter } from "./site/Chrome";
import { PageHeader, SiteMain, SiteShell } from "./site/Page";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { AnalyticsReport as Report } from "@/lib/server/analytics-report";

const ranges = [[7, "7 days"], [30, "30 days"], [90, "90 days"], [365, "1 year"]] as const;
const names: Record<string, string> = {
  page_view: "Viewed", cta_click: "Clicked", section_view: "Scrolled to", sign_up: "Created an account", login: "Signed in", login_failed: "Sign in failed",
  logout: "Signed out", verify_sent: "Sent the confirmation email", email_verified: "Confirmed their email", password_reset: "Asked to reset the password",
  upload_opened: "Opened the upload sheet", files_chosen: "Chose files", files_rejected: "Chose files that cannot be used", space_created: "Created a space",
  checkout_started: "Payment page prepared", checkout_failed: "Payment could not start", plan_chosen: "Chose a plan", checkout_opened: "Opened payment",
  subscription_started: "Paid", subscription_ended: "Billing ended", plan_full: "Plan was full", upload_error: "Upload problem",
  upload_closed: "Closed the upload sheet", upload_cancelled: "Cancelled the space", space_submitted: "Uploaded files", space_ready: "Space went live",
  space_failed: "Space needs attention", space_deleted: "Deleted a space", agent_linked: "Linked an agent",
  preview_started: "Started a free preview", preview_declined: "Free preview not given", preview_ready: "Preview was ready", preview_opened: "Opened the private preview",
  publish_gate_shown: "Saw the publish prompt", publish_gate_hit: "Tried to make it public", publish_paid: "Paid after a free preview", space_published: "Made a space public",
  client_error: "Error in their browser", server_error: "Server error"
};
const percent = (part: number, whole: number) => whole ? `${Math.round((part / whole) * 100)}%` : "";

const number = "text-right tabular-nums";
const head = "h-9 text-xs font-medium text-muted-foreground";
const wrap = "whitespace-normal [overflow-wrap:anywhere]";

/** A bar drawn with two divs; it grows in from the left when the page arrives. */
function Bar({ value, delay = 0, className }: { value: number; delay?: number; className?: string }) {
  return <div className={cn("h-2 w-full min-w-[120px] overflow-hidden rounded-full bg-muted", className)} aria-hidden="true">
    <div className="h-full rounded-full bg-primary animate-in slide-in-from-left fill-mode-both duration-700 ease-out"
      style={{ width: `${value}%`, animationDelay: `${delay}ms` } as CSSProperties} />
  </div>;
}

/** A table inside a card that scrolls sideways on phones instead of squeezing its columns. */
function TableCard({ children, className }: { children: ReactNode; className?: string }) {
  return <Card className={cn("gap-0 overflow-hidden py-0", className)}>
    <div className="[&_[data-slot=table-container]]:overflow-x-auto [&_table]:min-w-[640px]">{children}</div>
  </Card>;
}

function Hint({ children }: { children: ReactNode }) {
  return <p className="mt-3 max-w-3xl text-sm text-muted-foreground">{children}</p>;
}

function Nothing({ children = "Nothing yet." }: { children?: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}

function Tally({ title, rows, unit = "People" }: { title: string; rows: { label: string; total: number }[]; unit?: string }) {
  const most = Math.max(1, ...rows.map(row => row.total));
  return <Card className="min-w-0 gap-3 py-5">
    <CardHeader className="px-5"><CardTitle className="text-sm"><h3>{title}</h3></CardTitle></CardHeader>
    <CardContent className="px-5">
      {rows.length ? <Table>
        <TableHeader className="hidden"><TableRow><TableHead scope="col">{title}</TableHead><TableHead scope="col" className={number}>{unit}</TableHead></TableRow></TableHeader>
        <TableBody>{rows.map(row => <TableRow key={row.label} className="border-0 hover:bg-transparent">
          <TableCell className={cn("py-1.5 pl-0", wrap)}>
            <span className="block text-sm">{row.label}</span>
            <span className="mt-1 block h-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <span className="block h-full rounded-full bg-foreground/70 animate-in slide-in-from-left fill-mode-both duration-500 ease-out" style={{ width: `${(row.total / most) * 100}%` }} />
            </span>
          </TableCell>
          <TableCell className={cn("w-12 py-1.5 pr-0 align-top font-medium", number)}>{row.total}</TableCell>
        </TableRow>)}</TableBody>
      </Table> : <Nothing />}
    </CardContent>
  </Card>;
}

export default function AnalyticsReport({ report, brand, enabled }: { report: Report; brand: string; enabled: boolean }) {
  const top = report.funnel[0]?.total ?? 0;
  const stats = [["People", report.totals.people, Users], ["Page views", report.totals.views, Eye],
    ["New accounts", report.totals.signups, UserPlus], ["Paid", report.totals.paid, CreditCard]] as const;
  return <SiteShell>
    <SiteHeader brand={brand} home="/" signOut="admin" nav={[{ href: "/", label: "Collection" }, { href: "/admin", label: "Manage" },
      { href: "/admin/analytics", label: "Analytics", current: true }]} />
    <SiteMain>
      <PageHeader title="Analytics" description="Who visits, where they came from, and where they stop. Your own visits are left out."
        actions={<nav className="inline-flex h-9 items-center rounded-lg bg-muted p-[3px] text-muted-foreground" aria-label="Time range">
          {ranges.map(([days, label]) => <a key={days} href={`/admin/analytics?days=${days}`} aria-current={report.days === days ? "page" : undefined}
            className="inline-flex h-full items-center rounded-md px-3 text-sm font-medium whitespace-nowrap outline-none transition-all duration-200 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-[current=page]:bg-background aria-[current=page]:text-foreground aria-[current=page]:shadow-sm">
            {label}
          </a>)}
        </nav>} />
      {!enabled && <Alert className="mb-6"><Info aria-hidden="true" /><AlertDescription>Visits are not being recorded. Build with NEXT_PUBLIC_SPHR_ANALYTICS=1 to record them. The accounts below come from the account records.</AlertDescription></Alert>}
      <dl className="mb-12 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {stats.map(([label, value, Icon], index) => <Card key={label} className="animate-rise gap-1 px-4 py-4 sm:px-6 sm:py-5" style={{ animationDelay: `${60 + index * 50}ms` }}>
          <dt className="flex items-center justify-between gap-2 text-sm text-muted-foreground">{label}<Icon aria-hidden="true" className="size-4" /></dt>
          <dd className="text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">{value}</dd>
        </Card>)}
      </dl>

      <section className="mb-12" aria-labelledby="analytics-funnel">
        <SectionHeader title={<span id="analytics-funnel">From a first visit to a live space</span>} />
        <TableCard><Table>
          <TableHeader><TableRow className="hover:bg-transparent">
            <TableHead scope="col" className={cn(head, "pl-5")}>Step</TableHead><TableHead scope="col" className={cn(head, number)}>People</TableHead>
            <TableHead scope="col" className={cn(head, "w-[40%]")}>Share of visitors</TableHead>
            <TableHead scope="col" className={cn(head, number)}>Kept from the step before</TableHead><TableHead scope="col" className={cn(head, number, "pr-5")}>Stopped here</TableHead>
          </TableRow></TableHeader>
          <TableBody>{report.funnel.map((step, index) => {
            const before = index ? report.funnel[index - 1].total : step.total;
            return <TableRow key={step.key}>
              <TableHead scope="row" className="pl-5 font-medium">{step.label}</TableHead>
              <TableCell className={number}>{step.total}</TableCell>
              <TableCell><Bar value={top ? Math.max(step.total ? 1 : 0, (step.total / top) * 100) : 0} delay={index * 60} /></TableCell>
              <TableCell className={cn(number, "text-muted-foreground")}>{index ? percent(step.total, before) : ""}</TableCell>
              <TableCell className={cn(number, "pr-5 text-muted-foreground")}>{index && before > step.total ? before - step.total : ""}</TableCell>
            </TableRow>;
          })}</TableBody>
        </Table></TableCard>
        <Hint>Each person counts once per step. Steps can be skipped, for example by an agent that adds the space, so a later step can be larger.</Hint>
      </section>

      <section className="mb-12" aria-labelledby="analytics-previews">
        <SectionHeader title={<span id="analytics-previews">Free previews: where people stop</span>} />
        <TableCard><Table>
          <TableHeader><TableRow className="hover:bg-transparent">
            <TableHead scope="col" className={cn(head, "pl-5")}>Step</TableHead><TableHead scope="col" className={cn(head, number)}>People</TableHead>
            <TableHead scope="col" className={cn(head, "w-[40%]")}>Share of those who started</TableHead>
            <TableHead scope="col" className={cn(head, number, "pr-5")}>Stopped here</TableHead>
          </TableRow></TableHeader>
          <TableBody>{report.previews.map((step, index) => {
            const first = report.previews[0]?.total ?? 0;
            const before = index ? report.previews[index - 1].total : step.total;
            return <TableRow key={step.label}>
              <TableHead scope="row" className="pl-5 font-medium">{step.label}</TableHead>
              <TableCell className={number}>{step.total}</TableCell>
              <TableCell><Bar value={first ? Math.max(step.total ? 1 : 0, (step.total / first) * 100) : 0} delay={index * 60} /></TableCell>
              <TableCell className={cn(number, "pr-5 text-muted-foreground")}>{index && before > step.total ? before - step.total : ""}</TableCell>
            </TableRow>;
          })}</TableBody>
        </Table></TableCard>
        <Hint>Only people who started a free preview. A preview is private to its owner and open for a few days after its result is ready, so people near the end may still pay.</Hint>
        {report.declined.length > 0 && <div className="mt-6 grid gap-4 sm:grid-cols-[repeat(auto-fill,minmax(300px,1fr))]"><Tally title="Free previews not given" rows={report.declined} unit="Times" /></div>}
      </section>

      <section className="mb-12" aria-labelledby="analytics-sources">
        <SectionHeader title={<span id="analytics-sources">Where people came from</span>} />
        {report.sources.length ? <TableCard><Table>
          <TableHeader><TableRow className="hover:bg-transparent">
            <TableHead scope="col" className={cn(head, "pl-5")}>First came from</TableHead><TableHead scope="col" className={head}>Kind</TableHead>
            <TableHead scope="col" className={cn(head, number)}>People</TableHead><TableHead scope="col" className={cn(head, number)}>Accounts</TableHead>
            <TableHead scope="col" className={cn(head, number)}>Spaces</TableHead><TableHead scope="col" className={cn(head, number, "pr-5")}>Paid</TableHead>
          </TableRow></TableHeader>
          <TableBody>{report.sources.map(row => <TableRow key={row.source}>
            <TableHead scope="row" className={cn("pl-5 font-medium", wrap)}>{row.source}</TableHead><TableCell className="text-muted-foreground">{row.medium}</TableCell>
            <TableCell className={number}>{row.people}</TableCell><TableCell className={number}>{row.signups}</TableCell>
            <TableCell className={number}>{row.spaces}</TableCell><TableCell className={cn(number, "pr-5")}>{row.paid}</TableCell>
          </TableRow>)}</TableBody>
        </Table></TableCard> : <Nothing />}
      </section>

      <section className="mb-12" aria-labelledby="analytics-detail">
        <SectionHeader title={<span id="analytics-detail">Pages, clicks and problems</span>} />
        <div className="grid gap-4 sm:grid-cols-[repeat(auto-fill,minmax(300px,1fr))]">
          <Tally title="Linking pages" rows={report.referrers} />
          <Tally title="First page seen" rows={report.landings} />
          <Tally title="Most viewed pages" rows={report.pages} />
          <Tally title="Homepage clicks" rows={report.clicks} />
          <Tally title="Homepage sections reached" rows={report.sections} />
          <Tally title="Where the upload sheet was left" rows={report.closes} unit="Times" />
          <Tally title="Problems people hit" rows={report.problems} unit="Times" />
          <Tally title="Countries" rows={report.countries} />
          <Tally title="Devices" rows={report.devices} />
        </div>
      </section>

      <section className="mb-12" aria-labelledby="analytics-accounts">
        <SectionHeader title={<span id="analytics-accounts">Where each account is now</span>} />
        {report.accounts.length ? <TableCard><Table>
          <TableHeader><TableRow className="hover:bg-transparent">
            <TableHead scope="col" className={cn(head, "pl-5")}>Account</TableHead><TableHead scope="col" className={head}>Joined</TableHead>
            <TableHead scope="col" className={head}>Signs in with</TableHead><TableHead scope="col" className={head}>First came from</TableHead>
            <TableHead scope="col" className={head}>Where they are</TableHead><TableHead scope="col" className={cn(head, "pr-5")}>Last seen</TableHead>
          </TableRow></TableHeader>
          <TableBody>{report.accounts.map(row => <TableRow key={row.email}>
            <TableHead scope="row" className={cn("pl-5 font-medium", wrap)}>{row.email}</TableHead>
            <TableCell className="text-muted-foreground"><LocalTime value={row.created} /></TableCell><TableCell>{row.method}</TableCell><TableCell>{row.source}</TableCell>
            <TableCell>{row.stage}</TableCell><TableCell className="pr-5 text-muted-foreground">{row.lastSeen ? <LocalTime value={row.lastSeen} /> : ""}</TableCell>
          </TableRow>)}</TableBody>
        </Table></TableCard> : <Nothing>No accounts yet.</Nothing>}
      </section>

      <section aria-labelledby="analytics-people">
        <SectionHeader title={<span id="analytics-people">What recent people did</span>} />
        {report.journeys.length ? <Card className="gap-0 divide-y overflow-hidden py-0">{report.journeys.map(journey => <details className="group" key={journey.person}>
          <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-5 gap-y-1 px-5 py-3 text-sm text-muted-foreground outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
            <ChevronRight aria-hidden="true" className="-ml-1 size-4 shrink-0 transition-transform duration-200 group-open:rotate-90" />
            <strong className="font-medium text-foreground [overflow-wrap:anywhere]">{journey.label}</strong>
            <span>{journey.source}</span>
            <span>Furthest step {journey.furthest.toLowerCase()}</span>
            <span>{[journey.country, journey.device].filter(Boolean).join(", ")}</span>
            <span className="tabular-nums"><LocalTime value={journey.steps.at(-1)!.at} /></span>
          </summary>
          <ol className="border-t bg-muted/30 px-5 py-2 text-[13px] animate-in fade-in slide-in-from-top-1 duration-200">{journey.steps.map((step, index) => <li key={index}
            className="grid gap-0 border-b py-1.5 last:border-0 sm:grid-cols-[130px_220px_minmax(0,1fr)] sm:gap-3">
            <span className="text-muted-foreground tabular-nums"><LocalTime value={step.at} /></span><span className="font-medium">{names[step.name] ?? step.name.replaceAll("_", " ")}</span>
            <span className="text-muted-foreground [overflow-wrap:anywhere]">{step.detail}</span>
          </li>)}</ol>
        </details>)}</Card> : <Nothing />}
      </section>
    </SiteMain>
    <SiteFooter brand={brand} />
  </SiteShell>;
}

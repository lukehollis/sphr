"use client";

import { useState } from "react";
import { Check, Copy, Download, MessageSquareText } from "lucide-react";
import { agentClients, tourAsk, type AgentWay } from "@/lib/agents";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RefCode } from "@/components/site/Chrome";

function CopyLine({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // Older browsers and some embedded views have no clipboard API.
      const area = document.createElement("textarea");
      area.value = value;
      document.body.appendChild(area);
      area.select();
      try { document.execCommand("copy"); } catch { /* nothing more to try */ }
      area.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }
  return (
    <div className="flex min-w-0 items-stretch gap-2">
      <code className="flex min-w-0 flex-1 items-center overflow-x-auto rounded-md border bg-background px-3 py-2 font-mono text-xs whitespace-nowrap shadow-xs [scrollbar-width:thin]">{value}</code>
      <Button type="button" variant="outline" className="h-auto min-h-9 w-[6.5rem] shrink-0" onClick={copy} aria-label={`Copy ${label}`}>
        {copied ? <Check aria-hidden="true" className="text-emerald-600 animate-pop" /> : <Copy aria-hidden="true" />}
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}

function Way({ way }: { way: AgentWay }) {
  return (
    <div className="grid min-w-0 gap-2">
      <div>
        <div className="text-sm font-medium">{way.label}</div>
        <p className="text-sm text-muted-foreground">{way.text}</p>
      </div>
      {way.download && <Button asChild variant="outline" className="group/button w-fit"><a href={way.download.href} download>
        <Download aria-hidden="true" className="transition-transform duration-200 group-hover/button:translate-y-0.5" />{way.download.label}</a></Button>}
      {way.copy && <CopyLine value={way.copy} label={way.label} />}
    </div>
  );
}

/** A compact version of the homepage's agent band, so a signed-in customer can point their own agent at this account. */
export default function ConnectAgents() {
  const [selected, setSelected] = useState(agentClients[0].id);
  return (
    <section aria-labelledby="connect-title" className="mt-14 animate-rise">
      <Card className="gap-5 overflow-hidden">
        <CardHeader className="px-4 sm:px-6">
          <CardTitle><h2 id="connect-title" className="scroll-mt-24 text-xl font-semibold tracking-tight">Connect an agent</h2></CardTitle>
          <CardDescription className="max-w-2xl text-pretty">Let your own AI agent publish captures straight to this account and build tours and scavenger hunts in them. Pick your agent, add Spacery once, then ask.</CardDescription>
          <CardAction><RefCode>0.1</RefCode></CardAction>
        </CardHeader>
        <CardContent className="px-4 sm:px-6">
          <Tabs value={selected} onValueChange={setSelected} className="gap-4">
            <TabsList aria-label="Your agent" className="max-w-full flex-wrap justify-start group-data-[orientation=horizontal]/tabs:h-auto">
              {agentClients.map(client => <TabsTrigger key={client.id} value={client.id} className="flex-none px-3">{client.name}</TabsTrigger>)}
            </TabsList>
            {agentClients.map(client => <TabsContent key={client.id} value={client.id} className="rounded-lg border bg-muted/40 p-3.5 animate-in fade-in duration-200 sm:p-5">
              <div className="grid gap-5">{client.ways.map(way => <Way key={way.label} way={way} />)}</div>
              <div className="mt-5 grid gap-2 border-t pt-4 text-sm">
                <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1"><span className="inline-flex items-center gap-1.5 font-medium text-muted-foreground"><MessageSquareText aria-hidden="true" className="size-3.5 translate-y-0.5" />Then ask</span>{`“${client.ask}”`}</p>
                <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1"><span className="inline-flex items-center gap-1.5 font-medium text-muted-foreground"><MessageSquareText aria-hidden="true" className="size-3.5 translate-y-0.5" />Or ask</span>{`“${tourAsk}”`}</p>
              </div>
            </TabsContent>)}
          </Tabs>
        </CardContent>
      </Card>
    </section>
  );
}

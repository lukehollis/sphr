"use client";

import { useState } from "react";
import { ArrowRight, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * Before a shared tour or scavenger hunt starts, the player's name for its owner's class
 * results (lib/server/tour-plays.ts). Playing without a name is always an option.
 */
export default function PlayerName({ kind, onDone }: { kind: "tour" | "hunt"; onDone: (name: string) => void }) {
  const [name, setName] = useState("");
  return <div role="dialog" aria-modal="true" aria-labelledby="player-name-title"
    className="absolute inset-0 z-[45] grid place-items-center bg-black/55 p-4 backdrop-blur-sm animate-in fade-in duration-300">
    <form onSubmit={(event) => { event.preventDefault(); if (name.trim()) onDone(name.trim()); }}
      className="w-full max-w-sm rounded-2xl border bg-card p-6 text-card-foreground shadow-2xl animate-in fade-in zoom-in-95 slide-in-from-bottom-2 duration-300">
      <div className="mb-4 grid size-10 place-items-center rounded-full bg-muted"><UserRound className="size-5" aria-hidden="true" /></div>
      <h2 id="player-name-title" className="text-xl font-semibold tracking-tight">What&apos;s your name?</h2>
      <p className="mt-1.5 text-sm text-muted-foreground">Your teacher sees it with how far you get in the {kind === "hunt" ? "hunt" : "tour"}.</p>
      <Label htmlFor="player-name-input" className="sr-only">Your name</Label>
      <Input id="player-name-input" value={name} maxLength={40} autoComplete="off" autoFocus spellCheck={false}
        placeholder="First name and last initial" onChange={(event) => setName(event.target.value)} className="mt-5 h-11 text-base md:text-base" />
      <Button type="submit" disabled={!name.trim()} className="group/start mt-3 h-11 w-full">
        Start<ArrowRight aria-hidden="true" className="transition-transform group-hover/start:translate-x-0.5" />
      </Button>
      <Button type="button" variant="link" onClick={() => onDone("")} className="mt-1 w-full text-muted-foreground">Play without a name</Button>
    </form>
  </div>;
}

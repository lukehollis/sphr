import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

/**
 * How many spaces the account has against what its plan covers, in large type ("24 / 30"), so a plan
 * too small is plain before anyone picks it. `limit` is null on pay as you go or without a plan.
 */
export default function SpaceUsage({ used, limit, plan }: { used: number; limit: number | null; plan?: string | null }) {
  const full = limit !== null && used >= limit;
  const noun = (limit ?? used) === 1 ? "space" : "spaces";
  const detail = limit === null
    ? plan ? "Billed for each space you host." : used ? `Plans that cover fewer than ${used} ${used === 1 ? "space" : "spaces"} can't be chosen.` : "Your first capture is a free preview."
    : used > limit ? "More than your plan covers. Choose a larger plan below."
    : full ? "Your plan is full. A larger plan adds room." : `Room for ${limit - used} more.`;
  return <Card aria-label="Spaces on your account" data-space-usage={full ? "full" : "room"} className={cn("mb-8 py-5", full && "border-amber-500/50")}>
    <CardContent className="flex flex-wrap items-center gap-x-8 gap-y-4">
      <p className="flex items-baseline gap-1.5 font-semibold tabular-nums tracking-tight">
        <b className="text-5xl">{used}</b>{limit !== null && <span className="text-2xl text-muted-foreground">/ {limit}</span>}
      </p>
      <div className="grid min-w-[220px] flex-1 gap-1.5">
        <strong className="text-sm font-medium">{noun} {limit !== null ? `in use on ${plan ?? "your plan"}` : plan ? `on ${plan}` : "on your account"}</strong>
        <span className="text-sm text-muted-foreground">{detail}</span>
        {limit !== null && limit > 0 && <Progress value={Math.min(100, used / limit * 100)} className={cn("mt-1 h-1.5", full && "[&>[data-slot=progress-indicator]]:bg-amber-500")} aria-hidden="true" />}
      </div>
    </CardContent>
  </Card>;
}

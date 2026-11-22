import type { Metadata } from "next";
import { connection } from "next/server";
import { ArrowRight } from "lucide-react";
import ErrorSheet from "@/components/site/ErrorSheet";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { accountsEnabled } from "@/lib/server/accounts";

export const metadata: Metadata = { title: "Page not found" };

export default async function NotFound() {
  // Served from the deployment's settings (its name in the title, whether it has accounts), not the build's.
  await connection();
  const [href, label] = accountsEnabled() ? ["/account", "Go to your spaces"] : ["/", "Browse all spaces"];
  return <ErrorSheet code="404" title="This space isn’t here." text="The link may be incomplete, or the space may have been removed.">
    <a className={cn(buttonVariants(), "group/button")} href={href}>{label}<ArrowRight aria-hidden="true" className="transition-transform duration-200 group-hover/button:translate-x-0.5" /></a>
  </ErrorSheet>;
}

import { ArrowRight } from "lucide-react";
import ErrorSheet from "@/components/site/ErrorSheet";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { accountsEnabled } from "@/lib/server/accounts";

export default function NotFound() {
  const [href, label] = accountsEnabled() ? ["/account", "Go to your spaces"] : ["/", "Browse all spaces"];
  return <ErrorSheet code="404" title="This space isn’t here." text="The link may be incomplete, or the space may have been removed.">
    <a className={cn(buttonVariants(), "group/button")} href={href}>{label}<ArrowRight aria-hidden="true" className="transition-transform duration-200 group-hover/button:translate-x-0.5" /></a>
  </ErrorSheet>;
}

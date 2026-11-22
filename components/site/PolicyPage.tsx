import type { ReactNode } from "react";
import { RefCode, SiteFooter } from "./Chrome";
import SiteHeader from "./SiteHeader";
import { PageHeader, SiteMain, SiteShell } from "./Page";

export type PolicySection = { id: string; title: string; body: ReactNode };

const policies = [{ href: "/pricing", label: "Pricing" }, { href: "/terms", label: "Terms" }, { href: "/privacy", label: "Privacy" }];

/** Terms and privacy: numbered sections with a sticky contents column. */
export default function PolicyPage({ brand, code, title, lede, sections, account }:
  { brand: string; code: string; title: string; lede: ReactNode; sections: PolicySection[]; /** The signed-in customer's email, for the account menu. */ account?: string }) {
  const nav = policies.map(link => ({ ...link, current: link.label === title }));
  return <SiteShell>
    <SiteHeader brand={brand} nav={nav} home={account ? "/account" : "/"} account={account} signOut={account ? "account" : undefined} />
    <SiteMain>
      <PageHeader crumbs={[{ href: "/", label: brand }, { label: title }]} title={title} description={lede} />
      <div className="grid gap-10 lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label="Contents" className="hidden lg:block">
          <ol className="sticky top-20 grid gap-0.5 border-l text-sm">
            {sections.map((section, index) => <li key={section.id}>
              <a href={`#${section.id}`} className="-ml-px flex gap-2 border-l border-transparent py-1.5 pl-4 text-muted-foreground transition-colors hover:border-foreground hover:text-foreground">
                <RefCode className="w-6 shrink-0 pt-1.5">{code}.{index + 1}</RefCode>{section.title}
              </a>
            </li>)}
          </ol>
        </nav>
        <article className="min-w-0 max-w-3xl space-y-12 leading-7 text-foreground/90 [&_a]:font-medium [&_a]:text-foreground [&_a]:underline [&_a]:underline-offset-4 [&_li]:my-1.5 [&_ol]:my-4 [&_ol]:list-decimal [&_ol]:pl-6 [&_p:not(:first-child)]:mt-4 [&_strong]:font-semibold [&_strong]:text-foreground [&_ul]:my-4 [&_ul]:list-disc [&_ul]:pl-6">
          {sections.map((section, index) => <section key={section.id} id={section.id} aria-labelledby={`${section.id}-title`} className="scroll-mt-20">
            <h2 id={`${section.id}-title`} className="mb-4 flex items-baseline gap-3 border-b pb-2 text-2xl font-semibold tracking-tight text-foreground">
              {section.title}<RefCode className="ml-auto">{code}.{index + 1}</RefCode>
            </h2>
            {section.body}
          </section>)}
        </article>
      </div>
    </SiteMain>
    <SiteFooter brand={brand} links={policies} />
  </SiteShell>;
}

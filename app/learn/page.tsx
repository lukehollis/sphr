import type { Metadata } from "next";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { ArrowRight, Play, Quote } from "lucide-react";
import SiteHeader from "@/components/site/SiteHeader";
import { SiteFooter } from "@/components/site/Chrome";
import { PageHeader, SiteMain, SiteShell } from "@/components/site/Page";
import { buttonVariants } from "@/components/ui/button";
import { accountsEnabled, currentUser } from "@/lib/server/accounts";
import { billingEnabled } from "@/lib/server/billing";
import { siteBrand } from "@/lib/server/brand";
import { operatorHunts } from "@/lib/server/profiles";
import { FREE_AGENT_DRAFTS } from "@/lib/server/user-tours";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

const title = "Make your own tours and scavenger hunts";
const description = "A walkthrough for teachers and students. Make an account, choose a tomb, temple or museum, describe a guided tour or scavenger hunt, and share it with your class as one link.";

export const metadata: Metadata = {
  title, description, alternates: { canonical: "/learn" },
  openGraph: { title, description, url: "/learn", images: [{ url: "/learn/builder.webp", width: 1600, height: 1000 }] }
};

const legal = [{ href: "/pricing", label: "Pricing" }, { href: "/terms", label: "Terms" }, { href: "/privacy", label: "Privacy" }];
const start = "/account/tours/new";

/** Prompts a teacher might start from, each for a kind of space the collection has. */
const examplePrompts = [
  "A scavenger hunt for sixth graders in the tomb of Nefertari. Hide five things a queen would need in the afterlife, with a clue and a hint for each.",
  "A guided tour of Luxor Temple in six stops for a ninth grade world history class, about the Opet Festival. Keep each stop under eighty words.",
  "A mystery for a Latin club at the Library of Celsus. Someone has stolen a scroll, and students find four clues to work out who."
];

type Step = { id: string; title: string; body: ReactNode; shot: string; alt: string };

const hint = "text-sm text-muted-foreground";
const arrow = <ArrowRight aria-hidden="true" className="transition-transform duration-200 group-hover/button:translate-x-0.5" />;

/**
 * How to build a guided tour or a scavenger hunt, from making an account to sharing the link,
 * for teachers and students arriving from a school library. Each step shows the real screen.
 */
export default async function LearnPage() {
  if (!accountsEnabled()) notFound();
  const brand = siteBrand();
  const user = await currentUser();
  const hunts = await operatorHunts(4);
  const nav = [...(user ? [{ href: "/account", label: "Your spaces" }] : []), { href: "/learn", label: "How it works", current: true }, { href: "/pricing", label: "Pricing" }];

  const steps: Step[] = [
    { id: "account", title: "Create your account", shot: "signup", alt: "The sign-up page, with Continue with Google and a form for name, email and password",
      body: <>
        <p>Sign up with Google or with your email address. If you use email, open the link we send you to confirm it, and look in spam if it doesn&apos;t arrive.</p>
        <p className={hint}>Students who only play a tour or a hunt don&apos;t need an account.</p>
      </> },
    { id: "choose", title: "Choose what to make and where", shot: "picker", alt: "Choosing Scavenger hunt and searching the spaces for tombs, with four tombs shown",
      body: <>
        <p>Pick a guided tour or a scavenger hunt, then search {brand}&apos;s spaces for a tomb, temple, museum or city to build in. A space you captured yourself works too.</p>
        {billingEnabled() && <p className={hint}>Making tours and scavenger hunts is free, and there&apos;s no card to add. Nothing is charged unless you host a space of your own.</p>}
      </> },
    { id: "describe", title: "Describe it in a few words", shot: "describe", alt: "The builder open in the tomb of Nefertari, with a request for a sixth grade scavenger hunt typed into the agent box",
      body: <>
        <p>Tell the builder who it&apos;s for, what it should teach and how many stops or finds you want. It drafts every stop, clue and hint in a few minutes while you wait.</p>
        {billingEnabled() && <p className={hint}>The agent drafts {FREE_AGENT_DRAFTS} times a month for free. After that you can keep building by hand, or choose a plan for more drafts.</p>}
        <p className="mt-2 text-sm font-medium">Try something like this</p>
        <div className="grid gap-2">
          {examplePrompts.map(prompt => <blockquote key={prompt} className="relative rounded-lg border bg-muted/40 py-3 pr-4 pl-10 text-sm leading-relaxed transition-colors hover:bg-muted/70">
            <Quote aria-hidden="true" className="absolute top-3.5 left-3.5 size-4 text-muted-foreground/70" />{prompt}</blockquote>)}
        </div>
      </> },
    { id: "edit", title: "Make it your own", shot: "builder", alt: "A drafted scavenger hunt open in the builder, with the clue about the painted cows in the tomb of Nefertari ready to edit",
      body: <p>Every word can change. Open a stop or a clue to rewrite it, drag objects into place in the view, and add effects, looks, skies and music from the tabs. Save whenever you like.</p> },
    { id: "share", title: "Share it with your class", shot: "share", alt: "The builder settings switched to Anyone with the link, with a Copy the link button",
      body: <p>Switch it from Only you to Anyone with the link, press Save, then copy the link into your class page, slides or an email. It opens in any browser on a laptop, tablet or phone.</p> },
    { id: "play", title: "Play it together", shot: "play", alt: "A scavenger hunt being played in the tomb of Seti I, with a friendly ghost on the stairs and the first clue in the corner",
      body: <>
        <p>Students look around and move through the space on their own. A tour leads them stop by stop, and a hunt counts every find until they reach the end.</p>
        <p className={hint}>Each student types their name before they start, and Class results in the builder shows who found what and who finished.</p>
      </> }
  ];

  return <SiteShell>
    <SiteHeader brand={brand} home={user ? "/account" : "/learn"} nav={nav} account={user?.email} signOut={user ? "account" : undefined} />
    <SiteMain>
      <PageHeader crumbs={[user ? { href: "/account", label: "Your spaces" } : { href: "/", label: brand }, { label: "How it works" }]} title={title}
        description="For teachers and students. Build inside a real tomb, temple or museum, and share it with your class as one link." />
      <div className="-mt-2 mb-16 flex flex-wrap gap-3 animate-rise sm:mb-24" style={{ animationDelay: "80ms" }}>
        <a className={cn(buttonVariants({ size: "lg", variant: "brand" }), "group/button w-full sm:w-auto")} href={start}>Start building{arrow}</a>
        {hunts.length > 0 && <a className={cn(buttonVariants({ size: "lg", variant: "outline" }), "group/button w-full sm:w-auto")} href="#examples"><Play aria-hidden="true" />Play a scavenger hunt first</a>}
      </div>

      <ol className="grid gap-16 sm:gap-24">
        {steps.map((step, index) => <li key={step.id} id={step.id} className="group/step grid scroll-mt-20 items-start gap-6 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)] lg:gap-12" aria-labelledby={`${step.id}-title`}>
          <div className="grid gap-3 leading-7 text-foreground/90 lg:sticky lg:top-24">
            <span className="w-fit rounded-full border bg-background px-2.5 py-0.5 font-mono text-xs font-medium tabular-nums shadow-xs transition-colors duration-300 group-hover/step:border-foreground group-hover/step:bg-foreground group-hover/step:text-background">L.{index + 1}</span>
            <h2 id={`${step.id}-title`} className="text-2xl font-semibold tracking-tight text-foreground">{step.title}</h2>
            {step.body}
          </div>
          <figure className="overflow-hidden rounded-xl border bg-muted shadow-sm transition-[translate,box-shadow] duration-300 group-hover/step:-translate-y-0.5 group-hover/step:shadow-lg">
            <img src={`/learn/${step.shot}.webp`} alt={step.alt} width={1600} height={1000} loading={index < 2 ? "eager" : "lazy"} decoding="async" className="block h-auto w-full" />
          </figure>
        </li>)}
      </ol>

      {hunts.length > 0 && <section id="examples" aria-labelledby="examples-title" className="mt-24 scroll-mt-20">
        <div className="mb-6 space-y-1">
          <h2 id="examples-title" className="text-2xl font-semibold tracking-tight">Play one first</h2>
          <p className="text-sm text-muted-foreground">Scavenger hunts made with this builder. Open one to see what your students will see.</p>
        </div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,240px),1fr))] gap-x-5 gap-y-8">
          {hunts.map(hunt => <a key={hunt.id} className="group/tile block min-w-0 rounded-xl outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" href={hunt.path}>
            <div className="relative aspect-[3/2] overflow-hidden rounded-xl border bg-muted shadow-xs transition-[translate,box-shadow] duration-200 group-hover/tile:-translate-y-0.5 group-hover/tile:shadow-md">
              {hunt.thumbnail && <img src={hunt.thumbnail} alt="" loading="lazy" decoding="async" width={960} height={640} className="size-full object-cover transition-transform duration-500 ease-out group-hover/tile:scale-[1.03]" />}
              <span aria-hidden="true" className="absolute bottom-2.5 left-2.5 inline-flex translate-y-1 items-center gap-1 rounded-md bg-background/95 px-2.5 py-1 text-xs font-medium opacity-0 shadow-sm transition-all duration-200 group-hover/tile:translate-y-0 group-hover/tile:opacity-100"><Play className="size-3" />Play</span>
            </div>
            <div className="grid gap-0.5 px-0.5 pt-3"><h3 className="text-sm font-medium group-hover/tile:underline group-hover/tile:underline-offset-4">{hunt.title}</h3>{hunt.space && <p className="text-sm text-muted-foreground">{hunt.space}</p>}</div>
          </a>)}
        </div>
      </section>}

      <section aria-labelledby="end-title" className="relative mt-24 flex flex-col gap-6 overflow-hidden rounded-2xl border bg-muted/40 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-10">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(var(--border)_1px,transparent_1px)] bg-[size:18px_18px] [mask-image:radial-gradient(ellipse_at_right,black_10%,transparent_65%)]" />
        <div className="relative space-y-1">
          <h2 id="end-title" className="text-2xl font-semibold tracking-tight">Ready to make one?</h2>
          <p className="text-muted-foreground">Start with any space and change everything the builder drafts.</p>
        </div>
        <a className={cn(buttonVariants({ size: "lg", variant: "brand" }), "group/button relative w-full sm:w-auto")} href={start}>Start building{arrow}</a>
      </section>
    </SiteMain>
    <SiteFooter brand={brand} links={legal} />
  </SiteShell>;
}

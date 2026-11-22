# Interface design system

SPHR's interface is built with [shadcn/ui](https://ui.shadcn.com/) (new-york style,
neutral base color) on Tailwind CSS v4, with Radix primitives and Lucide icons.
Use shadcn's own components and composition patterns wherever one fits, and follow
the look of ui.shadcn.com: neutral surfaces, 1px borders, `rounded-md`/`rounded-xl`
corners, quiet shadows, `text-sm` controls and clear type hierarchy.

The account pages (app.spacery.dev/account and everything under it) use shadcn the
way the marketing site (spacery.dev) does, so moving between the two feels like one
site: the same tokens (`--radius` 0.625rem, the brand red `oklch(0.63 0.2 29)`), the
same faces, the same header and footer, large bold page titles with breadcrumbs, and
one red call to action per page. Sign-in pages copy spacery.dev's `/login` and
`/signup`: cream graph paper, a white card ruled in ink across the top, a pixel label
with a red reference code, and square fields and buttons. When spacery.dev's design
changes, change these pieces to match.

There are two surfaces:

- **Pages outside the viewer** (sign-in, accounts, spaces, plans, the upload sheet,
  administration, the collection, policies and errors) use shadcn's **light** theme.
- **The viewer and its editors** (loading screen, viewer controls, guided tour
  overlays, tags, the space editor and tour builder) use shadcn's **dark** theme.
  `components/ThemeScope.tsx` adds `.dark` to `<html>` while they are mounted, so
  menus, dialogs, popovers and toasts rendered in portals are dark too. Controls that
  float over a capture use the frosted `.viewer-glass` surface (`app/globals.css`).

Photographic and 3D content keeps its own colors.

## Source and implementation

- `app/globals.css` holds the shadcn tokens (`:root` light, `.dark` dark) and maps them
  into Tailwind with `@theme inline`. Extra tokens: `--brand` (the brand red: the main
  call to action and reference codes), `--info`, `--success`, spacery.dev's print stock
  (`--paper-cream`, `--ink`, `--hairline`), the utilities `graph-paper` and
  `pixel-label`, and the animations `animate-rise`, `animate-pop`, `animate-shimmer` and
  `animate-pin-pulse`. `tw-animate-css` provides shadcn's
  `animate-in`/`fade-in`/`zoom-in-95`/`slide-in-from-*` utilities.
- `components/ui/` are shadcn components added with the CLI (`components.json`). Add
  more with `npx shadcn@latest add <name>`; the CLI sometimes writes `from "cn"` for the
  `cn` helper, which must be `from "@/lib/utils"`, and may add a stray `cn` npm package.
- Shared page pieces live in `components/site/`: `SiteShell`, `SiteMain`, `PageHeader`
  (breadcrumbs, title, lede, actions) and `Crumbs` (`Page.tsx`); `SiteHeader`, laid out
  like spacery.dev's: the pixel wordmark, a shadcn `NavigationMenu`, Log in and Sign up
  when signed out or the account menu when signed in, the red "Upload a capture"
  (`/account?upload=1` opens the upload sheet, after sign-up if needed), and a `Sheet`
  menu on phones; `SiteFooter`, `SectionHeader`, `PixelLabel`, `RefCode` (red pixel
  reference codes such as "01" or "8.1"), `StatusMark` (status badge with a colored dot)
  and `Wordmark` (`Chrome.tsx`); `AuthShell` (the graph-paper sign-in card), `ErrorSheet`,
  `SpaceUsage`, `PolicyPage`. Account pages sit in `AccountShell`: the header with a sidebar
  toggle, shadcn's `Sidebar` on the left (whose account it is, Your work, Account, Help, and the
  signed-in person with sign-out; an icon rail when collapsed with the toggle or ⌘B, kept in the
  `sidebar_state` cookie; a sheet on phones), and the page's `SiteMain` to its right. The sign-in parts (`AuthHeading`, `SubmitButton`,
  `PasswordInput` with Show/Hide, `FormError`, `FormNote`, `AuthSwitch`) are exported from
  `components/AccountAuth.tsx`.
- Fonts match spacery.dev: Arimo for text (`font-sans`, regular and bold only, as the
  marketing site loads them, so `font-medium` reads regular and `font-semibold` bold)
  and Silkscreen for the wordmark, labels and codes (`font-pixel`), both bundled in
  `app/design-system/fonts/` under the SIL Open Font License. Geist Mono (the `geist`
  package) sets code and numbers that need a monospace face.
- `toast()` from `sonner` reports saves, copies and failures; `<AppToaster />` in the
  root layout follows the light/dark scope. Keep inline `Alert`s for errors that must
  stay next to a form.
- The document never scrolls (the viewer fills it): pages scroll inside `SiteShell`.

## Composition and controls

Use sentence case for labels and preserve proper scene titles. Buttons are shadcn
`Button`s: `brand` (spacery.dev's red) for the one main action of a page, such as
adding a space, signing in or paying; `default` for other primary actions such as
saving; `outline`/`secondary` for others,
`ghost` for toolbars, `destructive` only for deleting, `link` for inline actions.
Icon-only buttons carry an accessible name and a `Tooltip`. Forms use `Field`,
`Label`, `Input`, `Textarea`, `Select`, `Switch`, `Checkbox` and `RadioGroup`;
confirm destructive actions with `AlertDialog`. Group content in `Card`s, list rows
with `Item`, show empty states with `Empty`, loading with `Skeleton` or `Spinner`,
data in `Table`, and states with `Badge`/`StatusMark`.

### Motion

Interactions should feel responsive and alive without getting in the way:

- Buttons, links, rows and cards transition color/shadow/transform over 150–200ms;
  cards lift slightly on hover (`hover:-translate-y-0.5 hover:shadow-md`), arrows nudge
  (`group-hover:translate-x-0.5`), icons rotate or scale on toggle.
- Panels, popovers and cards enter with `animate-in fade-in zoom-in-95` or
  `slide-in-from-*`; page headers and lists use `animate-rise` with small staggered
  `animationDelay`s.
- Progress, upload and agent activity animate continuously (`animate-shimmer`,
  `animate-pulse`, `Spinner`).
- `prefers-reduced-motion` collapses all CSS animation and transition durations
  (`app/globals.css`). Camera motion in the space is scene behavior, not UI motion.

## Viewer contract

These rules are behavior, not styling, and stay true in any visual design:

The collection has no visible heading, counts, instructions or operator branding.
When access control is enabled, its compact footer links to the local `/admin` login.
Without access control there is no footer. Do not hard-code a deployment's copyright,
account services or external signup links in the open-source UI. Keep the
search/sort controls and photographic cards. Each card contains only a linked
thumbnail and title; authored stories also carry a small “Guided tour” label. An
All / Guided tours / Spaces filter separates stories from free exploration. Avoid
location counts, IDs, or copy-link controls. Preserve searching by title/ID, sorting,
canonical URLs, keyboard focus, and accessible control names. Share/copy-link and
fullscreen buttons are absent from the viewer; canonical scene URLs remain available
in the address bar. Visibility controls belong on `/admin`.

Viewer controls are compact icon buttons (40–44px targets) with tooltips. Show mute
only when the normalized scene/tour audio configuration contains a nonempty audio
URL. Do not expose a markers or debug button. Put viewer settings (guide/free-explore
toggle, tags, optional mute) in the top header; omit the settings group when none are
available. The guide control is a `Switch` to the left of the visible label “Guide”,
with `role="switch"` and `aria-checked`; do not replace it with a lightbulb icon. The
header stays one row on phones (the title truncates). Put the dollhouse control at the
bottom only in free exploration; never show it while guided mode is active.

Tour copy is anchored at the bottom-left on desktop in a compact panel, with Next fixed
at the bottom center. Center the Next button itself; the smaller Previous button must
not offset it. This is a hard deployment gate at every viewport width, during
transitions, and for the final Continue exploring action. Reserve clearance above
navigation so copy cannot overlap it. On smaller screens, copy and navigation share one
full-width bottom panel that keeps to the bottom half of the screen; long copy scrolls
and navigation stays visible. Legacy `textPosition` values must not move copy.

On mobile guided tours, Next is a full-width 48px text button at the bottom, with a
smaller Previous button above it. Next is light with dark text (shadcn `default` in the
dark theme). Desktop Next also has a visible text label. Do not expose a text visibility
toggle; authored copy stays visible in guided mode. Scenes open directly after
loading, with no intro or Start/Free Explore action. If the first authored stop has no
copy or media, show the saved tour description there. Tourless captures open free
exploration; authored tours start guided. While assets load, show the space's blurred
thumbnail with the scene title and real loading progress; remove the loader
immediately when ready and offer Retry only on a real error.

### Tags

Tags are Mattertag-style pins on the capture's surfaces (`lib/space-tags.ts`): a
colored disc on a short stem, sized in screen pixels and hidden behind walls. Hovering
one previews its title; clicking opens its card (title, photo/video, description with
linked addresses, link out) and turns the view toward it. The header's tags button
opens a searchable list (shadcn `Command`) with a switch to hide tags; the card steps
to the previous/next tag. Labels (`kind: "label"`) are text annotations that float in
the space as pills instead of discs. Owners add, place, edit, recolor, re-place and
delete tags in the space editor; `?tags=0` (or Matterport's `?mt=0`) hides them in an
embed, and `?tag=<id>` opens one.

## Verification

Run `npm run typecheck`, `npm run build`, and the canonical scene route checks.
Inspect real desktop and mobile collection, search/empty states, automatic entry,
panorama, dollhouse and double-click return, tags, and an authored 3DGS tour.
Check narrow (320px) viewports, keyboard focus and both themes. Do not infer scene
correctness from CSS checks or a successful build.

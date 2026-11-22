# SPHR workspace

This directory is the Git repository and Next.js application. From the parent
`sphr` workspace, run application commands with `sphr-next` as the working directory.
Keep existing user changes. Build complete implementations and inspect real rendering.

## Local workflows

- Matterport ZIP/E57 ingestion or repair: read [.agents/skills/sphr-matterport/SKILL.md](.agents/skills/sphr-matterport/SKILL.md).
- Panorama interaction changes: read [.agents/skills/sphr-360/SKILL.md](.agents/skills/sphr-360/SKILL.md).
- Guided tours, scavenger hunts, placed objects and effects: read [docs/tours-and-effects.md](docs/tours-and-effects.md).
- Authored tours: read [.agents/skills/sphr-tour/SKILL.md](.agents/skills/sphr-tour/SKILL.md).
- Verification: read [.agents/skills/sphr-verify/SKILL.md](.agents/skills/sphr-verify/SKILL.md).
- Roles and their handoffs live in `.agents/agents/`; these are responsibilities,
  not a requirement to spawn agents or to create separate user tasks.

The importer is tracked in `scripts/matterport/`. Generated packages live in
`public/datasets/matterport/` and are ignored by Git. Raw exports stay outside `public`.
All captures use the same calibrated pipeline and generic viewer; no per-capture
runtime transforms, image permutations, camera-height constants, or custom UI branches.
Keep capture-specific IDs, configurations, source filenames, and migration reports
out of committed code and examples. Store them in ignored local records or the
external capture store. Use generic fixtures in regression tests and parameterized
paths in examples. GitHub changes must apply across captures.

The homepage is the scene collection. Canonical links are `/s/<sceneId>/<title-slug>`;
IDs persist in package manifests across reimports and title changes. See
[collection and hosting](docs/scene-library.md). Never regenerate IDs for existing scenes.
Read [hosting](docs/hosting.md) before publishing. Deployments supply their own
origins, bucket, private state directory and credentials through ignored environment
files. Keep site branding, DNS rules, machine names, operator paths and deployment
records outside Git. A clean checkout must use local assets and no operator-specific
copyright or account links. Use `npm run scenes:publish` with explicit destinations;
publish immutable assets before merging the catalog and preserve other scene entries.
When access control is enabled, new scene IDs default to Private. Preserve the
configured state directory across deploys; it contains account and visibility data.
Website visibility gates the viewer only. Do not change asset bucket permissions
when changing a scene's website visibility.
Optional customer accounts, Stripe billing, uploads and the agent processing queue are
documented in [accounts](docs/accounts.md); customer uploads are untrusted input, and the
agent that processes them never holds publishing or worker credentials.

## Current viewer contract

Only native SPHR renderers are supported. Never embed Matterport or treat hosted links
as completed migrations. Recover calibrated native assets first; unresolved sources
stay unpublished and are recorded in migration audits.

Every space opens automatically when ready, with no intro or Start/Free Explore gate.
Imported scans enter free exploration (`tour.tour_data.mode: "explore"`); authored
tours start guided and alone expose the Guide toggle and Previous/Next. The top header
contains the scene title and viewer controls, including a switch followed by “Guide”
for toggling guided/free-explore mode. Do not use a lightbulb for this control.
Do not show share/copy-link or fullscreen buttons in the viewer.
Keep tour copy at the bottom-left on desktop and in a full-width bottom panel on smaller screens.
Legacy textPosition values do not override this layout.
HARD GATE: Next itself must always be horizontally centered at the bottom of the
viewport, including while moving and on the final Continue exploring action. Never
align it to a corner or center the combined Previous/Next group instead. Verify
rendered button bounds at desktop, breakpoint, and 320px mobile widths before deployment.
On mobile, keep a full-width 48px Next text button at the bottom, with a small Previous
button above it. The header stays one row (the title truncates), and the stop text scrolls
in a panel that keeps to the bottom half of the screen. Dollhouse stays at the bottom and is visible only in free exploration.
Show the Next label on desktop too. Do not expose a text visibility toggle; authored copy stays visible in guided mode.
Other viewer controls use accessible icon buttons. Show mute only
when audio is configured; never expose the debug markers button in the viewer. Single-click a
floor marker or nearby floor in first person to move to a reachable scan. Double-click dollhouse surfaces/markers to enter a scan;
double-click empty background to return to the current scan.
Splat spaces without panoramas walk freely: the ring cursor lies on the splat surface, a
click walks there (stood at the measured eye height), WASD walk with Q/E to sink and rise,
Shift to run and the side arrows to turn, and double-clicking from the dollhouse steps in.
Where the browser offers immersive VR (not on phones), a headset icon button opens the space
in the headset (see docs/tours-and-effects.md). Moves in a headset fade through black instead
of gliding, the horizon never tilts, and the tour's text and buttons show on a panel in the
space. Hover tests in a headset stay cheap (rings, object boxes, the floor); exact mesh and
splat tests run only on a press.

Check real asset integrity and source alignment, then inspect actual browser behavior.
When host browser tools are provided, follow their interaction policy; standalone
Playwright helpers do not override that policy. Never equate a successful import,
HTTP 200, resource prefetch, or synthetic unit test with a visually verified scene.

## Interface design

The interface is built with shadcn/ui (new-york, neutral) on Tailwind CSS v4 with Radix and
Lucide, set in Arimo and Silkscreen like spacery.dev. Use shadcn components from `components/ui/`
and the shared page pieces in `components/site/`, follow the look of ui.shadcn.com, and keep the
account pages consistent with spacery.dev's shadcn pages (same header, footer, type and red call
to action; sign-in pages on its graph paper). Pages outside the viewer (accounts,
spaces, plans, the upload sheet, administration, the collection, policies and errors) are light;
the viewer and its editors are dark (`components/ThemeScope.tsx`), with frosted `viewer-glass`
controls over the space. Read [docs/design-system.md](docs/design-system.md) before interface
changes; tokens live in `app/globals.css`. Keep the collection free of an H1/hero. Next is light
with dark text, never an accent fill. Icon buttons carry accessible names and tooltips; keep
keyboard focus rings and active indicators, and respect reduced motion.

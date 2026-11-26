# Customer accounts, billing and hosted processing

SPHR can optionally let people create their own accounts, pay per hosted space, upload
capture data and have it processed into a space by a coding agent. Everything here is off
unless configured; a self-hosted installation without these settings behaves exactly as
described in [hosting](hosting.md).

The flow for a customer:

1. Sign up with Google, Apple, LinkedIn, or an email address and password (`/account/signup`).
   Email accounts confirm their address before adding spaces.
2. Add a space. *Add a space* (or files dragged anywhere onto *Your spaces*) opens a
   full-screen sheet that takes files or whole folders. The space is created at once, titled
   from the file or folder names (the customer can change the title then or later). An
   account's first space is its **free private preview** (see below): its files upload and
   are processed with nothing to pay, and payment comes when the result is ready, to publish
   it or keep it. Any other space starts hosting first: the sheet shows the ways to pay with
   pay as you go chosen (a price per space each month) beside any plans that cover a set
   number of spaces for one price, payment opens in a new tab for the chosen one, and the
   dropped files start uploading in the first tab as soon as it goes through. On pay as you
   go, later spaces join the same subscription, prorated on the next invoice. On a plan,
   spaces are added until the plan is full; the sheet then keeps the files while the customer
   moves to a plan with room. Prices appear in the sheet, on the plan page (`/account/plan`)
   and, for subscribers, above their spaces. Sign-in, sign-up and an account without spaces
   leave them out, because many visitors sign in only to open a space. When `SPHR_SOURCE_URL`
   is set, the plan choice notes that the service is open source and links to its code, and
   when `SPHR_SALES_EMAIL` (or else `SPHR_CONTACT_EMAIL`) is set it offers larger customers an enterprise plan by email.
3. Capture files of any kind upload from the sheet: Matterport or other E57 exports, Gaussian
   splats, 360 photos or video, ordinary video, lidar point clouds, scanned meshes. Browsers
   upload directly to a private Cloud Storage bucket in resumable 8 MiB chunks, so interrupted
   multi-gigabyte uploads resume. Uploads keep going after the sheet is closed while the page
   stays open, and each space's card shows its progress.
4. Processing starts on its own 10 seconds after an upload finishes (the customer can start it
   at once or wait to add more files, and leaving the page during those seconds starts it at once).
   Files added later to a hosted space wait until the customer reprocesses it. A waiting agent
   runner picks the job up within seconds, and the cards and the space page show the agent's
   latest step as it works. The customer is emailed when processing starts, when the space is
   published (with its preview image) and when it cannot be finished (including a job whose
   worker went quiet on its last attempt, which is worded as our failure, not the files'), and can then preview
   it, make it public, and edit its title, start view and thumbnail (a free preview waits for hosting before it
   can be made public). If the upload cannot become a space, the page says what to upload instead.

## Matterport links

The sheet also takes the link to a Matterport space, for customers who have no E57: the showcase address
(`my.matterport.com/show/?m=…`), a Matterport Cloud or Discover page, or the embed code. The link is checked
first (`POST /api/account/matterport`), which asks Matterport's model graph, as its showcase does, whether the
space opens without signing in and what it is called (the space's title). A private, password-protected,
missing or combined space is turned away with what to do instead; when Matterport cannot be reached the link
is accepted unchecked and the worker meets the same problems later. The customer must tick *I own this space
or have the owner's permission*. The space is then created with the link (`customer_spaces.source`, which keeps
when the permission was given) under the same payment and free-preview rules as uploads, and processing starts
as soon as the space is paid for or is the preview, with no files and no countdown. Its page shows the link
instead of files, and processing it again downloads the space anew. It becomes a tour.

The worker is given the link in the job's `source`. Before the agent starts, the runner downloads the space
from Matterport into `input/matterport-<model>/` (`scripts/worker/matterport-link.mjs`: the 360 photos at the
best resolution Matterport offers the public, the 50k dollhouse mesh with its textures, the cover picture and
the Mattertags; see [Matterport viewer archives](matterport-web-archives.md)), and the agent imports it with
the `sphr-matterport-link` skill. A space Matterport will not open fails with what to fix; Matterport being
unreachable gives the job back for later, and the runner then leaves every Matterport link alone for a while
(5 minutes, doubling up to an hour) while uploads go on; a pause Matterport asks for (`Retry-After`) is kept.
The operator's Discord notices carry the link.

### Lists of Matterport links

Customers leaving Matterport often have dozens of spaces. `/account/import` (linked from the sheet) takes a
pasted list of links or a CSV file of them: links in any column, a `title` or `name` column for titles, each
space once (`readMatterportList` in `lib/matterport-link.ts`). The customer confirms once that they own the
spaces or have their owners' permission, and `POST /api/account/imports` keeps the list (tables `imports` and
`import_items`, `lib/server/imports.ts`). Each link is checked with Matterport as a single link is, three at a
time; a space that will not open, a combined space, one already in the account or already on its way is left
out with the reason. A list holds at most `SPHR_IMPORT_MAX_LINKS` links (200).

The links then come over as a queue, each becoming an ordinary space made from a link when its turn comes:

- At most `SPHR_IMPORT_PARALLEL` (1) of an account's list spaces are queued or processing at once, so one
  customer's list never fills the worker's queue; another customer's job waits behind one of them at most.
- Lists use at most `SPHR_IMPORT_DAILY` (15) of the account's 20 daily submissions, leaving the rest for the
  customer's own uploads; the next space waits for the day's window to end.
- Payment and the free preview work per space as for a single link. Before hosting starts, the first space is
  the free preview when it is on offer, and otherwise waits for payment so Checkout has a space to bill; the
  rest wait until hosting starts (`/account/plan?import=<id>`, which returns to the list). With hosting each
  space joins the subscription as it is made, and a full plan holds the list until the plan has room.

The queue moves when one of its spaces finishes (the worker routes), when the list's page asks, on returning
from Checkout and once a minute (`instrumentation.ts`). `/account/import/<id>` follows every link (checking,
waiting with how many come first or when its day starts, processing, ready with a link to open it, or the
note for one that needs attention) and says what holds the list back, with the button for it. Customers can
take waiting links off the list or stop the rest. One email says the list was received and one says it is
done; the spaces of a list send no emails of their own, except a free preview's ready email. The operator
hears of each list and of its end, and still of each space that needs attention.

## The free preview

Payment used to come before any result, and the people who stopped at that screen never saw what the
service does. Now an account's first space is a free private preview (`lib/server/previews.ts`, with the grants
in `preview_grants` in the state database):

- **What it is.** A signed-in customer with a confirmed email uploads one capture and has it processed with
  nothing to pay. The space is an ordinary space whose grant marks it. Only its owner (and team, and the
  operator) can open it: it cannot be public, embedded, built on by others or listed on a profile, because those
  need hosting. Tours and scavenger hunts stay free, but on the customer's own space they start once it is hosted,
  as before; the operator's public spaces are open to builders as always.
- **The window.** It starts when the first result is ready, not when the space is made or queued, and lasts
  `SPHR_PREVIEW_DAYS` (7). Then the space goes offline, with a notice on its page and the dashboard. Starting hosting
  at any time, before or after, makes it a normal hosted space with the same link and ID, counted like any other
  space in the subscription. Payment from a preview's page returns to that page (`/account/spaces/<id>`), where the
  result screen shows the date, the price from Stripe and one button that opens Checkout. The ready email, the dashboard
  and the plan page (`/account/plan?space=<id>`) say the same.
- **Limits**, because each run costs agent time. One preview for each account, for good: deleting and adding
  again does not earn another, but a preview deleted before anything was submitted costs nothing and is given back.
  Up to `SPHR_PREVIEW_MAX_FILES` (500) files and `SPHR_PREVIEW_MAX_GB` (5) gigabytes in the space, enforced when each
  file is registered, so a page or an agent cannot get past them; and `SPHR_PREVIEW_MAX_RUNS` (3) agent runs, held
  jobs not counted. New previews are limited to `SPHR_PREVIEW_DAILY_LIMIT` (10) across the site in any 24 hours and
  `SPHR_PREVIEW_ADDRESS_LIMIT` (5) from one network address. A capture over the limits, a used preview or a spent
  budget falls back to the old way (the space waits for payment, with the reason shown), and a space waiting for
  payment can be turned into the preview from its page while the preview is still unused. Jobs of previews run
  after jobs of hosted spaces (`jobs.preview`), so a flood of previews never delays a customer who pays.
- **Manual approval.** A bigger capture, such as a very large E57, needs payment or the operator's approval.
  Approve it by raising the account's limits on its grant, before or after the account makes the space:

  ```sh
  sudo -u sphr sqlite3 /var/lib/sphr/admin.sqlite "INSERT INTO preview_grants(user_id, granted, max_files, max_bytes, note)
    SELECT id, datetime('now'), 500, 60000000000, 'approved for the 36 GB E57' FROM users WHERE email = 'person@example.com'
    ON CONFLICT(user_id) DO UPDATE SET max_files = excluded.max_files, max_bytes = excluded.max_bytes, note = excluded.note;"
  ```

  A row with no space (`space_id` NULL) is an unspent preview with those limits. Give a preview back the same way
  (`UPDATE preview_grants SET space_id = NULL, ready = NULL WHERE user_id = …`), or extend a window by moving `ready`
  later.
- **Measuring it.** The server records `preview_started`, `preview_declined` (with the reason), `preview_ready`,
  `publish_gate_hit` (someone tried to make a preview public), `publish_paid` (a subscription started for an
  account that had a preview) and `space_published`; pages send `publish_gate_shown` and `preview_opened`. The
  analytics report (`/admin/analytics`) has the funnel in that order and a table of where people who started a
  preview stopped.

Account emails (address confirmation, password resets, sign-in changes, the processing
notices above, and billing notices when a payment fails, a cancellation is scheduled or hosting
stops) are sent as HTML with a plain-text alternative, laid out after the 1975 NASA
Graphics Standards Manual. The templates are in `lib/server/emails.ts`. Every email carries a
Reply-To of `SPHR_MAIL_REPLY_TO`, or else `SPHR_CONTACT_EMAIL`, and the notices that ask the
customer to act name the contact address. A failed send is logged and never fails the request,
webhook or job that prompted it.

Customer spaces are listed from the application database, never from the shared
`index.json` catalog, so they do not appear in any public listing. *Private* means the
viewer page requires the owner's (or the operator's) sign-in. The published asset files
are served from unguessable URLs, so they are private only if the asset bucket does not
allow anonymous object listing; see [upload and asset storage](#upload-storage).

On pay as you go, the subscription quantity always equals the customer's spaces that are
not deleted. Deleting a space lowers it (credited on the next invoice). A plan is one unit
whatever the number of spaces, and a customer cannot add more spaces than it covers. Plans
change on the plan page: the subscription item moves to the new price at once, and the
difference is prorated onto the next regular invoice. A plan must cover every space the
customer has. If a subscription ends or stays unpaid, the customer's spaces go offline
until billing restarts; `past_due` subscriptions stay online while Stripe retries the payment. The operator's `/admin`
login is separate and continues to see and manage every space.

## Publishing from a customer's own agent

A customer can let their own agent (Claude, Codex, Grok Build, Antigravity and others that run MCP
servers) publish captures for them. Two connectors share the same account routes, limits and billing:

- **The local connector** (`connector/`) is a dependency-free MCP server that runs on the customer's
  computer, so it can read multi-gigabyte captures from disk. It uploads in the background, in the
  same resumable chunks as the browser, keeps going if the chat ends and submits the space when the
  upload finishes. `node connector/build.mjs` packages it for one site: a Claude Desktop extension
  (`.mcpb`), a versioned tarball for `npx -y <url>`, a skill and a setup page for agents. The site's
  name and addresses are stamped in at build time, so none are committed.
- **The hosted endpoint** (`/mcp`, Streamable HTTP) serves agents that run in the cloud and take a
  connector URL (Meta Muse, claude.ai, ChatGPT). It cannot read the customer's disk: it uploads files
  the agent holds itself and otherwise sends the customer to the space's page to drop files. Set
  `SPHR_AGENT_CONNECTOR_URL` to the setup page to have it mention the local connector.

Agents link the way a TV signs in. The agent asks `/api/agent/link` for a code and opens
`/account/connect/<code>` in the customer's browser, where they sign in and approve it; the agent
then collects a bearer token from `/api/agent/token`. Tokens (`sphr_…`, stored hashed) can add and
read spaces, upload, submit, change visibility and start Checkout. Deleting spaces, the billing
portal, plan changes, account settings and approving other agents stay with the browser session.
Tokens are listed under *Linked agents* on *Your spaces*, where the customer can unlink them, and are
revoked with the customer's sessions on a password reset. Payment always happens in Stripe
Checkout in the customer's browser; the agent never handles card details. Checkout started by an
agent returns to a page that tells the customer to go back to it. A hosted session keeps its link
code and token sealed with a key derived from the session ID, which only the agent holds.

### Agents that sign in with OAuth

Apps that take a connector address and support MCP authorization (claude.ai, ChatGPT, Cursor, Claude Code
and others) can sign in instead of linking with a code. `lib/server/agent-oauth.ts` is the OAuth 2.1
authorization server for `/mcp`:

- `/.well-known/oauth-protected-resource` (and `…/mcp`) names `<origin>/mcp` as the resource, this site
  as its authorization server, and the site's name in lowercase as the one scope. It links
  `SPHR_AGENT_CONNECTOR_URL` as the documentation when that is set.
- `/.well-known/oauth-authorization-server` (and `…/mcp`) lists `/oauth/authorize`, `/oauth/token`,
  `/oauth/register` and `/oauth/revoke`. Clients are public (no secret) and use PKCE with S256.
- `/oauth/register` registers clients (RFC 7591) for https redirect URIs, http on a loopback host
  (any port when signing in) and Cursor's own `cursor://anysphere.cursor-mcp/oauth/callback`. The same
  name and redirect URIs get the registration they already have. Each address may add
  `SPHR_OAUTH_REGISTRATIONS_PER_IP_PER_HOUR` new clients an hour (60) and try ten times as often.
  The consent page believes a vendor's name (Claude, ChatGPT, Cursor, Antigravity) only when the
  redirect is that vendor's own, or a program on the person's computer for the command-line agents;
  anything else that uses such a name, or the site's own, is shown as unverified.
- `/oauth/authorize` needs the customer's session (it sends them to sign in and back), then shows the
  app, the account, where the browser returns and what the app can do, with Allow and Deny. The choice
  is a same-origin form with a token tied to the session. A code is single-use, lasts 10 minutes and
  is bound to the client, redirect URI, PKCE challenge, customer and resource.
- `/oauth/token` exchanges codes and refresh tokens. Access tokens (`sphr_at_…`) last an hour and
  refresh tokens (`sphr_rt_…`) 90 days; each refresh rotates the refresh token, and a refresh token
  used twice ends the connection. `/oauth/revoke` (RFC 7009) ends the connection of the token it is
  given. Only SHA-256 hashes of codes and tokens are stored, in the `agent_oauth_*` tables of
  `admin.sqlite`, and none is logged.

An access token works at `/mcp` only. Every tool then runs for that customer, as if `link_account` had
succeeded; `link_account` says the connection is linked and `unlink_account` ends it. Connections are
listed with linked agents on *Your spaces*, where the customer can unlink them, and end on a password
reset. A customer keeps their 20 most recently used OAuth connections.

The transport itself needs no credentials, so apps without OAuth keep linking with a code. `/mcp`
answers 401 with `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource",
scope="<scope>"` only when a request carries a token that does not work. Apps differ in what starts
their sign-in:

- ChatGPT reads the metadata itself. Each tool lists `noauth` and `oauth2` in `_meta.securitySchemes`,
  and a tool called before the agent is linked returns its error with `_meta["mcp/www_authenticate"]`,
  which shows ChatGPT's sign-in prompt.
- claude.ai starts OAuth only when a request is answered 401. `SPHR_MCP_OAUTH_CHALLENGE` names the
  agents (as *Linked agents* shows them, comma-separated, or `*` for all) whose tool calls are answered
  401 before they are linked, instead of with a link code. `SPHR_MCP_OAUTH_CHALLENGE=Claude` asks
  claude.ai, Claude Desktop and Claude mobile to sign in; `initialize` and `tools/list` still answer
  without credentials. Unset, every agent links with a code.

`node scripts/test-agent-connector.mjs` drives both connectors end to end against a development
server with local stand-ins for Stripe, Google and email. `node scripts/test-agent-oauth.mjs` drives
the OAuth sign-in the same way.

## Customers' tours and scavenger hunts

A signed-in customer with a confirmed email can build guided tours and scavenger hunts on any of
their own finished, hosted spaces and on any public space open to builders (Matterport embeds
excepted), from *Make a tour or hunt* on *Your spaces*, from a space's page, or from *Make a
scavenger hunt here* in the corner of the viewer on those spaces and on tours built on them (it opens
the picker in a new tab with that space and a hunt chosen, signing the visitor in first; a new tab
keeps the tour open and lets sign-in work where the viewer is framed on another site). The operator's public spaces are open to
builders unless the operator unticks *Others can build tours on it* on the admin card. A
customer's space is open only once its owner ticks *Allow others to build on this space* on the
space's page, and only while it is public and hosted; such spaces are reached from their links and
never listed in the picker, and closing one takes the tours others built on it offline (the
`builders` table in the state database holds each choice). Each tour is its own
record (`user_tours` in the state database) pointing at a space; the space itself never changes,
and a tour does not count as a space for billing. Building is free and needs no plan or card,
by hand and with people's own agents. The tour agent (`lib/server/tour-agent.ts`), which runs on
the operator's own machine, drafts `FREE_AGENT_DRAFTS` (3) times every 30 days for an account
without a plan; after that the agent route answers 402 with the plan page's address
(`/account/plan?build=<scene>`), which the builder links and agents relay. A plan with a price
subscribes as usual; pay as you go before any space opens Checkout in setup mode, which only saves
a card (made the customer's default, so hosting a space later reuses it) and records
`users.card_saved`. Either one lets the agent draft without the monthly limit. Accounts that made
tours before plans were asked for (5 October 2026) keep the agent. Tours start private and get their own link,
`/t/<id>/<title>`, which the customer can share with anyone; tour pages are never indexed. A
shared tour of a private space opens that space for the link's visitors, which is the customer's
choice. When the space stops being available (the operator makes it private, the customer deletes
it or hosting lapses), its tours go offline and can only be deleted.

**Class results** (`lib/server/tour-plays.ts`). When a shared tour or hunt is opened by anyone but
its owner, the viewer asks the player's name once a browser session (`components/PlayerName.tsx`;
playing without one is always offered) and sends each find, stop and the finish, and the time the
page was looked at (`lib/play-report.ts`, to `/api/tours/<id>/plays`). Plays are kept a year in
`tour_plays`. The owner sees them on `/account/tours/<id>/results`, linked from the builder: every
count, the first `FREE_PLAYERS` (5) players without a plan, and all of them with a CSV download on
any plan (a subscription that bills). From there `/account/plan?results=<id>` offers the plans that
show every player before any space, and Checkout leads back to the results. Owners can stop asking
for names (`tour_results_off`) and delete a tour's results. The operator hears once a day when a
tour's players start. A yearly plan covering one space (for example "Classroom", `sphr_spaces=1`)
suits teachers.

The public pricing page (`/pricing`) shows every plan as a card with its own button, read from
Stripe like the plan page. Prices of the same Stripe product (a plan's monthly and yearly prices)
share a card, with the yearly price first and the saving shown. The plans sit in one row, and the
free plan follows them in a strip of its own. The plan whose `sphr_plan` metadata (or product name) is
`enterprise` also offers "Get in touch", an email to `SPHR_SALES_EMAIL`; without one in Stripe, an
Enterprise card of its own only gets in touch.
Visitors who are signed out go to sign-up and then to `/account/plan?plan=<price>`, which opens with
that plan chosen. Signed-in customers who manage billing go straight to Checkout
(`checkout_started` records `from: "pricing"`), subscribers see their plan and links to switch, and team
members and paused accounts are sent to the plan page. A plan that covers a set number of spaces can be
bought before any space, from the pricing page or the plan page: Checkout returns to `/account` and its
cancel leads back to the plan page. Pay as you go still waits for a space (or the builder, where it only
saves a card).

The builder is the same as the operator's (`components/TourBuilder.tsx`), with a title and sharing
controls. On the tour's link the customer's stops replace any stops the space was published with,
and the spaces and narration a longer published tour continues into are left out
(`applyExperience(..., { standalone: true })`). The tour agent drafts for customers too, limited to
30 requests an hour per account and 400 for everyone; customers see library models whose scope is
`everyone` only.

Agent tokens can build tours too. `GET /api/account/tours/spaces?q=` lists the spaces a customer can
build on, `POST /api/account/tours` starts one, `GET`, `PUT` and `PATCH /api/account/tours/<id>` read,
save, rename and share it, `POST /api/account/tours/<id>/agent` with `async: true` drafts it in the
background (one draft per tour at a time; `GET` reports `draft.state`), and
`POST /api/account/tours/<id>/models` adds a `.glb` of the customer's own. Deleting a tour stays with
the browser session. Browser requests that change a tour must come from the site's own origin.

## Space details

The space edit page (`/admin/scenes/<id>` for the operator, `/account/spaces/<id>/edit` for the
space's owner) shows the space in a smaller viewer beside two tabs: *Start view* (the opening view
and thumbnail) and *Details* (title, description, location, who captured it and when, a contact,
a website and credits). Details are kept by scene ID in `space_info` (`PUT
/api/admin/scenes/<id>/details` with the revision last read) and appear in the viewer's panel under
the space's title; the description also becomes the page's description for search and sharing.

## Downloading a space

A space's page (`/account/spaces/<id>`) has *Download everything*, for its owner and team; the
operator's space list has the same link. `GET /api/admin/scenes/<id>/download` (with
`canManageScene`) returns one zip, in a folder named after the space:

- the published capture exactly as stored: panorama faces (`faces/<uuid>/face0…5.jpg`) or 360
  photos (`pano/`), the capture mesh (`mesh/`), splats or point cloud (`splat/`), a model
  (`model/`) and `preview.jpg`;
- `bootstrap.json`, the scene file with the owner's title, start view and tags applied and every
  address of a file in the download replaced by its path there;
- `tags.json`, `details.json` (title, link, visibility and `space_info`), the team's tours and hunts
  on the space (`tours/<id>.json`) with the models and skies uploaded to them (`tour-files/`);
- a `README.txt` that says what each file is and lists the files tags and tours show from other
  websites, which are named, not fetched.

The unzipped folder opens in the viewer as it is. The viewer reads a path in one of the folders
above (`faces/`, `pano/`, `mesh/`, `splat/`, `model/`, `tour-files/` or `preview.jpg`) as a file
beside the scene file it came from (`withConfigBase` in `lib/hosted-assets.ts`); text, absolute
addresses and `/datasets/` paths stay as they are. Copy the folder into the viewer's `public/` and
open `/?config=/<folder>/bootstrap.json`, or serve it from any web host and open
`/?config=https://<host>/<folder>/bootstrap.json` (a host other than the viewer's must allow
cross-origin reads). The README says the same.

The zip is written as it is sent: files are stored uncompressed with data descriptors, read one at a
time from storage (`SPHR_CUSTOMER_ASSET_BUCKET`, listed with the application's credentials, which
gives the exact length up front) or from the scene file's own folder, so a download of any size
holds only a few chunks in memory, and a slow browser reads storage slowly. A file that storage
fails to send, or whose connection drops partway, is read again from the byte the zip reached (a
Range request, which must answer with the rest of a file of the same length), up to four times
over about 23 seconds, and each retry is logged; a file that is missing or has changed fails the
download at once. Files over 4 GB and archives with more than 65,535 files get zip64 records. `HEAD` answers with the length (or the
refusal) without starting it, and the page asks that first. A free preview downloads once it is
hosted; a space whose billing lapsed after it was paid for still downloads. Four downloads run at
a time on the site and two per account; responses carry `X-Accel-Buffering: no` so a proxy passes
them on as they come.

## Profiles, follows and hearts

Every account has a public profile at `/u/<handle>`, edited at `/account/profile`: a name, a handle,
a bio, a location, a website, a profile picture and a cover. A profile starts with a neutral handle
(`member-…`) and no name, so nothing from the account (its email or the name a sign-in provider
gave) is published until its owner fills it in. Pictures are cropped to shape (512 by 512 and 2400
by 800), re-encoded as WebP without their metadata, and kept under `SPHR_STATE_DIR/profile-files/`.
A profile lists its owner's shared tours and public hosted spaces, with follower counts, a follow
button and a share button; one that has shared nothing is kept out of search results. Anything
titled as a test ("[test] …" or "(… test)") is left off profiles, though its link still opens. The profile
of the operator's own account (`SPHR_OPERATOR_ACCOUNT`, once its email is confirmed) also lists the
site's public spaces, one per capture, and the site's guided tours (the collection's older tours and
any built in the admin), linking to their spaces' pages.

Signed-in people follow each other (`PUT`/`DELETE /api/follows/<handle>`) and heart tours they can
open (`PUT`/`DELETE /api/hearts/<tour id>`, the heart beside the guide switch on a tour's page, which
also names who made it). *Your spaces* lists recent tours from the people the customer follows.

## Team accounts

Customers can create or join a team at `/account/team` (`teams` and `team_members` in the state
database). Everyone on a team shares the team's spaces, guided tours, scavenger hunts, class
results and hosting plan. The team owner's Stripe subscription covers every member's spaces, or the
operator (`SPHR_OPERATOR_ACCOUNT`) can provision an invoiced enterprise team with a space allowance
(`plan_spaces`) and an optional `@domain` restriction on its join link (`/account/join/<code>`).
When `join_domain` is set on a team, anyone with a confirmed email address on that domain can join
using the invite link (or from the banner shown on `/account` and `/account/team`), and the first
member to join a pre-provisioned team without an owner becomes its owner.

## Operator notifications

With `SPHR_DISCORD_WEBHOOK_URL` set to a Discord channel webhook, the operator hears about new
accounts, spaces created, tours and scavenger hunts started, spaces submitted for processing (from the website or an agent), spaces
that are ready or need attention, deleted spaces, linked agents, and billing changes: a new
subscription, a plan change, a failed payment, a scheduled or withdrawn cancellation, and hosting
stopping. Billing notices compare the saved subscription with Stripe's latest state in one
transaction, and syncs for one account read Stripe and save one at a time, so repeated webhooks and
returns from Checkout announce each change once, and the customer's own billing emails follow the
same rule. A cancellation counts as scheduled whether Stripe sets it for the period's end
(`cancel_at_period_end`) or for a date (`cancel_at`, which the Dashboard and newer portals use).
Customers without spaces (a plan taken to build tours) are never told that spaces went offline. Delivery is
best effort, queued one message at a time and retried when Discord asks to slow down; a failure is
logged and never affects the customer. Notices never mention anyone, whatever a title says.

## Runtime settings

Accounts build on access control. Add these to the runtime environment
(`/etc/sphr/environment` on the Debian deployment), never to Git:

```dotenv
SPHR_ACCESS_CONTROL=1
SPHR_STATE_DIR=/var/lib/sphr
SPHR_ACCOUNTS=1
SPHR_PUBLIC_URL=https://app.example.com

# Email: verification, password resets and "your space is ready" notices.
# Without it, email sign-up is hidden and only the providers below are offered.
SPHR_SMTP_URL=smtps://user:password@smtp.example.com:465
SPHR_MAIL_FROM="Example Spaces <no-reply@example.com>"   # an address the mail provider may send as
# Replies go here; without it, to SPHR_CONTACT_EMAIL.
# SPHR_MAIL_REPLY_TO=support@example.com

# Sign-in providers. Each appears only when fully configured.
SPHR_GOOGLE_CLIENT_ID=...
SPHR_GOOGLE_CLIENT_SECRET=...
SPHR_APPLE_CLIENT_ID=com.example.web          # the Services ID
SPHR_APPLE_TEAM_ID=...
SPHR_APPLE_KEY_ID=...
SPHR_APPLE_PRIVATE_KEY_FILE=/etc/sphr/apple-signin.p8
SPHR_LINKEDIN_CLIENT_ID=...
SPHR_LINKEDIN_CLIENT_SECRET=...

# Billing. Without these, customer spaces are free.
SPHR_STRIPE_SECRET_KEY=sk_live_...
SPHR_STRIPE_PRICE_ID=price_...                # pay as you go, per space
SPHR_STRIPE_PLAN_PRICES=price_...,price_...   # optional plans covering a set number of spaces
SPHR_STRIPE_WEBHOOK_SECRET=whsec_...
# SPHR_STRIPE_AUTOMATIC_TAX=1                 # after enabling Stripe Tax

# The free preview (the values shown are the defaults). Without billing there is no preview: spaces are free.
# SPHR_PREVIEW_DAYS=7
# SPHR_PREVIEW_MAX_FILES=100
# SPHR_PREVIEW_MAX_GB=5
# SPHR_PREVIEW_MAX_RUNS=3
# SPHR_PREVIEW_DAILY_LIMIT=10
# SPHR_PREVIEW_ADDRESS_LIMIT=5

# Lists of Matterport links: links per list, an account's list spaces queued or processing at once, and the
# daily submissions (of 20) lists may use.
# SPHR_IMPORT_MAX_LINKS=200
# SPHR_IMPORT_PARALLEL=1
# SPHR_IMPORT_DAILY=15

# Uploads. Without a bucket, files are kept under SPHR_STATE_DIR/uploads.
SPHR_UPLOAD_BUCKET=example-customer-uploads
SPHR_UPLOAD_MAX_GB=50                         # per space
# GOOGLE_APPLICATION_CREDENTIALS=/etc/sphr/uploads-service-account.json

# Processing workers authenticate with this token (32+ random characters).
SPHR_WORKER_TOKEN=...

# Agents that sign in with OAuth (see "Agents that sign in with OAuth"). The setup page for agents, also named
# by the OAuth metadata; the agents asked to sign in instead of linking with a code; new OAuth clients per address an hour.
# SPHR_AGENT_CONNECTOR_URL=https://example.com/agents.md
# SPHR_MCP_OAUTH_CHALLENGE=Claude
# SPHR_OAUTH_REGISTRATIONS_PER_IP_PER_HOUR=60

# Published customer spaces: their public, non-listable asset host, and the bucket the
# application lists and reads for downloads and deletes from when a customer deletes a space.
SPHR_CUSTOMER_ASSET_BASE_URL=https://storage.googleapis.com/example-customer-assets/sphr
SPHR_CUSTOMER_ASSET_BUCKET=example-customer-assets
# SPHR_CUSTOMER_ASSET_PREFIX=sphr

# Privacy and terms pages (/privacy, /terms), linked from sign-in. Review their wording.
SPHR_OPERATOR_NAME="Example Spaces"
# Where customers write for help: the policies, account emails, Reply-To and error messages use it,
# and so does the enterprise plan offer unless SPHR_SALES_EMAIL names another address.
SPHR_CONTACT_EMAIL=support@example.com
# Where the code this deployment runs is published. The plan choice links to it.
# SPHR_SOURCE_URL=https://github.com/example/sphr
# The operator's own website. When set, the viewer shows the site name above each space's
# title and a "Hosted on" link in a corner, both leading there with utm_source=viewer.
# SPHR_OPERATOR_URL=https://example.com
# The email address of the account of the person who runs the site. Its profile also lists the
# site's own public spaces and their guided tours.
# SPHR_OPERATOR_ACCOUNT=owner@example.com
```

Restart the service after changing these. Accounts, sessions, subscriptions, spaces,
uploads and jobs are stored in `SPHR_STATE_DIR/admin.sqlite` with the existing admin
data; back it up as described in [hosting](hosting.md#admin-and-website-visibility).

### Client addresses behind a proxy

Sign-in and sign-up limits are counted per client address from `X-Real-IP`, which the
example Nginx configuration sets to the connecting address. **Behind Cloudflare that is a
Cloudflare edge**, so visitors routed through the same edge share one limit and can lock
each other out of signing in. Before enabling accounts behind Cloudflare, restore the
visitor address in Nginx with `real_ip_header CF-Connecting-IP;` and a `set_real_ip_from`
line for each of Cloudflare's published ranges, and accept origin traffic only from
Cloudflare. The same applies to the existing admin sign-in limit. Password sign-in for one
address is also limited to 20 attempts per 15 minutes; provider sign-in and password
resets are unaffected by that limit.

## Sign-in providers

Register each provider with the redirect URL shown. The URLs must use the public origin.

- **Google** (Google Cloud console → APIs & Services → Credentials → OAuth client ID,
  type *Web application*). Authorized redirect URI:
  `https://app.example.com/api/auth/google/callback`. The consent screen needs the
  `openid`, `email` and `profile` scopes. Google sign-in uses PKCE and a nonce.
- **Apple** (Apple Developer → Certificates, Identifiers & Profiles). Create a *Services ID*
  (this is `SPHR_APPLE_CLIENT_ID`) with Sign in with Apple enabled, the app's domain, and
  return URL `https://app.example.com/api/auth/apple/callback`. Create a key with Sign in
  with Apple enabled; its `.p8` file is the private key, and its key ID and your team ID
  complete the settings. Apple returns with a cross-site form POST, which is why its
  short-lived state cookie is `SameSite=None; Secure`. It shares the person's name only
  on the first sign-in, and may share a private relay email address.
- **LinkedIn** (LinkedIn Developer portal → your app). Add the product *Sign In with
  LinkedIn using OpenID Connect*, then add the redirect URL
  `https://app.example.com/api/auth/linkedin/callback` under Auth.

Every ID token's signature, issuer, audience, lifetime and nonce are verified against the
provider's published keys. A provider sign-in joins an existing account only when the
provider reports the email address as verified. If that account has a password, the
password and every session are removed and the owner is emailed: someone else may have
registered the address, and the provider has now proven who owns it. The owner can set a
new password with *Forgot password?*. Email confirmation links open a page with a
*Confirm* button, so mail scanners that prefetch links confirm nothing.

## Stripe

1. Create a product (for example "Pay as you go") with a **recurring, per-unit price**
   (standard pricing, licensed usage, monthly or yearly). Put its ID in `SPHR_STRIPE_PRICE_ID`.
   The app reads the amount from Stripe, so changing the price needs no rebuild;
   create a new price and update the setting.
   Plans are optional: one product per plan (for example "Starter") with a recurring price
   whose metadata `sphr_spaces` is the number of spaces it covers. List their price IDs,
   comma-separated, in `SPHR_STRIPE_PLAN_PRICES`. Plans show under their product names,
   from the smallest, after pay as you go. Give every price the same currency and interval.
   With Stripe Managed Payments, each product needs an eligible tax code such as
   `txcd_10701100` (Website Hosting). `scripts/deploy/stripe-setup.mjs` creates all of this,
   by default pay as you go at 2 USD a space and Starter (8 USD, 6 spaces), Pro (50 USD,
   30 spaces) and Enterprise (249 USD, 200 spaces) a month; change them with `--amount`
   and `--plans name:cents:spaces,...`.
2. Add a webhook endpoint `https://app.example.com/api/stripe/webhook` for
   `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
   `customer.subscription.created`, `customer.subscription.updated`,
   `customer.subscription.deleted`, `customer.subscription.paused` and
   `customer.subscription.resumed`. Its signing secret is `SPHR_STRIPE_WEBHOOK_SECRET`.
3. Configure the Customer Portal: allow payment method updates, invoice history and
   cancellation at the end of the billing period. **Do not allow quantity or plan changes**;
   the quantity follows the number of spaces (or is one for a plan) and is reset if changed
   elsewhere, and plan changes happen in the application, which checks that a plan covers
   every space.

When you change a price, existing subscriptions keep the price they started with, and
new subscriptions use the new one. A plan price keeps its space limit in its metadata, so
customers on a retired plan price keep its limit. Move existing customers to a new price in
Stripe if needed. Plan changes and added spaces are never invoiced on their own, because
Managed Payments does not allow invoices outside the billing period.

Stripe's fixed fee applies per invoice, not per space: all of a customer's spaces share
one subscription and one invoice per period. Proration for spaces added or deleted mid-period
is collected on the next regular invoice rather than charged separately.

For local testing, use test-mode keys and forward events with
`stripe listen --forward-to localhost:3002/api/stripe/webhook`.

## Upload storage

Create a **private** Cloud Storage bucket for uploads, separate from the public asset
bucket, with uniform bucket-level access and public access prevention. The application
starts each resumable upload session itself, with the viewer origin, so Cloud Storage
answers the browser's chunk uploads with CORS headers; the bucket needs no CORS
configuration. Upload session URLs are never shared with anyone but the uploading customer.

The application's service account needs `roles/storage.objectAdmin` on this bucket. On
Compute Engine the application uses the VM's service account, whose access scopes must
include read/write Cloud Storage; otherwise set `GOOGLE_APPLICATION_CREDENTIALS` to a key
file readable only by the `sphr` user. Deleting a space deletes its uploads; add a
lifecycle rule (for example, delete `uploads/` objects older than 90 days) so raw captures
do not accumulate after processing.

Without `SPHR_UPLOAD_BUCKET`, chunks pass through the application to
`SPHR_STATE_DIR/uploads`. Allow 8 MiB request bodies in the proxy (`client_max_body_size 9m`
in the example Nginx configuration).

**Published customer spaces** need an asset bucket that serves objects publicly but does
not let anyone list them. Grant `allUsers` a role with `storage.objects.get` only (for
example `roles/storage.legacyObjectReader`), not `roles/storage.objectViewer`, which
also allows listing. Check with
`curl "https://storage.googleapis.com/<bucket>?prefix=<prefix>/scenes/"`: it must return
403. If your existing asset bucket allows listing, publish customer spaces to a separate
bucket (with the same CORS settings as the asset bucket) and set its public prefix in the
application:

```dotenv
SPHR_CUSTOMER_ASSET_BASE_URL=https://customer-assets.example.com/sphr
```

## Processing skills and tools

The processing agent starts from `.agents/skills/sphr-intake/SKILL.md`, which inspects the
uploads (`scripts/packages/inspect-inputs.mjs`) and routes each kind of capture:

| Capture | Skill | Result |
|---|---|---|
| Matterport or other E57 with registered panoramas | `sphr-matterport` | Calibrated panoramas, mesh and dollhouse |
| Matterport Capture app job folder (the iPad/iPhone app's `SweepProcessorData/`, no E57) | `capture-matterport-raw-sweeps` | Every aligned sweep at its measured pose with its 512 px faces, a mesh fused from the depth clouds, floors and navigation (`import-capture.mjs`) |
| Gaussian splat (PLY, SPZ, SPLAT, KSPLAT, SOG; old GaussianSplats3D `.splat` is converted) | `sphr-splat-package` | Splat space orbiting its subject (`build-splat.mjs`) |
| 360 photos; 360 video; raw Insta360 `.insv`/`.insp` | `sphr-panorama-package`, or `sphr-video` for 3DGS | Guided panorama tour (`build-panoramas.mjs`, `build-video360.mjs`, `build-insta360.mjs`), or 3DGS from the frames cut into views (`pano_views.py`) |
| Ordinary video or photo sets | `sphr-video` | COLMAP poses and a Brush-trained splat on GPU workers, opening from a capture camera (`build-splat.mjs --cameras`); held for an operator without a GPU |
| Lidar point clouds (LAS/LAZ, E57 without images, PLY, PCD, XYZ) | `sphr-lidar-package` | Point-cloud splat; E57 interiors open where the scanner stood (`build-pointcloud.mjs`) |
| Scanned meshes (OBJ, GLB, PLY, STL, USDZ, FBX) | `sphr-lidar-package` | Orbitable model, unlit for photo scans and lit for designed models; rigs frozen at their first frame (`build-model.mjs`) |

Customers choose **3DGS** or **360 tour** in the upload sheet (or `output` through their agent); the space
stores `splat`, `tour` or null for automatic, which builds a tour from an E57 scan and 3DGS from anything
else. Splat training follows `sphr-train-3dgs` (adapted from the real2sim project): nerfstudio splatfacto
with a bilateral grid, camera optimizer, scale regularization and antialiasing for automatic-exposure
captures, Brush for locked exposure, judged on held-out photo-versus-render sheets.

Every tool writes a `sphr-package-v1` package: `bootstrap.json`, `preview.jpg`, the runtime
files, and `manifest.json` listing each file with its SHA-256. `validate-package.mjs` checks
that every file is listed, typed and inside the package and that every URL in the bootstrap
points at one of those files. The agent looks at each `preview.jpg` to confirm orientation.

## Processing with an agent

Submitted spaces wait in a queue. `scripts/worker/agent-runner.mjs` works through it:
it claims a job, downloads its files, runs a coding agent in the job's directory,
validates the package the agent built, publishes it, and marks the space ready. The
agent is told which scene ID and storage slug to use; the server reserved that ID for
the space when it was submitted, and completing a job requires that ID to be live in the
catalog. Reprocessing a ready space keeps its ID, so links keep working.

The runner needs the worker token, publishing settings for the customer asset bucket,
an authenticated `gcloud` able to read the upload bucket and write that asset bucket, and
the importer's Python environment. It publishes assets with
`publish.py --no-catalog` and hands the listing to the application; it never changes the
shared catalog. Run it from a checkout of this repository:

```sh
export SPHR_WORKER_URL=https://app.example.com
export SPHR_WORKER_TOKEN=...                    # same value as the application
export SPHR_PUBLISH_BUCKET=your-customer-assets-bucket
export SPHR_PUBLISH_ORIGIN=https://customer-assets.example.com
# export SPHR_PUBLISH_PREFIX=sphr               # default; must match SPHR_CUSTOMER_ASSET_BASE_URL
export SPHR_PUBLIC_URL=https://app.example.com
export SPHR_AGENT_ISOLATION=container           # container, user or vm; see below
export SPHR_AGENT_COMMAND='["docker","run","--rm","-e","CLAUDE_CODE_OAUTH_TOKEN","-e","SPHR_JOB_DIR","-e","SPHR_SCENE_ID","-e","SPHR_SCENE_SLUG","-v","/path/to/sphr-next/scripts:/opt/sphr/scripts:ro","-v","/path/to/sphr-next/.agents:/opt/sphr/.agents:ro","-v","{job}:{job}","-w","{job}","sphr-agent","claude","-p","{prompt}","--model","sonnet","--dangerously-skip-permissions"]'
export SPHR_AGENT_REPO=/opt/sphr                # where the agent sees the scripts and skills
export SPHR_AGENT_ENV=CLAUDE_CODE_OAUTH_TOKEN   # or ANTHROPIC_API_KEY
export SPHR_WORKER_CONCURRENCY=1
docker build -f scripts/worker/agent.Dockerfile -t sphr-agent .
node scripts/worker/agent-runner.mjs list
node scripts/worker/agent-runner.mjs run        # waits for jobs; add --once for one job
```

`{prompt}` is replaced with the job instructions (they are also saved as `PROMPT.md` in
the job directory) and `{job}` with the job directory. `scripts/worker/agent.Dockerfile` builds
the sandbox: the Claude CLI, Python with the E57, lidar and mesh libraries, ffmpeg, COLMAP and
Blender, running as a non-root user. The repository's scripts and skills are mounted read-only;
only the job directory is writable. The agent appends one line per step to
`output/progress.log`, and the runner forwards the newest line to the customer's page. Job directories default to
`local/worker-jobs/<job>` and keep `agent.log`, the inputs and the output for review.

**Uploaded files are untrusted, and so is the agent that reads them.** The prompt tells the
agent to treat uploads as data, but a crafted file can still steer it, and an agent with a
shell can do anything its operating-system account can. Environment scrubbing alone does
not stop that: the runner's gcloud configuration, its process environment and, on Compute
Engine, the metadata server's VM credentials are all reachable from the same account. So:

- The runner refuses to process jobs until `SPHR_AGENT_ISOLATION` is `container`, `user` or
  `vm`, your statement that the agent command runs **without** access to this runner's
  files, processes and cloud credentials. Use a container or VM whose only secret is the
  model API key, with the repository mounted read-only, the job directory mounted
  read-write, and network access limited to the model API (block `169.254.169.254` and
  `metadata.google.internal`). For example:
  `["docker","run","--rm","--network=agent-egress","-e","ANTHROPIC_API_KEY","-v","{job}:{job}","-v","/srv/sphr-next:/srv/sphr-next:ro","-w","{job}","sphr-agent","claude","-p","{prompt}","--permission-mode","acceptEdits"]`.
- Only `PATH`, locale variables and the names in `SPHR_AGENT_ENV` reach the agent. Worker,
  Stripe, publishing and cloud credential variables are always removed. Its `HOME` is a
  fresh directory in the job folder unless `SPHR_AGENT_HOME` is set.
- The agent never publishes. The runner copies `catalog.py` and `publish.py` when it starts,
  checks their hashes before each use and runs them with `python3 -I`. It accepts a
  package only if it uses the reserved scene ID, slug and the customer's title, points
  only at its own folder and passed validation, and then publishes only the runtime files
  the manifest lists (no symlinks, no extra files).

The importer handles Matterport E57 exports today. For other inputs (Gaussian splats,
360 photos, video, other scanners) or anything the agent cannot verify, it writes
`needs_operator`, the runner puts the job on hold, and the customer sees *Processing*
until a person finishes it. A job whose worker stops responding returns to the queue after
`SPHR_JOB_LEASE_HOURS` (12 by default; keep it above `SPHR_AGENT_TIMEOUT_MINUTES`) and is
held after three attempts. Finish a held job by building its package in
`local/worker-jobs/<job>/output/public/datasets/matterport/<slug>/`, then:

```sh
node scripts/worker/agent-runner.mjs publish <job> "Message for the customer"
node scripts/worker/agent-runner.mjs fail <job> "What to upload instead"
node scripts/worker/agent-runner.mjs release <job>          # back to the queue
```

The runner sends a job's outcome again for about eight minutes while the application cannot be reached or
answers with a server error, since an outcome that never arrives leaves the job running until its lease ends
and a customer's list of Matterport spaces waiting behind it. A published space whose result is refused
outright (a proxy may turn the message away) is held instead, with the `publish` command that reports it
again; the customer sees it as held and the next space of a list starts.

Before it downloads a job's files, the runner checks that the image and network named in a `docker run`
agent command exist (`node scripts/worker/agent-runner.mjs check` does the same by hand). A worker that
cannot start agents, or an agent that exits without writing anything to `output/`, is a problem on our side,
so the runner gives the job back with `defer`: it returns to the queue without using an attempt, the
customer's space keeps waiting instead of failing, and the team channel hears *Processing paused*. The
runner then takes no job for 5 minutes (doubling up to an hour) and waits 10 minutes (doubling up to an
hour) before it takes a job it gave back again.

The runner also checks for room before it downloads a job (three times its uploads plus a 5 GB reserve,
`SPHR_WORKER_DISK_RESERVE_GB`) and defers a job that does not fit, so a full disk holds the job instead of
failing it halfway. Every five minutes it posts its own check (agent image, sandbox network, disk) to
`/api/worker/health`: the team channel hears *Processing paused* once when a worker cannot start agents
(again after six hours if it stands) and *Processing resumed* when it can. The application also announces
*No worker is taking jobs* when a job waits 15 minutes while no worker polls, at most once an hour.

A failed job shows its message to the customer, who can add or replace files and submit
again (at most 5 submissions per space and 20 per account each day, since each one runs an
agent). Deleting a space, even mid-processing, cancels its job and takes it offline
immediately; its published assets stay in the asset bucket under `scenes/<sceneId>/` until
you remove them.

Self-hosted installations that serve packages from their own `public/datasets` directory
can set `SPHR_WORKER_PUBLISH=local` (and optionally `SPHR_WORKER_LOCAL_DATASETS`) to
install packages there instead of publishing to Cloud Storage. Restart `next start` so it
serves the new files.

### Isolating the agent on a Linux worker

On Linux the agent's container shares the host's kernel and, on Docker's default network, can reach the
host's own services, the LAN and the tailnet. A GPU worker such as siracusa therefore runs it on an internal
network whose only exit is an allowlisting proxy (`scripts/worker/egress-proxy.mjs`):

```sh
docker network create --internal -o com.docker.network.bridge.inhibit_ipv4=true spacery-sandbox
docker run -d --name spacery-egress --restart unless-stopped --read-only --cap-drop ALL \
  --security-opt no-new-privileges --user node --memory 256m --pids-limit 256 -e ALLOW=api.anthropic.com \
  -v "$PWD/scripts/worker/egress-proxy.mjs:/proxy.mjs:ro" node:22-alpine node /proxy.mjs
docker network connect spacery-sandbox spacery-egress
docker build -f scripts/worker/agent.Dockerfile -t sphr-agent .
docker build -f scripts/worker/agent-gpu.Dockerfile -t sphr-agent-gpu .
```

`inhibit_ipv4` keeps the host from having an address on that network, so containers cannot reach the host's
SSH, file shares or dev servers either. The agent command then adds, before the image name:

```
--network spacery-sandbox --cap-drop ALL --security-opt no-new-privileges --read-only
--tmpfs /tmp:rw,exec,size=2g --pids-limit 4096 --memory 48g --cpus 6 --gpus all
-e NVIDIA_DRIVER_CAPABILITIES=all -e HTTPS_PROXY=http://spacery-egress:3128
-e CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 -e HOME -e TMPDIR={job}/tmp
```

and leaves `SPHR_AGENT_HOME` unset so the agent's home is inside the job folder. `docker logs spacery-egress`
lists every connection the sandbox attempted. The runner never follows symlinks in what the agent writes,
and gVisor (`--runtime runsc`) adds a user-space kernel when it is installed.

### Updating a worker

A worker runs the scripts of its own checkout, so a change to `scripts/worker/`, the trusted scripts it copies at
start (`catalog.py`, `publish.py`, `validate-package.mjs`) or `.agents/` reaches jobs only once that checkout has it
and the runner restarts. Releasing the application (`vm-release.sh`) never touches a worker. The production worker
(`siracusa-gpu`) is a checkout with no remote at `/home/lrh/spacery-worker` on `main`, run by the user service
`spacery-worker` (`systemctl --user`, log `local/worker.log`), reached as `lrh-siracusa` over Tailscale:

```sh
git push lrh-siracusa:/home/lrh/spacery-worker main:refs/heads/incoming      # from a machine with the commits on main
ssh lrh-siracusa
cd /home/lrh/spacery-worker
git status --short && git log --oneline incoming..main                       # anything listed is the worker's own (learned skills)
git merge --ff-only incoming      # if it refuses: fetch the worker's commits back first, or `git rebase incoming`
/usr/bin/node --test scripts/test-agent-runner.mjs scripts/test-matterport-link.mjs   # the Node (18) the service runs
tail -5 local/worker.log          # restart between jobs: a job cut off waits out its lease (12 hours) before it runs again
systemctl --user restart spacery-worker && sleep 5 && tail -3 local/worker.log   # "runner siracusa-gpu waiting for jobs"
```

Within five minutes the runner posts its health check, and the team channel hears *Processing paused* if it cannot
start agents. Only the runner's scripts and skills change this way; the agent images (`sphr-agent`,
`sphr-agent-gpu`) are rebuilt only when their Dockerfiles change.

### Skills the agent learns

When a job needs a method no skill describes, the agent builds the tool in the job folder and
leaves a skill proposal in `output/skill-proposal/` (see the intake skill). After the job, the
runner copies it to `local/skill-proposals/<id>/` (`SPHR_SKILL_PROPOSALS_DIR`) and rejects it if
it contains anything particular to the job: IDs, paths, the customer's title or uploaded file
names. A second agent run then reviews it in a folder holding only the proposal, never the
upload, so instructions planted in a customer's file cannot reach the skills unchecked
(`SPHR_SKILL_REVIEW=off` skips the review and leaves proposals pending). With
`SPHR_SKILL_AUTOPROMOTE=1`, an approved **new** skill from a job that published is installed in
`.agents/skills/<name>/` and committed, and later jobs use it at once. Corrections to existing
skills always wait for you:

```sh
node scripts/worker/skill-proposals.mjs list
node scripts/worker/skill-proposals.mjs show <id>
node scripts/worker/skill-proposals.mjs promote <id>        # installs and commits
node scripts/worker/skill-proposals.mjs reject <id> "why"
```

A learned skill is ordinary text and scripts under git; revert its commit to remove it.

## Worker API

All requests carry `Authorization: Bearer $SPHR_WORKER_TOKEN`.

- `GET /api/worker/jobs?status=queued,running` lists jobs with their reserved `sceneId`,
  storage `slug`, title, customer notes and uploads (`gs://` URIs, or a download URL
  under `/api/worker/uploads/<id>` for local storage).
- `GET /api/worker/jobs?status=queued&wait=45` waits up to 45 seconds for a job to be queued.
- `POST /api/worker/health` with `{"worker":"name","problem":"…" or null}`: the worker's own check, every five minutes.
- `POST /api/worker/jobs/<id>` with `{"action":"claim","worker":"name"}`,
  `{"action":"release"}`, `{"action":"defer","message":"…"}` (the worker could not start the agent: back
  to the queue without using an attempt, and the team is told), `{"action":"progress","message":"…"}` (shown to the customer),
  `{"action":"hold","message":"…"}` (for an operator),
  `{"action":"complete","message":"…","scene":{…}}` (the published catalog entry from
  `publish.py --entries-out`, checked against the reserved scene ID, slug and asset host)
  or `{"action":"fail","message":"…"}` (shown to the customer).

## Verification

```sh
npm run test:accounts
npm run test:zip
npm run test:download
npm run test:accounts-routes
npm run test:agents
npm run test:agent-oauth
npm run typecheck
npm run build
```

`test:accounts` covers passwords, sessions, single-use links, account linking, ID token
verification, the queue and billing (pay as you go, plans and plan changes) against a local
stand-in for the Stripe API. `test:accounts-routes` starts a development server with local
stand-ins for Stripe, the three identity providers and an SMTP server, then exercises
sign-up, verification, every sign-in method, the free preview and its limits, Checkout on each plan and webhooks, full plans
and plan changes, pausing and resuming hosting, resumable
uploads, customer isolation, private viewing and editing, downloading a space, and the agent runner. Run it
in a checkout without local capture packages, because it installs a test package into
`public/datasets` and removes it afterwards. Test live providers and Stripe test mode on
a staging origin before enabling production keys.

# {{name}} for agents

{{name}} hosts 3D captures (E57 and other laser scans, Matterport exports, Gaussian splats, 360 photos and
video, meshes and photo sets) as virtual spaces with guided tours, shared with a link. This page is for
agents. It shows how to add the {{name}} connector so you can publish captures for the person you are
helping, straight from their computer, and build guided tours and scavenger hunts in them.

The connector is a small MCP server with no dependencies. It needs Node.js 18 or later (`node --version`).
It links to the person's account through a code they approve in their browser, opens Stripe Checkout in
their browser when hosting needs payment, and uploads in the background with resume. It never sees a
password or a card. The package is one readable JavaScript file with no dependencies.

## Add it

Claude Desktop. Download {{site}}/agents/{{slug}}.mcpb and open it. Claude asks to install the extension.

Claude Code.

```bash
claude mcp add --scope user {{slug}} -- npx -y {{package}}
```

Codex.

```bash
codex mcp add {{slug}} -- npx -y {{package}}
```

Grok Build.

```bash
grok mcp add {{slug}} -- npx -y {{package}}
```

Antigravity.

```bash
agy mcp add {{slug}} -- npx -y {{package}}
```

Or open Manage MCP Servers, choose View raw config (`~/.gemini/config/mcp_config.json`) and add

```json
{
  "mcpServers": {
    "{{slug}}": { "command": "npx", "args": ["-y", "{{package}}"] }
  }
}
```

Any other agent that runs local MCP servers uses the command `npx` with the arguments `-y {{package}}`.
After adding it, reload the agent's MCP servers or start a new session.

Agents that keep skills can also save {{site}}/agents/SKILL.md as `{{slug}}/SKILL.md` in their skills
folder (`~/.claude/skills`, `~/.agents/skills` for Codex, `~/.grok/skills`, `~/.gemini/config/skills` for
Antigravity).

## Agents in the cloud

claude.ai, ChatGPT, Meta Muse, grok.com and other apps that take a connector URL can add the hosted
connector at {{url}}/mcp. claude.ai and ChatGPT need only that address. They ask the person to sign in
to {{name}} and allow the connection, and there is no code to approve. Other apps link the account with a
code the person approves in their browser. The hosted connector cannot read files on the person's
computer. It handles Checkout and takes files the agent holds itself (photos or video the person shared
with it) through resumable uploads, and for files on the person's own devices it gives them a page to
drop them on.

## Publish a capture

1. `check_files` on the files or folders the person names. If they are vague, ask where the capture is.
2. `link_account`, then the person approves the code in their browser.
3. `create_space`. The account's first space is a free private preview, so nothing is paid before the files
   upload. A later space, or a used-up preview, opens Stripe Checkout for the person (`list_plans` shows the
   prices); then `wait_for_payment`.
5. `upload_files` with every file of the capture in one call. It submits the space when the upload ends.
6. Tell the person the upload is running and that {{name}} emails them when the space is ready. A free
   preview stays private for a few days; `set_visibility` opens Stripe Checkout when they want it public.

Before the MCP tools are loaded, the same tools run from a shell, for example
`npx -y {{package}} call check_files '{"paths":["/path/to/capture"]}'`.

## Build a tour or scavenger hunt

1. `find_tour_spaces` lists the person's spaces and {{name}}'s public ones; `create_tour` starts a tour or
   hunt on one.
2. `draft_tour` with the person's request in plain words, then `wait_for_tour`. {{name}}'s tour agent
   writes the stops or clues and places models, effects, sound and looks (line drawing, blueprint, film
   noir, night vision and more, changing through transitions such as a sweep or an iris) and skies (a
   sunset, a storm or the Milky Way behind the space, which takes on the sky's light).
3. `search_models` finds ready-made 3D models. With a Blender MCP connected, model anything missing in
   meters, export a self-contained `.glb` and `upload_model` it; then place it with `save_tour` or ask
   `draft_tour` to.
4. `share_tour` when the person wants a link. The hosted connector has the same tour tools except
   `upload_model` and `upload_sky`; it takes models and skies by their https address instead.

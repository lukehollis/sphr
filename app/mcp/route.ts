import { createMcpSession, deleteMcpSession, readMcpSession } from "@/lib/server/accounts-store";
import { accountsEnabled, bearerToken, publicOrigin } from "@/lib/server/accounts";
import { hostedInstructions, hostedTools, runHostedTool, type McpContext } from "@/lib/server/agent-mcp";
import { agentForAccessToken, challenge, challengedClient, isAccessToken, type OAuthAgent } from "@/lib/server/agent-oauth";
import { siteBrand, siteSlug } from "@/lib/server/brand";

// The hosted MCP endpoint (Streamable HTTP, JSON responses) for agents that run in the cloud and
// take a connector URL. Agents on the person's own computer use the local connector instead.
// A linked agent authenticates with its bearer token, or with the Mcp-Session-Id it was given,
// which holds the token it linked in that session. An agent that signed in with OAuth
// (lib/server/agent-oauth.ts) sends its access token, and is linked to that account from the start.
// The transport needs no credentials: initialize and tools/list answer anyone, so agents without
// OAuth keep linking with a code. A token that does not work is answered 401 with the challenge that
// points at /.well-known/oauth-protected-resource, so the client signs in (again).

export const dynamic = "force-dynamic";
const supportedVersions = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const known: Record<string, string> = { "claude-ai": "Claude", claude: "Claude", openai: "ChatGPT", chatgpt: "ChatGPT", "openai-mcp": "ChatGPT",
  grok: "Grok", xai: "Grok", muse: "Meta Muse", "meta-muse": "Meta Muse", meta: "Meta Muse" };

// Directories and clients list the server under this name, the site's own in lowercase ("spacery" for Spacery).
const serverName = siteSlug;

type Message = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };

function clientName(info: unknown) {
  const raw = typeof info === "object" && info && "name" in info ? String((info as { name: unknown }).name).slice(0, 60) : "";
  return (known[raw.toLowerCase()] ?? raw.replace(/[-_]+/g, " ").replace(/\b(mcp|client)\b/gi, "").trim()) || "An agent";
}

async function answer(message: Message, context: McpContext) {
  const { id, method, params } = message;
  const result = (value: object) => ({ jsonrpc: "2.0", id, result: value });
  const error = (code: number, text: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message: text } });
  switch (method) {
    case "initialize":
      return result({ protocolVersion: supportedVersions.includes(String(params?.protocolVersion)) ? params!.protocolVersion : supportedVersions[0],
        capabilities: { tools: {} }, serverInfo: { name: serverName(), title: siteBrand(), version: "1.0.0" }, instructions: hostedInstructions() });
    case "ping": return result({});
    case "tools/list": {
      // Every tool runs for an agent linked with a code and for one that signed in with OAuth. Clients that read
      // this per tool (ChatGPT's mixed authentication) then offer their own sign-in as well.
      const securitySchemes = [{ type: "noauth" }, { type: "oauth2", scopes: [serverName()] }];
      return result({ tools: hostedTools.map(({ name, title, annotations, description, inputSchema }) =>
        ({ name, title, annotations: { title, ...annotations }, description, inputSchema, _meta: { securitySchemes } })) });
    }
    case "tools/call": {
      const outcome = await runHostedTool(String(params?.name ?? ""), (params?.arguments ?? {}) as Record<string, unknown>, context);
      if ("error" in outcome) return error(-32602, outcome.error!);
      // An agent that is not linked is told to call link_account; a client with its own sign-in prompt (ChatGPT) shows it.
      const signIn = outcome.signIn ? { _meta: { "mcp/www_authenticate": [challenge(publicOrigin(context.request), "signIn")] } } : {};
      return result({ content: [{ type: "text", text: outcome.text }], ...(outcome.isError ? { isError: true } : {}), ...signIn });
    }
    case "prompts/list": return result({ prompts: [] });
    case "resources/list": return result({ resources: [] });
    case "resources/templates/list": return result({ resourceTemplates: [] });
    default: return error(-32601, `Method not found: ${method}`);
  }
}

/** 401 with the challenge that sends the client to the OAuth metadata (and, for `invalid`, says its token did not work). */
function unauthorized(origin: string, invalid: boolean) {
  return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32001, message: invalid ? "Invalid token" : `Sign in to ${siteBrand()} to continue.` } },
    { status: 401, headers: { ...headers, "WWW-Authenticate": challenge(origin, invalid ? "invalid" : undefined) } });
}

export async function POST(request: Request) {
  if (!accountsEnabled()) return Response.json({ error: "Accounts are unavailable." }, { status: 404, headers });
  const text = await request.text();
  if (text.length > 256 * 1024) return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request too large" } }, { status: 413, headers });
  let parsed: Message | Message[];
  try { parsed = JSON.parse(text); } catch { return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400, headers }); }
  const messages = Array.isArray(parsed) ? parsed : [parsed];
  const initialize = messages.find(message => message?.method === "initialize");
  const origin = publicOrigin(request);

  // A bearer token names the account outright: an OAuth access token, or a token linked with a code. Otherwise the
  // session holds what was linked in it. An access token that does not work (expired, revoked, unknown) and anything
  // that is no token at all are answered 401, so an OAuth client refreshes or signs in again.
  const token = bearerToken(request);
  let oauth: OAuthAgent | undefined;
  if (token !== undefined) {
    oauth = isAccessToken(token) ? agentForAccessToken(token, origin) : undefined;
    if (!oauth && !/^sphr_[a-f0-9]{64}$/.test(token)) return unauthorized(origin, true);
  }
  let sessionId = request.headers.get("mcp-session-id") ?? undefined;
  let session = sessionId ? readMcpSession(sessionId) : undefined;
  if (sessionId && !session && !initialize) {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Session not found. Initialize again." } }, { status: 404, headers });
  }
  if (initialize) {
    sessionId = createMcpSession(clientName(initialize.params?.clientInfo));
    session = readMcpSession(sessionId);
  }
  const client = session?.client ?? "An agent";
  // Agents the operator names in SPHR_MCP_OAUTH_CHALLENGE (claude.ai starts OAuth only on a 401) are asked to sign in
  // when they call a tool before they are linked, instead of being given a link code. Off unless set.
  if (token === undefined && !session?.token && challengedClient(client) && messages.some(message => message?.method === "tools/call")) {
    return unauthorized(origin, false);
  }
  const context: McpContext = { request, client: oauth?.label ?? client, sessionId: session ? sessionId : undefined,
    secret: { token: session?.token, link: session?.link }, token: token ?? session?.token, oauth };

  const replies = [];
  for (const message of messages) {
    if (!message || typeof message !== "object" || message.id === undefined || !message.method) continue; // notifications and client responses
    // Tools see the latest session state, including a token linked by an earlier message in this batch.
    if (context.sessionId && !token) {
      const current = readMcpSession(context.sessionId);
      context.secret = { token: current?.token, link: current?.link };
      context.token = current?.token;
    }
    replies.push(await answer(message, context));
  }
  const sessionHeader: Record<string, string> = sessionId && session ? { "Mcp-Session-Id": sessionId } : {};
  if (!replies.length) return new Response(null, { status: 202, headers: { ...headers, ...sessionHeader } });
  return Response.json(Array.isArray(parsed) ? replies : replies[0], { headers: { ...headers, ...sessionHeader } });
}

const escape = (text: string) => text.replace(/[&<>"]/g, character => `&#${character.charCodeAt(0)};`);

/**
 * No server-initiated stream is offered. A person who opens this address in a browser
 * (it is shown on the homepage for agents) gets a short page instead of an error.
 */
export function GET(request: Request) {
  if (!request.headers.get("accept")?.includes("text/html")) return new Response(null, { status: 405, headers: { ...headers, Allow: "POST, DELETE" } });
  const brand = escape(siteBrand());
  const address = escape(`${publicOrigin(request)}/mcp`);
  const guide = process.env.SPHR_AGENT_CONNECTOR_URL?.trim();
  const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${brand} for agents</title><meta name="robots" content="noindex">
<style>body{margin:0;padding:48px 16px;background:#f4f2ec;color:#111;font:16px/1.6 system-ui,sans-serif}main{max-width:600px;margin:0 auto}
code{padding:2px 6px;background:#fff;border:1px solid #ccc;overflow-wrap:anywhere}a{color:#111}</style></head><body><main>
<h1>This address is for your AI agent.</h1>
<p>Add <code>${address}</code> as a connector in Claude, ChatGPT, Meta Muse or another agent that takes a connector address. The agent links to your ${brand} account and helps you add your capture.</p>
<p>${guide ? `<a href="${escape(guide)}">How to connect an agent</a> or ` : ""}<a href="/account">add a space yourself</a>.</p>
</main></body></html>`;
  return new Response(page, { status: 200, headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } });
}

export function DELETE(request: Request) {
  const sessionId = request.headers.get("mcp-session-id");
  if (sessionId && readMcpSession(sessionId)) deleteMcpSession(sessionId);
  return new Response(null, { status: 204, headers });
}

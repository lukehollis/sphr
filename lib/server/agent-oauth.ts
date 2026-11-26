import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { allowAttempt } from "./admin-store";
import { accountsDatabase, deleteAgentToken, listAgentTokens, maxAgentTokens, readUser, type AgentToken, type User } from "./accounts-store";
import { attemptKey, clientAddress } from "./accounts";
import { siteBrand, siteSlug } from "./brand";

/**
 * The OAuth 2.1 authorization server for agents that sign in instead of linking with a code (claude.ai, ChatGPT and
 * other MCP clients that take a connector address), and the bearer check of /mcp. Public clients only: dynamic
 * registration (RFC 7591), the authorization code grant with PKCE S256, refresh tokens that rotate (a refresh token
 * used twice revokes its grant), revocation (RFC 7009), and the metadata documents (RFC 8414, RFC 9728). An access
 * token is for the MCP endpoint alone (RFC 8707); the account routes never accept it.
 *
 * Codes and tokens are 32 random bytes; only their SHA-256 hashes are stored (the agent_oauth_* tables of
 * accounts-store.ts), so a copy of the database holds nothing that works. A code is single-use and bound to its
 * client, redirect URI, PKCE challenge, user and resource; a code presented twice revokes what it was exchanged for.
 * Revoking a grant (Unlink on the account page, unlink_account, /oauth/revoke, a password reset) deletes every token
 * it holds. Nothing here logs a token or a code.
 */

const accessSeconds = 3600;
const refreshSeconds = 90 * 24 * 3600;
const codeSeconds = 600;
const hour = 3600 * 1000;
/**
 * Dynamic registration limits. Per address per hour: new clients, and every attempt (a client that registers again
 * gets the registration it has; hosted agents such as Claude and ChatGPT register for every person from shared
 * addresses, so only new clients count against the tighter limit). Stored clients in all: unused ones older than a
 * day go first.
 */
const newClientsPerHour = () => {
  const value = Number(process.env.SPHR_OAUTH_REGISTRATIONS_PER_IP_PER_HOUR);
  return Number.isInteger(value) && value > 0 ? value : 60;
};
const maxClients = 5000;
/** Redirect URIs that are neither https nor loopback http, accepted exactly as written: Cursor returns to its own scheme. */
const privateRedirects = ["cursor://anysphere.cursor-mcp/oauth/callback"];
const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);
/** The vendors' own redirects: a client that returns there is that vendor's agent, whatever name it registered. */
const known: [RegExp, string][] = [
  [/^https:\/\/(claude\.ai|claude\.com)\//, "Claude"],
  [/^https:\/\/(chatgpt\.com|chat\.openai\.com)\//, "ChatGPT"],
  [/^https:\/\/antigravity\.google\//, "Antigravity"],
  [/^(cursor:\/\/anysphere\.cursor-mcp\/|https:\/\/(www\.)?cursor\.com\/)/, "Cursor"]
];
/**
 * Names a client does not get to take: registration is open, so a client's name is its own claim. A name holding one
 * of these (any case, spaces and punctuation ignored) is believed only with a known redirect, or, for the vendors'
 * command-line agents, a redirect to a program on the person's computer. A name that starts with the site's own name
 * is never believed: the site has no client of its own.
 */
const brands = ["claude", "anthropic", "chatgpt", "openai", "codex", "cursor", "gemini", "google", "antigravity"];

const accessPattern = /^sphr_at_[a-f0-9]{64}$/;
const refreshPattern = /^sphr_rt_[a-f0-9]{64}$/;
const linkTokenPattern = /^sphr_[a-f0-9]{64}$/;
/** Whether a bearer token has the shape of an access token from this server (anything else is a link token or invalid). */
export const isAccessToken = (token: string) => accessPattern.test(token);

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const secret = (prefix: string) => `${prefix}${randomBytes(32).toString("hex")}`;
const now = () => new Date().toISOString();
function safeEqual(a: string, b: string) {
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

const db = () => accountsDatabase();
function transaction<T>(work: () => T): T {
  const connection = db();
  connection.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    connection.exec("COMMIT");
    return result;
  } catch (error) { connection.exec("ROLLBACK"); throw error; }
}

// ---- metadata ----

export const resourceUrl = (origin: string) => `${origin}/mcp`;
/** The setup page for agents, which the metadata names as the documentation. */
function documentation() {
  const url = process.env.SPHR_AGENT_CONNECTOR_URL?.trim();
  return url && /^https?:\/\/[^\s"<>]+$/.test(url) ? url : undefined;
}

/** RFC 9728 protected resource metadata, served at /.well-known/oauth-protected-resource and …/mcp. */
export function resourceMetadata(origin: string) {
  const docs = documentation();
  return { resource: resourceUrl(origin), authorization_servers: [origin], scopes_supported: [siteSlug()], bearer_methods_supported: ["header"],
    resource_name: siteBrand(), ...(docs ? { resource_documentation: docs } : {}) };
}

/** RFC 8414 authorization server metadata, served at /.well-known/oauth-authorization-server and …/mcp. */
export function serverMetadata(origin: string) {
  const docs = documentation();
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    revocation_endpoint: `${origin}/oauth/revoke`,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [siteSlug()],
    authorization_response_iss_parameter_supported: true,
    ...(docs ? { service_documentation: docs } : {})
  };
}

/**
 * The WWW-Authenticate challenge that points a client at the metadata. `invalid` adds the RFC 6750 error for a
 * token that is unknown, expired or revoked; `signIn` the one ChatGPT's linking prompt expects in a tool result.
 */
export function challenge(origin: string, error?: "invalid" | "signIn") {
  const base = `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource", scope="${siteSlug()}"`;
  if (error === "invalid") return `${base}, error="invalid_token", error_description="The access token is unknown, expired or revoked."`;
  if (error === "signIn") return `${base}, error="insufficient_scope", error_description="Sign in to ${siteBrand().replace(/["\\]/g, "")} to continue."`;
  return base;
}

/**
 * Whether an unlinked connection's tool call is answered with a 401 challenge instead of a link code, so the client
 * starts OAuth (claude.ai does only on a 401). `SPHR_MCP_OAUTH_CHALLENGE` lists the agents to ask, by the name the
 * account page shows ("Claude, ChatGPT"), or `*` for every agent. Unset, every agent links with a code.
 */
export function challengedClient(client: string) {
  const names = (process.env.SPHR_MCP_OAUTH_CHALLENGE ?? "").split(",").map(name => name.trim().toLowerCase()).filter(Boolean);
  return names.includes("*") || names.includes(client.trim().toLowerCase());
}

// ---- HTTP ----

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, mcp-protocol-version",
  "Access-Control-Expose-Headers": "www-authenticate", "Access-Control-Max-Age": "600" };
const noStore = { ...cors, "Cache-Control": "no-store", Pragma: "no-cache", "X-Content-Type-Options": "nosniff" };

/** The answer to a CORS preflight on the public OAuth endpoints and metadata. */
export const preflight = () => new Response(null, { status: 204, headers: { ...cors, "Access-Control-Allow-Methods": "GET, POST, OPTIONS" } });
/** A metadata document: public, cacheable for an hour. */
export const metadataResponse = (body: object) => Response.json(body, { headers: { ...cors, "Cache-Control": "public, max-age=3600", "X-Content-Type-Options": "nosniff" } });
const json = (body: object, status = 200, extra: Record<string, string> = {}) => Response.json(body, { status, headers: { ...noStore, ...extra } });
const oauthError = (status: number, error: string, description: string, extra: Record<string, string> = {}) =>
  json({ error, error_description: description }, status, extra);
/** A method an OAuth endpoint does not take. */
export const wrongMethod = (allow: string) => oauthError(405, "invalid_request", `Use ${allow.split(",")[0]}.`, { Allow: `${allow}, OPTIONS` });

class TooLarge extends Error {}
async function readLimited(request: Request, max: number) {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > max) { await reader.cancel(); throw new TooLarge(); }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** A POST body as fields: form-encoded (the standard) or JSON. */
async function readFields(request: Request) {
  const raw = await readLimited(request, 16 * 1024);
  if (/^application\/json\b/i.test(request.headers.get("content-type") ?? "")) {
    const value = JSON.parse(raw || "{}");
    return new Map(Object.entries(value && typeof value === "object" && !Array.isArray(value) ? value : {})
      .map(([key, item]) => [key, typeof item === "string" ? item : JSON.stringify(item)] as [string, string]));
  }
  return new Map(new URLSearchParams(raw));
}

/** The consent form the person posts: form-encoded and small, or undefined. */
export async function readConsentForm(request: Request) {
  if (!/^application\/x-www-form-urlencoded\b/i.test(request.headers.get("content-type") ?? "")) return undefined;
  try { return new URLSearchParams(await readLimited(request, 16 * 1024)); } catch { return undefined; }
}

/** client_id from the body, or from HTTP Basic (a secret sent along is ignored: every client here is public). */
function clientIdOf(request: Request, fields: Map<string, string>) {
  if (fields.get("client_id")) return fields.get("client_id")!;
  const basic = /^Basic\s+([A-Za-z0-9+/=]+)$/i.exec(request.headers.get("authorization") ?? "");
  if (!basic) return "";
  const plain = Buffer.from(basic[1], "base64").toString("utf8");
  try { return decodeURIComponent(plain.includes(":") ? plain.slice(0, plain.indexOf(":")) : plain); } catch { return ""; }
}

// ---- clients ----

type ClientRow = { id: string; name: string; redirect_uris: string; created: string };
const readClient = (id: string) => id && id.length <= 100 ? db().prepare("SELECT * FROM agent_oauth_clients WHERE id=?").get(id) as ClientRow | undefined : undefined;

/** Why a redirect URI cannot be registered, or "". */
export function redirectProblem(uri: unknown) {
  if (typeof uri !== "string" || !uri || uri.length > 512) return "A redirect URI is a URL of at most 512 characters.";
  if (privateRedirects.includes(uri)) return "";
  let url: URL;
  try { url = new URL(uri); } catch { return `${uri.slice(0, 80)} is not a URL.`; }
  if (url.hash || uri.includes("#")) return "A redirect URI has no fragment.";
  if (url.username || url.password) return "A redirect URI has no user name or password.";
  if (url.protocol === "https:" && url.hostname) return "";
  if (url.protocol === "http:" && loopback.has(url.hostname)) return "";
  return "Redirect URIs are https, or http on localhost, 127.0.0.1 or [::1].";
}

/**
 * Whether `given` is one of the client's registered redirect URIs: exactly, or, for http on a loopback host, the same
 * host, path and query on any port (RFC 8252 7.3: a command-line client listens on whatever port is free).
 */
export function registeredRedirect(registered: string[], given: string) {
  if (!given || given.length > 2048) return false;
  if (registered.includes(given)) return true;
  let url: URL;
  try { url = new URL(given); } catch { return false; }
  if (url.protocol !== "http:" || !loopback.has(url.hostname) || url.hash || given.includes("#") || url.username || url.password) return false;
  return registered.some(item => {
    try {
      const other = new URL(item);
      return other.protocol === "http:" && other.hostname === url.hostname && other.pathname === url.pathname && other.search === url.search;
    } catch { return false; }
  });
}

const cleanName = (value: unknown) => String(value ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, "")
  .replace(/\s+/g, " ").trim().slice(0, 80);
const isLoopback = (uri: string) => { try { const url = new URL(uri); return url.protocol === "http:" && loopback.has(url.hostname); } catch { return false; } };
function brandOf(name: string) {
  const plain = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  const site = siteSlug().replace(/[^a-z0-9]/g, "");
  return site && plain.startsWith(site) ? "site" : brands.find(brand => plain.includes(brand)) ?? null;
}

export type ClientIdentity = { label: string; kind: "vendor" | "named" | "local" | "unverified"; name: string };
/**
 * Who a client is, for the redirect URI it is using. vendor: the redirect is a vendor's own (label: the vendor);
 * named: a name that claims no vendor; local: a vendor's name on a loopback redirect ("<name> (on this computer)");
 * unverified: a vendor's (or the site's) name anywhere else.
 */
export function identifyClient(client: { name: string }, redirectUri: string): ClientIdentity {
  const name = client.name || "Unnamed app";
  for (const [pattern, vendor] of known) if (pattern.test(redirectUri)) return { label: vendor, kind: "vendor", name };
  const brand = brandOf(name);
  if (!brand) return { label: name, kind: "named", name };
  if (brand !== "site" && isLoopback(redirectUri)) return { label: `${name} (on this computer)`, kind: "local", name };
  return { label: `“${name}” (unverified)`, kind: "unverified", name };
}

/** Where a redirect URI returns: the host, the loopback host and port, or the app named by a private scheme. */
export function returnsTo(uri: string) {
  const url = new URL(uri);
  if (url.protocol === "http:" && loopback.has(url.hostname)) return { text: url.host, local: true };
  if (url.protocol === "https:") return { text: url.host, local: false };
  return { text: `${url.protocol}//${url.host}`, local: true };
}

/** POST /oauth/register: RFC 7591 registration of a public client. */
export async function registerResponse(request: Request) {
  const address = clientAddress(request);
  const perHour = newClientsPerHour();
  const throttled = () => oauthError(429, "invalid_request", "Too many registrations from this address; try again in an hour.", { "Retry-After": "3600" });
  if (!allowAttempt([[attemptKey("oauth-register", address), perHour * 10]], hour)) return throttled();
  let metadata;
  try { metadata = JSON.parse(await readLimited(request, 16 * 1024)); } catch (error) {
    if (error instanceof TooLarge) return oauthError(413, "invalid_client_metadata", "The registration is larger than 16 KB.");
    return oauthError(400, "invalid_client_metadata", "The registration is not JSON.");
  }
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return oauthError(400, "invalid_client_metadata", "The registration is a JSON object.");
  const uris = metadata.redirect_uris;
  if (!Array.isArray(uris) || !uris.length || uris.length > 10) return oauthError(400, "invalid_redirect_uri", "redirect_uris lists 1 to 10 URIs.");
  for (const uri of uris) {
    const problem = redirectProblem(uri);
    if (problem) return oauthError(400, "invalid_redirect_uri", problem);
  }
  const grants = metadata.grant_types;
  if (grants != null && (!Array.isArray(grants) || !grants.includes("authorization_code") || grants.some(item => !["authorization_code", "refresh_token"].includes(item)))) {
    return oauthError(400, "invalid_client_metadata", "grant_types are authorization_code and refresh_token.");
  }
  const responses = metadata.response_types;
  if (responses != null && (!Array.isArray(responses) || responses.some(item => item !== "code"))) return oauthError(400, "invalid_client_metadata", "response_types is [\"code\"].");
  const name = cleanName(metadata.client_name);
  const stored = JSON.stringify(uris);
  // The same software registering again (some clients do on every connection) gets the registration it has.
  let client = db().prepare("SELECT * FROM agent_oauth_clients WHERE name=? AND redirect_uris=? ORDER BY created LIMIT 1").get(name, stored) as ClientRow | undefined;
  if (!client) {
    if (!allowAttempt([[attemptKey("oauth-client", address), perHour]], hour)) return throttled();
    const count = () => (db().prepare("SELECT count(*) AS n FROM agent_oauth_clients").get() as { n: number }).n;
    if (count() >= maxClients) {
      db().prepare(`DELETE FROM agent_oauth_clients WHERE created<? AND id NOT IN (SELECT client_id FROM agent_oauth_grants WHERE client_id IS NOT NULL)
        AND id NOT IN (SELECT client_id FROM agent_oauth_codes)`).run(new Date(Date.now() - 24 * hour).toISOString());
    }
    if (count() >= maxClients) {
      console.error("OAuth registration refused: the client table is full.");
      return oauthError(503, "temporarily_unavailable", "Registration is closed for now; try again later.");
    }
    const id = `sphr_client_${randomBytes(16).toString("hex")}`;
    db().prepare("INSERT INTO agent_oauth_clients(id, name, redirect_uris, created) VALUES (?, ?, ?, ?)").run(id, name, stored, now());
    client = readClient(id)!;
  }
  return json({ client_id: client.id, client_id_issued_at: Math.floor(Date.parse(client.created) / 1000), client_name: client.name,
    redirect_uris: JSON.parse(client.redirect_uris), grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
    token_endpoint_auth_method: "none", scope: siteSlug() }, 201);
}

// ---- authorization ----

/** RFC 8707 resource as clients send it: scheme and host in any case, an optional trailing slash. */
function normalResource(value: string | null | undefined) {
  if (!value) return "";
  try {
    const url = new URL(value);
    if (url.hash || url.search) return "";
    return `${url.protocol}//${url.host}${url.pathname.replace(/\/$/, "")}`;
  } catch { return ""; }
}

export type AuthorizationRequest = { client: ClientRow; redirectUri: string; redirectSent: boolean; state: string | null; challenge: string;
  resource: string; scope: string; identity: ClientIdentity; fields: Record<string, string> };
const authorizationFields = ["client_id", "redirect_uri", "response_type", "code_challenge", "code_challenge_method", "state", "resource", "scope"];

/**
 * The authorization request, checked: { ok } or { bad: a message for the person }. A bad request is shown on the
 * page and never sent back to the redirect URI: anyone can register one, so the server goes there only after the
 * person has seen where it leads and chosen (OAuth 2.1 7.12.2).
 */
export function checkAuthorization(params: URLSearchParams, origin: string): { ok: AuthorizationRequest } | { bad: string } {
  const brand = siteBrand();
  const again = "Remove the connector from the app and add it again.";
  const client = readClient(params.get("client_id") ?? "");
  if (!client) return { bad: `This app is not registered with ${brand}. ${again}` };
  const registered = JSON.parse(client.redirect_uris) as string[];
  const redirectSent = params.has("redirect_uri");
  const redirectUri = params.get("redirect_uri") ?? (registered.length === 1 ? registered[0] : "");
  if (!registeredRedirect(registered, redirectUri)) return { bad: `The app asked to return to an address it did not register. ${again}` };
  const refuse = (description: string) => ({ bad: `The app sent a request ${brand} cannot accept: ${description}` });
  const repeated = authorizationFields.find(field => params.getAll(field).length > 1);
  if (repeated) return refuse(`${repeated} is sent more than once.`);
  const state = params.get("state");
  if (state !== null && state.length > 2048) return refuse("state is longer than 2,048 characters.");
  if (params.get("response_type") !== "code") return refuse("response_type must be code.");
  const codeChallenge = params.get("code_challenge") ?? "";
  if (!codeChallenge) return refuse("PKCE is required: send code_challenge with code_challenge_method S256.");
  if (params.get("code_challenge_method") !== "S256") return refuse("code_challenge_method must be S256.");
  if (!/^[A-Za-z0-9_-]{43}$/.test(codeChallenge)) return refuse("code_challenge is the base64url SHA-256 of the verifier (43 characters).");
  const resource = resourceUrl(origin);
  if (params.has("resource") && normalResource(params.get("resource")) !== resource) return refuse(`resource must be ${resource}.`);
  const fields = Object.fromEntries(authorizationFields.filter(field => params.has(field)).map(field => [field, params.get(field)!]));
  return { ok: { client, redirectUri, redirectSent, state, challenge: codeChallenge, resource, scope: siteSlug(), identity: identifyClient(client, redirectUri), fields } };
}

/** The consent form's CSRF token: an HMAC of this request under the person's session token, which only their browser holds. */
export function consentToken(session: string, request: AuthorizationRequest) {
  return createHmac("sha256", session).update(["agent-consent", request.client.id, request.redirectUri, request.challenge, request.state ?? ""].join("\n")).digest("base64url");
}
export const validConsentToken = (session: string, request: AuthorizationRequest, given: unknown) =>
  typeof given === "string" && safeEqual(given, consentToken(session, request));

/** Where the browser goes after the person chooses: the client's redirect URI with the code or error, its state and the issuer (RFC 9207). */
export function authorizationRedirect(request: AuthorizationRequest, origin: string, params: Record<string, string>) {
  const url = new URL(request.redirectUri);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  if (request.state !== null) url.searchParams.set("state", request.state);
  url.searchParams.set("iss", origin);
  return url.href;
}

/** A single-use code for the person's choice to allow the client, valid for ten minutes. */
export function issueCode(request: AuthorizationRequest, user: User) {
  const code = randomBytes(32).toString("base64url");
  db().prepare("DELETE FROM agent_oauth_codes WHERE expires<?").run(Date.now() - hour);
  db().prepare(`INSERT INTO agent_oauth_codes(hash, client_id, user_id, redirect_uri, redirect_sent, challenge, resource, scope, expires)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(sha256(code), request.client.id, user.id, request.redirectUri, request.redirectSent ? 1 : 0,
    request.challenge, request.resource, request.scope, Date.now() + codeSeconds * 1000);
  return code;
}

// ---- grants and tokens ----

type CodeRow = { hash: string; client_id: string; user_id: string; redirect_uri: string; redirect_sent: number; challenge: string; resource: string;
  scope: string; expires: number; used: number; grant_id: number | null };
type GrantRow = { id: number; user_id: string; client_id: string | null; label: string; scope: string; resource: string; created: string; used: string | null };
type TokenRow = { hash: string; kind: "access" | "refresh"; expires: number; used: string | null; grant_id: number; user_id: string; client_id: string | null;
  label: string; scope: string; resource: string; grant_used: string | null };
type NewToken = { hash: string; kind: "access" | "refresh"; expires: number };

/** Takes a code once: { code } the first time (it is spent whatever happens next), { reused } after that, {} when unknown. */
function takeCode(hash: string): { code?: CodeRow; reused?: CodeRow } {
  return transaction(() => {
    const row = db().prepare("SELECT * FROM agent_oauth_codes WHERE hash=?").get(hash) as CodeRow | undefined;
    if (!row) return {};
    if (row.used) return { reused: row };
    db().prepare("UPDATE agent_oauth_codes SET used=1 WHERE hash=?").run(hash);
    return { code: row };
  });
}

const readGrant = (id: number) => db().prepare("SELECT * FROM agent_oauth_grants WHERE id=?").get(id) as GrantRow | undefined;

function addToken(grantId: number, token: NewToken) {
  db().prepare("INSERT INTO agent_oauth_tokens(hash, grant_id, kind, expires, created) VALUES (?, ?, ?, ?, ?)").run(token.hash, grantId, token.kind, token.expires, now());
}

/** Revokes a grant and every token it holds; false when it was not there. */
export function revokeGrant(id: number) {
  return transaction(() => {
    db().prepare("DELETE FROM agent_oauth_tokens WHERE grant_id=?").run(id);
    return db().prepare("DELETE FROM agent_oauth_grants WHERE id=?").run(id).changes > 0;
  });
}

/** A token row by its hash, with its grant, unless unknown, of another kind or expired. Used refresh tokens are returned, for reuse detection. */
function findToken(token: string, kinds: ("access" | "refresh")[]) {
  const hash = sha256(token);
  const row = db().prepare(`SELECT t.hash, t.kind, t.expires, t.used, g.id AS grant_id, g.user_id, g.client_id, g.label, g.scope, g.resource, g.used AS grant_used
    FROM agent_oauth_tokens t JOIN agent_oauth_grants g ON g.id=t.grant_id WHERE t.hash=?`).get(hash) as TokenRow | undefined;
  return row && kinds.includes(row.kind) && row.expires > Date.now() && safeEqual(row.hash, hash) ? row : undefined;
}

/** A grant is alive while it holds a refresh token that is unused and unexpired. */
const alive = "EXISTS (SELECT 1 FROM agent_oauth_tokens t WHERE t.grant_id=g.id AND t.kind='refresh' AND t.used IS NULL AND t.expires>?)";

/** Removes expired codes and tokens, and grants with no refresh token left that works. */
function prune() {
  transaction(() => {
    const at = Date.now();
    db().prepare("DELETE FROM agent_oauth_codes WHERE expires<?").run(at - hour);
    db().prepare("DELETE FROM agent_oauth_tokens WHERE expires<=?").run(at);
    const dead = db().prepare(`SELECT id FROM agent_oauth_grants g WHERE NOT ${alive}`).all(at) as { id: number }[];
    for (const { id } of dead) {
      db().prepare("DELETE FROM agent_oauth_tokens WHERE grant_id=?").run(id);
      db().prepare("DELETE FROM agent_oauth_grants WHERE id=?").run(id);
    }
  });
}

function tokenPair() {
  const access = secret("sphr_at_"), refresh = secret("sphr_rt_");
  return {
    rows: [{ hash: sha256(access), kind: "access", expires: Date.now() + accessSeconds * 1000 }, { hash: sha256(refresh), kind: "refresh", expires: Date.now() + refreshSeconds * 1000 }] as NewToken[],
    body: { access_token: access, token_type: "Bearer", expires_in: accessSeconds, refresh_token: refresh, scope: siteSlug() }
  };
}

/** POST /oauth/token: the authorization code grant with PKCE, and refresh tokens that rotate. */
export async function tokenResponse(request: Request, origin: string) {
  let fields;
  try { fields = await readFields(request); } catch (error) {
    return oauthError(error instanceof TooLarge ? 413 : 400, "invalid_request", "The request could not be read.");
  }
  const clientId = clientIdOf(request, fields);
  const client = readClient(clientId);
  if (!client) return oauthError(401, "invalid_client", "Unknown client_id; register again.");
  const grantType = fields.get("grant_type");
  if (grantType === "authorization_code") {
    const code = fields.get("code") ?? "", verifier = fields.get("code_verifier") ?? "";
    if (!code || !verifier) return oauthError(400, "invalid_request", "Send code and code_verifier (and redirect_uri when the authorization request had one).");
    const hash = sha256(code);
    const { code: row, reused } = takeCode(hash);
    if (reused) {
      // A code presented twice: whoever has it now may not be the client it was issued to, so end what it gave.
      const grant = reused.grant_id ? readGrant(reused.grant_id) : undefined;
      if (grant && grant.client_id === reused.client_id && grant.user_id === reused.user_id) revokeGrant(grant.id);
      return oauthError(400, "invalid_grant", "This code was already used.");
    }
    if (!row) return oauthError(400, "invalid_grant", "Unknown code.");
    const redirect = fields.get("redirect_uri");
    const wrong = !safeEqual(row.client_id, client.id) ? "The code was issued to another client."
      : (row.redirect_sent || redirect !== undefined) && row.redirect_uri !== redirect ? "redirect_uri differs from the authorization request."
      : row.expires <= Date.now() ? "The code expired; authorize again."
      : !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || !safeEqual(createHash("sha256").update(verifier).digest("base64url"), row.challenge) ? "code_verifier does not match the code_challenge."
      : fields.has("resource") && normalResource(fields.get("resource")) !== row.resource ? `resource must be ${row.resource}.`
      : row.resource !== resourceUrl(origin) ? "The code was issued for another resource." : "";
    if (wrong) return oauthError(400, "invalid_grant", wrong);
    if (!readUser(row.user_id)) return oauthError(400, "invalid_grant", "The account is gone.");
    prune();
    const pair = tokenPair();
    const grantId = transaction(() => {
      const id = Number(db().prepare("INSERT INTO agent_oauth_grants(user_id, client_id, label, scope, resource, created) VALUES (?, ?, ?, ?, ?, ?)")
        .run(row.user_id, client.id, identifyClient(client, row.redirect_uri).label, row.scope, row.resource, now()).lastInsertRowid);
      for (const token of pair.rows) addToken(id, token);
      db().prepare("UPDATE agent_oauth_codes SET grant_id=? WHERE hash=?").run(id, hash);
      return id;
    });
    // As with linked tokens, an account keeps its most recently used connections; the oldest past the limit end.
    const stale = db().prepare("SELECT id FROM agent_oauth_grants WHERE user_id=? ORDER BY coalesce(used, created) DESC, id DESC LIMIT -1 OFFSET ?")
      .all(row.user_id, maxAgentTokens) as { id: number }[];
    for (const { id } of stale) if (id !== grantId) revokeGrant(id);
    return json(pair.body);
  }
  if (grantType === "refresh_token") {
    const refresh = fields.get("refresh_token") ?? "";
    if (!refreshPattern.test(refresh)) return oauthError(400, "invalid_grant", "Unknown refresh token.");
    const old = findToken(refresh, ["refresh"]);
    if (!old) return oauthError(400, "invalid_grant", "Unknown or expired refresh token; authorize again.");
    if (old.client_id !== client.id) return oauthError(400, "invalid_grant", "The refresh token was issued to another client.");
    if (fields.has("resource") && normalResource(fields.get("resource")) !== old.resource) return oauthError(400, "invalid_target", `resource must be ${old.resource}.`);
    const pair = tokenPair();
    const rotated = !old.used && transaction(() => {
      const row = db().prepare("SELECT used FROM agent_oauth_tokens WHERE hash=?").get(old.hash) as { used: string | null } | undefined;
      if (!row || row.used) return false;
      db().prepare("UPDATE agent_oauth_tokens SET used=? WHERE hash=?").run(now(), old.hash);
      db().prepare("DELETE FROM agent_oauth_tokens WHERE grant_id=? AND expires<=?").run(old.grant_id, Date.now());
      for (const token of pair.rows) addToken(old.grant_id, token);
      return true;
    });
    if (!rotated) {
      // A refresh token used twice: one of the two holders is not the client, so the connection ends for both.
      revokeGrant(old.grant_id);
      return oauthError(400, "invalid_grant", "This refresh token was already used; the connection is revoked. Authorize again.");
    }
    return json(pair.body);
  }
  return oauthError(400, "unsupported_grant_type", "grant_type is authorization_code or refresh_token.");
}

/** POST /oauth/revoke (RFC 7009): holding a token is enough to end its connection. Unknown tokens are answered the same way. */
export async function revokeResponse(request: Request) {
  let fields;
  try { fields = await readFields(request); } catch { return oauthError(400, "invalid_request", "The request could not be read."); }
  const token = fields.get("token") ?? "";
  if (!token) return oauthError(400, "invalid_request", "Send token.");
  if (accessPattern.test(token) || refreshPattern.test(token)) {
    const row = findToken(token, ["access", "refresh"]);
    if (row) revokeGrant(row.grant_id);
  } else if (linkTokenPattern.test(token)) deleteAgentToken(token);
  return new Response(null, { status: 200, headers: noStore });
}

// ---- the bearer check of /mcp ----

export type OAuthAgent = { user: User; grantId: number; label: string };
const touched = new Map<number, number>();

/** The connection behind an access token issued for this MCP endpoint, or undefined when it is unknown, expired, revoked or for another resource. */
export function agentForAccessToken(token: string, origin: string): OAuthAgent | undefined {
  if (!accessPattern.test(token)) return undefined;
  const row = findToken(token, ["access"]);
  if (!row || row.resource !== resourceUrl(origin)) return undefined;
  const user = readUser(row.user_id);
  if (!user) return undefined;
  // Last use is shown on the account page; a minute's precision is plenty.
  const at = Date.now();
  if (at - (touched.get(row.grant_id) ?? 0) > 60000 && !(row.grant_used && at - Date.parse(row.grant_used) < 60000)) {
    touched.set(row.grant_id, at);
    if (touched.size > 10000) touched.clear();
    db().prepare("UPDATE agent_oauth_grants SET used=? WHERE id=?").run(now(), row.grant_id);
  }
  return { user, grantId: row.grant_id, label: row.label };
}

// ---- the account page ----

/** The account's OAuth connections that still work, newest first, shaped like linked agents. */
export function listAgentGrants(userId: string): AgentToken[] {
  return (db().prepare(`SELECT id, label, created, used FROM agent_oauth_grants g WHERE user_id=? AND ${alive} ORDER BY id DESC`).all(userId, Date.now()) as
    { id: number; label: string; created: string; used: string | null }[]).map(row => ({ id: `oauth-${row.id}`, client: row.label, created: row.created, used: row.used, kind: "oauth" as const }));
}

/** Every agent on the account, linked with a code or signed in with OAuth, newest first. */
export function listLinkedAgents(userId: string) {
  return [...listAgentTokens(userId), ...listAgentGrants(userId)].sort((a, b) => b.created.localeCompare(a.created));
}

/** Revokes one of the account's OAuth connections by its listed ID ("oauth-<n>"); false when it is not theirs. */
export function revokeAgentGrant(userId: string, id: unknown) {
  const match = typeof id === "string" ? /^oauth-(\d{1,12})$/.exec(id) : null;
  const grant = match ? readGrant(Number(match[1])) : undefined;
  return Boolean(grant && grant.user_id === userId && revokeGrant(grant.id));
}

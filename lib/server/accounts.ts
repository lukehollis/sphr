import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { accessControlled, isScenePublic } from "./admin-store";
import { createUserSession, createUserToken, deleteUserSession, hostingActive, readCustomerSpace, sameTeam, spaceForScene, userFromAgentToken, userFromSession,
  type CustomerSpace, type User } from "./accounts-store";
import { adminResponse, cookieOptions, isAdmin, readAdminBody, sameOrigin } from "./auth";
import { billingEnabled } from "./billing";
import { previewOpen } from "./previews";
import { sendMail, sendNotice, type MailContent } from "./mail";
import { verificationEmail } from "./emails";
import { siteBrand, siteOrigin } from "./brand";

/** Customer accounts are optional and build on the private-by-default access control. */
export function accountsEnabled() {
  return process.env.SPHR_ACCOUNTS === "1" && accessControlled();
}

export const sessionCookie = process.env.NODE_ENV === "production" ? "__Host-sphr-session" : "sphr-session";

export async function currentUser() {
  if (!accountsEnabled()) return undefined;
  return userFromSession((await cookies()).get(sessionCookie)?.value);
}

/** The bearer token an agent sends, `undefined` when there is none (an empty string when it is malformed). */
export function bearerToken(request: Request) {
  const header = request.headers.get("authorization");
  if (header === null) return undefined;
  return header.match(/^Bearer\s+(\S+)$/i)?.[1] ?? "";
}

/**
 * Requests the hosted MCP endpoint makes in this process for a connection that signed in with OAuth. Its access
 * token is for the MCP endpoint alone, so the account routes never accept it; the endpoint checks it and hands the
 * routes its customer here. Nothing outside this process can add a request.
 */
const delegated = new WeakMap<Request, User>();
export function delegateRequest(request: Request, user: User) {
  delegated.set(request, user);
  return request;
}

/**
 * The customer behind a request. Routes an agent may use pass `agents`: a request with a
 * bearer token is then that agent's customer (or no one), never the browser session.
 */
export async function requestUser(request: Request, agents = false) {
  const token = agents ? bearerToken(request) : undefined;
  if (token !== undefined) return accountsEnabled() ? delegated.get(request) ?? userFromAgentToken(token) : undefined;
  return currentUser();
}

export async function startUserSession(userId: string) {
  const jar = await cookies();
  deleteUserSession(jar.get(sessionCookie)?.value);
  const session = createUserSession(userId);
  jar.set(sessionCookie, session.token, { ...cookieOptions, maxAge: session.maxAge });
}

export async function endUserSession() {
  const jar = await cookies();
  deleteUserSession(jar.get(sessionCookie)?.value);
  jar.set(sessionCookie, "", { ...cookieOptions, maxAge: 0 });
}

export function publicOrigin(request?: Request) {
  return request && !process.env.SPHR_PUBLIC_URL ? new URL(request.url).origin : siteOrigin();
}

// Nginx overwrites X-Real-IP. The Node service only listens on loopback.
export function clientAddress(request: Request) {
  return request.headers.get("x-real-ip") || "local";
}

const returnPattern = /^\/(?:account(?:\/plan(?:\?build=(?:[a-f0-9]{12}|1)|\?results=[a-f0-9]{12}|\?space=[a-f0-9]{12}|\?import=[a-f0-9]{12}|\?plan=price_[A-Za-z0-9]{1,100})?|\/import(?:\/[a-f0-9]{12}(?:\?checkout=cs_[A-Za-z0-9_]{1,200})?)?|\/profile|\/team|\/join\/[a-z0-9-]{6,80}|\/connect\/[A-Z0-9]{4}-[A-Z0-9]{4}|\/spaces\/[a-f0-9]{12}(?:\/edit|\/tour|\?checkout=cs_[A-Za-z0-9_]{1,200})?|\/tours\/(?:new(?:\?scene=[a-f0-9]{12}(?:&kind=hunt)?)?|[a-f0-9]{12}(?:\/results)?)|\?checkout=cs_[A-Za-z0-9_]{1,200}(?:&agent=1)?|\?upload=1)?|[st]\/[a-f0-9]{12}(?:\/[a-z0-9-]+)?|u\/[a-z0-9][a-z0-9._-]{2,29})?$/;
// An agent's OAuth sign-in (agent-oauth.ts) comes back to its consent page, the query as URLSearchParams writes it.
const authorizePattern = /^\/oauth\/authorize\?[A-Za-z0-9*\-._~%&=+]{1,8000}$/;
export function safeReturnPath(value: unknown, fallback = "/account") {
  return typeof value === "string" && (returnPattern.test(value) || authorizePattern.test(value)) ? value : fallback;
}

/** Rate-limit keys never store addresses or emails in plain text. */
export function attemptKey(scope: string, value: string) {
  return `account-${scope}:${createHash("sha256").update(value.toLowerCase()).digest("hex")}`;
}

/** Spaces one account may submit for processing in 24 hours: each submission runs an agent. */
export const submitsPerDay = 20;

/** Without billing configured, every customer space is hosted. */
export function spaceHosted(space: CustomerSpace) {
  return space.status !== "deleted" && (!billingEnabled() || hostingActive(space.userId));
}

export async function sendVerification(user: User, origin: string) {
  const token = createUserToken(user.id, "verify", 7 * 24 * 60 * 60 * 1000);
  await sendMail(user.email, verificationEmail(siteBrand(), origin, `${origin}/account/verify?token=${token}`));
}

/** Emails a space's or account's owner. Never rejects: a failure is logged, so callers may fire it without awaiting. */
export async function notifyOwner(user: User | undefined, content: MailContent) {
  if (user) await sendNotice(user.email, content, user.id);
}

export { adminResponse as accountResponse, readAdminBody as readAccountBody, sameOrigin };

/**
 * Reads a JSON body and the signed-in customer, or returns the error response. Browser
 * requests must be same-origin; with `agents`, a linked agent's bearer token also works.
 */
export async function accountRequest(request: Request, maxBytes = 4096, { agents = false } = {}) {
  if (!accountsEnabled()) return { error: adminResponse({ error: "Accounts are unavailable." }, 404) } as const;
  const agent = agents && bearerToken(request) !== undefined;
  const user = await requestUser(request, agents);
  if (!user) return { error: adminResponse({ error: agent ? "This agent is no longer linked. Link it again." : "Sign in to continue." }, 401) } as const;
  let body;
  try { body = await readAdminBody(request, maxBytes, !agent); } catch { return { error: adminResponse({ error: "Invalid request." }, 400) } as const; }
  return { user, body, agent } as const;
}

export async function ownedSpace(id: string, request?: Request) {
  const user = request ? await requestUser(request, true) : await currentUser();
  const space = readCustomerSpace(id);
  return user && space && sameTeam(space.userId, user.id) && space.status !== "deleted" ? { user, space } : undefined;
}

/**
 * Viewer access. Customer spaces stop being served when deleted or when billing
 * lapses; the operator can still open them to help. A free preview is served to its owner only.
 */
export async function sceneAccess(sceneId: string): Promise<"allowed" | "login" | "unavailable"> {
  const space = accountsEnabled() ? spaceForScene(sceneId) : undefined;
  if (await isAdmin()) return "allowed";
  if (space && !spaceHosted(space)) {
    // A free preview opens for its owner and team alone, public or not, until its window ends.
    if (!previewOpen(space)) return "unavailable";
    const viewer = await currentUser();
    return viewer && sameTeam(viewer.id, space.userId) ? "allowed" : viewer ? "unavailable" : "login";
  }
  if (isScenePublic(sceneId)) return "allowed";
  const user = await currentUser();
  if (space && user && sameTeam(user.id, space.userId)) return "allowed";
  // A signed-in customer who does not own the space would only be sent back here by sign-in.
  return user ? "unavailable" : "login";
}

/**
 * Whether anyone opens a space, signed in or not: what `sceneAccess` allows a visitor without an
 * account. Such a page is the same for everyone, so search engines and shared caches may keep it.
 */
export function openToEveryone(sceneId: string) {
  if (!isScenePublic(sceneId)) return false;
  const space = accountsEnabled() ? spaceForScene(sceneId) : undefined;
  return !space || spaceHosted(space);
}

/** Where the space's owner goes from the viewer's Share menu to make a private space open to everyone. */
export async function publishSpaceAction(sceneId: string): Promise<{ href: string; label: string } | undefined> {
  if (!accountsEnabled() || openToEveryone(sceneId)) return undefined;
  const space = spaceForScene(sceneId);
  const viewer = space ? await currentUser() : undefined;
  if (!space || !viewer || !sameTeam(viewer.id, space.userId) || space.status === "deleted") return undefined;
  if (!spaceHosted(space)) {
    return { href: billingEnabled() ? `/account/plan?space=${space.id}` : `/account/spaces/${space.id}`, label: "Publish space" };
  }
  return { href: `/account/spaces/${space.id}`, label: "Make public" };
}

/** Title, start view, thumbnail and visibility belong to the operator and the space's owner. */
export async function canManageScene(sceneId: string) {
  if (await isAdmin()) return true;
  const space = accountsEnabled() ? spaceForScene(sceneId) : undefined;
  const user = await currentUser();
  return Boolean(space && space.status !== "deleted" && user && sameTeam(user.id, space.userId));
}

export function loginPath(next: string) {
  return `${accountsEnabled() ? "/account/login" : "/admin/login"}?next=${encodeURIComponent(next)}`;
}

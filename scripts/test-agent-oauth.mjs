// End-to-end: an agent that signs in with OAuth instead of linking with a code, as claude.ai, ChatGPT and other
// apps that take a connector address do. The metadata, dynamic registration, the consent page with the person's
// session, codes with PKCE, refresh rotation and reuse, revocation, the hosted MCP endpoint acting for the account
// that signed in, unlinking from the account page, and the link-code flow beside it. A real Next development server
// runs against a local stand-in for Google. Nothing leaves this machine.
//   node scripts/test-agent-oauth.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { fakeIdentityProvider, listen } from './test-support/fake-services.mjs';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const state = mkdtempSync(path.join(tmpdir(), 'sphr-agent-oauth-'));
const port = await new Promise(resolve => { const server = createServer().listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); }); });
const base = `http://127.0.0.1:${port}`;
const clients = { google: { id: 'google-client', secret: 'google-secret' } };
const idp = fakeIdentityProvider({ clients });
const idpServer = await listen(idp.handler);
idp.state.base = idpServer.base;

const scope = 'example-spaces';
const env = { ...process.env, SPHR_BUILD_DIR: '.next-oauth-test', SPHR_PUBLIC_URL: base, SPHR_STATE_DIR: state, SPHR_OPERATOR_NAME: 'Example Spaces',
  SPHR_ACCESS_CONTROL: '1', SPHR_ACCOUNTS: '1', SPHR_CATALOG_URL: '', SPHR_ASSET_BASE_URL: '', NEXT_PUBLIC_SPHR_ASSET_BASE_URL: '',
  SPHR_OAUTH_TEST_BASE: idpServer.base, SPHR_GOOGLE_CLIENT_ID: clients.google.id, SPHR_GOOGLE_CLIENT_SECRET: clients.google.secret,
  SPHR_UPLOAD_BUCKET: '', SPHR_DISCORD_WEBHOOK_URL: '', SPHR_AGENT_CONNECTOR_URL: 'https://docs.example/agents.md',
  SPHR_MCP_OAUTH_CHALLENGE: 'Claude', SPHR_OAUTH_REGISTRATIONS_PER_IP_PER_HOUR: '30', ANTHROPIC_API_KEY: '', ANTHROPIC_AUTH_TOKEN: '' };
delete env.NODE_ENV;
for (const name of ['SPHR_APPLE_CLIENT_ID', 'SPHR_LINKEDIN_CLIENT_ID', 'SPHR_STRIPE_SECRET_KEY', 'SPHR_SMTP_URL']) delete env[name];
const generated = Object.fromEntries(['tsconfig.json', 'next-env.d.ts'].map(name => [name, readFileSync(path.join(root, name), 'utf8')]));
const app = spawn(path.join(root, 'node_modules/.bin/next'), ['dev', '-p', String(port), '-H', '127.0.0.1'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
let appLog = '';
app.stdout.on('data', chunk => { appLog += chunk; });
app.stderr.on('data', chunk => { appLog += chunk; });

async function cleanup() {
  const exited = new Promise(resolve => app.exitCode !== null ? resolve() : app.once('exit', resolve));
  app.kill('SIGTERM');
  await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 10000))]);
  idpServer.server.close();
  rmSync(state, { recursive: true, force: true });
  rmSync(path.join(root, '.next-oauth-test'), { recursive: true, force: true });
  for (const [name, content] of Object.entries(generated)) writeFileSync(path.join(root, name), content);
}

/** A browser: cookies, and Origin on everything but GET, as a browser sends it with a form. */
class Browser {
  cookies = new Map();
  async request(route, { method = 'GET', json, form, headers = {} } = {}) {
    const response = await fetch(route.startsWith('http') ? route : base + route, { method, redirect: 'manual', headers: {
      ...(method !== 'GET' ? { Origin: base } : {}), ...(json ? { 'Content-Type': 'application/json' } : {}), ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      ...(this.cookies.size ? { Cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ') } : {}), ...headers },
      body: json ? JSON.stringify(json) : form ? new URLSearchParams(form).toString() : undefined });
    for (const cookie of response.headers.getSetCookie()) {
      const [pair, ...attributes] = cookie.split(';');
      const [name, value] = [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)];
      if (!value || attributes.some(attribute => /max-age=0\b/i.test(attribute.trim()))) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return response;
  }
  get(route, options) { return this.request(route, options); }
  async page(route) {
    const response = await this.get(route);
    return { response, text: (await response.text()).replaceAll('<!-- -->', '') };
  }
}

const location = response => response.headers.get('location');
async function signInWithGoogle(browser, claims, next) {
  const start = await browser.get(`/api/auth/google${next ? `?next=${encodeURIComponent(next)}` : ''}`);
  assert.equal(start.status, 303);
  const { code, params } = idp.authorize(location(start), claims);
  return browser.get(`/api/auth/google/callback?code=${code}&state=${encodeURIComponent(params.state)}`);
}

// ---- an OAuth client, as an MCP client runs it ----

const post = (route, fields, headers = {}) => fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(fields).toString() })
  .then(async response => ({ status: response.status, headers: response.headers, data: await response.json().catch(() => null) }));
async function register(metadata, headers = {}) {
  const response = await fetch(`${base}/oauth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof metadata === 'string' ? metadata : JSON.stringify(metadata) });
  return { status: response.status, data: await response.json().catch(() => null), headers: response.headers };
}
function pkce() {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}
const authorizeQuery = fields => `/oauth/authorize?${new URLSearchParams({ response_type: 'code', code_challenge_method: 'S256', scope, resource: `${base}/mcp`, ...fields })}`;
const formOf = text => Object.fromEntries([...text.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)"/g)]
  .map(([, name, value]) => [name, value.replaceAll('&amp;', '&').replaceAll('&quot;', '"').replaceAll('&#x27;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>')]));
/** The signed-in person allows (or denies) `client`: the code (or error) the browser brings back. */
async function consent(who, client, redirectUri, { op = 'allow', state = 'st-1' } = {}) {
  const check = pkce();
  const { response, text } = await who.page(authorizeQuery({ client_id: client, redirect_uri: redirectUri, code_challenge: check.challenge, state }));
  assert.equal(response.status, 200, text.slice(0, 500));
  const answer = await who.request('/oauth/authorize/decision', { method: 'POST', form: { ...formOf(text), op } });
  assert.equal(answer.status, 303);
  const back = new URL(location(answer));
  return { code: back.searchParams.get('code'), verifier: check.verifier, back, challenge: check.challenge };
}
async function tokensFor(who, client, redirectUri) {
  const allowed = await consent(who, client, redirectUri);
  const response = await post('/oauth/token', { grant_type: 'authorization_code', code: allowed.code, code_verifier: allowed.verifier, redirect_uri: redirectUri, client_id: client, resource: `${base}/mcp` });
  assert.equal(response.status, 200, JSON.stringify(response.data));
  return response.data;
}

// ---- MCP over HTTP ----

let rpcId = 0;
async function mcp(message, headers = {}) {
  const response = await fetch(`${base}/mcp`, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers },
    body: JSON.stringify(message) });
  return { response, body: response.status === 202 ? undefined : await response.json().catch(() => undefined) };
}
const bearer = token => ({ Authorization: `Bearer ${token}` });
async function initialize(clientName, headers = {}) {
  const { response, body } = await mcp({ jsonrpc: '2.0', id: ++rpcId, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: clientName, version: '1' } } }, headers);
  assert.equal(response.status, 200, JSON.stringify(body));
  return { 'Mcp-Session-Id': response.headers.get('mcp-session-id'), ...headers };
}
async function tool(name, args, headers) {
  const { response, body } = await mcp({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/call', params: { name, arguments: args ?? {} } }, headers);
  assert.equal(response.status, 200, JSON.stringify(body));
  return { text: body.result.content[0].text, error: Boolean(body.result.isError), meta: body.result._meta };
}
const toolStatus = async (name, headers) => (await mcp({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/call', params: { name, arguments: {} } }, headers)).response;
const challengeBase = `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource", scope="${scope}"`;
const database = () => new DatabaseSync(path.join(state, 'admin.sqlite'));
const sha = value => createHash('sha256').update(value).digest('hex');

try {
  for (let attempt = 0; ; attempt++) {
    const ready = await fetch(`${base}/account/login`).catch(() => undefined);
    if (ready?.status === 200) break;
    if (attempt > 240) throw new Error(`The development server did not start.\n${appLog}`);
    await new Promise(resolve => setTimeout(resolve, 500));
  }

  // ---- Metadata ----
  for (const route of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) {
    const response = await fetch(base + route);
    assert.equal(response.status, 200, route);
    assert.equal(response.headers.get('access-control-allow-origin'), '*');
    assert.deepEqual(await response.json(), { resource: `${base}/mcp`, authorization_servers: [base], scopes_supported: [scope], bearer_methods_supported: ['header'],
      resource_name: 'Example Spaces', resource_documentation: 'https://docs.example/agents.md' }, route);
  }
  for (const route of ['/.well-known/oauth-authorization-server', '/.well-known/oauth-authorization-server/mcp']) {
    const server = await (await fetch(base + route)).json();
    assert.equal(server.issuer, base);
    assert.equal(server.authorization_endpoint, `${base}/oauth/authorize`);
    assert.equal(server.token_endpoint, `${base}/oauth/token`);
    assert.equal(server.registration_endpoint, `${base}/oauth/register`);
    assert.equal(server.revocation_endpoint, `${base}/oauth/revoke`);
    assert.deepEqual(server.code_challenge_methods_supported, ['S256']);
    assert.deepEqual(server.token_endpoint_auth_methods_supported, ['none']);
    assert.deepEqual(server.grant_types_supported, ['authorization_code', 'refresh_token']);
    assert.deepEqual(server.response_types_supported, ['code']);
    assert.deepEqual(server.scopes_supported, [scope]);
    assert.equal(server.authorization_response_iss_parameter_supported, true);
  }
  assert.equal((await fetch(`${base}/.well-known/openid-configuration`)).status, 404, 'no OpenID document');
  const preflight = await fetch(`${base}/oauth/token`, { method: 'OPTIONS', headers: { Origin: 'https://example.com', 'Access-Control-Request-Method': 'POST' } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), '*');
  assert.equal(preflight.headers.get('access-control-allow-credentials'), null);
  assert.equal((await fetch(`${base}/oauth/token`)).status, 405);

  // ---- The transport needs no credentials; a token that does not work is answered 401 with the challenge ----
  const muse = await initialize('meta-muse');
  assert.match(muse['Mcp-Session-Id'], /^[A-Za-z0-9_-]{32}$/);
  let reply = await mcp({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/list' }, muse);
  assert.equal(reply.response.status, 200);
  for (const item of reply.body.result.tools) assert.deepEqual(item._meta.securitySchemes, [{ type: 'noauth' }, { type: 'oauth2', scopes: [scope] }], item.name);
  let result = await tool('space_status', {}, muse);
  assert.ok(result.error && /Call link_account first/.test(result.text), 'an unlinked agent is told to link');
  assert.deepEqual(result.meta, { 'mcp/www_authenticate': [`${challengeBase}, error="insufficient_scope", error_description="Sign in to Example Spaces to continue."`] },
    'and a client with its own sign-in prompt is pointed at it');
  const invalid = `${challengeBase}, error="invalid_token", error_description="The access token is unknown, expired or revoked."`;
  for (const token of [`sphr_at_${'0'.repeat(64)}`, `sphr_rt_${'0'.repeat(64)}`, 'nope']) {
    for (const method of ['initialize', 'tools/list']) {
      const answer = await mcp({ jsonrpc: '2.0', id: ++rpcId, method, params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } }, bearer(token));
      assert.equal(answer.response.status, 401, `${token} ${method}`);
      assert.equal(answer.response.headers.get('www-authenticate'), invalid, `${token} ${method}`);
      assert.ok(answer.response.headers.get('www-authenticate').startsWith(challengeBase));
    }
  }

  // ---- Registration ----
  const loopbackCallback = 'http://127.0.0.1:33418/callback';
  let registered = await register({ client_name: 'Flow Agent', redirect_uris: [loopbackCallback, 'https://flow.example.com/cb', 'http://localhost:8080/cb', 'http://[::1]:9/cb'] });
  assert.equal(registered.status, 201, JSON.stringify(registered.data));
  const flowClient = registered.data.client_id;
  assert.match(flowClient, /^sphr_client_[0-9a-f]{32}$/);
  assert.equal(registered.data.token_endpoint_auth_method, 'none');
  assert.deepEqual(registered.data.grant_types, ['authorization_code', 'refresh_token']);
  assert.equal(registered.data.scope, scope);
  assert.equal(registered.headers.get('cache-control'), 'no-store');
  assert.equal((await register({ client_name: 'Flow Agent', redirect_uris: [loopbackCallback, 'https://flow.example.com/cb', 'http://localhost:8080/cb', 'http://[::1]:9/cb'] })).data.client_id, flowClient,
    'the same software registering again gets the registration it has');
  registered = await register({ client_name: 'Secretive', redirect_uris: ['https://secret.example.com/cb'], token_endpoint_auth_method: 'client_secret_basic' });
  assert.equal(registered.status, 201);
  assert.equal(registered.data.token_endpoint_auth_method, 'none', 'a client asking for a secret is told it is public');
  for (const uris of [['http://evil.example.com/cb'], ['javascript:alert(1)'], ['https://x.example.com/cb#frag'], ['cursor://evil.example.com/oauth/callback'],
    ['cursor://anysphere.cursor-mcp/other'], ['vscode://x/cb'], ['https://user:pw@x.example.com/cb'], ['/relative'], [], 'https://x.example.com/cb']) {
    registered = await register({ client_name: 'Bad', redirect_uris: uris });
    assert.equal(registered.status, 400, JSON.stringify(uris));
    assert.equal(registered.data.error, 'invalid_redirect_uri', JSON.stringify(uris));
  }
  assert.equal((await register('not json')).data.error, 'invalid_client_metadata');
  assert.equal((await register({ client_name: 'x', redirect_uris: ['https://x.example.com/cb'], grant_types: ['client_credentials'] })).data.error, 'invalid_client_metadata');
  registered = await register({ client_name: `A\u0000B${'c'.repeat(200)}`, redirect_uris: ['https://n.example.com/cb'] });
  assert.equal(registered.data.client_name.length, 80, 'names are cleaned and cut to 80 characters');
  assert.ok(registered.data.client_name.startsWith('AB'));
  assert.equal((await fetch(`${base}/oauth/register`)).status, 405);

  // ---- Authorize: sign-in and back, the consent page, bad requests, CSRF, deny and allow ----
  const check = pkce();
  const query = authorizeQuery({ client_id: flowClient, redirect_uri: loopbackCallback, code_challenge: check.challenge, state: 'abc' });
  const alice = new Browser();
  let response = await alice.get(query);
  assert.equal(response.status, 307, 'a person who is signed out signs in first');
  const login = new URL(location(response), base);
  assert.equal(login.pathname, '/account/login');
  const nextPath = login.searchParams.get('next');
  assert.equal(new URL(nextPath, base).pathname, '/oauth/authorize');
  assert.deepEqual(Object.fromEntries(new URL(nextPath, base).searchParams), Object.fromEntries(new URL(query, base).searchParams), 'the same request');
  const loginPage = await alice.page(`${login.pathname}${login.search}`);
  assert.ok(loginPage.text.includes(`/api/auth/google?next=${encodeURIComponent(nextPath)}`), 'sign-in keeps the way back');
  response = await signInWithGoogle(alice, { sub: 'alice-google', email: 'alice@example.com', email_verified: true, name: 'Alice' }, nextPath);
  const back = new URL(location(response), base);
  assert.equal(`${back.pathname}${back.search}`, nextPath, 'and sign-in comes back to the consent page');
  let page = await alice.page(query);
  assert.equal(page.response.status, 200);
  assert.match(page.text, /<h1[^>]*>Connect Flow Agent<\/h1>/);
  assert.ok(page.text.includes('alice@example.com'));
  assert.match(page.text, /<code[^>]*>127\.0\.0\.1:33418<\/code>/);
  assert.match(page.text, /a program on this computer/);
  assert.match(page.text, /value="allow"[^>]*>.*?Allow/s);
  assert.match(page.text, /value="deny"[^>]*>Deny</);
  assert.equal(page.response.headers.get('x-frame-options'), 'DENY');
  assert.match(page.response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  for (const bad of [
    authorizeQuery({ client_id: 'sphr_client_nope', redirect_uri: loopbackCallback, code_challenge: check.challenge }),
    authorizeQuery({ client_id: flowClient, redirect_uri: 'http://127.0.0.1:1/other', code_challenge: check.challenge }),
    authorizeQuery({ client_id: flowClient, redirect_uri: loopbackCallback }),
    authorizeQuery({ client_id: flowClient, redirect_uri: loopbackCallback, code_challenge: check.challenge, code_challenge_method: 'plain' }),
    authorizeQuery({ client_id: flowClient, redirect_uri: loopbackCallback, code_challenge: check.challenge, resource: 'https://elsewhere.example.com/mcp' }),
    authorizeQuery({ client_id: flowClient, redirect_uri: loopbackCallback, code_challenge: check.challenge, response_type: 'token' }),
    `${authorizeQuery({ client_id: flowClient, redirect_uri: loopbackCallback, code_challenge: check.challenge })}&state=a&state=b`
  ]) {
    const { response: shown, text } = await alice.page(bad);
    assert.equal(shown.status, 200, bad);
    assert.equal(location(shown), null, `${bad} is never sent back to the app`);
    assert.match(text, /Cannot connect/, bad);
    assert.doesNotMatch(text, /name="csrf"/, bad);
  }
  assert.match((await new Browser().page(authorizeQuery({ client_id: 'sphr_client_nope', redirect_uri: loopbackCallback, code_challenge: check.challenge }))).text,
    /not registered with Example Spaces/, 'a bad request is explained before sign-in too');
  const fields = formOf(page.text);
  assert.match(fields.csrf, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(fields.state, 'abc');
  const codeCount = () => database().prepare('SELECT count(*) AS n FROM agent_oauth_codes').get().n;
  // CSRF: a missing or wrong token, another site's form, or a form without the session is no choice.
  for (const [form, headers, who] of [[{ ...fields, csrf: '', op: 'allow' }, {}, alice], [{ ...fields, csrf: 'x'.repeat(43), op: 'allow' }, {}, alice],
    [{ ...fields, op: 'allow' }, { Origin: 'https://evil.example.com' }, alice]]) {
    response = await who.request('/oauth/authorize/decision', { method: 'POST', form, headers });
    assert.equal(response.status, 303);
    assert.ok(location(response).startsWith('/oauth/authorize?') && location(response).endsWith('&retry=1'), `back to the page to choose again: ${location(response)}`);
  }
  response = await new Browser().request('/oauth/authorize/decision', { method: 'POST', form: { ...fields, op: 'allow' } });
  assert.ok(location(response).startsWith('/account/login?next='), 'a form without the session signs in first');
  assert.equal(codeCount(), 0, 'no code for any of those');
  assert.match((await alice.page(`${query}&retry=1`)).text, /This form expired\. Choose again\./);
  response = await alice.request('/oauth/authorize/decision', { method: 'POST', form: { ...fields, op: 'deny' } });
  let returned = new URL(location(response));
  assert.equal(returned.origin + returned.pathname, loopbackCallback);
  assert.deepEqual(Object.fromEntries(returned.searchParams), { error: 'access_denied', error_description: 'The person denied access.', state: 'abc', iss: base });
  response = await alice.request('/oauth/authorize/decision', { method: 'POST', form: { ...fields, op: 'allow' } });
  returned = new URL(location(response));
  assert.equal(returned.origin + returned.pathname, loopbackCallback);
  assert.match(returned.searchParams.get('code'), /^[A-Za-z0-9_-]{43}$/);
  assert.equal(returned.searchParams.get('state'), 'abc');
  assert.equal(returned.searchParams.get('iss'), base);
  // Only the code's hash is kept, bound to everything it was issued for.
  const codeRow = database().prepare('SELECT * FROM agent_oauth_codes WHERE hash=?').get(sha(returned.searchParams.get('code')));
  const aliceId = database().prepare('SELECT id FROM users WHERE email=?').get('alice@example.com').id;
  assert.deepEqual([codeRow.client_id, codeRow.redirect_uri, codeRow.challenge, codeRow.resource, codeRow.user_id], [flowClient, loopbackCallback, check.challenge, `${base}/mcp`, aliceId]);
  assert.ok(codeRow.expires > Date.now() + 9 * 60000 && codeRow.expires <= Date.now() + 10 * 60000, 'codes last ten minutes');

  // ---- Who is asking: a vendor's name is believed only with its own redirect ----
  const heading = async (name, uri) => {
    const id = (await register({ client_name: name, redirect_uris: [uri] })).data.client_id;
    const shown = await alice.page(authorizeQuery({ client_id: id, redirect_uri: uri, code_challenge: check.challenge }));
    assert.equal(shown.response.status, 200, shown.text.slice(0, 300));
    return { id, h1: /<h1[^>]*>([^<]*)<\/h1>/.exec(shown.text)[1], text: shown.text };
  };
  assert.equal((await heading('Claude', 'https://claude.ai/api/mcp/auth_callback')).h1, 'Connect Claude');
  assert.equal((await heading('ChatGPT', 'https://chatgpt.com/connector_platform_oauth_redirect')).h1, 'Connect ChatGPT');
  assert.equal((await heading('Some Name', 'https://antigravity.google/oauth-callback')).h1, 'Connect Antigravity', 'the redirect says who it is');
  assert.equal((await heading('Claude Code (example)', 'http://localhost:43210/callback')).h1, 'Connect Claude Code (example) (on this computer)');
  assert.equal((await heading('My Desk Tool', 'https://tool.example.com/cb')).h1, 'Connect My Desk Tool');
  let impostor;
  for (const [name, uri] of [['Claude', 'https://evil.example.com/cb'], ['C.L.A.U.D.E', 'https://evil.example.com/cb'], ['Open AI helper', 'https://evil.example.com/cb'],
    ['Example Spaces', 'http://127.0.0.1:9/cb'], ['example spaces official', 'https://evil.example.com/cb']]) {
    impostor = await heading(name, uri);
    assert.equal(impostor.h1, 'Connect an unverified app', name);
    assert.ok(impostor.text.includes(`“${name}”`) && impostor.text.includes('unverified'), name);
  }
  const cursor = 'cursor://anysphere.cursor-mcp/oauth/callback';
  const cursorPage = await heading('Cursor', cursor);
  assert.equal(cursorPage.h1, 'Connect Cursor');
  assert.match(cursorPage.text, /<code[^>]*>cursor:\/\/anysphere\.cursor-mcp<\/code>/);
  const cursorAllowed = await consent(alice, cursorPage.id, cursor, { state: 'c' });
  assert.equal(`${cursorAllowed.back.protocol}//${cursorAllowed.back.host}${cursorAllowed.back.pathname}`, cursor);
  assert.equal(cursorAllowed.back.searchParams.get('state'), 'c');

  // ---- Loopback redirects match on any port, with the same host and path ----
  const portPage = await alice.page(authorizeQuery({ client_id: flowClient, redirect_uri: 'http://127.0.0.1:49152/callback', code_challenge: check.challenge }));
  assert.match(portPage.text, /<code[^>]*>127\.0\.0\.1:49152<\/code>/);
  for (const bad of ['http://127.0.0.1:49152/other', 'https://127.0.0.1:49152/callback', 'http://127.0.0.1:49152/callback?x=1']) {
    assert.match((await alice.page(authorizeQuery({ client_id: flowClient, redirect_uri: bad, code_challenge: check.challenge }))).text, /Cannot connect/, bad);
  }

  // ---- Token: each wrong exchange spends the code ----
  const callback = 'https://tok.example.com/cb';
  const tokenClient = (await register({ client_name: 'Token Agent', redirect_uris: [callback] })).data.client_id;
  const otherClient = (await register({ client_name: 'Other Agent', redirect_uris: [callback, 'https://other.example.com/cb'] })).data.client_id;
  const exchange = (allowed, extra = {}) => post('/oauth/token', { grant_type: 'authorization_code', code: allowed.code, code_verifier: allowed.verifier, redirect_uri: callback, client_id: tokenClient, ...extra });
  let allowed = await consent(alice, tokenClient, callback);
  let answer = await exchange(allowed, { code_verifier: pkce().verifier });
  assert.equal(answer.status, 400);
  assert.deepEqual([answer.data.error, answer.data.error_description], ['invalid_grant', 'code_verifier does not match the code_challenge.'], 'a wrong verifier');
  assert.equal((await exchange(allowed)).data.error, 'invalid_grant', 'and the code is spent');
  allowed = await consent(alice, tokenClient, callback);
  assert.equal((await exchange(allowed, { redirect_uri: 'https://tok.example.com/other' })).data.error, 'invalid_grant', 'another redirect');
  allowed = await consent(alice, tokenClient, callback);
  assert.equal((await exchange(allowed, { client_id: otherClient })).data.error, 'invalid_grant', 'another client');
  answer = await exchange(allowed, { client_id: 'sphr_client_unknown' });
  assert.deepEqual([answer.status, answer.data.error], [401, 'invalid_client']);
  allowed = await consent(alice, tokenClient, callback);
  database().prepare('UPDATE agent_oauth_codes SET expires=? WHERE hash=?').run(Date.now() - 1000, sha(allowed.code));
  assert.equal((await exchange(allowed)).data.error, 'invalid_grant', 'an expired code');
  allowed = await consent(alice, tokenClient, callback);
  assert.equal((await exchange(allowed, { resource: 'https://elsewhere.example.com/mcp' })).data.error, 'invalid_grant', 'another resource');

  // The right exchange; the same code again revokes what it gave.
  allowed = await consent(alice, tokenClient, callback);
  answer = await exchange(allowed, { resource: `${base}/mcp/` });
  assert.equal(answer.status, 200, JSON.stringify(answer.data));
  assert.equal(answer.headers.get('cache-control'), 'no-store');
  const first = answer.data;
  assert.match(first.access_token, /^sphr_at_[0-9a-f]{64}$/);
  assert.match(first.refresh_token, /^sphr_rt_[0-9a-f]{64}$/);
  assert.deepEqual([first.token_type, first.expires_in, first.scope], ['Bearer', 3600, scope]);
  assert.equal((await mcp({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/list' }, bearer(first.access_token))).response.status, 200);
  assert.equal((await exchange(allowed)).data.error, 'invalid_grant', 'a code used twice');
  response = (await mcp({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/list' }, bearer(first.access_token))).response;
  assert.equal(response.status, 401, 'revokes the tokens it gave');
  assert.equal(response.headers.get('www-authenticate'), invalid);

  // ---- Refresh: rotates; the old refresh token used again revokes the connection, new tokens included ----
  const second = await tokensFor(alice, tokenClient, callback);
  answer = await post('/oauth/token', { grant_type: 'refresh_token', refresh_token: second.refresh_token, client_id: tokenClient });
  assert.equal(answer.status, 200, JSON.stringify(answer.data));
  const third = answer.data;
  assert.notEqual(third.access_token, second.access_token);
  assert.notEqual(third.refresh_token, second.refresh_token);
  assert.equal((await mcp({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/list' }, bearer(third.access_token))).response.status, 200);
  assert.equal((await post('/oauth/token', { grant_type: 'refresh_token', refresh_token: third.refresh_token, client_id: otherClient })).data.error, 'invalid_grant', 'another client');
  answer = await post('/oauth/token', { grant_type: 'refresh_token', refresh_token: second.refresh_token, client_id: tokenClient });
  assert.deepEqual([answer.status, answer.data.error], [400, 'invalid_grant'], 'a refresh token used twice');
  assert.match(answer.data.error_description, /revoked/);
  assert.equal((await mcp({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/list' }, bearer(third.access_token))).response.status, 401, 'ends the connection');
  assert.equal((await post('/oauth/token', { grant_type: 'refresh_token', refresh_token: third.refresh_token, client_id: tokenClient })).data.error, 'invalid_grant');
  assert.equal((await post('/oauth/token', { grant_type: 'password', client_id: tokenClient })).data.error, 'unsupported_grant_type');

  // ---- Revoke (RFC 7009): the access token ends its connection; unknown tokens are answered the same ----
  const fourth = await tokensFor(alice, tokenClient, callback);
  assert.equal((await post('/oauth/revoke', { token: fourth.access_token, client_id: tokenClient })).status, 200);
  assert.equal((await mcp({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/list' }, bearer(fourth.access_token))).response.status, 401);
  assert.equal((await post('/oauth/token', { grant_type: 'refresh_token', refresh_token: fourth.refresh_token, client_id: tokenClient })).data.error, 'invalid_grant');
  assert.equal((await post('/oauth/revoke', { token: `sphr_at_${'1'.repeat(64)}` })).status, 200);
  const fifth = await tokensFor(alice, tokenClient, callback);
  assert.equal((await post('/oauth/revoke', { token: fifth.refresh_token })).status, 200, 'the refresh token too');
  assert.equal((await mcp({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/list' }, bearer(fifth.access_token))).response.status, 401);

  // ---- The tools act for the account that signed in, as if link_account had succeeded ----
  const claudeCallback = 'https://claude.ai/api/mcp/auth_callback';
  const claudeClient = (await register({ client_name: 'Claude', redirect_uris: [claudeCallback] })).data.client_id;
  const claudeTokens = await tokensFor(alice, claudeClient, claudeCallback);
  const claude = await initialize('claude-ai', bearer(claudeTokens.access_token));
  assert.match((await tool('link_account', {}, claude)).text, /^Already linked to the Example Spaces account alice@example\.com: this connection signed in with Example Spaces\./);
  assert.match((await tool('space_status', {}, claude)).text, /The account alice@example\.com has no spaces yet\./);
  assert.match((await tool('list_plans', {}, claude)).text, /Hosting on this site needs no payment/);
  result = await tool('create_space', { title: 'Signed-in studio' }, claude);
  assert.ok(!result.error, result.text);
  const studio = result.text.match(/space_id ([a-f0-9]{12})/)[1];
  assert.match((await tool('space_status', { space_id: studio }, claude)).text, /"Signed-in studio" \(space_id [a-f0-9]{12}\) is waiting for files/);
  assert.match((await tool('space_status', {}, bearer(claudeTokens.access_token))).text, /1 space on alice@example\.com/, 'without a session, the token alone');
  const spaces = (await (await alice.get('/api/account/spaces')).json()).spaces;
  assert.deepEqual(spaces.map(space => [space.id, space.title]), [[studio, 'Signed-in studio']], 'the space is on the account that signed in');
  assert.equal((await fetch(`${base}/api/account/spaces`, { headers: bearer(claudeTokens.access_token) })).status, 401, 'the access token is for /mcp alone');
  result = await tool('create_tour', { scene_id: 'ffffffffffff' }, claude);
  assert.ok(result.error && !/not linked/.test(result.text), 'route errors come through as they are');

  // The account page lists the connection; unlinking it there ends it.
  let agents = (await (await alice.get('/api/account/agents')).json()).agents;
  const listed = agents.find(agent => agent.client === 'Claude');
  assert.equal(listed.kind, 'oauth');
  assert.match(listed.id, /^oauth-\d+$/);
  assert.ok(!agents.some(agent => agent.client === 'Cursor'), 'a code never exchanged is no connection');
  const dashboard = (await alice.page('/account')).text;
  assert.match(dashboard, /Linked agents/);
  assert.match(dashboard, /Signed in [A-Z][a-z]+ \d+/);
  assert.equal((await new Browser().request(`/api/account/agents/${listed.id}`, { method: 'DELETE', json: {} })).status, 401, 'only the account can unlink it');
  assert.equal((await alice.request(`/api/account/agents/${listed.id}`, { method: 'DELETE', json: {} })).status, 200);
  response = await toolStatus('space_status', claude);
  assert.equal(response.status, 401, 'an unlinked connection is asked to sign in again');
  assert.equal(response.headers.get('www-authenticate'), invalid);
  assert.equal((await alice.request(`/api/account/agents/${listed.id}`, { method: 'DELETE', json: {} })).status, 404);
  // unlink_account ends the connection from the agent's side.
  const again = await tokensFor(alice, claudeClient, claudeCallback);
  assert.match((await tool('unlink_account', {}, bearer(again.access_token))).text, /^Unlinked from alice@example\.com\./);
  assert.equal((await toolStatus('space_status', bearer(again.access_token))).status, 401);
  agents = (await (await alice.get('/api/account/agents')).json()).agents;
  assert.ok(!agents.some(agent => agent.client === 'Claude'), 'and it leaves the list');

  // ---- With SPHR_MCP_OAUTH_CHALLENGE=Claude, claude.ai is asked to sign in instead of being given a link code ----
  const unlinkedClaude = await initialize('claude-ai');
  assert.equal((await mcp({ jsonrpc: '2.0', id: ++rpcId, method: 'tools/list' }, unlinkedClaude)).response.status, 200, 'listing needs no sign-in');
  response = await toolStatus('link_account', unlinkedClaude);
  assert.equal(response.status, 401);
  assert.equal(response.headers.get('www-authenticate'), challengeBase, 'the plain challenge: resource metadata and scope');
  // It signs in and retries the same call in the same session with its token.
  const retried = await tokensFor(alice, claudeClient, claudeCallback);
  assert.match((await tool('link_account', {}, { ...unlinkedClaude, ...bearer(retried.access_token) })).text, /^Already linked to the Example Spaces account alice@example\.com/);

  // ---- The link-code flow beside it, for agents without OAuth ----
  const bob = new Browser();
  await signInWithGoogle(bob, { sub: 'bob-google', email: 'bob@example.com', email_verified: true, name: 'Bob' });
  result = await tool('link_account', {}, muse);
  const museCode = result.text.match(/\/account\/connect\/([B-Z2-9]{4}-[B-Z2-9]{4})/)[1];
  assert.ok(!result.error && !/link_code/.test(result.text), 'a session keeps the code itself');
  assert.equal((await bob.request('/api/account/agents', { method: 'POST', json: { code: museCode } })).status, 200);
  assert.match((await tool('link_account', {}, muse)).text, /^Linked to the Example Spaces account bob@example\.com\./);
  result = await tool('create_space', { title: 'Linked harbor' }, muse);
  assert.ok(!result.error, result.text);
  assert.match((await tool('space_status', {}, muse)).text, /1 space on bob@example\.com/);
  result = await tool('link_account', {});
  const statelessCode = result.text.match(/link_code "([a-f0-9]{64})"/)[1];
  const statelessUser = result.text.match(/\/account\/connect\/([B-Z2-9]{4}-[B-Z2-9]{4})/)[1];
  assert.equal((await bob.request('/api/account/agents', { method: 'POST', json: { code: statelessUser } })).status, 200);
  const linkToken = (await tool('link_account', { link_code: statelessCode })).text.match(/Bearer (sphr_[a-f0-9]{64})/)[1];
  assert.match((await tool('space_status', {}, bearer(linkToken))).text, /1 space on bob@example\.com/, 'a linked token is a bearer token too');
  agents = (await (await bob.get('/api/account/agents')).json()).agents;
  assert.deepEqual(agents.map(agent => agent.client).sort(), ['An agent', 'Meta Muse']);
  assert.ok(agents.every(agent => !agent.kind), 'agents linked with a code are listed as before');
  assert.equal((await post('/oauth/revoke', { token: linkToken })).status, 200);
  assert.match((await tool('space_status', {}, bearer(linkToken))).text, /no longer linked/, '/oauth/revoke unlinks a linked token as well');

  // ---- Nothing that works is stored: not the tokens, not the codes ----
  const kept = await tokensFor(alice, tokenClient, callback);
  const bytes = readdirSync(state).filter(name => name.startsWith('admin.sqlite')).map(name => readFileSync(path.join(state, name)).toString('latin1')).join('');
  for (const value of [first.access_token, first.refresh_token, third.access_token, kept.access_token, kept.refresh_token, allowed.code, claudeTokens.access_token]) assert.equal(bytes.includes(value), false);
  assert.ok(bytes.includes(sha(kept.access_token)));
  for (const value of [kept.access_token, kept.refresh_token, allowed.code]) assert.ok(!appLog.includes(value), 'and nothing is logged');

  // ---- Registration is limited per address: new clients count, registering again does not ----
  const address = { 'X-Real-IP': '203.0.113.9' };
  for (let index = 0; index < 30; index++) assert.equal((await register({ client_name: `Limited ${index}`, redirect_uris: ['https://limit.example.com/cb'] }, address)).status, 201, `client ${index}`);
  assert.equal((await register({ client_name: 'Limited 0', redirect_uris: ['https://limit.example.com/cb'] }, address)).status, 201, 'a known client is answered');
  registered = await register({ client_name: 'Limited 31', redirect_uris: ['https://limit.example.com/cb'] }, address);
  assert.equal(registered.status, 429);
  assert.equal(registered.headers.get('retry-after'), '3600');
  assert.equal((await register({ client_name: 'Elsewhere', redirect_uris: ['https://limit.example.com/cb'] }, { 'X-Real-IP': '203.0.113.10' })).status, 201, 'another address is not');

  console.log('Agent OAuth: metadata, registration and its limits, consent with sign-in and CSRF, codes with PKCE, refresh rotation and reuse, revocation,');
  console.log('tools acting for the account that signed in, unlinking, the 401 challenges, and the link-code flow beside it all passed.');
} catch (error) {
  console.error(error);
  console.error(appLog.split('\n').slice(-60).join('\n'));
  process.exitCode = 1;
} finally {
  await cleanup();
}

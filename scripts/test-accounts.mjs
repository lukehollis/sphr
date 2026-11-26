import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createSign, createVerify } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { fakeStripe, listen, smtpSink } from './test-support/fake-services.mjs';

// Resolve the app's extensionless TypeScript imports the way Next does.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('@/')) return next(new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href, context);
    if (/^\.\.?\//.test(specifier) && context.parentURL?.endsWith('.ts') && !/\.[a-z]+$/.test(specifier)) return next(`${specifier}.ts`, context);
    if (/^next\/[a-z-]+$/.test(specifier)) return next(`${specifier}.js`, context);
    return next(specifier, context);
  }
});

const directory = mkdtempSync(path.join(tmpdir(), 'sphr-accounts-test-'));
Object.assign(process.env, { SPHR_STATE_DIR: directory, SPHR_ACCESS_CONTROL: '1', SPHR_ACCOUNTS: '1' });
after(() => rmSync(directory, { recursive: true, force: true }));

const store = await import('../lib/server/accounts-store.ts');
const { allowAttempt } = await import('../lib/server/admin-store.ts');


test('password accounts: hashing, sessions, single-use tokens and resets', async () => {
  const user = await store.createPasswordUser(' Person@Example.com ', 'correct horse', 'Pat  Example');
  assert.equal(user.email, 'person@example.com');
  assert.equal(user.name, 'Pat Example');
  assert.equal(user.emailVerified, false);
  await assert.rejects(() => store.createPasswordUser('person@example.com', 'another password', null), /already exists/);
  await assert.rejects(() => store.createPasswordUser('not-an-email', 'correct horse', null), /valid email/);
  await assert.rejects(() => store.createPasswordUser('short@example.com', 'short', null), /8–256/);
  assert.equal((await store.checkUserPassword('PERSON@example.com', 'correct horse'))?.id, user.id);
  assert.equal(await store.checkUserPassword('person@example.com', 'wrong password'), undefined);
  assert.equal(await store.checkUserPassword('nobody@example.com', 'correct horse'), undefined);

  const session = store.createUserSession(user.id);
  assert.equal(store.userFromSession(session.token)?.id, user.id);
  assert.equal(store.userFromSession('0'.repeat(64)), undefined);
  assert.equal(store.userFromSession('not a token'), undefined);

  const verify = store.createUserToken(user.id, 'verify', 60000);
  assert.equal(store.consumeUserToken(verify, 'reset'), undefined, 'purpose is enforced');
  const again = store.createUserToken(user.id, 'verify', 60000);
  assert.equal(store.consumeUserToken(verify, 'verify'), undefined, 'a newer link replaces an older one');
  assert.equal(store.consumeUserToken(again, 'verify'), user.id);
  assert.equal(store.consumeUserToken(again, 'verify'), undefined, 'links work once');
  store.markEmailVerified(user.id);
  assert.equal(store.readUser(user.id).emailVerified, true);

  const reset = store.createUserToken(user.id, 'reset', 60000);
  assert.equal(store.consumeUserToken(reset, 'reset'), user.id);
  await store.resetUserPassword(user.id, 'new password here');
  assert.equal(store.userFromSession(session.token), undefined, 'a reset signs out every session');
  assert.ok(await store.checkUserPassword('person@example.com', 'new password here'));
  const expired = store.createUserToken(user.id, 'reset', -1);
  assert.equal(store.consumeUserToken(expired, 'reset'), undefined);
});

test('identity sign-in links verified email and removes unverified passwords', async () => {
  const google = { provider: 'google', label: 'Google', subject: 'g-1', email: 'new@example.com', emailVerified: true, name: 'New Person' };
  const { user: created } = store.signInWithIdentity(google);
  assert.deepEqual(created.providers, ['google']);
  assert.equal(created.emailVerified, true);
  assert.equal(store.signInWithIdentity(google).user.id, created.id, 'the same identity signs in again');
  assert.equal(store.signInWithIdentity({ ...google, provider: 'linkedin', subject: 'l-1', email: 'NEW@example.com' }).user.id, created.id);
  assert.throws(() => store.signInWithIdentity({ ...google, subject: 'g-2', email: 'other@example.com', emailVerified: false }), /verified email/);
  assert.throws(() => store.signInWithIdentity({ ...google, subject: 'g-3', email: undefined }), /verified email/);

  // Someone registers a victim's address with a password but cannot confirm it.
  const squatter = await store.createPasswordUser('victim@example.com', 'squatter password', null);
  const squatterSession = store.createUserSession(squatter.id);
  const { user: owner, passwordRemoved } = store.signInWithIdentity({ provider: 'apple', label: 'Apple', subject: 'a-1', email: 'victim@example.com', emailVerified: true });
  assert.equal(passwordRemoved, true);
  assert.equal(owner.id, squatter.id);
  assert.equal(owner.hasPassword, false, 'the unverified password is removed');
  assert.equal(owner.emailVerified, true);
  assert.equal(store.userFromSession(squatterSession.token), undefined, 'the squatter session is revoked');
  assert.equal(await store.checkUserPassword('victim@example.com', 'squatter password'), undefined);

  // The same holds when a link scanner (or the victim) confirmed the squatter's address first.
  const early = await store.createPasswordUser('scanned@example.com', 'squatter password', null);
  store.markEmailVerified(early.id);
  const earlySession = store.createUserSession(early.id);
  const linked = store.signInWithIdentity({ provider: 'google', label: 'Google', subject: 'g-scanned', email: 'scanned@example.com', emailVerified: true });
  assert.equal(linked.passwordRemoved, true);
  assert.equal(store.userFromSession(earlySession.token), undefined);
  assert.equal(await store.checkUserPassword('scanned@example.com', 'squatter password'), undefined);
  // Joining an account without a password (another provider) keeps its sessions.
  const appleOnly = store.signInWithIdentity({ provider: 'apple', label: 'Apple', subject: 'a-only', email: 'both@example.com', emailVerified: true }).user;
  const appleSession = store.createUserSession(appleOnly.id);
  assert.equal(store.signInWithIdentity({ provider: 'google', label: 'Google', subject: 'g-both', email: 'both@example.com', emailVerified: true }).passwordRemoved, false);
  assert.equal(store.userFromSession(appleSession.token)?.id, appleOnly.id);
});

test('OAuth state is bound to its provider and used once', () => {
  const check = store.createOAuthState('google', '/account');
  assert.equal(store.consumeOAuthState(check.state, 'apple'), undefined);
  const again = store.createOAuthState('google', '/s/0123456789ab/title');
  const result = store.consumeOAuthState(again.state, 'google');
  assert.deepEqual(result, { verifier: again.verifier, nonce: again.nonce, returnPath: '/s/0123456789ab/title' });
  assert.equal(store.consumeOAuthState(again.state, 'google'), undefined);
});

test('rate limits count every key and reset after their window', () => {
  for (let attempt = 0; attempt < 3; attempt++) assert.equal(allowAttempt([['test:a', 3], ['test:global', 10]]), true);
  assert.equal(allowAttempt([['test:a', 3], ['test:global', 10]]), false);
  assert.equal(allowAttempt([['test:b', 3], ['test:global', 10]]), true);
  assert.equal(allowAttempt([['test:short', 1]], -1), true);
  assert.equal(allowAttempt([['test:short', 1]], -1), true, 'an elapsed window starts over');
});

test('spaces, uploads and the processing queue', async () => {
  const user = await store.createPasswordUser('spaces@example.com', 'password one', null);
  const space = store.createCustomerSpace(user.id, 'Studio', 'draft');
  assert.match(space.id, /^[a-f0-9]{12}$/);
  assert.equal(store.billableSpaceCount(user.id), 1);
  store.createCustomerSpace(user.id, 'Waiting', 'unpaid');
  assert.equal(store.billableSpaceCount(user.id), 1, 'unpaid spaces are not billed yet');
  assert.equal(store.payableSpaceCount(user.id), 2);

  assert.throws(() => store.submitCustomerSpace(space.id, null), /Upload at least one file/);
  const limit = 10e9;
  const upload = store.createUploadRecord(space.id, 'scan.e57', 5e9, 'application/octet-stream', id => `uploads/${space.id}/${id}/scan.e57`, limit);
  assert.throws(() => store.createUploadRecord(space.id, 'more.zip', 6e9, 'application/zip', id => id, limit), /limited to 10 GB/);
  assert.throws(() => store.submitCustomerSpace(space.id, null), /Upload at least one file/, 'incomplete uploads do not count');
  const second = store.createUploadRecord(space.id, 'photo.jpg', 1000, 'image/jpeg', id => id, limit);
  store.setUploadStatus(upload.id, 'complete');
  assert.throws(() => store.submitCustomerSpace(space.id, null), /Wait for every upload/);
  store.setUploadStatus(second.id, 'deleted');
  // Documents alone are refused before any job is queued (a drawing that comes with a capture is fine, below).
  const drawer = await store.createPasswordUser('drawings@example.com', 'password one', null);
  const drawings = store.createCustomerSpace(drawer.id, 'Drawings', 'draft');
  for (const name of ['22961_C03_2D.pdf', 'Notes.DOCX']) store.setUploadStatus(store.createUploadRecord(drawings.id, name, 10, 'application/pdf', id => id, limit).id, 'complete');
  assert.throws(() => store.submitCustomerSpace(drawings.id, null), /Drawings and documents, such as PDFs, can't become a space on their own\. A 360 tour needs/);
  assert.deepEqual([store.readCustomerSpace(drawings.id).status, store.latestJob(drawings.id)], ['draft', undefined]);
  const { onlyDocuments } = await import('../lib/capture-files.ts');
  assert.deepEqual([onlyDocuments(['a.pdf']), onlyDocuments(['a.pdf', 'b.jpg']), onlyDocuments([]), onlyDocuments(['scan.e57']), onlyDocuments(['cameras.xml', 'a.pdf'])],
    [true, false, false, false, false]);
  // An upload no page has sent for a day has stopped.
  const { uploadStalled } = await import('../lib/server/uploads.ts');
  const now = Date.parse('2026-11-06T00:00:00Z');
  assert.deepEqual([uploadStalled({ status: 'uploading', created: '2026-10-28T01:26:46Z' }, now), uploadStalled({ status: 'uploading', created: '2026-11-05T12:00:00Z' }, now),
    uploadStalled({ status: 'complete', created: '2026-10-28T01:26:46Z' }, now)], [true, false, false]);

  const job = store.submitCustomerSpace(space.id, 'A two-floor studio.');
  assert.equal(store.readCustomerSpace(space.id).status, 'queued');
  assert.match(job.sceneId, /^[a-f0-9]{12}$/);
  assert.throws(() => store.submitCustomerSpace(space.id, null), /cannot be submitted/);
  assert.deepEqual(store.listJobs(['queued']).map(item => item.id), [job.id]);
  assert.ok(store.claimJob(job.id, 'worker-a'));
  assert.equal(store.claimJob(job.id, 'worker-b'), undefined, 'a job is claimed once');
  assert.equal(store.readCustomerSpace(space.id).status, 'processing');
  assert.equal(store.releaseJob(job.id), true);
  assert.equal(store.readCustomerSpace(space.id).status, 'queued');
  // A worker that cannot start its agent gives the job back without using an attempt or failing the space.
  store.claimJob(job.id, 'worker-a');
  assert.equal(store.readJob(job.id).attempts, 2);
  assert.equal(store.deferJob(job.id), true);
  assert.equal(store.readJob(job.id).status, 'queued');
  assert.equal(store.readJob(job.id).attempts, 1, 'a deferred claim gives its attempt back');
  assert.equal(store.readCustomerSpace(space.id).status, 'queued');
  assert.equal(store.deferJob(job.id), false, 'only a running job is deferred');
  store.claimJob(job.id, 'worker-a');
  const listing = { sceneId: job.sceneId, slug: `customer-${space.id}` };
  const done = store.finishJob(job.id, { ok: true, message: 'Built 12 scan positions.', listing });
  assert.equal(done.space.status, 'ready');
  assert.equal(done.space.sceneId, job.sceneId);
  assert.equal(store.spaceForScene(job.sceneId).id, space.id);
  assert.deepEqual(store.readCustomerListings(), [listing], 'the listing is served from the database');
  assert.throws(() => store.finishJob(job.id, { ok: true, message: null, listing }), /not running/);

  // The customer's choice of output is kept until they make another; "auto" hands it back to the agent.
  assert.equal(store.readCustomerSpace(space.id).output, null);
  assert.equal(store.parseSpaceOutput('tour'), 'tour');
  assert.equal(store.parseSpaceOutput('auto'), null);
  assert.equal(store.parseSpaceOutput('mesh'), undefined);

  // Reprocessing keeps the space's scene ID so links survive.
  const redo = store.submitCustomerSpace(space.id, null, 'tour');
  assert.equal(store.readCustomerSpace(space.id).output, 'tour');
  assert.equal(redo.sceneId, job.sceneId);
  store.claimJob(redo.id, 'worker-a');
  const held = store.holdJob(redo.id, 'Unfamiliar format.');
  assert.ok(held?.transitioned, 'holding a job reports the space moved out of processing');
  assert.equal(store.readJob(redo.id).status, 'held');
  assert.equal(store.readCustomerSpace(space.id).status, 'failed', 'a held job shows the customer a reason, not endless processing');
  assert.equal(store.readCustomerSpace(space.id).message, store.heldSpaceMessage());
  store.expireJobLeases(-1);
  assert.equal(store.readJob(redo.id).status, 'held', 'held jobs wait for an operator, not the lease');
  // An operator can put a held job back in the queue, clearing the customer-facing error.
  assert.equal(store.releaseJob(redo.id), true);
  assert.equal(store.readCustomerSpace(space.id).status, 'queued');
  store.claimJob(redo.id, 'worker-a');
  const failed = store.finishJob(redo.id, { ok: false, message: 'The ZIP contained no E57 file.' });
  assert.equal(failed.space.status, 'failed');
  assert.equal(failed.space.sceneId, job.sceneId, 'a failed reprocess keeps the published scene');
  // Submitting again replaces an attempt still waiting for an operator.
  const stuck = store.submitCustomerSpace(space.id, null);
  assert.equal(store.readCustomerSpace(space.id).output, 'tour', 'a submission without a choice keeps the last one');
  store.claimJob(stuck.id, 'worker-a');
  store.holdJob(stuck.id, 'Unfamiliar format.');
  const retry = store.submitCustomerSpace(space.id, null, null);
  assert.equal(store.readCustomerSpace(space.id).output, null, 'auto clears the choice');
  assert.equal(store.readJob(stuck.id).status, 'canceled', 'a resubmission replaces the held job');
  assert.match(store.readJob(stuck.id).message, /^Replaced by a new submission\. Unfamiliar format\./);
  assert.deepEqual(store.listJobs(['held']).map(item => item.id), [], 'nothing stale waits for an operator');
  store.claimJob(retry.id, 'worker-a');
  store.finishJob(retry.id, { ok: false, message: 'Still unfamiliar.' });

  // Deleting while a job runs cancels its result.
  const other = store.createCustomerSpace(user.id, 'Gallery', 'draft');
  const file = store.createUploadRecord(other.id, 'gallery.zip', 10, 'application/zip', id => id, limit);
  store.setUploadStatus(file.id, 'complete');
  const running = store.submitCustomerSpace(other.id, null);
  store.claimJob(running.id, 'worker-a');
  store.deleteCustomerSpace(other.id);
  assert.equal(store.readJob(running.id).status, 'canceled', 'deleting cancels the running job');
  assert.throws(() => store.finishJob(running.id, { ok: true, message: null, listing: {} }), /not running/);
  assert.equal(store.readCustomerSpace(other.id).sceneId, null);
  assert.equal(store.billableSpaceCount(user.id), 1);
  assert.equal(store.readCustomerListings().length, 1, 'deleted spaces are no longer listed');

  // A worker that disappears returns its job to the queue until the attempts run out.
  const stalled = store.createCustomerSpace(user.id, 'Stalled', 'draft');
  const part = store.createUploadRecord(stalled.id, 'part.zip', 10, 'application/zip', id => id, limit);
  store.setUploadStatus(part.id, 'complete');
  const lease = store.submitCustomerSpace(stalled.id, null);
  for (let attempt = 1; attempt <= store.maxJobAttempts; attempt++) {
    assert.ok(store.claimJob(lease.id, 'worker-a'));
    const stopped = store.expireJobLeases(-1);
    assert.equal(store.readJob(lease.id).status, attempt < store.maxJobAttempts ? 'queued' : 'held');
    // Only the attempt that gives up is reported, so its owner is emailed then and only then.
    assert.deepEqual(stopped.map(item => [item.job.id, item.space.id, item.space.status]), attempt < store.maxJobAttempts ? [] : [[lease.id, stalled.id, 'failed']]);
  }
  assert.equal(store.readCustomerSpace(stalled.id).status, 'failed', 'a job that gives up stops the space processing');
  assert.equal(store.readCustomerSpace(stalled.id).message, store.stalledSpaceMessage(), 'a stalled job has its own message');
  assert.match(store.stalledSpaceMessage(), /on our side, not with your files/);
  assert.doesNotMatch(store.stalledSpaceMessage(), /Check that your files/, 'a worker that went quiet is not blamed on the files');
  assert.deepEqual(store.expireJobLeases(-1), [], 'later sweeps report nothing again');
  // The messages on the space name the contact address, once, when the deployment has one.
  process.env.SPHR_CONTACT_EMAIL = 'help@example.com';
  assert.match(store.heldSpaceMessage(), /once it's sorted, or write to help@example\.com with any questions\.$/);
  assert.match(store.stalledSpaceMessage(), /start processing again from the space page, or write to help@example\.com\.$/);
  delete process.env.SPHR_CONTACT_EMAIL;
  assert.match(store.heldSpaceMessage(), /We'll email you once it's sorted\.$/);
  assert.match(store.stalledSpaceMessage(), /start processing again from the space page\.$/);
  // A held job waits for a person and is often ours to fix: the customer is not sent to change files that may be fine.
  assert.match(store.heldSpaceMessage(), /a person will look at it/);
  assert.doesNotMatch(store.heldSpaceMessage(), /Check that your files/, 'a held space is not blamed on the files');
});

test('the team hears when a worker cannot start agents, when it can again, and when no worker takes jobs', async () => {
  const watch = await import('../lib/server/worker-watch.ts');
  const minute = 60000, hour = 60 * minute;
  assert.equal(watch.healthNotice(undefined, null, 0), null, 'a healthy worker says nothing');
  assert.equal(watch.healthNotice(undefined, 'the agent image is missing', 0), 'paused');
  const standing = { key: 'the agent image is missing', announced: 0 };
  assert.equal(watch.healthNotice(standing, standing.key, hour), null, 'a standing problem is not repeated at every check');
  assert.equal(watch.healthNotice(standing, standing.key, 6 * hour), 'paused', 'but is repeated after six hours');
  assert.equal(watch.healthNotice(standing, 'only # GB is free', hour), 'paused', 'a different problem is told at once');
  assert.equal(watch.healthNotice(standing, null, hour), 'resumed');
  const created = new Date(0).toISOString();
  const quiet = { started: 0, seen: 0, idleAnnounced: -Infinity };
  assert.equal(watch.idleNotice(20 * minute, quiet, created), true, 'a job waiting 20 minutes with no worker asking is announced');
  assert.equal(watch.idleNotice(20 * minute, { ...quiet, seen: 15 * minute }, created), false, 'not while a worker asks for jobs');
  assert.equal(watch.idleNotice(20 * minute, quiet, undefined), false, 'not with nothing waiting');
  assert.equal(watch.idleNotice(12 * minute, quiet, new Date(5 * minute).toISOString()), false, 'not for a job that just arrived');
  assert.equal(watch.idleNotice(5 * minute, quiet, created), false, 'not right after the application starts');
  assert.equal(watch.idleNotice(20 * minute, { ...quiet, idleAnnounced: 0 }, created), false, 'at most once an hour');
});

test('ID tokens: signature, issuer, audience, lifetime, nonce and key rotation', async () => {
  const { verifyIdToken, appleClientSecret, appleName } = await import('../lib/server/oauth.ts');
  const signer = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const rotated = generateKeyPairSync('rsa', { modulusLength: 2048 });
  let keys = [{ ...signer.publicKey.export({ format: 'jwk' }), kid: 'one', alg: 'RS256', use: 'sig' }];
  let fetches = 0;
  const { server, base } = await listen((request, response) => { fetches++; response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify({ keys })); });
  after(() => server.close());
  const provider = { id: 'google', label: 'Google', jwks: `${base}/jwks`, issuers: ['https://accounts.google.com'], clientId: 'client-1', requireNonce: true };
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: 'https://accounts.google.com', aud: 'client-1', sub: 'user-1', email: 'a@example.com', email_verified: true, nonce: 'n-1', iat: now, exp: now + 600 };
  function jwt(payload, key = signer.privateKey, kid = 'one') {
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const body = `${encode({ alg: 'RS256', kid })}.${encode(payload)}`;
    return `${body}.${createSign('RSA-SHA256').update(body).sign(key, 'base64url')}`;
  }
  assert.equal((await verifyIdToken(provider, jwt(claims), 'n-1')).sub, 'user-1');
  await assert.rejects(() => verifyIdToken(provider, jwt({ ...claims, aud: 'someone-else' }), 'n-1'), /another application/);
  await assert.rejects(() => verifyIdToken(provider, jwt({ ...claims, iss: 'https://evil.example' }), 'n-1'), /issuer/);
  await assert.rejects(() => verifyIdToken(provider, jwt({ ...claims, exp: now - 3600 }), 'n-1'), /Expired/);
  await assert.rejects(() => verifyIdToken(provider, jwt(claims), 'n-2'), /nonce/);
  await assert.rejects(() => verifyIdToken(provider, jwt({ ...claims, nonce: undefined }), 'n-1'), /nonce/);
  await assert.rejects(() => verifyIdToken(provider, jwt(claims, rotated.privateKey), 'n-1'), /signature/);
  const [header, payload] = jwt(claims).split('.');
  await assert.rejects(() => verifyIdToken(provider, `${header}.${payload}.`, 'n-1'), /signature/);
  const none = `${Buffer.from(JSON.stringify({ alg: 'none', kid: 'one' })).toString('base64url')}.${payload}.`;
  await assert.rejects(() => verifyIdToken(provider, none, 'n-1'), /Unsupported/);
  // LinkedIn does not require a nonce, but a present nonce must match.
  const linkedin = { ...provider, requireNonce: false };
  assert.ok(await verifyIdToken(linkedin, jwt({ ...claims, nonce: undefined }), 'n-1'));
  await assert.rejects(() => verifyIdToken(linkedin, jwt(claims), 'n-2'), /nonce/);
  // A new signing key is fetched when an unknown key ID appears.
  keys = [...keys, { ...rotated.publicKey.export({ format: 'jwk' }), kid: 'two' }];
  const before = fetches;
  assert.ok(await verifyIdToken(provider, jwt(claims, rotated.privateKey, 'two'), 'n-1'));
  assert.equal(fetches, before + 1);

  const apple = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const secret = appleClientSecret('com.example.web', 'TEAM123456', 'KEY1234567', apple.privateKey.export({ format: 'pem', type: 'pkcs8' }), 1000);
  const [h, p, s] = secret.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(h, 'base64url')), { alg: 'ES256', kid: 'KEY1234567', typ: 'JWT' });
  assert.deepEqual(JSON.parse(Buffer.from(p, 'base64url')), { iss: 'TEAM123456', iat: 1000, exp: 1300, aud: 'https://appleid.apple.com', sub: 'com.example.web' });
  assert.equal(Buffer.from(s, 'base64url').length, 64, 'ES256 signatures are raw r||s');
  assert.ok(createVerify('sha256').update(`${h}.${p}`).verify({ key: apple.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
  assert.equal(appleName(JSON.stringify({ name: { firstName: 'Ada', lastName: 'Lovelace' } })), 'Ada Lovelace');
  assert.equal(appleName('not json'), null);
});

const fake = fakeStripe();
const stripeServer = await listen(fake.handler);
after(() => stripeServer.server.close());
// Customer emails go to a local stand-in for the mail server; nothing leaves this machine.
const mail = await smtpSink();
after(() => mail.server.close());
const mailTo = (address, subject) => mail.messages.filter(message => message.includes(`To: ${address}`) && message.includes(`Subject: ${subject}`));
const settle = () => new Promise(resolve => setTimeout(resolve, 300));

test('account emails: what to make, visibility, the contact address and billing notices', async () => {
  const emails = await import('../lib/server/emails.ts');
  const origin = 'https://app.example';
  const space = { id: 'abcdef123456', title: 'Riverside studio' };
  const verify = emails.verificationEmail('Spaces', origin, `${origin}/account/verify?token=x`);
  assert.match(verify.text, /guided tours and scavenger hunts/, 'confirmation speaks of tours and hunts, not only spaces');
  assert.match(verify.text, /Confirm the email address for your account/);

  const fresh = emails.spaceReadyEmail('Spaces', origin, space, { path: '/s/0123456789ab/riverside' });
  assert.match(fresh.text, /private for now/);
  const shared = emails.spaceReadyEmail('Spaces', origin, space, { path: '/s/0123456789ab/riverside', public: true });
  assert.doesNotMatch(shared.text, /private/, 'a public space processed again is not called private');
  assert.match(shared.text, /It is public, so anyone with the link can open it/);
  assert.match(shared.html, /anyone with its link can open it/, 'the preheader says so too');

  const failed = emails.spaceFailedEmail('Spaces', origin, space, 'Upload the E57 export.', { support: 'help@example.com' });
  assert.match(failed.text, /Reply to this email or write to help@example\.com\./);
  assert.match(failed.html, /help@example\.com/);
  assert.doesNotMatch(emails.spaceFailedEmail('Spaces', origin, space, 'Upload the E57 export.').text, /Reply to this email/,
    'without a contact address the email does not invite replies');
  const named = emails.spaceFailedEmail('Spaces', origin, space, 'Try again, or write to help@example.com if it keeps happening.', { support: 'help@example.com' });
  assert.equal(named.text.split('help@example.com').length - 1, 1, 'a note that names the contact address is not followed by it again');
  assert.match(named.text, /You can also reply to this email\./);
  const stalled = emails.spaceFailedEmail('Spaces', origin, space, 'Our processing stopped.', { support: 'help@example.com', stalled: true });
  assert.match(stalled.text, /Your files are still there\. Choose Start processing on the space page to try again\./);
  assert.doesNotMatch(stalled.text, /Add or replace files/, 'processing that stopped on our side does not ask for other files');

  const payment = emails.paymentFailedEmail('Spaces', origin, 'help@example.com', { plan: 'Starter, $8.00 a month', spaces: 2 });
  assert.equal(payment.subject, 'Your payment did not go through');
  assert.match(payment.text, /still online/);
  assert.match(payment.text, /Update payment method\nhttps:\/\/app\.example\/account/);
  assert.match(payment.text, /Starter, \$8\.00 a month/);
  assert.match(payment.text, /write to help@example\.com/);
  const planOnly = emails.paymentFailedEmail('Spaces', origin, 'help@example.com', { plan: 'Starter, $8.00 a month', spaces: 0 });
  assert.doesNotMatch(planOnly.text + planOnly.html, /spaces are still online|go offline/, 'an account without spaces is not told about spaces');
  assert.match(planOnly.text, /If it keeps failing, your plan ends\./);

  const lapsed = emails.hostingStoppedEmail('Spaces', origin, 'help@example.com', { why: 'unpaid', fix: 'payment' });
  assert.match(lapsed.text, /could not collect the payment/);
  assert.match(lapsed.text, /Nothing has been deleted/);
  assert.match(lapsed.text, /Update payment method\nhttps:\/\/app\.example\/account/);
  const ended = emails.hostingStoppedEmail('Spaces', origin, undefined, { why: 'cancelled', fix: 'restart' });
  assert.match(ended.text, /cancelled and has now ended/);
  assert.match(ended.text, /Restart billing\nhttps:\/\/app\.example\/account/);

  const cancelling = emails.cancellationScheduledEmail('Spaces', origin, 'help@example.com', { ends: 1900000000, paid: true, spaces: 2 });
  assert.match(cancelling.text, /Nothing changes yet: it ends on March 17, 2030, the end of the period already paid for\./);
  assert.match(cancelling.text, /your spaces and the tours and scavenger hunts on them go offline/);
  assert.match(cancelling.text, /Renew the plan/);
  const overdue = emails.cancellationScheduledEmail('Spaces', origin, 'help@example.com', { ends: 1900000000, paid: false, spaces: 2 });
  assert.match(overdue.text, /Your plan has been cancelled and ends on March 17, 2030\./);
  assert.doesNotMatch(overdue.text + overdue.html, /paid for/, 'a cancellation while a payment is overdue does not claim the period is paid');
  assert.match(overdue.text, /Your latest payment has not gone through yet/);
  const toursOnly = emails.cancellationScheduledEmail('Spaces', origin, 'help@example.com', { ends: 1900000000, paid: true, spaces: 0 });
  assert.doesNotMatch(toursOnly.text + toursOnly.html, /go offline|spaces stay|your spaces and/, 'an account without spaces is not told about spaces');
  const huntReady = emails.tourReadyEmail('Spaces', origin, {
    id: 'b69329d3b887', title: 'The Siq, Petra, Jordan', kind: 'hunt', path: '/t/b69329d3b887/the-siq-petra-jordan',
    public: false, spaceTitle: 'The Siq, Petra, Jordan', thumbnail: '/datasets/legacy/petra/preview.jpg',
    reply: 'I hid six Nabataean objects along the canyon walls.',
    stops: [{ title: 'The Bab al-Siq Dam' }, { title: 'The Water Channel' }],
    objects: [{ name: 'Terracotta Urn' }, { name: 'Bronze Oil Lamp' }]
  });
  assert.equal(huntReady.subject, 'Your scavenger hunt for The Siq, Petra, Jordan is ready');
  assert.match(huntReady.text, /2 clues — 1\. The Bab al-Siq Dam · 2\. The Water Channel/);
  assert.match(huntReady.text, /2 placed \(Terracotta Urn, Bronze Oil Lamp\)/);
  assert.match(huntReady.text, /Open hunt in the builder\nhttps:\/\/app\.example\/account\/tours\/b69329d3b887/);
  assert.match(huntReady.text, /Play the scavenger hunt\nhttps:\/\/app\.example\/t\/b69329d3b887\/the-siq-petra-jordan/);
  assert.ok(huntReady.html.includes('https://app.example/datasets/legacy/petra/preview.jpg'), 'relative thumbnail becomes a full URL in HTML email');
  for (const message of [payment, planOnly, lapsed, ended, cancelling, overdue, toursOnly, huntReady]) {
    assert.ok(message.html.includes('<!doctype html>') && message.html.includes(`${origin}/account`), `${message.subject} has an HTML part with the account link`);
  }
});

test('billing follows the number of hosted spaces', async () => {
  Object.assign(process.env, { SPHR_STRIPE_SECRET_KEY: 'sk_test_fake', SPHR_STRIPE_PRICE_ID: 'price_space', SPHR_STRIPE_WEBHOOK_SECRET: 'whsec_test',
    SPHR_STRIPE_TEST_API: stripeServer.base, SPHR_STRIPE_PLAN_PRICES: 'price_pro, price_starter,price_missing,price_enterprise',
    SPHR_SMTP_URL: `smtp://127.0.0.1:${mail.port}`, SPHR_MAIL_FROM: 'Spaces <no-reply@example.com>', SPHR_CONTACT_EMAIL: 'help@example.com',
    SPHR_PUBLIC_URL: 'https://app.example' });
  const billing = await import('../lib/server/billing.ts');
  // Pay as you go first, then the plans from the smallest; a price Stripe cannot find is left out.
  assert.deepEqual((await billing.readPlans()).map(plan => [plan.id, plan.name, plan.amount, plan.spaces]), [
    ['price_space', 'Pay as you go', 100, null], ['price_starter', 'Starter', 800, 6], ['price_pro', 'Pro', 5000, 30], ['price_enterprise', 'Enterprise', 24900, 200]]);

  const user = await store.createPasswordUser('billing@example.com', 'password one', 'Bill Ing');
  store.markEmailVerified(user.id);
  store.createCustomerSpace(user.id, 'First', 'unpaid');
  store.createCustomerSpace(user.id, 'Second', 'unpaid');
  const { url, plan } = await billing.startCheckout(store.readUser(user.id), 'https://app.example');
  const [session] = fake.state.sessions.values();
  assert.equal(url, session.url);
  assert.equal(plan, 'price_space', 'pay as you go unless another plan is chosen');
  assert.equal(session.quantity, 2, 'Checkout covers every waiting space');
  assert.equal(session.success_url, 'https://app.example/account?checkout={CHECKOUT_SESSION_ID}');
  const [again, twice] = await Promise.all([1, 2].map(() => billing.startCheckout(store.readUser(user.id), 'https://app.example')));
  assert.deepEqual([again.url, twice.url], [url, url], 'an open session is reused, also by concurrent requests');
  assert.equal(fake.state.sessions.size, 1);
  store.createCustomerSpace(user.id, 'Third', 'unpaid');
  const { url: replaced } = await billing.startCheckout(store.readUser(user.id), 'https://app.example');
  assert.notEqual(replaced, url, 'a different quantity replaces the open session');
  assert.equal(session.status, 'expired');

  const current = [...fake.state.sessions.values()].at(-1);
  await billing.applyCheckoutSession(current.id, 'someone-else');
  assert.equal(store.readSubscription(user.id), undefined, 'an unpaid session changes nothing');
  const subscription = fake.state.pay(current.id);
  await billing.applyCheckoutSession(current.id, 'someone-else');
  assert.equal(store.readSubscription(user.id), undefined, 'another customer cannot apply the session');
  await billing.applyCheckoutSession(current.id, user.id);
  assert.equal(store.readSubscription(user.id).status, 'active');
  assert.deepEqual(store.readSubscription(user.id).plan, { price: 'price_space', amount: 100, currency: 'usd', interval: 'month', intervalCount: 1, spaces: null });
  assert.equal(store.billableSpaceCount(user.id), 3, 'paid spaces open for uploads');
  assert.equal(fake.state.updates.length, 0, 'quantity already matches');
  assert.equal(store.readUser(user.id).checkoutSession, null);

  store.createCustomerSpace(user.id, 'Fourth', 'draft');
  await billing.syncQuantity(user.id);
  assert.deepEqual(fake.state.updates.at(-1), { quantity: 4, proration: 'create_prorations' });
  const [space] = store.listCustomerSpaces(user.id);
  store.deleteCustomerSpace(space.id);
  await Promise.all([billing.syncQuantity(user.id), billing.syncQuantity(user.id)]);
  assert.equal(subscription.items.data[0].quantity, 3);
  assert.equal(store.readSubscription(user.id).quantity, 3);

  // Out-of-order events: an older, ended subscription never replaces the live one.
  const stale = { ...structuredClone(subscription), id: 'sub_old', status: 'canceled' };
  fake.state.subscriptions.set(stale.id, stale);
  await billing.syncSubscription(stale.id);
  assert.equal(store.readSubscription(user.id).id, subscription.id);
  // A cancellation for the period's end is emailed once, with the date hosting ends; withdrawing it sends nothing.
  subscription.cancel_at_period_end = true;
  await billing.syncSubscription(subscription.id);
  await billing.syncSubscription(subscription.id);
  const [cancelling] = await mail.waitFor(() => mailTo('billing@example.com', 'Your plan is set to end').length).then(() => mailTo('billing@example.com', 'Your plan is set to end'));
  assert.match(cancelling, /it ends on March 17, 2030, the end of the period already paid for/);
  assert.match(cancelling, /^Reply-To: help@example\.com$/m, 'replies reach a person');
  assert.match(cancelling, /^From: Spaces <no-reply@example\.com>$/m);
  subscription.cancel_at_period_end = false;
  await billing.syncSubscription(subscription.id);
  subscription.status = 'past_due';
  await billing.syncSubscription(subscription.id);
  assert.equal(store.hostingActive(user.id), true, 'past-due accounts stay online while Stripe retries');
  // Stripe reports the same state again as it retries: the customer hears about the failure once.
  await billing.syncSubscription(subscription.id);
  await mail.waitFor(() => mailTo('billing@example.com', 'Your payment did not go through').length);
  subscription.status = 'canceled';
  await billing.syncSubscription(subscription.id);
  assert.equal(store.hostingActive(user.id), false, 'ended subscriptions pause hosting');
  const offline = await mail.waitFor(message => message.includes('To: billing@example.com') && message.includes('Subject: Your spaces are offline'));
  assert.match(offline, /could not collect the payment/, 'a subscription that ends past due ended unpaid');
  assert.match(offline, /Restart billing\nhttps:\/\/app\.example\/account/, 'and is restarted from the account page');
  await billing.syncSubscription(subscription.id);
  await settle();
  assert.deepEqual(['Your plan is set to end', 'Your payment did not go through', 'Your spaces are offline'].map(subject => mailTo('billing@example.com', subject).length), [1, 1, 1],
    'each billing change is emailed once');
  assert.equal(mail.messages.filter(message => message.includes('To: billing@example.com')).length, 3, 'a withdrawn cancellation sends nothing');

  // A paid session whose webhook has not arrived is applied, not paid again.
  const other = await store.createPasswordUser('second@example.com', 'password one', null);
  store.createCustomerSpace(other.id, 'Only', 'unpaid');
  const first = await billing.startCheckout(store.readUser(other.id), 'https://app.example');
  const paidSession = [...fake.state.sessions.values()].find(item => item.url === first.url);
  const otherSubscription = fake.state.pay(paidSession.id);
  const sessionsBefore = fake.state.sessions.size;
  assert.deepEqual(await billing.startCheckout(store.readUser(other.id), 'https://app.example'), { paid: true });
  assert.equal(fake.state.sessions.size, sessionsBefore, 'no second Checkout');
  assert.equal(store.readSubscription(other.id).status, 'active');
  // An unpaid subscription is repaired in the portal rather than replaced.
  otherSubscription.status = 'unpaid';
  await billing.syncSubscription(otherSubscription.id);
  const unpaid = await mail.waitFor(message => message.includes('To: second@example.com') && message.includes('Subject: Your spaces are offline'));
  assert.match(unpaid, /Update payment method\nhttps:\/\/app\.example\/account/, 'an unpaid subscription is repaired with a new payment method');
  assert.deepEqual(await billing.startCheckout(store.readUser(other.id), 'https://app.example'), { portal: 'https://billing.example/portal' });
  assert.equal(fake.state.sessions.size, sessionsBefore);
  // Changing the configured price does not detach existing subscriptions.
  process.env.SPHR_STRIPE_PRICE_ID = 'price_new';
  otherSubscription.status = 'canceled';
  await billing.syncSubscription(otherSubscription.id);
  assert.equal(store.readSubscription(other.id).status, 'canceled');
  process.env.SPHR_STRIPE_PRICE_ID = 'price_space';
  await settle();
  assert.equal(mailTo('second@example.com', 'Your spaces are offline').length, 1, 'an unpaid subscription ending later is not a second stop');

  // Webhook signatures.
  const stripe = billing.stripe();
  const payload = JSON.stringify({ id: 'evt_1', object: 'event', type: 'customer.subscription.updated', data: { object: { id: subscription.id } } });
  const header = stripe.webhooks.generateTestHeaderString({ payload, secret: 'whsec_test' });
  assert.equal(stripe.webhooks.constructEvent(payload, header, 'whsec_test').id, 'evt_1');
  assert.throws(() => stripe.webhooks.constructEvent(payload, header, 'whsec_other'));
  assert.equal(await billing.portalUrl(store.readUser(user.id), 'https://app.example'), 'https://billing.example/portal');
});

test('plans cover a set number of spaces for one price', async () => {
  const billing = await import('../lib/server/billing.ts');
  const user = await store.createPasswordUser('plans@example.com', 'password one', null);
  store.markEmailVerified(user.id);
  store.createCustomerSpace(user.id, 'Porch', 'unpaid');
  const origin = 'https://app.example';

  // Choosing a plan at Checkout: one unit of the plan's price, whatever the number of spaces.
  const payg = await billing.startCheckout(store.readUser(user.id), origin);
  const starter = await billing.startCheckout(store.readUser(user.id), origin, 'price_starter');
  assert.equal(starter.plan, 'price_starter');
  assert.notEqual(starter.url, payg.url);
  const session = [...fake.state.sessions.values()].at(-1);
  assert.deepEqual([session.price, session.quantity], ['price_starter', 1]);
  assert.equal([...fake.state.sessions.values()].find(item => item.url === payg.url).status, 'expired', 'the earlier choice is withdrawn');
  await assert.rejects(() => billing.startCheckout(store.readUser(user.id), origin, 'price_missing'), /not offered/);
  // Another space keeps the chosen plan while it covers every space.
  store.createCustomerSpace(user.id, 'Kitchen', 'unpaid');
  const kept = await billing.startCheckout(store.readUser(user.id), origin);
  assert.equal(kept.plan, 'price_starter');
  assert.equal([...fake.state.sessions.values()].at(-1).quantity, 1);
  for (const title of ['Hall', 'Attic', 'Cellar', 'Garden', 'Garage']) store.createCustomerSpace(user.id, title, 'unpaid');
  await assert.rejects(() => billing.startCheckout(store.readUser(user.id), origin, 'price_starter'), /Starter covers up to 6 spaces/);
  const grown = await billing.startCheckout(store.readUser(user.id), origin);
  assert.equal(grown.plan, 'price_space', 'a plan too small for every space falls back to pay as you go');
  assert.equal([...fake.state.sessions.values()].at(-1).quantity, 7);
  store.deleteCustomerSpace(store.listCustomerSpaces(user.id).find(space => space.title === 'Garage').id);

  // Paying for Starter with six spaces.
  const paid = await billing.startCheckout(store.readUser(user.id), origin, 'price_starter');
  const subscription = fake.state.pay([...fake.state.sessions.values()].find(item => item.url === paid.url).id);
  await billing.syncSubscription(subscription.id);
  assert.equal(store.readSubscription(user.id).plan.spaces, 6);
  assert.equal(store.planSpaceLimit(user.id), 6);
  assert.equal(store.billableSpaceCount(user.id), 6);
  assert.equal(subscription.items.data[0].quantity, 1, 'a plan is one unit however many spaces it holds');
  assert.throws(() => store.createCustomerSpace(user.id, 'Seventh', 'draft', 6), error => error instanceof store.PlanLimitError);
  const [hall] = store.listCustomerSpaces(user.id);
  store.deleteCustomerSpace(hall.id);
  await billing.syncQuantity(user.id);
  assert.equal(subscription.items.data[0].quantity, 1, 'deleting a space leaves a plan as it is');

  // Changing plans keeps the subscription item and prorates onto the next invoice.
  const itemId = subscription.items.data[0].id;
  await assert.rejects(() => billing.changePlan(store.readUser(user.id), 'price_missing'), /not offered/);
  await billing.changePlan(store.readUser(user.id), 'price_pro');
  assert.deepEqual(fake.state.planChanges.at(-1), { price: 'price_pro', quantity: 1, proration: 'create_prorations' });
  assert.equal(subscription.items.data[0].id, itemId);
  assert.equal(store.readSubscription(user.id).plan.spaces, 30);
  const changes = fake.state.planChanges.length;
  await billing.changePlan(store.readUser(user.id), 'price_pro');
  assert.equal(fake.state.planChanges.length, changes, 'choosing the current plan changes nothing');
  await billing.changePlan(store.readUser(user.id), 'price_space');
  assert.deepEqual(fake.state.planChanges.at(-1), { price: 'price_space', quantity: 5, proration: 'create_prorations' }, 'pay as you go counts the spaces');
  assert.equal(store.readSubscription(user.id).plan.spaces, null);
  assert.equal(store.planSpaceLimit(user.id), null);
  for (const title of ['One', 'Two']) store.createCustomerSpace(user.id, title, 'draft');
  await billing.syncQuantity(user.id);
  assert.equal(subscription.items.data[0].quantity, 7);
  await assert.rejects(() => billing.changePlan(store.readUser(user.id), 'price_starter'), /Starter covers up to 6 spaces and you have 7/);
  subscription.status = 'canceled';
  await billing.syncSubscription(subscription.id);
  await assert.rejects(() => billing.changePlan(store.readUser(user.id), 'price_pro'), /Start hosting/);
  const ended = await mail.waitFor(message => message.includes('To: plans@example.com') && message.includes('Subject: Your spaces are offline'));
  assert.match(ended, /Your plan has ended, so hosting has stopped\./, 'a plan cancelled at once simply ended');
  assert.match(ended, /Pay as you go/, 'the email names the plan');
});

test('overlapping syncs keep the newest state and announce it once; a cancellation set for a date is scheduled too', async () => {
  const billing = await import('../lib/server/billing.ts');
  const origin = 'https://app.example';
  const user = await store.createPasswordUser('overlap@example.com', 'password one', null);
  store.markEmailVerified(user.id);
  store.createCustomerSpace(user.id, 'Porch', 'unpaid');
  const started = await billing.startCheckout(store.readUser(user.id), origin);
  const subscription = fake.state.pay([...fake.state.sessions.values()].find(item => item.url === started.url).id);
  await billing.syncSubscription(subscription.id);
  assert.equal(store.readSubscription(user.id).status, 'active');

  // One sync reads Stripe before the cancellation is set (its reply is held); another reads it after and finishes first.
  const { reached, release } = fake.state.holdNextRead();
  const slow = billing.syncSubscription(subscription.id);
  await reached;
  subscription.cancel_at = 1950000000;
  await billing.syncSubscription(subscription.id);
  release();
  await slow;
  assert.equal(store.readSubscription(user.id).cancelAt, 1950000000, 'the sync that read Stripe first never saves its older state last');
  assert.equal(store.cancellationScheduled(store.readSubscription(user.id)), true);
  assert.equal(store.cancellationDate(store.readSubscription(user.id)), 1950000000);
  await billing.syncSubscription(subscription.id);
  const scheduled = await mail.waitFor(message => message.includes('To: overlap@example.com') && message.includes('Subject: Your plan is set to end'));
  assert.match(scheduled, /it ends on October 17, 2031/, 'a cancellation set for a date (cancel_at) is announced with that date');
  await settle();
  assert.equal(mailTo('overlap@example.com', 'Your plan is set to end').length, 1, 'once, however the syncs overlap and whatever events follow');

  // When the date comes, the plan ended as cancelled, not merely "ended".
  subscription.status = 'canceled';
  await billing.syncSubscription(subscription.id);
  const ended = await mail.waitFor(message => message.includes('To: overlap@example.com') && message.includes('Subject: Your spaces are offline'));
  assert.match(ended, /Your plan was cancelled and has now ended/);

  // A plan taken to build tours, before any space: its emails never speak of spaces going offline.
  const builder = await store.createPasswordUser('builder@example.com', 'password one', null);
  store.markEmailVerified(builder.id);
  const plan = await billing.startCheckout(store.readUser(builder.id), origin, 'price_starter', false, '/account/tours/new');
  const tours = fake.state.pay([...fake.state.sessions.values()].find(item => item.url === plan.url).id);
  await billing.syncSubscription(tours.id);
  assert.equal(store.readSubscription(builder.id).status, 'active');
  tours.status = 'past_due';
  await billing.syncSubscription(tours.id);
  const failed = await mail.waitFor(message => message.includes('To: builder@example.com') && message.includes('Subject: Your payment did not go through'));
  assert.match(failed, /If it keeps failing, your plan ends\./);
  assert.doesNotMatch(failed, /spaces are still online/);
  tours.cancel_at_period_end = true;
  await billing.syncSubscription(tours.id);
  const overdue = await mail.waitFor(message => message.includes('To: builder@example.com') && message.includes('Subject: Your plan is set to end'));
  assert.match(overdue, /Your plan has been cancelled and ends on March 17, 2030\./);
  assert.doesNotMatch(overdue, /paid for/, 'a cancellation while a payment is overdue does not call the period paid');
  tours.status = 'canceled';
  await billing.syncSubscription(tours.id);
  await settle();
  assert.equal(mailTo('builder@example.com', 'Your spaces are offline').length, 0, 'an account without spaces is not told its spaces are offline');
  assert.equal(store.readSubscription(builder.id).status, 'canceled');
});

test('a failed email is logged with its subject and account, and never fails the work that sent it', async () => {
  const { sendMail, sendNotice } = await import('../lib/server/mail.ts');
  const closed = await listen((request, response) => response.end());
  closed.server.close();
  process.env.SPHR_SMTP_URL = `smtp://127.0.0.1:${new URL(closed.base).port}`;
  const logged = [];
  const log = console.error;
  console.error = (...items) => logged.push(items.join(' '));
  try {
    const content = { subject: 'Your payment did not go through', text: 'Hello' };
    await assert.rejects(() => sendMail('someone@example.com', content));
    assert.equal(await sendNotice('someone@example.com', content, 'acct123'), false);
  } finally {
    console.error = log;
    process.env.SPHR_SMTP_URL = `smtp://127.0.0.1:${mail.port}`;
  }
  assert.equal(logged.length, 1);
  assert.match(logged[0], /^Unable to send "Your payment did not go through" to account acct123: /);
});

test('team accounts: self-serve owner billing, domain-restricted join links, invoiced enterprise plans, and shared spaces and tours', async () => {
  const billing = await import('../lib/server/billing.ts');
  const { safeReturnPath } = await import('../lib/server/accounts.ts');
  const { createUserTour, listUserTours } = await import('../lib/server/user-tours.ts');
  const origin = 'https://app.example';

  assert.equal(safeReturnPath('/account/team'), '/account/team');
  assert.equal(safeReturnPath('/account/join/new-alexandria-foundation-1a2b3c4d'), '/account/join/new-alexandria-foundation-1a2b3c4d');

  // 1. Self-serve team where the team owner pays through Stripe and members share the plan, spaces, and tours.
  const owner = await store.createPasswordUser('owner@mused.org', 'password one', 'Luke');
  const member = await store.createPasswordUser('colleague@mused.org', 'password one', 'Colleague');
  store.markEmailVerified(owner.id);
  store.markEmailVerified(member.id);

  const team = store.createTeam(owner.id, { name: 'Mused Studio', joinDomain: '@mused.org' });
  assert.equal(team.name, 'Mused Studio');
  assert.equal(team.joinDomain, 'mused.org');
  assert.equal(team.ownerId, owner.id);
  assert.match(team.joinCode, /^mused-studio-[a-f0-9]{8}$/);

  const outsider = await store.createPasswordUser('outsider@other.org', 'password one', null);
  store.markEmailVerified(outsider.id);
  assert.throws(() => store.joinTeamByCode(outsider.id, team.joinCode), /only for @mused\.org/);

  const unverified = await store.createPasswordUser('unverified@mused.org', 'password one', null);
  assert.throws(() => store.joinTeamByCode(unverified.id, team.joinCode), /Confirm your email/);

  assert.equal(store.matchingDomainTeam(member.email)?.id, team.id);
  const joined = store.joinTeamByCode(member.id, team.joinCode);
  assert.equal(joined.members.length, 2);
  assert.equal(store.sameTeam(owner.id, member.id), true);
  assert.equal(store.sameTeam(owner.id, outsider.id), false);

  store.createCustomerSpace(owner.id, 'Owner Space', 'unpaid');
  const started = await billing.startCheckout(store.readUser(owner.id), origin);
  const subscription = fake.state.pay([...fake.state.sessions.values()].find(item => item.url === started.url).id);
  await billing.syncSubscription(subscription.id);

  assert.equal(store.hostingActive(owner.id), true);
  assert.equal(store.hostingActive(member.id), true, 'team members inherit the owner subscription');
  await assert.rejects(() => billing.startCheckout(store.readUser(member.id), origin), /managed by the team owner/);

  // Member creates a space; it counts toward the team owner's subscription quantity and appears for both members.
  const memberSpace = store.createCustomerSpace(member.id, 'Member Space', 'draft');
  await billing.syncQuantity(member.id);
  assert.equal(subscription.items.data[0].quantity, 2, 'member spaces sync to the team owner Stripe subscription');
  assert.equal(store.listCustomerSpaces(owner.id).length, 2);
  assert.equal(store.listCustomerSpaces(member.id).length, 2);

  const tour = createUserTour(member.id, '0123456789ab', 'Team Tour', 'tour');
  assert.equal(listUserTours(owner.id).some(item => item.id === tour.id), true, 'team members share tours');

  // 2. Operator-provisioned invoiced enterprise team with domain-restricted join link (New Alexandria Foundation).
  const naf = store.provisionEnterpriseTeam({
    name: 'New Alexandria Foundation',
    joinDomain: 'newalexandriafoundation.org',
    planName: 'Enterprise',
    planSpaces: 200,
  });
  assert.equal(naf.ownerId, null);
  assert.equal(naf.joinDomain, 'newalexandriafoundation.org');
  assert.equal(naf.planName, 'Enterprise');
  assert.equal(naf.planSpaces, 200);

  const firstNaf = await store.createPasswordUser('scholar@newalexandriafoundation.org', 'password one', 'First Scholar');
  const secondNaf = await store.createPasswordUser('curator@newalexandriafoundation.org', 'password one', 'Second Curator');
  store.markEmailVerified(firstNaf.id);
  store.markEmailVerified(secondNaf.id);

  const afterFirst = store.joinTeamByCode(firstNaf.id, naf.joinCode);
  assert.equal(afterFirst.ownerId, firstNaf.id, 'first verified member to join an ownerless enterprise team becomes owner');
  assert.equal(store.userTeam(firstNaf.id)?.role, 'owner');
  assert.equal(store.hostingActive(firstNaf.id), true, 'invoiced enterprise plan is immediately active without Stripe checkout');
  assert.equal(store.planSpaceLimit(firstNaf.id), 200);

  const afterSecond = store.joinTeamByCode(secondNaf.id, naf.joinCode);
  assert.equal(afterSecond.members.length, 2);
  assert.equal(store.userTeam(secondNaf.id)?.role, 'member');
  assert.equal(store.hostingActive(secondNaf.id), true);
  assert.equal(store.planSpaceLimit(secondNaf.id), 200);

  store.createCustomerSpace(secondNaf.id, 'Library Archive', 'draft', store.planSpaceLimit(secondNaf.id));
  assert.equal(store.listCustomerSpaces(firstNaf.id).length, 1);
  assert.equal(await billing.syncQuantity(secondNaf.id), false, 'invoiced enterprise teams do not call Stripe for quantity updates');
  await assert.rejects(() => billing.changePlan(store.readUser(firstNaf.id), 'price_pro'), /billed by invoice/);

  // Ownership transfer and member removal.
  const transferred = store.setTeamOwner(naf.id, firstNaf.id, secondNaf.id);
  assert.equal(transferred.ownerId, secondNaf.id);
  assert.equal(store.userTeam(secondNaf.id)?.role, 'owner');
  assert.equal(store.userTeam(firstNaf.id)?.role, 'member');
  store.removeTeamMember(naf.id, secondNaf.id, firstNaf.id);
  assert.equal(store.readTeam(naf.id)?.members.length, 1);
  assert.equal(store.readCustomerSpace(memberSpace.id)?.title, 'Member Space');
});


test('the free preview: one for each account, its limits, a window that starts with the first result, and a queue that serves paid jobs first', async () => {
  const previews = await import('../lib/server/previews.ts');
  const emails = await import('../lib/server/emails.ts');
  const { db } = await import('../lib/server/admin-store.ts');
  const verified = async name => { const person = await store.createPasswordUser(`${name}@example.com`, 'password one', null); store.markEmailVerified(person.id); return person; };
  const upload = (space, name, size, limits) => store.createUploadRecord(space.id, name, size, 'image/jpeg', id => id, 1e9, limits);
  const build = (space, ok = true) => {
    const job = store.submitCustomerSpace(space.id, null);
    store.claimJob(job.id, 'worker-a');
    return { job, done: store.finishJob(job.id, ok ? { ok: true, message: 'Built.', listing: { sceneId: job.sceneId, slug: `customer-${space.id}` } } : { ok: false, message: 'No.' }) };
  };
  for (const name of ['SPHR_PREVIEW_DAYS', 'SPHR_PREVIEW_MAX_FILES', 'SPHR_PREVIEW_MAX_GB', 'SPHR_PREVIEW_MAX_RUNS', 'SPHR_PREVIEW_DAILY_LIMIT', 'SPHR_PREVIEW_ADDRESS_LIMIT']) delete process.env[name];

  // The offer is made once, with limits a capture has to fit.
  const user = await verified('previewer');
  assert.deepEqual(previews.previewOffer(user.id), { available: true, used: false, days: 7, maxFiles: 500, maxBytes: 5e9 });
  assert.equal(previews.previewRefusal(user.id), undefined);
  assert.equal(previews.previewRefusal(user.id, { count: 500, bytes: 5e9 }), undefined, 'a capture right at the limits fits');
  assert.equal(previews.previewRefusal(user.id, { count: 501, bytes: 10 }), 'large');
  assert.equal(previews.previewRefusal(user.id, { count: 1, bytes: 36.7e9 }), 'large', 'a very large E57 needs payment or approval');
  // The note says the limits and what the capture has, so the person knows what fits.
  assert.equal(previews.refusalNote('large', user.id, { count: 513, bytes: 50654018 }), 'A free preview holds up to 500 files and 5.0 GB, and this capture has 513 files, so this space starts with payment.');
  assert.equal(previews.refusalNote('large', user.id, { count: 1, bytes: 36.7e9 }), 'A free preview holds up to 500 files and 5.0 GB, and this capture is 37 GB, so this space starts with payment.');
  assert.equal(previews.refusalNote('used', user.id), previews.refusalText.used, 'with nothing to point to, the plain reason');

  // Spending it makes an ordinary draft space that is private to its owner for as long as nothing is paid.
  const space = store.createCustomerSpace(user.id, 'Porch', 'draft', null, true);
  assert.equal(space.status, 'draft');
  assert.deepEqual((({ open, expired, ready, until, runsLeft, files, bytes }) => ({ open, expired, ready, until, runsLeft, files, bytes }))(previews.spacePreview(space)),
    { open: true, expired: false, ready: null, until: null, runsLeft: 3, files: 500, bytes: 5e9 }, 'the window has not started before a result');
  assert.equal(previews.previewOpen(space), true);
  assert.deepEqual([previews.previewOffer(user.id).available, previews.previewOffer(user.id).used, previews.previewRefusal(user.id)], [false, true, 'used']);
  // While it waits unprocessed, a second space points back to it.
  assert.deepEqual(previews.unprocessedPreview(user.id), { id: space.id, title: 'Porch' });
  assert.equal(previews.refusalNote('used', user.id), 'Your free preview is “Porch”, which has not been processed yet. Open it to process it for free, or pay to add this space.');
  assert.throws(() => store.createCustomerSpace(user.id, 'Again', 'draft', null, true), store.PreviewUsedError);
  assert.equal(store.payableSpaceCount(user.id), 1, 'the refused space leaves nothing behind');
  const plain = store.createCustomerSpace(user.id, 'Plain', 'unpaid');
  assert.equal(previews.spacePreview(plain), null, 'only the space the preview was spent on is a preview');
  assert.throws(() => store.convertToPreview(plain.id, user.id), store.PreviewUsedError, 'a used preview cannot be spent again');

  // Files and bytes are limited when each file is registered, so no page or agent can go past them.
  const limits = { files: 2, bytes: 100 };
  const first = upload(space, 'a.jpg', 60, limits);
  assert.throws(() => upload(space, 'b.jpg', 60, limits), store.PreviewLimitError, 'bytes');
  const second = upload(space, 'b.jpg', 40, limits);
  assert.throws(() => upload(space, 'c.jpg', 1, limits), error => error instanceof store.PreviewLimitError && /holds up to 2 files/.test(error.message), 'files');
  assert.doesNotThrow(() => upload(space, 'd.jpg', 1, undefined), 'a hosted space has no such limit');
  for (const item of store.listUploads(space.id)) store.setUploadStatus(item.id, item.id === first.id || item.id === second.id ? 'complete' : 'deleted');

  // The first result starts the window; a later result does not move it.
  const { job, done } = build(space);
  assert.equal(job.preview, true, 'its job is marked as a preview');
  assert.equal(previews.unprocessedPreview(user.id), undefined, 'once processed, it is an ordinary used preview');
  assert.equal(previews.refusalNote('used', user.id), previews.refusalText.used);
  assert.equal(done.previewStarted, true);
  const open = previews.spacePreview(done.space);
  assert.equal(open.open, true);
  assert.equal(open.daysLeft, 7);
  assert.equal(Math.round((Date.parse(open.until) - Date.parse(open.ready)) / 864e5), 7, 'seven days from the first result');
  assert.equal(open.runsLeft, 2);
  const again = build(done.space);
  assert.equal(again.done.previewStarted, false);
  assert.equal(previews.spacePreview(again.done.space).ready, open.ready, 'processing again does not extend the window');
  // Held jobs are not the customer's runs; failed ones are.
  const held = store.submitCustomerSpace(space.id, null);
  store.claimJob(held.id, 'worker-a');
  store.holdJob(held.id, 'Unfamiliar format.');
  assert.equal(previews.spacePreview(store.readCustomerSpace(space.id)).runsLeft, 1, 'a held job does not cost a run');
  const last = build(store.readCustomerSpace(space.id), false);
  assert.equal(previews.spacePreview(last.done.space).runsLeft, 0, 'the third run is the last');

  // After its window the space is offline until hosting starts, which makes it an ordinary space again.
  db().prepare('UPDATE preview_grants SET ready=? WHERE user_id=?').run(new Date(Date.now() - 8 * 864e5).toISOString(), user.id);
  const ended = previews.spacePreview(store.readCustomerSpace(space.id));
  assert.deepEqual([ended.open, ended.expired, ended.daysLeft], [false, true, null]);
  assert.equal(previews.previewOpen(store.readCustomerSpace(space.id)), false);
  const subscription = { id: 'sub_preview', item: 'si_preview', status: 'active', quantity: 1, periodEnd: null, cancelAtPeriodEnd: false, cancelAt: null, plan: null };
  store.saveSubscription(user.id, subscription);
  assert.equal(previews.spacePreview(store.readCustomerSpace(space.id)), null, 'hosting turns it into an ordinary space');
  assert.equal(previews.previewOffer(user.id).available, false);
  // For good: when billing ends the space goes offline like any other, and its old window does not reopen.
  db().prepare('UPDATE preview_grants SET ready=? WHERE user_id=?').run(new Date().toISOString(), user.id);
  store.saveSubscription(user.id, { ...subscription, status: 'canceled' });
  assert.equal(previews.spacePreview(store.readCustomerSpace(space.id)), null, 'a lapsed subscription does not make the space a preview again');
  assert.equal(previews.previewOpen(store.readCustomerSpace(space.id)), false);

  // A preview deleted before anything was submitted cost nothing, so it is given back; after a submission it is not.
  const kept = await verified('refund');
  const mistake = store.createCustomerSpace(kept.id, 'Mistake', 'draft', null, true);
  store.deleteCustomerSpace(mistake.id);
  assert.equal(previews.previewOffer(kept.id).available, true, 'deleting an unused preview gives it back');
  const used = store.createCustomerSpace(kept.id, 'Used', 'draft', null, true);
  store.setUploadStatus(upload(used, 'x.jpg', 10, { files: 5, bytes: 1000 }).id, 'complete');
  store.submitCustomerSpace(used.id, null);
  store.deleteCustomerSpace(used.id);
  assert.equal(previews.previewOffer(kept.id).used, true, 'a preview that was submitted stays spent');

  // The site-wide budget for a day counts previews in use, and a preview given back frees its place.
  process.env.SPHR_PREVIEW_DAILY_LIMIT = String(store.countPreviewsSince(new Date(Date.now() - 864e5).toISOString()) + 1);
  const early = await verified('early');
  const late = await verified('late');
  assert.equal(previews.previewRefusal(early.id), undefined);
  const budgeted = store.createCustomerSpace(early.id, 'Early', 'draft', null, true);
  assert.equal(previews.previewRefusal(late.id), 'busy', 'the day is full');
  store.deleteCustomerSpace(budgeted.id);
  assert.equal(previews.previewRefusal(late.id), undefined, 'an unused preview given back frees its place');
  delete process.env.SPHR_PREVIEW_DAILY_LIMIT;

  // A space that waits for payment becomes the preview while it is unused.
  const waiting = await verified('waiting');
  const parked = store.createCustomerSpace(waiting.id, 'Parked', 'unpaid');
  const converted = store.convertToPreview(parked.id, waiting.id);
  assert.equal(converted.status, 'draft');
  assert.equal(previews.spacePreview(converted).open, true);
  assert.throws(() => store.convertToPreview(parked.id, waiting.id), /not waiting for payment/);

  // The operator approves a bigger preview with the statement in docs/accounts.md, before or after the space is made.
  const big = await verified('big');
  const statement = `INSERT INTO preview_grants(user_id, granted, max_files, max_bytes, note)
    SELECT id, datetime('now'), 500, 60000000000, 'approved for the 36 GB E57' FROM users WHERE email = 'big@example.com'
    ON CONFLICT(user_id) DO UPDATE SET max_files = excluded.max_files, max_bytes = excluded.max_bytes, note = excluded.note;`;
  db().exec(statement);
  assert.deepEqual([previews.previewOffer(big.id).available, previews.previewOffer(big.id).maxFiles, previews.previewOffer(big.id).maxBytes], [true, 500, 60e9], 'an unspent approval is still on offer');
  assert.equal(previews.previewRefusal(big.id, { count: 400, bytes: 36.7e9 }), undefined);
  assert.equal(previews.previewRefusal(big.id, { count: 400, bytes: 61e9 }), 'large');
  const bigSpace = store.createCustomerSpace(big.id, 'Big E57', 'draft', null, true);
  assert.equal(previews.spacePreview(bigSpace).bytes, 60e9, 'the approved limits carry over to the space');
  assert.equal(store.readPreviewGrant(big.id).note, 'approved for the 36 GB E57');

  // Jobs of previews wait behind jobs of hosted spaces, however old they are.
  const queued = store.listJobs(['queued']);
  assert.ok(queued.length === 0 || queued.every(item => !item.preview), 'earlier jobs are all finished or held');
  const slow = await verified('slow');
  const slowSpace = store.createCustomerSpace(slow.id, 'Slow', 'draft', null, true);
  store.setUploadStatus(upload(slowSpace, 'slow.jpg', 10, { files: 5, bytes: 1000 }).id, 'complete');
  const previewJob = store.submitCustomerSpace(slowSpace.id, null);
  const payer = await verified('payer');
  store.saveSubscription(payer.id, { id: 'sub_payer', item: 'si_payer', status: 'active', quantity: 1, periodEnd: null, cancelAtPeriodEnd: false, cancelAt: null, plan: null });
  const paidSpace = store.createCustomerSpace(payer.id, 'Paid', 'draft');
  store.setUploadStatus(upload(paidSpace, 'paid.jpg', 10, undefined).id, 'complete');
  const paidJob = store.submitCustomerSpace(paidSpace.id, null);
  assert.equal(paidJob.preview, false);
  assert.deepEqual(store.listJobs(['queued']).map(item => item.id), [paidJob.id, previewJob.id], 'paid first although the preview waited longer');

  // What the ready email says about a preview, and what it leaves alone.
  const origin = 'https://app.example';
  const ready = emails.spaceReadyEmail('Spaces', origin, { id: 'abcdef123456', title: 'Porch' }, { path: '/s/0123456789ab/porch', public: false },
    { until: '2026-10-23T09:00:00.000Z' });
  assert.equal(ready.subject, 'Porch is ready');
  assert.match(ready.text, /Your preview is ready/);
  assert.match(ready.text, /Only you can open it, and it stays open until October 23/);
  assert.doesNotMatch(ready.text, /Hosting is \$|Publish it/, 'the email sells nothing');
  assert.match(ready.text, /Space page\nhttps:\/\/app\.example\/account\/spaces\/abcdef123456/);
  assert.doesNotMatch(ready.text, /It is private for now/, 'a preview has its own wording');
  assert.match(emails.spaceReadyEmail('Spaces', origin, { id: 'abcdef123456', title: 'Porch' }, { path: '/s/0123456789ab/porch' }).text, /private for now/, 'a hosted space keeps its wording');
});

test('lists of Matterport links: pasted, CSV files with titles, embed code, repeats and notes', async () => {
  const { readMatterportList } = await import('../lib/matterport-link.ts');
  const show = id => `https://my.matterport.com/show/?m=${id}`;
  let list = readMatterportList(`Our spaces\n\n${show('AAAAAAAAAAA')}\nhttps://discover.matterport.com/space/BBBBBBBBBBB\n`
    + `my.matterport.com/models/CCCCCCCCCCC/edit  ${show('DDDDDDDDDDD')}&play=1\nhttps://example.com/tour/EEEEEEEEEEE\n${show('AAAAAAAAAAA')}&qs=1\n`);
  assert.deepEqual(list.links.map(link => link.modelId), ['AAAAAAAAAAA', 'BBBBBBBBBBB', 'CCCCCCCCCCC', 'DDDDDDDDDDD'], 'every way of writing a link, two on one line');
  assert.ok(list.links.every(link => link.url === show(link.modelId) && !link.title), 'always the showcase address; a plain list gives no titles');
  assert.deepEqual([list.repeated, list.unreadable], [1, 2], 'a repeat is kept once, and lines without a link are counted');
  // Semicolons, quoted titles holding the delimiter, and a link followed straight by the next cell.
  list = readMatterportList(`Space title;Link;Notes\n"Hall; east wing";${show('AAAAAAAAAAA')};first\nCellar;${show('BBBBBBBBBBB')},x;\n;${show('CCCCCCCCCCC')};`);
  assert.deepEqual(list.links.map(link => [link.modelId, link.title]), [['AAAAAAAAAAA', 'Hall; east wing'], ['BBBBBBBBBBB', 'Cellar'], ['CCCCCCCCCCC', undefined]]);
  assert.equal(list.unreadable, 0, 'the header row is not a line without a link');
  list = readMatterportList(`name\turl\nLobby\t<iframe width="853" src="${show('AAAAAAAAAAA')}&play=1" frameborder="0"></iframe>\n`);
  assert.deepEqual(list.links.map(link => [link.modelId, link.title]), [['AAAAAAAAAAA', 'Lobby']], 'tabs, and embed code in a cell');
  assert.deepEqual(readMatterportList('').links, []);
});

test('agents that sign in with OAuth: a connection for the account that allowed it, listed beside linked agents, ended by a password reset', async () => {
  const oauth = await import('../lib/server/agent-oauth.ts');
  const { safeReturnPath } = await import('../lib/server/accounts.ts');
  const { createHash, randomBytes } = await import('node:crypto');
  const origin = 'https://app.example';
  const user = await store.createPasswordUser('oauth@example.com', 'password one', null);

  const registered = await (await oauth.registerResponse(new Request(`${origin}/oauth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Real-IP': 'unit' },
    body: JSON.stringify({ client_name: 'Claude', redirect_uris: ['https://claude.ai/api/mcp/auth_callback'] }) }))).json();
  const verifier = randomBytes(32).toString('base64url');
  const params = new URLSearchParams({ client_id: registered.client_id, response_type: 'code', code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256', resource: `${origin}/mcp`, state: 's' });
  const checked = oauth.checkAuthorization(params, origin);
  assert.equal(checked.ok.redirectUri, 'https://claude.ai/api/mcp/auth_callback', 'a client with one redirect URI may leave it out');
  assert.equal(checked.ok.identity.label, 'Claude');
  assert.match(oauth.checkAuthorization(new URLSearchParams({ ...Object.fromEntries(params), resource: 'https://other.example/mcp' }), origin).bad, /resource must be https:\/\/app\.example\/mcp/);
  const session = store.createUserSession(user.id).token;
  const csrf = oauth.consentToken(session, checked.ok);
  assert.ok(oauth.validConsentToken(session, checked.ok, csrf));
  assert.ok(!oauth.validConsentToken(store.createUserSession(user.id).token, checked.ok, csrf), 'the consent token belongs to one session');
  const code = oauth.issueCode(checked.ok, user);
  const redirect = new URL(oauth.authorizationRedirect(checked.ok, origin, { code }));
  assert.deepEqual(Object.fromEntries(redirect.searchParams), { code, state: 's', iss: origin });
  const tokens = await (await oauth.tokenResponse(new Request(`${origin}/oauth/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier, client_id: registered.client_id }).toString() }), origin)).json();
  assert.match(tokens.access_token, /^sphr_at_[0-9a-f]{64}$/);
  assert.equal(oauth.agentForAccessToken(tokens.access_token, origin).user.id, user.id);
  assert.equal(oauth.agentForAccessToken(tokens.access_token, 'https://elsewhere.example'), undefined, 'a token is for its own resource only');
  assert.equal(store.userFromAgentToken(tokens.access_token), undefined, 'and never a linked token');
  const listed = oauth.listLinkedAgents(user.id);
  assert.deepEqual(listed.map(agent => [agent.client, agent.kind]), [['Claude', 'oauth']]);
  assert.equal(oauth.revokeAgentGrant('someone-else', listed[0].id), false, 'only its account revokes it');

  await store.resetUserPassword(user.id, 'password two');
  assert.equal(oauth.agentForAccessToken(tokens.access_token, origin), undefined, 'a password reset ends every connection');
  assert.deepEqual(oauth.listLinkedAgents(user.id), []);

  // Sign-in returns to the consent page, and only to it.
  const page = `/oauth/authorize?${params}`;
  assert.equal(safeReturnPath(page), page);
  for (const bad of ['/oauth/authorize?<script>', '/oauth/authorize', '//evil.example/oauth/authorize?x=1', '/oauth/authorizex?a=1', `/oauth/authorize?a=1\nb`]) assert.equal(safeReturnPath(bad), '/account', bad);

  // Which agents are asked to sign in before they link: none unless the operator names them.
  const saved = process.env.SPHR_MCP_OAUTH_CHALLENGE;
  try {
    delete process.env.SPHR_MCP_OAUTH_CHALLENGE;
    assert.equal(oauth.challengedClient('Claude'), false);
    process.env.SPHR_MCP_OAUTH_CHALLENGE = 'claude, ChatGPT';
    assert.deepEqual(['Claude', 'ChatGPT', 'Meta Muse', 'An agent'].map(oauth.challengedClient), [true, true, false, false]);
    process.env.SPHR_MCP_OAUTH_CHALLENGE = '*';
    assert.equal(oauth.challengedClient('Meta Muse'), true);
  } finally {
    if (saved === undefined) delete process.env.SPHR_MCP_OAUTH_CHALLENGE; else process.env.SPHR_MCP_OAUTH_CHALLENGE = saved;
  }
  assert.equal(oauth.challenge(origin), 'Bearer resource_metadata="https://app.example/.well-known/oauth-protected-resource", scope="sphr"');
});

import test from 'node:test';
import assert from 'node:assert/strict';

const { mediaAddress, newTagId, opensCard, parseSpaceTag, parseSpaceTags, readableTags, SpaceTagError, tagIconIds, tagInk, tagLimits, textRuns, videoPlayer } = await import('../lib/space-tags.ts');

const at = { x: 1, y: 1.5, z: -2 };

test('a tag keeps only what is filled in, tidied', () => {
  const tag = parseSpaceTag({ id: 'tag-1', title: '  Fire   exit ', description: 'Line one\r\n\r\n\r\nLine two', position: at, normal: { x: 0, y: 0, z: 2 }, color: '#E03C31', icon: 'alert', source: 'matterport', extra: 'dropped' });
  assert.deepEqual(tag, { id: 'tag-1', title: 'Fire exit', description: 'Line one\n\nLine two', position: at, normal: { x: 0, y: 0, z: 1 }, color: '#e03c31', icon: 'alert', source: 'matterport' });
});

test('pins are the default kind; labels say so', () => {
  assert.equal(parseSpaceTag({ id: 'a', title: 'A', position: at, kind: 'tag' }).kind, undefined);
  assert.equal(parseSpaceTag({ id: 'b', title: 'B', position: at, kind: 'label' }).kind, 'label');
  assert.throws(() => parseSpaceTag({ id: 'c', title: 'C', position: at, kind: 'sticker' }), SpaceTagError);
});

test('icons come from the list, and an empty one is none', () => {
  assert.ok(tagIconIds.includes('info'));
  assert.equal(parseSpaceTag({ id: 'a', title: 'A', position: at, icon: '' }).icon, undefined);
  assert.throws(() => parseSpaceTag({ id: 'a', title: 'A', position: at, icon: 'skull' }), SpaceTagError);
});

test('a label opens a card only when it has more to say', () => {
  assert.equal(opensCard({ id: 'a', title: 'Kitchen', position: at, kind: 'label' }), false);
  assert.equal(opensCard({ id: 'a', title: 'Kitchen', position: at, kind: 'label', description: 'Renovated in 2021' }), true);
  assert.equal(opensCard({ id: 'a', title: 'Boiler', position: at }), true);
});

test('media must be https or the capture’s own files', () => {
  assert.equal(mediaAddress('https://example.com/a.jpg'), 'https://example.com/a.jpg');
  assert.equal(mediaAddress('/datasets/matterport/x/tag.jpg'), '/datasets/matterport/x/tag.jpg');
  assert.equal(mediaAddress('/datasets/../secret'), undefined);
  assert.equal(mediaAddress('http://example.com/a.jpg'), undefined);
  assert.equal(mediaAddress('javascript:alert(1)'), undefined);
  assert.throws(() => parseSpaceTag({ id: 'a', title: 'A', position: at, media: { type: 'image', url: 'http://example.com/a.jpg' } }), SpaceTagError);
  assert.equal(parseSpaceTag({ id: 'a', title: 'A', position: at, media: { type: 'link', url: '  ' } }).media, undefined);
});

test('a list refuses repeated IDs and too many tags; a capture’s unreadable tags are skipped', () => {
  assert.throws(() => parseSpaceTags([{ id: 'a', title: 'A', position: at }, { id: 'a', title: 'B', position: at }]), SpaceTagError);
  assert.throws(() => parseSpaceTags(Array.from({ length: tagLimits.tags + 1 }, (_, index) => ({ id: `t${index}`, title: 'T', position: at }))), SpaceTagError);
  assert.deepEqual(readableTags([{ id: 'a', title: 'A', position: at }, { id: 'b', position: at }, { id: 'a', title: 'Again', position: at }]).map(tag => tag.id), ['a']);
});

test('addresses in text become links, without their closing punctuation', () => {
  assert.deepEqual(textRuns('See https://example.com/page. Then (https://example.com/a_(b)).'), [
    { text: 'See ' }, { text: 'https://example.com/page', href: 'https://example.com/page' }, { text: '. Then (' },
    { text: 'https://example.com/a_(b)', href: 'https://example.com/a_(b)' }, { text: ').' }
  ]);
});

test('videos play from YouTube, Vimeo or a file; other addresses link out', () => {
  assert.deepEqual(videoPlayer('https://youtu.be/dQw4w9WgXcQ'), { kind: 'frame', src: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ' });
  assert.deepEqual(videoPlayer('https://vimeo.com/123456'), { kind: 'frame', src: 'https://player.vimeo.com/video/123456' });
  assert.equal(videoPlayer('https://example.com/clip.mp4')?.kind, 'file');
  assert.equal(videoPlayer('https://example.com/watch'), null);
});

test('ink is dark on light colors and white on the rest; new IDs never repeat', () => {
  assert.equal(tagInk('#ffffff'), '#111111');
  assert.equal(tagInk('#f7c948'), '#111111');
  assert.equal(tagInk('#0098db'), '#ffffff');
  const taken = new Set(['tag-a']);
  for (let index = 0; index < 50; index++) { const id = newTagId(taken); assert.ok(!taken.has(id)); taken.add(id); }
});

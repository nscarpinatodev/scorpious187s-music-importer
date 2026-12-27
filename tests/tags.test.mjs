import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readTags } from '../scripts/tags.js';

const fixture = async name => new Blob([await readFile(new URL(`fixtures/${name}`, import.meta.url))]);
const bytes = (...parts) => new Blob(parts.map(p => typeof p === 'string' ? Uint8Array.from(p, c => c.charCodeAt(0)) : Uint8Array.from(p)));
const pad = n => new Uint8Array(n);
const size = n => [n >> 21 & 127, n >> 14 & 127, n >> 7 & 127, n & 127];

const credits = { artist: 'Zo\u00eb & Co', album: 'Test', copyright: 'CC BY 4.0' };

test('reads files written by ffmpeg in every format', async () => {
  for (const name of ['v23.mp3', 'v24.mp3', 't.flac', 't.ogg', 't.opus', 't.m4a']) {
    assert.deepEqual(await readTags(await fixture(name)), { title: '\u00d1ight_Watch', track: 7, disc: 2, ...credits }, name);
  }
  assert.deepEqual(await readTags(await fixture('t.wav')), { title: '\u00d1ight_Watch', track: 7, ...credits });
});

test('nothing stored, or not audio at all', async () => {
  assert.deepEqual(await readTags(await fixture('none.mp3')), {});
  assert.deepEqual(await readTags(new Blob([])), {});
  assert.deepEqual(await readTags(bytes('hello')), {});
});

test('damaged files never fail or hang', async () => {
  for (const name of ['v23.mp3', 'v24.mp3', 't.flac', 't.ogg', 't.opus', 't.m4a', 't.wav']) {
    const whole = new Uint8Array(await (await fixture(name)).arrayBuffer());
    for (let cut = 0; cut < whole.length; cut += 7) {
      assert.equal(typeof await readTags(new Blob([whole.subarray(0, cut)])), 'object');
      const broken = whole.slice();
      broken[cut] = 255;
      assert.equal(typeof await readTags(new Blob([broken])), 'object');
    }
  }
});

test('a title after a large picture', async () => {
  const picture = 300000;
  const total = 10 + picture + 10 + 6;
  const tags = await readTags(bytes('ID3', [3, 0, 0], size(total), 'APIC', [0, 4, 0x93, 0xe0, 0, 0], pad(picture), 'TIT2', [0, 0, 0, 6, 0, 0], [0], 'Later'));
  assert.deepEqual(tags, { title: 'Later' });
});

test('old ID3 2.2 frames', async () => {
  assert.deepEqual(await readTags(bytes('ID3', [2, 0, 0], size(19), 'TT2', [0, 0, 4, 0], 'Old', 'TRK', [0, 0, 3, 0], '4/')), { title: 'Old', track: 4 });
});

test('unsynchronised ID3 2.3', async () => {
  // UTF-16 "Hi", with the zero that unsynchronisation adds inside the byte order mark.
  const frame = [0, 0, 0, 7, 0, 0, 1, 0xff, 0, 0xfe, 0x48, 0, 0x69, 0];
  assert.deepEqual(await readTags(bytes('ID3', [3, 0, 0x80], size(4 + frame.length), 'TIT2', frame)), { title: 'Hi' });
});

test('empty titles and zero track numbers are ignored', async () => {
  assert.deepEqual(await readTags(bytes('ID3', [3, 0, 0], size(26), 'TIT2', [0, 0, 0, 3, 0, 0, 0, 32, 32], 'TRCK', [0, 0, 0, 2, 0, 0, 0], '0')), {});
});

test('several artists, and license links', async () => {
  const frame = (id, text, flag = [0]) => [id, [0, 0, 0, text.length + flag.length, 0, 0], flag, text];
  const frames = [...frame('TPE1', 'Ann\0Bo'), ...frame('WCOP', 'https://example.com/by', [])];
  const length = frames.reduce((n, part) => n + part.length, 0);
  assert.deepEqual(await readTags(bytes('ID3', [4, 0, 0], size(length), ...frames)), { artist: 'Ann, Bo', license: 'https://example.com/by' });

  const comments = ['ARTIST=Ann', 'artist=Bo', 'LICENSE=CC0', 'ALBUM='];
  const le = n => [n & 255, n >> 8, 0, 0];
  const body = [le(0), le(comments.length), ...comments.flatMap(c => [le(c.length), c])];
  const total = body.reduce((n, part) => n + part.length, 0);
  assert.deepEqual(await readTags(bytes('fLaC', [0x84, 0, 0, total], ...body)), { artist: 'Ann, Bo', license: 'CC0' });
});

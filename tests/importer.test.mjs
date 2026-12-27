import test from 'node:test';
import assert from 'node:assert/strict';
import { ImportJob } from '../scripts/importer.js';
import { markExisting } from '../scripts/files.js';

/** A tiny stand-in for the server and the world. */
function world({ files = [], sounds = [], fail = {} } = {}) {
  const w = { uploads: [], playlists: new Map(), reports: [], opened: [], fail, files: new Set(files) };
  const add = (id, name, list = []) => {
    const map = new Map(list.map(s => [s.id, s]));
    const playlist = { id, name, sounds: { has: k => map.has(k), get size() { return map.size; }, map, [Symbol.iterator]: () => map.values() } };
    w.playlists.set(id, playlist);
    return playlist;
  };
  add('p1', 'Tavern', sounds);
  let next = 0;
  let made = 0;
  w.io = {
    async ensureFolder(folder) {
      w.opened.push(folder);
      if (fail.folder?.(folder)) throw new Error('no');
      return [...w.files].filter(p => p.slice(0, p.lastIndexOf('/')) === folder);
    },
    async upload(folder, file, name) {
      if (fail.upload?.(name)) throw new Error('no');
      w.uploads.push(name);
      const path = `${folder}/${encodeURIComponent(name)}`;
      w.files.add(path);
      return path;
    },
    soundDefaults: ({ type }) => type === 'ambience' ? { repeat: true } : undefined, // see io.js
    getPlaylist: id => w.playlists.get(id),
    createPlaylist: async ({ newName, parent }) => Object.assign(add(`new${++made}`, newName), { parent }),
    deletePlaylist: async p => w.playlists.delete(p.id),
    deleteSounds: async (p, ids) => ids.forEach(id => p.sounds.map.delete(id)),
    async createSound(p, data) {
      if (fail.sound?.(data)) throw new Error('no');
      const id = `s${++next}`;
      p.sounds.map.set(id, { id, ...data });
      return id;
    },
    report: m => w.reports.push(m),
  };
  w.sounds = id => [...w.playlists.get(id).sounds];
  return w;
}
const track = (fileName, extra) => ({ fileName, name: fileName.replace(/\.\w+$/, ''), file: {}, ...extra });
const job = (w, tracks, target = { playlistId: 'p1' }) => new ImportJob({ tracks: tracks.map(t => Object.assign(t, { target: t.target ?? target, folder: t.folder ?? 'music' })), io: w.io });
const statuses = j => j.tracks.map(t => t.status);

test('uploads and adds in order, after what is already there', async () => {
  const w = world({ sounds: [{ id: 'old', sort: 500 }] });
  const j = job(w, [track('b.mp3'), track('a.mp3')]);
  await j.start();
  assert.deepEqual(statuses(j), ['added', 'added']);
  assert.deepEqual(w.sounds('p1').map(s => [s.name, s.sort]), [[undefined, 500], ['b', 100500], ['a', 200500]]);
  assert.ok(!('volume' in w.sounds('p1')[1]), 'volume is left to Foundry');
});

test('each choice for a file that is already there', async () => {
  for (const [choice, uploads, path] of [
    ['reuse', [], 'music/Song.mp3'], ['both', ['song (2).mp3'], 'music/song%20(2).mp3'], ['replace', ['Song.mp3'], 'music/Song.mp3'],
  ]) {
    const w = world({ files: ['music/Song.mp3'] });
    const t = track('song.mp3', { choice });
    markExisting([t], [...w.files]);
    await job(w, [t]).start();
    assert.deepEqual(w.uploads, uploads, choice);
    assert.equal(w.sounds('p1')[0].path, path, choice);
  }
});

test('never overwrites a file the user was not asked about', async () => {
  const w = world();
  const j = job(w, [track('x.mp3', { choice: 'replace' }), track('X.mp3', { choice: 'replace' })]);
  w.files.add('music/x.mp3'); // appears after the review
  await j.start();
  assert.deepEqual(w.uploads, ['x (2).mp3', 'X (3).mp3']);
});

test('one failure does not stop the rest, and retry keeps the order', async () => {
  const w = world({ fail: { upload: n => n === 'b.mp3' } });
  const j = job(w, [track('a.mp3'), track('b.mp3'), track('c.mp3')]);
  await j.start();
  assert.deepEqual(statuses(j), ['added', 'failed', 'added']);
  w.fail.upload = null;
  await j.retry();
  assert.deepEqual(statuses(j), ['added', 'added', 'added']);
  assert.deepEqual(w.sounds('p1').sort((a, b) => a.sort - b.sort).map(s => s.name), ['a', 'b', 'c']);
  assert.deepEqual(w.uploads, ['a.mp3', 'c.mp3', 'b.mp3']);
});

test('retry does not upload again when only adding the track failed', async () => {
  const w = world({ fail: { sound: () => true } });
  const j = job(w, [track('a.mp3')]);
  await j.start();
  assert.deepEqual(statuses(j), ['failed']);
  w.fail.sound = null;
  await j.retry();
  assert.deepEqual([statuses(j), w.uploads], [['added'], ['a.mp3']]);
});

test('stop finishes the current file; the rest can be resumed', async () => {
  const w = world();
  const j = job(w, [track('a.mp3'), track('b.mp3')]);
  j.onChange = () => { if (j.tracks[0].status === 'uploading' && !j.stopping) j.stop(); };
  await j.start();
  assert.deepEqual(statuses(j), ['added', 'stopped']);
  j.onChange = null;
  await j.retry();
  assert.deepEqual(statuses(j), ['added', 'added']);
});

test('a new playlist is only made once a file has arrived, and undo removes it', async () => {
  const w = world({ fail: { upload: () => true } });
  const j = job(w, [track('a.mp3')], { newName: 'Fresh' });
  await j.start();
  assert.equal(w.playlists.size, 1);
  w.fail.upload = null;
  await j.retry();
  assert.equal(w.playlists.get('new1').name, 'Fresh');
  await j.undo();
  assert.equal(w.playlists.has('new1'), false);
});

test('undo leaves other tracks alone', async () => {
  const w = world({ sounds: [{ id: 'old', sort: 0 }] });
  const j = job(w, [track('a.mp3')]);
  await j.start();
  await j.undo();
  assert.deepEqual(w.sounds('p1').map(s => s.id), ['old']);

  const j2 = job(w, [track('b.mp3')], { newName: 'N' });
  await j2.start();
  w.playlists.get('new1').sounds.map.set('mine', { id: 'mine' });
  await j2.undo();
  assert.deepEqual(w.sounds('new1').map(s => s.id), ['mine'], 'a playlist someone added to is kept');
});

test('a folder that cannot be opened fails everything without uploading', async () => {
  const w = world({ fail: { folder: () => true } });
  const j = job(w, [track('a.mp3'), track('b.mp3')]);
  await j.start();
  assert.deepEqual([statuses(j), j.folderFailed, w.uploads.length], [['failed', 'failed'], 'music', 0]);
});

test('two imports at once take turns', async () => {
  const w = world();
  await Promise.all([job(w, [track('a.mp3')]).start(), job(w, [track('a.mp3')]).start()]);
  assert.deepEqual(w.uploads, ['a.mp3', 'a (2).mp3']);
});

test('several playlists in one import, each with its own folder', async () => {
  const w = world({ fail: { upload: n => n === 'lost.mp3' } });
  const [tavern, battle, empty] = [{ newName: 'Tavern' }, { newName: 'Battle', parent: 'f1' }, { newName: 'Empty' }];
  const j = job(w, [
    track('a.mp3', { target: tavern, folder: 'music/tavern' }), track('b.mp3', { target: tavern, folder: 'music/tavern' }),
    track('a.mp3', { target: battle, folder: 'music/battle' }), track('lost.mp3', { target: empty, folder: 'music/empty' }),
  ]);
  await j.start();
  assert.deepEqual(statuses(j), ['added', 'added', 'added', 'failed']);
  assert.deepEqual([...w.playlists.values()].map(p => [p.name, p.parent, p.sounds.size]), [['Tavern', undefined, 0], ['Tavern', undefined, 2], ['Battle', 'f1', 1]]);
  assert.deepEqual(w.uploads, ['a.mp3', 'b.mp3', 'a.mp3'], 'the same name in two folders is not a duplicate');
  assert.deepEqual(w.opened, ['music/tavern', 'music/battle', 'music/empty'], 'each folder is opened once');
  assert.deepEqual(j.filled.map(t => j.playlistName(t)), ['Tavern', 'Battle']);
  await j.undo();
  assert.deepEqual([...w.playlists.keys()], ['p1']);
});

test('one bad folder does not stop the others', async () => {
  const w = world({ fail: { folder: f => f === 'music/bad' } });
  const j = job(w, [track('a.mp3', { folder: 'music/bad' }), track('b.mp3', { folder: 'music/bad' }), track('c.mp3')]);
  await j.start();
  assert.deepEqual([statuses(j), j.folderFailed, w.opened], [['failed', 'failed', 'added'], 'music/bad', ['music/bad', 'music']]);
  w.fail.folder = null;
  await j.retry();
  assert.deepEqual([statuses(j), j.folderFailed], [['added', 'added', 'added'], null]);
});

test('a song in another playlist is used without uploading or opening the folder', async () => {
  const w = world({ files: ['music/other/a.mp3'] });
  const tracks = [track('a.mp3', { elsewhere: { path: 'music/other/a.mp3' }, choice: 'reuse' }), track('b.mp3', { elsewhere: { path: 'music/other/b.mp3' }, choice: 'both' })];
  await job(w, tracks).start();
  assert.deepEqual(w.sounds('p1').map(s => s.path), ['music/other/a.mp3', 'music/b.mp3']);
  assert.deepEqual([w.uploads, tracks.map(t => !!t.uploaded)], [['b.mp3'], [false, true]]);
});

test('a song listed twice is uploaded once, even if the first one fails', async () => {
  const w = world();
  const pair = () => { const a = track('a.mp3', { folder: 'music/x' }); return [a, track('a.mp3', { folder: 'music/y', elsewhere: { twin: a }, choice: 'reuse' })]; };
  await job(w, pair()).start();
  assert.deepEqual([w.uploads.length, w.sounds('p1').map(s => s.path)], [1, ['music/x/a.mp3', 'music/x/a.mp3']]);
  const w2 = world({ fail: { folder: f => f === 'music/x' } });
  const j = job(w2, pair());
  await j.start();
  assert.deepEqual([statuses(j), w2.sounds('p1').map(s => s.path)], [['failed', 'added'], ['music/y/a.mp3']]);
});

test('files on the server are only added', async () => {
  const w = world();
  await job(w, [track('a.mp3', { path: 'music/a.mp3' })]).start();
  assert.deepEqual([w.uploads, w.opened, w.sounds('p1')[0].path], [[], [], 'music/a.mp3']);
});

test('descriptions, and fields that suit the playlist unless the user set them', async () => {
  const w = world();
  await job(w, [track('a.mp3', { description: '<p>x</p>' }), track('b.mp3', { description: '' })], { newName: 'N', type: 'ambience' }).start();
  await job(w, [track('c.mp3')]).start();
  const j = job(w, [track('d.mp3')], { newName: 'Once', type: 'ambience' });
  j.options = { repeat: false };
  await j.start();
  assert.deepEqual(w.sounds('new1').map(s => [s.description, s.repeat]), [['<p>x</p>', true], [undefined, true]]);
  assert.ok(!('repeat' in w.sounds('p1')[0]));
  assert.equal(w.sounds('new2')[0].repeat, false);
});

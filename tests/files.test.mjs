import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../scripts/files.js';

test('track names', () => {
  for (const [file, name] of [
    ['01 - last_call_at_the_gryphon.mp3', 'last call at the gryphon'],
    ['01. Song.ogg', 'Song'], ['3. Song.ogg', 'Song'], ['07 Song.ogg', 'Song'], ['1-04 Song.flac', 'Song'],
    ['12_song.ogg', 'song'], ['99 Problems.mp3', '99 Problems'], ['1999.mp3', '1999'], ['7-Eleven Blues.mp3', '7-Eleven Blues'],
    ['01.mp3', '01'], ['Mr. Blue.v2.mp3', 'Mr. Blue.v2'], ['  spaced   out .mp3', 'spaced out'], ['__.mp3', '__'],
  ]) assert.equal(F.trackName(file), name, file);
  assert.equal(F.trackName('01 - a_b.mp3', { stripNumbers: false, underscores: false }), '01 - a_b');
});

test('safe file names', () => {
  for (const [a, b] of [
    ['50% off #1?.MP3', '50_ off _1_.mp3'], ['a/b\\c:d.ogg', 'a_b_c_d.ogg'], ['CON.mp3', '_CON.mp3'],
    ['...mp3', 'track.mp3'], ["Rock & Roll's (Live).mp3", "Rock & Roll's (Live).mp3"], ['Cafe\u0301.mp3', 'Caf\u00e9.mp3'],
  ]) assert.equal(F.safeFileName(a), b, a);
  assert.ok(F.safeFileName('x'.repeat(400) + '.mp3').length < 160);
});

test('unique names', () => {
  const taken = new Set(['a.mp3', 'a (2).mp3']);
  assert.equal(F.uniqueName('a.mp3', n => taken.has(n)), 'a (3).mp3');
  assert.equal(F.uniqueName('b.mp3', n => taken.has(n)), 'b.mp3');
  assert.equal(F.uniqueName('Imported Music', n => n === 'Imported Music'), 'Imported Music (2)');
});

test('folders', () => {
  assert.equal(F.folderName("Dragon's Lair: Phase 2!"), 'dragons-lair-phase-2');
  assert.equal(F.folderName('\u6226\u95d8\u97f3\u697d'), '\u6226\u95d8\u97f3\u697d');
  assert.equal(F.folderName('!!!'), 'playlist');
  assert.equal(F.folderName('Con'), '_con');
  assert.equal(F.normalizeFolder('/music\\my%20songs//x/'), 'music/my songs/x');
  for (const [p, why] of [['', 'Empty'], ['modules/x', 'Package'], ['Systems', 'Package'], ['a/../b', 'Characters'],
    ['https:/x/y', 'Remote'], ['a%b', 'Characters'], ['music/modules', null], ['worlds/w/music', null]]) {
    assert.equal(F.folderProblem(p), why, p);
  }
  assert.equal(F.defaultFolder({ folder: 'music', subfolders: 'playlist' }, 'Boss Battles'), 'music/boss-battles');
  assert.equal(F.defaultFolder({ folder: 'music', subfolders: 'none' }, 'Boss Battles'), 'music');
});

test('drop decisions', () => {
  const canUse = id => ['new', 'p1'].includes(id);
  const go = o => F.decideDrop({ onDrop: 'review', outside: 'ask', canUse, ...o });
  assert.deepEqual(go({ playlistId: 'p1' }), { destination: 'p1', review: true });
  assert.deepEqual(go({ playlistId: 'p1', shift: true }), { destination: 'p1', review: false });
  assert.deepEqual(go({ playlistId: 'p1', onDrop: 'now' }), { destination: 'p1', review: false });
  assert.deepEqual(go({ playlistId: 'p1', onDrop: 'now', shift: true }), { destination: 'p1', review: true });
  assert.deepEqual(go({ shift: true }), { destination: '', review: true }, 'nowhere to put it: must ask');
  assert.deepEqual(go({ shift: true, outside: 'new' }), { destination: 'new', review: false });
  assert.deepEqual(go({ shift: true, outside: 'deleted' }), { destination: '', review: true });
  assert.deepEqual(go({ shift: true, playlists: 1 }), { destination: 'new', review: false });
  assert.deepEqual(go({ playlists: 3 }), { destination: 'each', review: true });
  assert.deepEqual(go({ playlists: 3, playlistId: 'p1' }).destination, 'p1', 'a folder dropped on a playlist goes into it');
  assert.deepEqual(go({ playlists: 3, outside: 'p1' }).destination, 'each', 'folders come before the setting for loose files');
  assert.deepEqual(go({ inFolder: true }).destination, 'new');
  assert.deepEqual(go({ playlists: 3, canUse: id => id === 'p1' }).destination, '', 'cannot create playlists');
});

test('existing files are matched despite case and encoding', () => {
  const tracks = [{ fileName: 'My Song.MP3' }, { fileName: 'other.mp3' }, { fileName: '50%.mp3' }];
  F.markExisting(tracks, ['music/my%20song.mp3', 'music/50_.mp3']);
  assert.deepEqual(tracks.map(t => t.existing), ['music/my%20song.mp3', null, 'music/50_.mp3']);
  F.markExisting(tracks, []);
  assert.ok(tracks.every(t => t.existing === null));
});

test('dropped folders become playlists, except the discs of an album', () => {
  for (const [dir, expected] of [['', ''], ['Tavern', 'Tavern'], ['Music/Tavern', 'Music/Tavern'], ['Album/Disc 1', 'Album'],
    ['Album/CD2', 'Album'], ['Disc 1', 'Disc 1'], ['Album/Discovery', 'Album/Discovery'], ['Album/Side B', 'Album']]) {
    assert.equal(F.playlistDir(dir), expected, dir);
  }
});

test('where each file is uploaded', () => {
  const at = (subfolders, o) => F.trackFolder('music', { subfolders, ...o });
  assert.equal(at('playlist', { playlist: 'Boss Battles', dir: 'X' }), 'music/boss-battles');
  assert.equal(at('playlist', { dir: 'X' }), 'music', 'the window already shows the playlist folder');
  assert.equal(at('none', { playlist: 'Boss', dir: 'X' }), 'music');
  assert.equal(at('dropped', { playlist: 'Boss', dir: 'OST: Vol. 2/Disc 1.' }), 'music/OST_ Vol. 2/Disc 1');
  assert.equal(at('dropped', {}), 'music');
  assert.equal(F.folderProblem(at('dropped', { dir: '.../a%b' })), null);
});

test('new tracks are ordered by folder, then stored numbers when all have one', () => {
  const t = (fileName, dir, track, disc) => ({ fileName, dir, tags: { track, disc } });
  const names = list => F.sortTracks(list).map(x => x.fileName);
  assert.deepEqual(names([t('10 x'), t('2 x'), t('1 x')]), ['1 x', '2 x', '10 x']);
  assert.deepEqual(names([t('a', 'A', 3), t('b', 'A', 1), t('c', 'A', 2)]), ['b', 'c', 'a']);
  assert.deepEqual(names([t('a', 'A', 3), t('b', 'A', 1), t('c', 'A')]), ['a', 'b', 'c'], 'one has no number');
  assert.deepEqual(names([t('b', 'A', 1), t('a', 'A', 1)]), ['a', 'b'], 'the same number twice');
  assert.deepEqual(names([t('a', 'A/Disc 2', 1, 2), t('b', 'A/Disc 1', 1, 1), t('c', 'A/Disc 1', 2, 1)]), ['b', 'c', 'a']);
  assert.deepEqual(names([t('a', 'A/Disc 2', 1), t('b', 'A/Disc 1', 1)]), ['b', 'a'], 'discs without disc numbers');
  assert.deepEqual(names([t('z', 'B'), t('y', 'A'), t('x')]), ['x', 'y', 'z']);
});

test('what happens to a file that was found', () => {
  const settle = (track, setting) => { F.settleChoice(track, setting); return track.choice; };
  assert.equal(settle({}, 'reuse'), undefined);
  assert.equal(settle({ existing: 'x' }, 'replace'), 'replace');
  assert.equal(settle({ existing: 'x' }, 'reuse'), 'reuse');
  assert.equal(settle({ existing: 'x', differs: true }, 'reuse'), 'both', 'never another song in its place');
  assert.equal(settle({ existing: 'x', differs: true, picked: 'reuse' }, 'reuse'), 'reuse', 'unless picked');
  for (const [setting, choice] of [['reuse', 'reuse'], ['both', 'both'], ['replace', 'reuse'], ['skip', 'reuse']]) {
    assert.equal(settle({ elsewhere: { path: 'x' } }, setting), choice, setting);
  }
  assert.equal(settle({ elsewhere: { path: 'x' }, picked: 'replace' }, 'reuse'), 'reuse', 'picked for a file in the folder');
});

test('finds songs behind other playlists by name and size', async () => {
  const sizes = { 'music/a/Song.mp3': 10, 'music/a/other%20(2).mp3': 20, 'music/a/renamed.mp3': 30, 'modules/m/pack.mp3': 40, 'music/b/gone.mp3': null, 'music/b/same.mp3': 61 };
  const asked = [];
  const sizeOf = async path => { asked.push(path); return sizes[path]; };
  const library = Object.keys(sizes).map(path => ({ path, name: path.includes('renamed') ? 'Night Watch' : '', playlist: 'P' }));
  library.push({ path: 'https://example.com/web.mp3', name: 'web', playlist: 'P' }, { path: null, name: 'none', playlist: 'P' });
  const t = (fileName, size, extra) => ({ fileName, name: fileName.replace(/\.\w+$/, ''), size, on: true, ...extra });
  const tracks = [t('song.MP3', 10), t('other.mp3', 20), t('07 nw.mp3', 30, { name: 'Night Watch' }), t('pack.mp3', 40), t('gone.mp3', 5),
    t('same.mp3', 60), t('web.mp3', 1), t('new.mp3', 9), t('same.mp3', 60), t('Song.mp3', 11, { existing: 'music/a/Song.mp3' }), t('x.mid', 10, { blocked: true })];
  const found = await F.findSongs(tracks, library, sizeOf);
  assert.deepEqual(found.map(f => f.elsewhere?.path ?? null), ['music/a/Song.mp3', 'music/a/other%20(2).mp3', 'music/a/renamed.mp3', ...Array(8).fill(null)]);
  assert.equal(found[8].elsewhere.twin, tracks[5], 'the same song twice in one import');
  assert.deepEqual(found.map(f => f.differs), [...Array(9).fill(false), true, false]);
  assert.ok(!asked.some(p => /^(modules|https)/.test(p)));
});

test('a song listed twice only counts while the first is selected', () => {
  const first = { on: true };
  const second = { on: true, elsewhere: { twin: first }, choice: 'reuse' };
  assert.deepEqual([F.foundIn(second), F.needsUpload(second)], ['list', false]);
  first.on = false;
  assert.deepEqual([F.foundIn(second), F.needsUpload(second)], [null, true]);
  assert.equal(F.isSelected({ on: true, elsewhere: { path: 'x' }, choice: 'skip' }), false);
  assert.equal(F.needsUpload({ path: 'x' }), false);
});

test('paths', () => {
  assert.equal(F.pathKey('Music/My%20Song.mp3'), F.pathKey('music/my song.mp3'));
  assert.equal(F.folderOf('music/my%20songs/a.mp3'), 'music/my songs');
  assert.equal(F.folderProblem('modules/x', { reading: true }), null);
  assert.equal(F.folderProblem('https://x/y', { reading: true }), 'Remote');
});

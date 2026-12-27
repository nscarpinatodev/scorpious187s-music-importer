/**
 * File names, folders and import decisions. Nothing here touches Foundry or
 * the page, so it can be tested in Node.
 */

/** The last part of a path, decoded: Foundry returns paths URL-encoded. */
export function baseName(path) {
  return decode(String(path).split('/').pop());
}

function decode(text) {
  try { return decodeURIComponent(text); } catch { return text; }
}

export function extension(name) {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

function stem(name) {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

/** Do something with every item, a few at a time. */
export async function pool(items, size, work) {
  const waiting = [...items].reverse();
  const next = async () => { while (waiting.length) await work(waiting.pop()); };
  await Promise.all(Array.from({ length: size }, next));
}

/** Two names with the same key are the same file on a Windows or Mac server. */
export function nameKey(name) {
  return name.normalize('NFC').toLowerCase();
}

/** Two paths with the same key are the same file, whether or not they are URL-encoded. */
export function pathKey(path) {
  return nameKey(decode(String(path)));
}

export function folderOf(path) {
  return decode(String(path)).split('/').slice(0, -1).join('/');
}

/* -------------------------------------------- */
/*  Names                                       */
/* -------------------------------------------- */

/**
 * "01 - ", "01.", "3. ", "1-04 " and "07 ". A bare number is only taken for a
 * track number when it starts with a zero, so "99 Problems" is left alone.
 */
const TRACK_NUMBER = /^(?:\d-\d{2}[\s._-]+|\d{2,3}\s*[-._)]+\s*|\d\s*[.)]\s+|\d\s+-\s+|0\d{1,2}\s+)/;

/** A readable track name from a file name. */
export function trackName(fileName, { stripNumbers = true, underscores = true } = {}) {
  const original = stem(fileName).trim();
  let name = original;
  if (stripNumbers) name = name.replace(TRACK_NUMBER, '');
  if (underscores) name = name.replace(/_/g, ' ');
  name = name.replace(/\s+/g, ' ').trim();
  return name || original || fileName;
}

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/i;

/** One part of a path that every server can store and every browser can request. */
function safePart(text, fallback) {
  const name = text.normalize('NFC')
    .replace(/[<>:"/\\|?*#%\u0000-\u001f]/g, '_')
    .replace(/^[\s.]+|[\s.]+$/g, '')
    .slice(0, 150)
    .replace(/[\s.]+$/, '');
  return RESERVED.test(name) ? `_${name}` : name || fallback;
}

export function safeFileName(fileName) {
  const ext = extension(fileName);
  const name = safePart(stem(fileName), 'track');
  return ext ? `${name}.${ext}` : name;
}

/** "Song.mp3" -> "Song (2).mp3", skipping names for which `isTaken` is true. */
export function uniqueName(name, isTaken) {
  if (!isTaken(name)) return name;
  const ext = extension(name);
  const base = ext ? stem(name) : name;
  for (let n = 2; ; n++) {
    const next = `${base} (${n})${ext ? `.${ext}` : ''}`;
    if (!isTaken(next)) return next;
  }
}

/* -------------------------------------------- */
/*  Folders                                     */
/* -------------------------------------------- */

/** A playlist's name as a folder name: "Tavern Nights!" -> "tavern-nights". */
export function folderName(playlistName) {
  const name = String(playlistName).normalize('NFC').toLowerCase()
    .replace(/['\u2019]/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  if (!name) return 'playlist';
  return RESERVED.test(name) ? `_${name}` : name;
}

export function normalizeFolder(path) {
  return decode(String(path ?? '')).replace(/\\/g, '/').split('/').map(p => p.trim()).filter(Boolean).join('/');
}

/**
 * Why files cannot go in a folder: a key under SMI.FolderError, or null.
 * Expects a normalized path. Reading from a module's or system's folder is harmless.
 */
export function folderProblem(path, { reading = false } = {}) {
  if (!path) return 'Empty';
  if (/^(https?|s3):/i.test(path)) return 'Remote';
  const parts = path.split('/');
  if (parts.some(p => /^\.+$/.test(p) || /[<>:"|?*#%\u0000-\u001f]/.test(p))) return 'Characters';
  if (!reading && /^(modules|systems)$/i.test(parts[0])) return 'Package';
  return null;
}

/** The folder the window shows unless the user picks another. */
export function defaultFolder({ folder, subfolders }, playlistName) {
  return subfolders === 'playlist' && playlistName ? `${folder}/${folderName(playlistName)}` : folder;
}

/**
 * Where one track's file goes.
 * @param {string} folder           The folder shown in the window.
 * @param {object} data
 * @param {string} data.subfolders  The "Sort into subfolders" setting.
 * @param {string} [data.playlist]  The track's playlist, when the import makes several.
 * @param {string} [data.dir]       The folder the file was dropped in.
 */
export function trackFolder(folder, { subfolders, playlist, dir }) {
  if (subfolders === 'dropped' && dir) return [folder, ...dir.split('/').map(part => safePart(part, 'folder'))].join('/');
  if (subfolders === 'playlist' && playlist) return `${folder}/${folderName(playlist)}`;
  return folder;
}

/** "Disc 1", "CD2" and "Side A" are parts of an album, not playlists of their own. */
const DISC = /^(disc|disk|cd|side)[\s._-]*(\d{1,2}|[a-d])$/i;

/** The dropped folder that a file's playlist is made from, or '' for a loose file. */
export function playlistDir(dir) {
  const parts = dir.split('/');
  while (parts.length > 1 && DISC.test(parts.at(-1))) parts.pop();
  return parts.join('/');
}

const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true });

/**
 * Put newly added tracks in order: by dropped folder, then by the disc and track
 * numbers stored in the files. Numbers only count if every file in the folder has
 * its own, since a mix would order some tracks and scatter the rest.
 */
export function sortTracks(tracks) {
  const groups = Map.groupBy(tracks, track => playlistDir(track.dir ?? ''));
  return [...groups.keys()].sort(natural).flatMap(key => {
    const group = groups.get(key);
    const number = ({ tags }) => ((tags?.disc ?? 1) * 10000) + tags?.track;
    const numbered = group.every(t => t.tags?.track) && new Set(group.map(number)).size === group.length;
    const byFile = (a, b) => natural(a.dir ?? '', b.dir ?? '') || natural(a.fileName, b.fileName);
    return group.sort(numbered ? (a, b) => number(a) - number(b) : byFile);
  });
}

/* -------------------------------------------- */
/*  Decisions                                   */
/* -------------------------------------------- */

/**
 * What a drop leads to.
 * @param {object} drop
 * @param {string} [drop.playlistId]  The playlist under the pointer.
 * @param {boolean} [drop.inFolder]   Whether a folder of playlists was under it.
 * @param {number} [drop.playlists]   How many playlists dropped folders would make.
 * @returns {{destination: string, review: boolean}} The destination is a playlist
 *   id, 'new', 'each' for a new playlist per dropped folder, or '' when the user
 *   still has to choose, which forces a review.
 */
export function decideDrop({ playlistId, inFolder, playlists = 0, shift, onDrop, outside, canUse }) {
  let destination = playlistId ?? '';
  if (!destination && (inFolder || playlists) && canUse('new')) destination = playlists > 1 ? 'each' : 'new';
  if (!destination && outside !== 'ask' && canUse(outside)) destination = outside;
  const review = (onDrop !== 'now') !== !!shift;
  return { destination, review: review || !destination };
}

/** Will this track be imported? */
export function isSelected(track) {
  return track.on && !track.blocked && !(foundIn(track) && track.choice === 'skip');
}

/* -------------------------------------------- */
/*  Files that are already there                */
/* -------------------------------------------- */

/** What can be done about a file, by where it was found. */
export const CHOICES = {
  folder: ['reuse', 'both', 'replace', 'skip'],
  playlist: ['reuse', 'both', 'skip'],
  list: ['reuse', 'both', 'skip'],
};

/**
 * Where a track's file was found: in the upload folder, in another playlist, earlier
 * in the same import, or null. An earlier track only counts while it is selected.
 */
export function foundIn({ existing, elsewhere }) {
  if (existing) return 'folder';
  if (elsewhere?.twin) return isSelected(elsewhere.twin) ? 'list' : null;
  return elsewhere ? 'playlist' : null;
}

/** Does this track have a file to send? */
export function needsUpload(track) {
  return !track.path && !(foundIn(track) && track.choice === 'reuse');
}

/** Mark the tracks whose file name is already in the folder. */
export function markExisting(tracks, paths) {
  const byName = new Map(paths.map(p => [nameKey(baseName(p)), p]));
  for (const track of tracks) track.existing = byName.get(nameKey(safeFileName(track.fileName))) ?? null;
}

/** Two songs that share a key may be the same. "Song (2).mp3" is what uniqueName makes of a copy. */
function songKeys(fileName, name) {
  const ext = extension(fileName);
  return [`file:${nameKey(stem(fileName).replace(/ \(\d+\)$/, ''))}.${ext}`, `name:${nameKey(name ?? '')}.${ext}`];
}

/**
 * Compare tracks with the files behind the playlists, and with each other. Files are
 * the same song when the file name or track name matches and so does the exact size.
 * Expects `markExisting` to have run.
 * @param {object[]} tracks
 * @param {{path: string, name: string, playlist: string}[]} library  Tracks in playlists.
 * @param {(path: string) => Promise<number|null>} sizeOf              Null if the file is gone or unknown.
 * @returns {Promise<{differs: boolean, elsewhere: object|null}[]>} For each track: whether
 *   the file in the folder is a different one, and where else the song is, as
 *   `{path, playlist}` or `{twin}` for an earlier track of this import.
 */
export async function findSongs(tracks, library, sizeOf) {
  const index = new Map();
  for (const sound of library) {
    // Not from other sites, or from modules and systems, whose updates can remove them.
    if (!sound.path || folderProblem(folderOf(sound.path))) continue;
    for (const key of songKeys(baseName(sound.path), sound.name)) {
      if (!index.has(key)) index.set(key, new Map());
      index.get(key).set(pathKey(sound.path), sound);
    }
  }
  const found = new Map(tracks.map(track => [track, { differs: false, elsewhere: null }]));
  await pool(tracks.filter(track => !track.blocked), 8, async track => {
    if (track.existing) {
      const size = await sizeOf(track.existing);
      found.get(track).differs = size !== null && size !== track.size;
      return;
    }
    const candidates = new Map(songKeys(safeFileName(track.fileName), track.name).flatMap(key => [...index.get(key) ?? []]));
    for (const { path, playlist } of candidates.values()) {
      if (await sizeOf(path) !== track.size) continue;
      found.get(track).elsewhere = { path, playlist };
      return;
    }
  });
  const first = new Map();
  for (const track of tracks) {
    if (track.blocked) continue;
    const key = `${nameKey(track.fileName)}|${track.size}`;
    if (!first.has(key)) first.set(key, track);
    else if (!track.existing) found.get(track).elsewhere ??= { twin: first.get(key) };
  }
  return tracks.map(track => found.get(track));
}

/**
 * Settle what happens to a track whose file was found: what the user picked for it if
 * that is still possible, or else the setting. A different file with the same name is
 * never used in place of the user's.
 */
export function settleChoice(track, setting) {
  const where = track.existing ? 'folder' : track.elsewhere ? 'playlist' : null;
  if (!where) return;
  const usual = where === 'folder' ? (setting === 'reuse' && track.differs ? 'both' : setting) : setting === 'both' ? 'both' : 'reuse';
  track.choice = CHOICES[where].includes(track.picked) ? track.picked : usual;
}

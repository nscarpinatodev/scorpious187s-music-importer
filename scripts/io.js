import { makeLogger } from './lib.js';
import { MODULE_ID } from './constants.js';

const log = makeLogger(MODULE_ID);

/** Foundry's local user data. Other storage is not supported yet. */
const SOURCE = 'data';

/** The configured class, so that hosts which replace the file picker keep working. */
const picker = () => foundry.applications.apps.FilePicker.implementation;

/** What a new playlist can be. Fades are in milliseconds, and `sound` goes on each of its tracks. */
export const PLAYLIST_TYPES = {
  music: { playlist: { mode: CONST.PLAYLIST_MODES.SEQUENTIAL, channel: 'music', fade: 2000 } },
  shuffle: { playlist: { mode: CONST.PLAYLIST_MODES.SHUFFLE, channel: 'music', fade: 2000 } },
  // Without repeat, each sound would fall silent when it ends.
  ambience: { playlist: { mode: CONST.PLAYLIST_MODES.SIMULTANEOUS, channel: 'environment', fade: 2000 }, sound: { repeat: true } },
  soundboard: { playlist: { mode: CONST.PLAYLIST_MODES.DISABLED, channel: 'environment' } },
};

/** Their names, for a list of choices. */
export const playlistTypes = () => Object.fromEntries(Object.keys(PLAYLIST_TYPES).map(k => [k, game.i18n.localize(`SMI.Type.${k}`)]));

/** How long to wait for the size of a file on the server. */
const SIZE_TIMEOUT = 5000;

/** Everything the importer asks of Foundry. */
export const foundryIO = {

  /** The files in a folder, or none if it does not exist yet. */
  async list(folder) {
    try { return (await picker().browse(SOURCE, folder)).files; }
    catch { return []; }
  },

  /** What is in a folder, or null if it cannot be read. */
  async browse(folder) {
    try {
      const { files, dirs } = await picker().browse(SOURCE, folder);
      return { files, dirs };
    }
    catch { return null; }
  },

  /** A file's size in bytes, or null if it is not there or the server does not say. */
  async sizeOf(path) {
    try {
      const response = await fetch(path, { method: 'HEAD', cache: 'no-cache', signal: AbortSignal.timeout(SIZE_TIMEOUT) });
      const size = response.headers.get('content-length');
      return response.ok && size !== null ? Number(size) : null;
    }
    catch { return null; }
  },

  /** A file on the server, as much like a Blob as reading its tags needs. */
  async remoteFile(path) {
    const size = await foundryIO.sizeOf(path) ?? 0;
    return {
      size,
      slice: (from, to) => ({
        async arrayBuffer() {
          const response = await fetch(path, { headers: { Range: `bytes=${from}-${Math.min(to, size) - 1}` } });
          if (!response.ok) throw new Error(`Could not read ${path}`);
          const data = await response.arrayBuffer();
          return response.status === 206 ? data : data.slice(from, to); // some servers send it all
        },
      }),
    };
  },

  /** Create a folder and its parents if needed, and return its files. */
  async ensureFolder(folder) {
    try { return (await picker().browse(SOURCE, folder)).files; } catch { /* not there yet */ }
    let path = '';
    for (const part of folder.split('/')) {
      path = path ? `${path}/${part}` : part;
      // Fails when the folder exists. If it failed for another reason, browsing will too.
      try { await picker().createDirectory(SOURCE, path); } catch { /* see above */ }
    }
    return (await picker().browse(SOURCE, folder)).files;
  },

  async upload(folder, file, name) {
    const renamed = file.name === name ? file : new File([file], name, { type: file.type });
    const response = await picker().upload(SOURCE, folder, renamed, {}, { notify: false });
    if (!response?.path) throw new Error('The server did not accept the file');
    return response.path;
  },

  getPlaylist: id => game.playlists.get(id),

  /** Sorted by hand, because Foundry's default is by name, which would lose the order of the import. */
  createPlaylist: ({ newName, parent, type }) => foundry.documents.Playlist.implementation.create({
    ...PLAYLIST_TYPES[type]?.playlist,
    name: newName,
    folder: game.folders.has(parent) ? parent : null,
    sorting: CONST.PLAYLIST_SORT_MODES.MANUAL,
  }),

  /**
   * Track fields that suit the playlist: from the type of a new one, or repeat if every
   * track in an existing one repeats, since a new sound would fall silent among them.
   */
  soundDefaults({ type, playlistId, created }) {
    if (!playlistId || created) return PLAYLIST_TYPES[type]?.sound;
    const { sounds } = game.playlists.get(playlistId) ?? {};
    return sounds?.size && sounds.every(s => s.repeat) ? { repeat: true } : undefined;
  },

  deletePlaylist: playlist => playlist.delete(),
  deleteSounds: (playlist, ids) => playlist.deleteEmbeddedDocuments('PlaylistSound', ids),

  async createSound(playlist, data) {
    const [sound] = await playlist.createEmbeddedDocuments('PlaylistSound', [data]);
    if (!sound) throw new Error('Foundry did not create the track');
    return sound.id;
  },

  report: (message, err) => log.error(message, err),
};

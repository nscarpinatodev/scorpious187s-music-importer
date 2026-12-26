import { makeLogger } from './lib.js';
import { MODULE_ID } from './constants.js';

const log = makeLogger(MODULE_ID);

/** Foundry's local user data. Other storage is not supported yet. */
const SOURCE = 'data';

/** The configured class, so that hosts which replace the file picker keep working. */
const picker = () => foundry.applications.apps.FilePicker.implementation;

/** Everything the importer asks of Foundry. */
export const foundryIO = {

  /** The files in a folder, or none if it does not exist yet. */
  async list(folder) {
    try { return (await picker().browse(SOURCE, folder)).files; }
    catch { return []; }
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
  createPlaylist: ({ newName, parent }) => foundry.documents.Playlist.implementation.create({
    name: newName,
    folder: game.folders.has(parent) ? parent : null,
    sorting: CONST.PLAYLIST_SORT_MODES.MANUAL,
  }),

  deletePlaylist: playlist => playlist.delete(),
  deleteSounds: (playlist, ids) => playlist.deleteEmbeddedDocuments('PlaylistSound', ids),

  async createSound(playlist, data) {
    const [sound] = await playlist.createEmbeddedDocuments('PlaylistSound', [data]);
    if (!sound) throw new Error('Foundry did not create the track');
    return sound.id;
  },

  report: (message, err) => log.error(message, err),
};

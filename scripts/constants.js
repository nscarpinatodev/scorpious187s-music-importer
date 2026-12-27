export const MODULE_ID = 'scorpious187s-music-importer';

export const SETTINGS = {
  FOLDER: 'uploadFolder',
  SUBFOLDERS: 'subfolders',
  DUPLICATES: 'duplicates',
  ON_DROP: 'onDrop',
  OUTSIDE: 'outsideDrop',
  STRIP_NUMBERS: 'stripNumbers',
  UNDERSCORES: 'underscores',
  USE_TAGS: 'useTags',
  CREDITS: 'credits',
  TYPE: 'playlistType',
  OTHER_MODULES: 'otherModules',
};

/** Modules that also upload files dropped on the Playlists tab. */
export const OTHER_IMPORTERS = ['playlistenchantment', 'playlist_import'];

/** Foundry accepts these, but no browser can play them. */
export const UNPLAYABLE_EXTENSIONS = new Set(['mid', 'midi']);

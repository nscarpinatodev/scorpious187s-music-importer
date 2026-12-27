import { MODULE_ID, OTHER_IMPORTERS, SETTINGS } from './constants.js';
import { SettingsApp } from './settings-app.js';

export function registerSettings() {
  game.settings.registerMenu(MODULE_ID, 'configure', {
    name: 'SMI.Settings.Title',
    label: 'SMI.Settings.Open',
    hint: 'SMI.Settings.Hint',
    icon: 'fa-solid fa-file-import',
    type: SettingsApp,
    restricted: true,
  });

  // All are edited in the settings window, which explains them together.
  const register = (key, type, initial) => game.settings.register(MODULE_ID, key, {
    scope: 'world', config: false, type, default: initial,
  });
  register(SETTINGS.FOLDER, String, 'music');
  register(SETTINGS.SUBFOLDERS, String, 'playlist');
  register(SETTINGS.DUPLICATES, String, 'reuse');
  register(SETTINGS.ON_DROP, String, 'review');
  register(SETTINGS.OUTSIDE, String, 'ask');
  register(SETTINGS.TYPE, String, 'music');
  register(SETTINGS.USE_TAGS, Boolean, true);
  register(SETTINGS.CREDITS, Boolean, true);
  register(SETTINGS.STRIP_NUMBERS, Boolean, true);
  register(SETTINGS.UNDERSCORES, Boolean, true);
  register(SETTINGS.OTHER_MODULES, String, 'mine');
}

export const getSetting = key => game.settings.get(MODULE_ID, key);

/** Titles of the active modules that also accept files dropped on the tab. */
export function otherImporters() {
  return OTHER_IMPORTERS.map(id => game.modules.get(id)).filter(m => m?.active).map(m => m.title);
}

/** Should drops be left to another module? */
export function leavesDropsAlone() {
  return getSetting(SETTINGS.OTHER_MODULES) === 'theirs' && otherImporters().length > 0;
}

/* -------------------------------------------- */
/*  Permissions                                 */
/* -------------------------------------------- */

export const canCreatePlaylists = () => foundry.documents.Playlist.implementation.canUserCreate(game.user);

/** The playlists this user may add tracks to, by name. */
export function editablePlaylists() {
  return game.playlists.filter(p => p.isOwner).sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang));
}

/** Is this a destination the user may use: 'new' or a playlist id? */
export function canUseDestination(destination) {
  if (destination === 'new') return canCreatePlaylists();
  return !!game.playlists.get(destination)?.isOwner;
}

/**
 * May this user use the module at all? Only Gamemasters and Assistant GMs, whatever
 * players are allowed to do in Foundry, and they still need Foundry's own permissions.
 * Browsing is needed as well as uploading, to see which files are already there.
 */
export function canImport() {
  const user = game.user;
  return !!user?.isGM && user.can('FILES_UPLOAD') && user.can('FILES_BROWSE')
    && (canCreatePlaylists() || game.playlists.some(p => p.isOwner));
}

import { ThemeManager } from './lib.js';
import { MODULE_ID, SETTINGS, UNPLAYABLE_EXTENSIONS } from './constants.js';
import {
  CHOICES, baseName, decideDrop, defaultFolder, extension, findSongs, folderOf, folderProblem, foundIn, isSelected, markExisting,
  needsUpload, normalizeFolder, pathKey, playlistDir, pool, settleChoice, sortTracks, trackFolder, trackName, uniqueName,
} from './files.js';
import { ImportJob } from './importer.js';
import { PLAYLIST_TYPES, foundryIO, playlistTypes } from './io.js';
import { readTags } from './tags.js';
import { canCreatePlaylists, canImport, canUseDestination, editablePlaylists, getSetting } from './settings.js';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const t = (key, data) => data ? game.i18n.format(`SMI.${key}`, data) : game.i18n.localize(`SMI.${key}`);
/** A message with a singular and a plural form. */
const plural = (key, n, data) => t(`${key}.${n === 1 ? 'one' : 'other'}`, { n, ...data });

/** How long to wait for a browser to read a file's length. */
const PROBE_TIMEOUT = 8000;

/* -------------------------------------------- */
/*  Starting an import                          */
/* -------------------------------------------- */

export const isAudio = file => extension(file.name) in CONST.AUDIO_FILE_EXTENSIONS || UNPLAYABLE_EXTENSIONS.has(extension(file.name));

function makeTrack({ file, dir = '' }) {
  const blocked = UNPLAYABLE_EXTENSIONS.has(extension(file.name));
  return {
    id: foundry.utils.randomID(),
    file,
    dir,
    group: playlistDir(dir),
    fileName: file.name,
    size: file.size,
    on: !blocked,
    blocked,
    existing: null,
    elsewhere: null,
    status: null,
  };
}

/** Make tracks from files, named and in order. */
const makeTracks = items => describeTracks(items.filter(({ file }) => isAudio(file)).map(makeTrack));

/** Read what is stored in the files, then name the tracks and put them in order. */
async function describeTracks(tracks) {
  const useTags = getSetting(SETTINGS.USE_TAGS);
  const useCredits = getSetting(SETTINGS.CREDITS);
  await pool(tracks.filter(track => !track.blocked), 8, async track => {
    if (track.path) {
      track.file = await foundryIO.remoteFile(track.path);
      track.size = track.file.size;
    }
    if (!useTags && !useCredits) return;
    const tags = await readTags(track.file);
    if (useTags) track.tags = tags;
    if (useCredits) track.credits = ['artist', 'album', 'copyright', 'license'].filter(key => tags[key]).map(key => [t(`Credits.${key}`), tags[key]]);
  });
  const options = { stripNumbers: getSetting(SETTINGS.STRIP_NUMBERS), underscores: getSetting(SETTINGS.UNDERSCORES) };
  for (const track of tracks) track.name = track.tags?.title ?? trackName(track.fileName, options);
  return sortTracks(tracks);
}

/** Credits as a track description, which Foundry shows as HTML. */
function creditsHTML(credits) {
  const { escapeHTML } = foundry.utils;
  return credits?.length ? `<p>${credits.map(([label, text]) => `<strong>${escapeHTML(label)}:</strong> ${escapeHTML(text)}`).join('<br>')}</p>` : '';
}

/** Every track in the playlists this user can see. */
const library = () => game.playlists.filter(p => p.visible)
  .flatMap(p => Array.from(p.sounds, ({ path, name }) => ({ path, name, playlist: p.name, playlistId: p.id })));

/** The folder most of a playlist's files are in. Discs count as the album they are part of. */
function folderOfPlaylist(playlist) {
  const folders = Map.groupBy(playlist.sounds.map(s => s.path && playlistDir(folderOf(s.path))).filter(f => f && !folderProblem(f, { reading: true })), f => f);
  return [...folders.values()].sort((a, b) => b.length - a.length)[0]?.[0] ?? folderFor(playlist.name);
}

/** Show a notice if something takes long enough to look stuck. */
async function withNotice(promise) {
  let notice;
  const timer = setTimeout(() => { notice = ui.notifications.info('SMI.Reading', { localize: true, permanent: true, console: false }); }, 500);
  try { return await promise; }
  finally {
    clearTimeout(timer);
    notice?.remove();
  }
}

/** A name for a new playlist that no playlist has yet. */
const newPlaylistName = (name = t('NewPlaylistName'), others = []) =>
  uniqueName(name, n => others.includes(n) || game.playlists.some(p => p.name === n));

const folderFor = name => defaultFolder({ folder: getSetting(SETTINGS.FOLDER), subfolders: getSetting(SETTINGS.SUBFOLDERS) }, name);

/**
 * Handle files dropped on the tab.
 * @param {Promise<{file: File, dir: string}[]>} dropped  The files, and the dropped folder each was in.
 * @param {object} [options]
 * @param {string} [options.playlistId]  The playlist they were dropped on.
 * @param {string} [options.folderId]    The folder of playlists they were dropped on.
 * @param {boolean} [options.shift]      Whether Shift was held.
 */
export async function importDrop(dropped, { playlistId, folderId, shift } = {}) {
  const tracks = await withNotice(dropped.then(makeTracks));
  if (!tracks.length) return ui.notifications.warn('SMI.Drop.NotAudio', { localize: true });
  const { destination, review } = decideDrop({
    playlistId, shift,
    inFolder: !!folderId,
    playlists: tracks.some(track => track.group) ? new Set(tracks.map(track => track.group)).size : 0,
    onDrop: getSetting(SETTINGS.ON_DROP),
    outside: getSetting(SETTINGS.OUTSIDE),
    canUse: canUseDestination,
  });
  const app = review ? reviewWindow() : new ImportApp();
  await app.fill(tracks, { destination, parent: folderId, chosen: !!(playlistId || folderId) });
  return review ? app.show() : app.importNow();
}

/** Open the import window, or add to the one that is still being filled in. */
export async function openImport({ playlist, files = [] } = {}) {
  if (!canImport()) return ui.notifications.warn('SMI.NoPermission', { localize: true });
  const destination = playlist?.id ?? playlist ?? '';
  const items = [...files].map(file => ({ file, dir: (file.webkitRelativePath ?? '').split('/').slice(0, -1).join('/') }));
  const tracks = await withNotice(makeTracks(items));
  const app = reviewWindow();
  await app.fill(tracks, { destination, chosen: !!destination });
  return app.show();
}

/** Look for files in a playlist's folder on the server that the playlist doesn't have yet. */
export async function openUpdate(playlist) {
  playlist = game.playlists.get(playlist?.id ?? playlist);
  if (!canImport() || !playlist?.isOwner) return ui.notifications.warn('SMI.NoPermission', { localize: true });
  const app = new ImportApp({ updating: playlist.id });
  await withNotice(app.scan(folderOfPlaylist(playlist)));
  return app.show();
}

/** The window that is still being filled in, or a new one. */
const reviewWindow = () => [...foundry.applications.instances.values()].find(a => a instanceof ImportApp && !a.job && !a.updating) ?? new ImportApp();

/** The folders playlists can go in, by their full names. */
function playlistFolders() {
  const path = folder => folder.folder ? `${path(folder.folder)} / ${folder.name}` : folder.name;
  const folders = game.folders.filter(folder => folder.type === 'Playlist').map(folder => [folder.id, path(folder)]);
  return Object.fromEntries(folders.sort((a, b) => a[1].localeCompare(b[1], game.i18n.lang)));
}

/* -------------------------------------------- */
/*  The window                                  */
/* -------------------------------------------- */

/** Status text and the theme color of its dot. */
const STATUS = {
  pending: ['Waiting', 'inactive'],
  uploading: ['Uploading', 'available'],
  added: ['Added', 'active'],
  failed: ['Failed', 'failed'],
  stopped: ['Stopped', 'inactive'],
};

/**
 * One import from start to finish: review, progress, result. The import itself
 * is an ImportJob, which keeps going when this window is closed.
 *
 * With the `updating` option, a playlist id, it adds files that are already on the
 * server to that playlist instead.
 *
 * The destination is a playlist id, 'new', 'each' (a new playlist for each
 * dropped folder), or '' until the user chooses.
 */
export class ImportApp extends HandlebarsApplicationMixin(ApplicationV2) {

  static DEFAULT_OPTIONS = {
    id: 'smi-import-{id}',
    tag: 'form',
    classes: ['smi-window', 'smi-import'],
    window: { title: 'SMI.ImportMusic', icon: 'fa-solid fa-file-import' },
    position: { width: 800 },
    form: { handler: ImportApp.#onImport },
    actions: {
      addFiles: ImportApp.#onAddFiles,
      listen: ImportApp.#onListen,
      stop: ImportApp.#onStop,
      retry: ImportApp.#onRetry,
      undo: ImportApp.#onUndo,
      done: ImportApp.#onDone,
    },
  };

  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/import.hbs`, scrollable: ['.smi-body'] },
  };

  constructor({ updating = null, ...options } = {}) {
    super({ ...options, ...(updating && { window: { title: 'SMI.UpdateFromFolder' } }) });
    this.updating = updating;
    if (updating) this.#destination = updating;
  }

  job = null;

  /** The playlist whose folder is being checked for new files. */
  updating;

  #tracks = [];
  /** Dropped folders, and the name and type of the playlist each would make. '' holds loose files. */
  #groups = new Map();
  /** The type of new playlists. With several, each can have its own. */
  #type = getSetting(SETTINGS.TYPE) in PLAYLIST_TYPES ? getSetting(SETTINGS.TYPE) : 'music';
  /** The sizes of files on the server, by path. */
  #sizes = new Map();
  #destination = '';
  /** The user chose the destination, so files added later do not change it. */
  #destinationChosen = false;
  #newName = '';
  #nameChosen = false;
  /** The folder of playlists that new playlists go in. */
  #parent = '';
  #folder = '';
  /** The user chose the folder, so it no longer follows the playlist. */
  #folderChosen = false;
  /** The folder to check for new files does not exist. */
  #folderMissing = false;
  #options = { setVolume: false, volume: 0.5, channel: '', fade: null, repeat: null };
  /** The user changed the order. */
  #moved = false;
  /** The row being dragged. */
  #dragged = null;
  #redrawing = false;
  #audio = null;
  #listening = null;
  #urls = new Map();
  #notification = null;
  #checks = 0;

  get #several() { return this.#destination === 'each'; }
  get #makesNew() { return this.#several || this.#destination === 'new'; }

  get stage() { return !this.job ? 'review' : this.job.status === 'done' ? 'done' : 'busy'; }

  /* -------------------------------------------- */
  /*  Filling in                                  */
  /* -------------------------------------------- */

  /**
   * Add tracks.
   * @param {object[]} tracks
   * @param {object} [options]
   * @param {string} [options.destination]
   * @param {string} [options.parent]     The folder of playlists for new ones.
   * @param {boolean} [options.chosen]    Whether the user pointed at the destination.
   */
  async fill(tracks, { destination = '', parent, chosen = false } = {}) {
    this.#tracks.push(...tracks);
    for (const { group } of tracks) {
      if (this.#groups.has(group)) continue;
      const others = [...this.#groups.values()].map(g => g.name);
      this.#groups.set(group, { name: newPlaylistName(group.split('/').pop() || undefined, others), type: this.#type });
    }
    if (parent) this.#parent = parent;

    if (chosen || !this.#destinationChosen) {
      if (['new', 'each'].includes(destination)) destination = this.#groups.size > 1 ? 'each' : 'new';
      if (!destination && !this.#destination && !editablePlaylists().length) destination = 'new';
      if (destination && canUseDestination(destination === 'each' ? 'new' : destination)) {
        this.#destination = destination;
        this.#destinationChosen = chosen;
      }
    }
    await this.#update();
    this.#added.push(...tracks);
  }

  /** List the music in a folder on the server that the playlist doesn't have yet. */
  async scan(folder) {
    const check = ++this.#checks;
    this.#folder = folder;
    const top = folderProblem(folder, { reading: true }) ? { files: [], dirs: [] } : await foundryIO.browse(folder);
    // Discs are part of the album, as they are when a folder is dropped.
    const discs = (top?.dirs ?? []).map(dir => normalizeFolder(dir)).filter(dir => playlistDir(dir) !== dir);
    const paths = [...top?.files ?? []];
    for (const disc of discs) paths.push(...(await foundryIO.browse(disc))?.files ?? []);

    const sounds = library();
    const own = new Set(sounds.filter(s => s.playlistId === this.updating).map(s => pathKey(s.path)));
    const others = new Map(sounds.filter(s => s.playlistId !== this.updating).map(s => [pathKey(s.path), s.playlist]));
    const tracks = paths.filter(path => !own.has(pathKey(path))).map(path => ({ path, file: { name: baseName(path) } }))
      .filter(({ file }) => isAudio(file))
      .map(({ path, file }) => {
        const track = Object.assign(makeTrack({ file, dir: folderOf(path) }), { path, group: '', usedBy: others.get(pathKey(path)) });
        // In a shared folder these are most likely another playlist's music, not new files.
        if (track.usedBy) track.on = false;
        return track;
      });
    await describeTracks(tracks);
    if (check !== this.#checks) return;
    this.#stopListening();
    this.#folderMissing = !top;
    this.#tracks = sortTracks(tracks);
    this.#added = [...this.#tracks];
  }

  /** Tracks whose length has not been read yet. */
  #added = [];

  async show() {
    await this.render({ force: true });
    this.bringToFront();
    this.#probe(this.#added.splice(0));
    return this;
  }

  /** Bring names, order and folders in line with the destination. */
  async #update() {
    if (this.#destination === 'new' && !this.#nameChosen) {
      const only = this.#groups.size === 1 ? [...this.#groups.keys()][0].split('/').pop() : '';
      this.#newName = newPlaylistName(only || undefined);
    }
    if (this.#several) this.#tracks = [...this.#groups.keys()].flatMap(key => this.#tracks.filter(track => track.group === key));
    if (!this.#folderChosen) {
      this.#folder = folderFor(this.#several ? '' : this.#makesNew ? this.#newName : game.playlists.get(this.#destination)?.name);
    }
    await this.#checkFolders();
  }

  /** Work out where each file goes, and see which files are already there. */
  async #checkFolders() {
    const check = ++this.#checks;
    const subfolders = getSetting(SETTINGS.SUBFOLDERS);
    for (const track of this.#tracks) {
      const playlist = this.#several ? this.#groups.get(track.group).name : undefined;
      track.folder = trackFolder(this.#folder, { subfolders, playlist, dir: track.dir });
    }
    const byFolder = Map.groupBy(this.#tracks, track => track.folder);
    const lists = await Promise.all([...byFolder.keys()].map(folder => folderProblem(folder) ? [] : foundryIO.list(folder)));
    if (check !== this.#checks) return;
    const choice = getSetting(SETTINGS.DUPLICATES);
    [...byFolder.values()].forEach((tracks, i) => markExisting(tracks, lists[i]));
    const found = await findSongs(this.#tracks, library(), path => this.#sizeOf(path));
    if (check !== this.#checks) return;
    this.#tracks.forEach((track, i) => {
      Object.assign(track, found[i]);
      settleChoice(track, choice);
    });
  }

  #sizeOf(path) {
    if (!this.#sizes.has(path)) this.#sizes.set(path, foundryIO.sizeOf(path));
    return this.#sizes.get(path);
  }

  /** Read each file's length, one at a time, and find files this browser cannot play. */
  async #probe(tracks) {
    for (const track of tracks) {
      if (track.blocked || this.stage !== 'review') continue;
      const audio = new Audio();
      const result = await new Promise(resolve => {
        audio.onloadedmetadata = () => resolve(audio.duration);
        audio.onerror = () => resolve(null);
        setTimeout(() => resolve(undefined), PROBE_TIMEOUT);
        audio.preload = 'metadata';
        audio.src = this.#url(track);
      });
      audio.removeAttribute('src');
      if (result === null) {
        track.unplayable = true;
        track.on = false;
        if (this.rendered && !this.#dragged) await this.render();
      } else if (Number.isFinite(result)) {
        track.duration = result;
        const cell = this.element?.querySelector(`[data-track="${track.id}"] .smi-length`);
        if (cell) cell.textContent = this.#length(track);
      }
    }
  }

  #url(track) {
    if (this.updating) return track.path;
    if (!this.#urls.has(track.id)) this.#urls.set(track.id, URL.createObjectURL(track.file));
    return this.#urls.get(track.id);
  }

  /* -------------------------------------------- */
  /*  Rendering                                   */
  /* -------------------------------------------- */

  #length({ duration }) {
    if (duration == null) return '\u2013';
    const s = Math.round(duration);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  #megabytes(bytes) {
    return t('Megabytes', { n: (bytes / 1048576).toLocaleString(game.i18n.lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) });
  }

  /** The rows of the list: tracks, and a heading above each new playlist when there are several. */
  #rows() {
    const tracks = this.#tracks.map((track, i) => this.#trackContext(track, i));
    if (!this.#several) return tracks;
    return [...this.#groups].flatMap(([key, { name, type }]) => {
      const own = tracks.filter(row => row.group === key);
      const count = own.filter(row => !row.dim).length;
      return [{
        heading: true, key, name, type, id: `${this.id}-group-${[...this.#groups.keys()].indexOf(key)}`,
        on: own.some(row => row.on), locked: this.stage !== 'review', count: plural('TrackCount', count),
      }, ...own];
    });
  }

  #trackContext(track, index) {
    const reviewing = this.stage === 'review';
    const where = foundIn(track);
    const row = {
      group: track.group, position: index + 1, total: this.#tracks.length,
      id: track.id, name: track.name, fileName: track.fileName, on: track.on, blocked: track.blocked,
      length: this.#length(track), size: track.size ? this.#megabytes(track.size) : '\u2013',
      details: [track.fileName, ...(track.credits ?? []).map(([label, text]) => `${label}: ${text}`)].join('\n'),
      dim: !isSelected(track), listening: this.#listening === track.id,
      locked: !reviewing || track.blocked,
    };
    const status = (key, color) => { row.status = t(`Status.${key}`); row.color = `var(--s187-${color}-col)`; };
    if (track.blocked) status('Midi', 'failed');
    else if (!reviewing) {
      const [key, color] = STATUS[track.status] ?? ['Skipped', 'inactive'];
      status(track.status === 'added' && !track.uploaded && !this.updating ? 'Reused' : key, color);
    }
    else if (track.unplayable) status('Unplayable', 'failed');
    else if (track.usedBy) {
      status('UsedBy', 'inactive');
      row.status = t('Status.UsedBy', { playlist: track.usedBy });
    }
    else if (this.updating) status('InFolder', 'available');
    else if (where) {
      row.choice = track.choice;
      row.choices = Object.fromEntries(CHOICES[where].map(k => [k, t(`Found.${where}.${k}`)]));
      const { path, playlist } = track.elsewhere ?? {};
      row.found = where === 'folder' ? t(track.differs ? 'Found.Different' : 'Found.InFolder', { file: baseName(track.existing) })
        : where === 'playlist' ? t('Found.InPlaylist', { playlist, path: normalizeFolder(path) }) : t('Found.InList');
    }
    else status('New', 'available');
    return row;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const { stage, job } = this;
    Object.assign(context, { stage, id: this.id, reviewing: stage === 'review', updating: !!this.updating, types: playlistTypes(), rows: this.#rows() });

    if (stage === 'review') {
      const selected = this.#tracks.filter(isSelected);
      const bytes = selected.reduce((sum, track) => sum + (needsUpload(track) ? track.size : 0), 0);
      const problem = folderProblem(this.#folder, { reading: !!this.updating }) ?? (this.#folderMissing ? 'Missing' : null);
      const playlists = Object.fromEntries(editablePlaylists().map(p => [p.id, p.name]));
      const canCreate = canCreatePlaylists();
      if (canCreate) playlists.new = t('NewPlaylist');
      if (canCreate && this.#groups.size > 1) playlists.each = t('PlaylistPerFolder');
      const parents = this.#makesNew ? playlistFolders() : {};
      const subfolders = getSetting(SETTINGS.SUBFOLDERS);
      const channels = Object.fromEntries(Object.entries(CONST.AUDIO_CHANNELS).map(([k, label]) => [k, game.i18n.localize(label)]));
      const types = this.#several ? new Set([...this.#groups.values()].map(g => g.type)) : new Set([this.#type]);
      const type = types.size === 1 ? [...types][0] : '';
      return Object.assign(context, {
        makesNew: this.#makesNew,
        type,
        typeLabel: t(this.#several ? 'TypeOfAll' : 'TypeOf'),
        typeHint: t(type ? `TypeHint.${type}` : 'TypeHint.varies'),
        repeats: this.#options.repeat ?? !!foundryIO.soundDefaults(this.#makesNew ? { type } : { playlistId: this.#destination })?.repeat,
        destination: this.#destination,
        needsDestination: !this.#destination,
        isNew: this.#destination === 'new',
        newName: this.#newName,
        folder: this.#folder,
        folderError: problem ? t(`FolderError.${problem}`) : null,
        folderHint: t(this.updating ? 'FolderHintUpdate' : subfolders === 'dropped' && this.#tracks.some(track => track.dir) ? 'FolderHintDropped'
          : subfolders === 'playlist' && this.#several ? 'FolderHintEach' : 'FolderHint'),
        parents: foundry.utils.isEmpty(parents) ? null : { '': t('NoPlaylistFolder'), ...parents },
        parent: this.#parent,
        sortNote: this.#moved && game.playlists.get(this.#destination)?.sorting === CONST.PLAYLIST_SORT_MODES.ALPHABETICAL,
        playlists,
        options: this.#options,
        volumePercent: Math.round(this.#options.volume * 100),
        channels: { '': t('Options.ChannelDefault'), ...channels },
        summary: !this.#tracks.length ? '' : this.updating ? plural('SummaryUpdate', this.#tracks.length)
          : plural('Summary', selected.length, { size: this.#megabytes(bytes) }),
        importLabel: this.updating ? selected.length ? plural('AddTracks', selected.length) : t('Add')
          : selected.length ? plural('ImportTracks', selected.length) : t('Import'),
        ready: this.#ready(),
      });
    }

    const total = job.tracks.length;
    const added = job.count('added');
    const failed = job.count('failed');
    const stopped = job.count('stopped');
    if (stage === 'busy') {
      const done = added + failed;
      return Object.assign(context, {
        heading: this.#progressText(),
        percent: total ? Math.round(done / total * 100) : 0,
        stopping: job.stopping,
        waiting: job.status === 'waiting',
      });
    }
    return Object.assign(context, {
      heading: this.#resultText(),
      hint: job.folderFailed ? t('FolderFailed', { folder: job.folderFailed }) : failed && !this.updating ? t('FailedHint') : null,
      canUndo: job.tracks.some(track => track.soundId) && job.targets.every(target => job.playlist(target)?.isOwner ?? true),
      retryLabel: failed + stopped ? t(stopped ? 'ImportRest' : 'RetryFailed') : null,
    });
  }

  #progressText() {
    const { job } = this;
    if (job.status === 'waiting') return t('WaitingForOther');
    const total = job.tracks.length;
    return t('Uploading', { n: Math.min(job.count('added') + job.count('failed') + 1, total), total, playlist: job.playlistName((job.current ?? job.tracks[0]).target) });
  }

  #resultText() {
    const { job } = this;
    const failed = job.count('failed');
    const { filled } = job;
    const text = filled.length > 1
      ? t('ResultSeveral', { n: job.count('added'), playlists: filled.length })
      : plural('Result', job.count('added'), { playlist: job.playlistName(filled[0] ?? job.targets[0]) });
    return failed ? `${text} ${plural('ResultFailed', failed)}` : text;
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    ThemeManager.applyToElement(this.element, MODULE_ID);
  }

  /* -------------------------------------------- */
  /*  Editing                                     */
  /* -------------------------------------------- */

  _attachFrameListeners() {
    super._attachFrameListeners();
    this.element.addEventListener('change', event => this.#onChange(event));
    // Enter finishes a field. Without this it would press Import.
    this.element.addEventListener('keydown', event => {
      const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
      if (step && event.target.matches('.smi-grip')) {
        event.preventDefault();
        return this.#step(event.target.closest('li'), step);
      }
      if (event.key !== 'Enter' || !event.target.matches('input')) return;
      event.preventDefault();
      event.target.blur();
    });
    // Names are kept as they are typed, since other changes redraw the window.
    this.element.addEventListener('input', event => {
      const { name, value } = event.target;
      const track = this.#trackOf(event.target);
      const group = this.#groupOf(event.target);
      if (track && event.target.classList.contains('smi-name')) track.name = value;
      else if (group && event.target.classList.contains('smi-name')) group.name = value;
      else if (name === 'volume') {
        this.#options.volume = Number(value);
        this.element.querySelector('.smi-volume output').textContent = `${Math.round(value * 100)}%`;
      }
    });
    for (const type of ['dragstart', 'dragenter', 'dragover', 'drop', 'dragend']) this.element.addEventListener(type, event => this.#onDrag(event));
  }

  #groupOf(el) { return this.#groups.get(el.closest('[data-group]')?.dataset.group); }

  #trackOf(el) {
    const id = el.closest('[data-track]')?.dataset.track;
    return this.#tracks.find(track => track.id === id);
  }

  async #onChange(event) {
    if (this.stage !== 'review') return;
    const el = event.target;
    const track = this.#trackOf(el);
    if (track) {
      if (el.classList.contains('smi-on')) track.on = el.checked;
      else if (el.classList.contains('smi-choice')) track.choice = track.picked = el.value;
      else return;
      return this.render();
    }
    const group = this.#groupOf(el);
    if (group) {
      const { group: key } = el.closest('[data-group]').dataset;
      if (el.classList.contains('smi-on')) {
        for (const other of this.#tracks) if (other.group === key && !other.blocked) other.on = el.checked;
        return this.render();
      }
      if (el.classList.contains('smi-type')) {
        group.type = el.value;
        return this.render();
      }
      group.name = el.value.trim() || newPlaylistName(key.split('/').pop() || undefined);
      await this.#update();
      return this.render();
    }
    switch (el.name) {
      case 'destination': this.#destination = el.value; this.#destinationChosen = true; break;
      case 'newName': this.#newName = el.value; this.#nameChosen = !!el.value.trim(); break;
      case 'parent': this.#parent = el.value; return;
      case 'type':
        this.#type = el.value;
        for (const group of this.#groups.values()) group.type = el.value;
        return this.render();
      case 'folder':
        if (this.updating) {
          await withNotice(this.scan(normalizeFolder(el.value)));
          return this.rendered ? this.show() : undefined;
        }
        this.#folder = normalizeFolder(el.value);
        this.#folderChosen = !!this.#folder;
        break;
      case 'setVolume': this.#options.setVolume = el.checked; return this.render();
      case 'channel': this.#options.channel = el.value; return;
      case 'fade': this.#options.fade = el.value === '' ? null : Math.max(0, Math.round(Number(el.value))); return;
      case 'repeat': this.#options.repeat = el.checked; return;
      default: return;
    }
    await this.#update();
    if (this.rendered) await this.render();
  }

  /* -------------------------------------------- */
  /*  Reordering                                  */
  /* -------------------------------------------- */

  /** Drag a row by its handle. Rows move as you go, and Escape puts them back. */
  #onDrag(event) {
    if (event.type === 'dragstart') {
      const row = event.target.closest?.('.smi-grip')?.closest('li');
      if (!row) return;
      this.#dragged = row;
      // A type of its own, so that nothing else in Foundry takes it for a document.
      event.dataTransfer.setData('application/x-smi-track', row.dataset.track);
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setDragImage(row, 12, row.offsetHeight / 2);
      setTimeout(() => row.classList.add('smi-moving'));
      return;
    }
    const row = this.#dragged;
    if (!row) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.type === 'dragend') {
      this.#dragged = null;
      if (event.dataTransfer.dropEffect === 'none') this.render();
      else this.#keepOrder();
      return;
    }
    // Every row has to accept the drop as soon as it is under the pointer, and a quick
    // drag can enter a row and let go without a dragover in between. So all three
    // events do the same.
    event.dataTransfer.dropEffect = 'move';
    const over = event.target.closest?.('.smi-tracks > li');
    if (!over || over === row) return;
    const { top, height } = over.getBoundingClientRect();
    const before = event.clientY < top + (height / 2) && !this.#isTop(over);
    const place = before ? over : over.nextElementSibling;
    if (place !== row && place !== row.nextElementSibling) row.parentElement.insertBefore(row, place);
  }

  /** The first heading has to stay first: every track belongs to the heading above it. */
  #isTop(row) { return !row.previousElementSibling && row.matches('.smi-group'); }

  /** Move a row up or down by one. */
  async #step(row, step) {
    const other = step < 0 ? row.previousElementSibling : row.nextElementSibling;
    if (!other || (step < 0 && this.#isTop(other))) return;
    if (step < 0) other.before(row);
    else other.after(row);
    await this.#keepOrder();
    // Foundry only returns focus to form fields.
    this.element.querySelector(`[data-track="${row.dataset.track}"] .smi-grip`)?.focus();
  }

  /** Take the order, and which playlist each track is under, from the list on screen. */
  async #keepOrder() {
    let group;
    this.#tracks = [...this.element.querySelectorAll('.smi-tracks > li')].flatMap(row => {
      if (row.dataset.group !== undefined) { group = row.dataset.group; return []; }
      const track = this.#trackOf(row);
      if (group !== undefined) track.group = group;
      return [track];
    });
    this.#moved = true;
    if (!this.updating) await this.#checkFolders();
    await this.render();
  }

  /** Only what the user set, as PlaylistSound fields. */
  #soundOptions() {
    const { setVolume, volume, channel, fade, repeat } = this.#options;
    return {
      ...(setVolume && { volume: foundry.audio.AudioHelper.inputToVolume(volume) }),
      ...(channel && { channel }),
      ...(fade != null && { fade }),
      ...(repeat !== null && { repeat }),
    };
  }

  /* -------------------------------------------- */
  /*  Importing                                   */
  /* -------------------------------------------- */

  static #onImport() {
    if (this.stage === 'review') return this.#ready() ? this.#import() : this.render();
  }

  /** Import without the window. It only appears if something goes wrong. */
  importNow() {
    if (!this.#tracks.some(isSelected)) return ui.notifications.warn('SMI.NothingToImport', { localize: true });
    if (!this.#ready()) return this.show();
    const midi = this.#tracks.filter(track => track.blocked).length;
    if (midi) ui.notifications.warn(plural('MidiSkipped', midi));
    return this.#import();
  }

  #ready() {
    return this.#tracks.some(isSelected) && (!!this.updating || !folderProblem(this.#folder))
      && canUseDestination(this.#makesNew ? 'new' : this.#destination)
      && (this.#destination !== 'new' || !!this.#newName.trim());
  }

  #import() {
    this.#stopListening();
    const make = (newName, type) => ({ newName, type, parent: this.#parent });
    const single = this.#makesNew ? make(this.#newName.trim(), this.#type) : { playlistId: this.#destination };
    const targets = new Map([...this.#groups].map(([key, group]) => [key, make(group.name, group.type)]));
    const tracks = this.#tracks.filter(isSelected);
    for (const track of tracks) {
      track.target = this.#several ? targets.get(track.group) : single;
      track.description = creditsHTML(track.credits);
    }
    this.job = new ImportJob({ tracks, options: this.#soundOptions(), io: foundryIO });
    return this.#run(this.job.start());
  }

  /** Follow a started job to its end. */
  async #run(finished) {
    this.job.onChange = () => this.#onProgress();
    this.#onProgress();
    await finished;
    const { job } = this;
    if (this.#notification) {
      this.#notification.remove();
      this.#notification = null;
    }
    if (job.filled.length === 1) this.#showInTab(job.filled[0].playlistId);
    if (this.rendered) return this.render();
    if (job.count('failed')) return this.render({ force: true });
    if (job.count('added')) ui.notifications.info(this.#resultText());
  }

  /** Redraw the window, or use Foundry's progress notification while it is closed. */
  #onProgress() {
    if (this.job.status === 'done') return;
    if (this.rendered) {
      this.#notification?.remove();
      this.#notification = null;
      return this.#redraw();
    }
    this.#notification ??= ui.notifications.info(this.#progressText(), { progress: true, console: false });
    const { job } = this;
    this.#notification.update({ message: this.#progressText(), pct: (job.count('added') + job.count('failed')) / job.tracks.length });
  }

  /** Redraw at most ten times a second, since a long list takes a while to draw. */
  async #redraw() {
    if (this.#redrawing) return;
    this.#redrawing = true;
    await new Promise(resolve => setTimeout(resolve, 100));
    this.#redrawing = false;
    if (this.rendered) await this.render();
  }

  /** Open the playlist in the sidebar so the new tracks are in view. */
  #showInTab(playlistId) {
    const tab = ui.playlists;
    if (!(tab?._expanded instanceof Set) || tab._expanded.has(playlistId)) return;
    tab._expanded.add(playlistId);
    tab.render();
  }

  _onClose(options) {
    super._onClose(options);
    this.#stopListening();
    for (const url of this.#urls.values()) URL.revokeObjectURL(url);
    this.#urls.clear();
    if (this.stage === 'busy') setTimeout(() => this.#onProgress());
  }

  /* -------------------------------------------- */
  /*  Buttons                                     */
  /* -------------------------------------------- */

  static #onAddFiles() {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = Object.keys(CONST.AUDIO_FILE_EXTENSIONS).map(ext => `.${ext}`).join(',');
    input.addEventListener('change', () => openImport({ files: input.files }));
    input.click();
  }

  static #onListen(_event, target) {
    const track = this.#trackOf(target);
    const stop = this.#listening === track.id;
    this.#stopListening();
    if (!stop) {
      this.#listening = track.id;
      this.#audio = new Audio(this.#url(track));
      this.#audio.volume = game.settings.get('core', 'globalPlaylistVolume');
      this.#audio.onended = this.#audio.onerror = () => { this.#stopListening(); if (this.rendered) this.render(); };
      this.#audio.play().catch(() => {}); // onerror reports it
    }
    return this.render();
  }

  #stopListening() {
    if (this.#audio) {
      this.#audio.onended = this.#audio.onerror = null;
      this.#audio.pause();
    }
    this.#audio = this.#listening = null;
  }

  static #onStop() { this.job.stop(); }

  static #onRetry() { return this.#run(this.job.retry()); }

  static async #onUndo() {
    await this.job.undo();
    return this.close();
  }

  static #onDone() { return this.close(); }
}

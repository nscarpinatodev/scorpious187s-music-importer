import { importDrop, isAudio, openImport, openUpdate } from './import-app.js';
import { makeLogger } from './lib.js';
import { MODULE_ID } from './constants.js';
import { canCreatePlaylists, canImport, leavesDropsAlone } from './settings.js';

/**
 * Files dropped on the Playlists tab.
 *
 * Other modules replace this tab or patch it. To work with all of them, nothing
 * is replaced or patched here: the listeners sit on the tab's outer element,
 * which Foundry keeps when it redraws the contents. They act in the capture
 * phase and end the event, so that no other module uploads the same files, and
 * they ignore any drag that is not files, so tracks and playlists move as usual.
 */

const log = makeLogger(MODULE_ID);

const attached = new WeakSet();

/** Clears the highlight if the browser never says that the drag ended. */
const DRAG_TIMEOUT = 1000;

/** How long files are held over the tab's icon before it opens. */
const HOVER_DELAY = 500;

export function onRenderPlaylists(app) {
  const root = app.element;
  if (!root || !canImport()) return;
  addButton(root);
  if (attached.has(root)) return;
  attached.add(root);
  new DropZone(root);
}

/** Beside Create Playlist. Uses Foundry's own button styles so any theme applies. */
function addButton(root) {
  const actions = root.querySelector('.directory-header .header-actions');
  if (!actions || actions.querySelector('.smi-open')) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'smi-open';
  const icon = document.createElement('i');
  icon.className = 'fa-solid fa-file-import';
  icon.inert = true;
  const label = document.createElement('span');
  label.textContent = game.i18n.localize('SMI.ImportMusic');
  button.append(icon, label);
  button.addEventListener('click', () => openImport());
  actions.append(button);
}

/** Adds Import Music Here and Add New Files From Folder to a playlist's right-click menu. */
export function onPlaylistMenu(_app, entries) {
  const playlistOf = li => game.playlists.get(li.closest('[data-entry-id]')?.dataset.entryId);
  const visible = li => canImport() && !!playlistOf(li)?.isOwner;
  entries.push({
    label: 'SMI.ImportHere',
    icon: 'fa-solid fa-file-import',
    visible,
    onClick: (_event, li) => openImport({ playlist: playlistOf(li) }),
  }, {
    label: 'SMI.UpdateFromFolder',
    icon: 'fa-solid fa-folder-magnifying-glass',
    visible,
    onClick: (_event, li) => openUpdate(playlistOf(li)),
  });
}

/** Could this drag hold music? Names are hidden until the drop, but types are not. */
function mayBeAudio(transfer) {
  if (!transfer?.types.includes('Files')) return false;
  const files = [...transfer.items].filter(item => item.kind === 'file');
  // An empty type is a folder or something the system does not recognize.
  return !files.length || files.some(({ type }) => !type || /^(audio|video)\/|ogg/.test(type));
}

const accepts = event => mayBeAudio(event.dataTransfer) && canImport() && !leavesDropsAlone();

/**
 * The dropped files, with the folder each was in. The browser empties the drop as
 * soon as its event ends, so everything is taken from it before the first wait.
 * @returns {Promise<{file: File, dir: string}[]>}
 */
function takeFiles(transfer) {
  const items = [...transfer.items].filter(item => item.kind === 'file')
    .map(item => ({ entry: item.webkitGetAsEntry?.(), file: item.getAsFile() }));
  return (async () => {
    const found = [];
    for (const { entry, file } of items) {
      if (entry?.isDirectory) await searchFolder(entry, entry.name, found);
      else if (file) found.push({ file, dir: '' });
    }
    return found;
  })();
}

/** Add a folder's audio files, and those in the folders inside it. */
async function searchFolder(folder, dir, found) {
  const reader = folder.createReader();
  const next = () => new Promise((resolve, reject) => reader.readEntries(resolve, reject));
  try {
    // Each call gives only part of a large folder, and an empty list at the end.
    for (let entries = await next(); entries.length; entries = await next()) {
      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.name === '__MACOSX') continue;
        if (entry.isDirectory) await searchFolder(entry, `${dir}/${entry.name}`, found);
        else if (isAudio(entry)) found.push({ file: await new Promise((resolve, reject) => entry.file(resolve, reject)), dir });
      }
    }
  } catch (err) {
    log.error(`Could not read all of ${dir}`, err);
    ui.notifications.warn(game.i18n.format('SMI.Drop.Unreadable', { folder: dir }));
  }
}

/** Open the Playlists tab when files are held over its icon. A drop on the icon imports them. */
export function onRenderSidebar(app) {
  const root = app.element;
  if (!root || attached.has(root)) return;
  attached.add(root);
  let timer = null;
  const stop = () => { clearTimeout(timer); timer = null; };
  const handle = event => {
    const button = event.target.closest?.('#sidebar-tabs [data-tab="playlists"]');
    if (!button || !accepts(event)) return;
    event.preventDefault();
    if (event.type === 'dragleave') {
      if (!button.contains(event.relatedTarget)) stop();
    }
    else if (event.type === 'drop') {
      stop();
      event.stopImmediatePropagation();
      importDrop(takeFiles(event.dataTransfer), { shift: event.shiftKey });
    }
    else {
      event.dataTransfer.dropEffect = 'copy';
      timer ??= setTimeout(() => {
        app.changeTab('playlists', 'primary');
        if (!app.expanded) app.expand();
      }, HOVER_DELAY);
    }
  };
  for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) root.addEventListener(type, handle, { capture: true });
}

class DropZone {
  constructor(root) {
    this.root = root;
    for (const type of ['dragenter', 'dragover', 'dragleave', 'drop']) {
      root.addEventListener(type, this, { capture: true });
    }
  }

  #hint = null;
  #timer = null;

  handleEvent(event) {
    if (!accepts(event)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type === 'drop') this.#drop(event);
    else if (event.type !== 'dragleave') this.#show(event);
    else if (!this.root.contains(event.relatedTarget)) this.#clear();
  }

  /** The playlist or folder of playlists under the pointer, if the user may add to it. */
  #target(event) {
    const row = event.target.closest?.('.playlist[data-entry-id], .folder[data-folder-id]');
    const playlist = game.playlists.get(row?.dataset.entryId);
    if (playlist) return playlist.isOwner ? { row, playlist } : {};
    const folder = game.folders.get(row?.dataset.folderId);
    return folder && canCreatePlaylists() ? { row, folder } : {};
  }

  #show(event) {
    event.dataTransfer.dropEffect = 'copy';
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.#clear(), DRAG_TIMEOUT);

    const { row, playlist, folder } = this.#target(event);
    this.root.classList.add('smi-dragging');
    for (const el of this.root.querySelectorAll('.smi-target')) if (el !== row) el.classList.remove('smi-target');
    row?.classList.add('smi-target');
    row?.style.setProperty('--smi-add-here', JSON.stringify(game.i18n.localize(folder ? 'SMI.NewHere' : 'SMI.AddHere')));

    if (!this.#hint) {
      this.#hint = document.createElement('div');
      this.#hint.className = 'smi-hint';
      this.#hint.append(document.createElement('strong'), document.createElement('span'));
      this.root.append(this.#hint);
    }
    const items = [...event.dataTransfer.items].filter(item => item.kind === 'file');
    // Until the drop, a folder only shows as an item without a type.
    const noun = items.every(item => item.type) ? 'Files' : 'Items';
    const count = game.i18n.format(`SMI.Drop.${noun}.${items.length === 1 ? 'one' : 'other'}`, { n: items.length });
    const key = `SMI.Drop.${playlist ? 'Add' : folder ? 'Folder' : 'Choose'}`;
    const [title, detail] = this.#hint.children;
    title.textContent = game.i18n.format(key, { count, playlist: playlist?.name, folder: folder?.name });
    detail.textContent = game.i18n.localize('SMI.Drop.Shift');
  }

  #clear() {
    clearTimeout(this.#timer);
    this.root.classList.remove('smi-dragging');
    for (const el of this.root.querySelectorAll('.smi-target')) el.classList.remove('smi-target');
    this.#hint?.remove();
    this.#hint = null;
  }

  #drop(event) {
    this.#clear();
    const { playlist, folder } = this.#target(event);
    return importDrop(takeFiles(event.dataTransfer), { playlistId: playlist?.id, folderId: folder?.id, shift: event.shiftKey });
  }
}

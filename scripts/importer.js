import { baseName, nameKey, safeFileName, uniqueName } from './files.js';

/** The gap Foundry leaves between sorted documents. */
const SORT_STEP = 100000;

let queue = Promise.resolve();

/**
 * One import: uploads its tracks in order and adds each to its playlist as soon as
 * its file is on the server. One failed file does not stop the others.
 *
 * Each track has a `target`, the playlist it goes to, and a `folder` for its file.
 * A target is `{ playlistId }` or, for a playlist to be made, `{ newName, parent, type }`,
 * where `parent` is the id of a folder of playlists and `type` a key of PLAYLIST_TYPES.
 * Tracks share target objects. A new playlist is only made once its first file has
 * arrived. A track that already has a `path` is a file on the server, and is only added.
 *
 * Everything that talks to Foundry is behind `io` (see io.js), so this class can
 * be tested in Node. Each track's `status` is one of pending, uploading, added,
 * failed or stopped.
 */
export class ImportJob {
  /**
   * @param {object} data
   * @param {object[]} data.tracks       Tracks to import, in playlist order.
   * @param {object} [data.options]      Track fields the user set: volume, channel, fade, repeat.
   * @param {object} data.io             See io.js.
   */
  constructor({ tracks, options = {}, io }) {
    Object.assign(this, { tracks, options, io });
    this.targets = [...new Set(tracks.map(t => t.target))];
    for (const track of tracks) track.status = 'pending';
  }

  status = 'waiting';

  /** Called with the job after every change. */
  onChange = null;

  /** A folder that could not be read or created. */
  folderFailed = null;

  /** The track being imported. */
  current = null;

  #stopping = false;

  playlist({ playlistId }) { return playlistId ? this.io.getPlaylist(playlistId) : null; }
  playlistName(target) { return this.playlist(target)?.name ?? target.newName ?? ''; }

  /** The playlists that got at least one track. */
  get filled() { return this.targets.filter(target => this.tracks.some(t => t.target === target && t.status === 'added')); }

  get stopping() { return this.#stopping; }

  count(status) { return this.tracks.filter(t => t.status === status).length; }

  /** Imports run one after another, so two can never claim the same file name. */
  start() { return this.#enqueue(this.tracks); }

  /** Try the tracks that failed or were stopped again. */
  retry() {
    const rest = this.tracks.filter(t => t.status === 'failed' || t.status === 'stopped');
    for (const track of rest) track.status = 'pending';
    return this.#enqueue(rest);
  }

  /** Finish the current file, then stop. */
  stop() {
    this.#stopping = true;
    this.#changed();
  }

  /** Remove what this import added. Uploaded files stay: Foundry cannot delete them. */
  async undo() {
    for (const target of this.targets) {
      const playlist = this.playlist(target);
      if (!playlist) continue;
      const ids = this.tracks.filter(t => t.target === target && playlist.sounds.has(t.soundId)).map(t => t.soundId);
      if (target.created && ids.length === playlist.sounds.size) await this.io.deletePlaylist(playlist);
      else if (ids.length) await this.io.deleteSounds(playlist, ids);
    }
    for (const track of this.tracks) track.soundId = null;
  }

  #enqueue(tracks) {
    this.status = 'waiting';
    this.#stopping = false;
    this.#changed();
    const run = queue.then(() => this.#run(tracks));
    queue = run.catch(() => {});
    return run;
  }

  async #run(tracks) {
    this.status = 'running';
    this.folderFailed = null;
    this.#changed();

    const folders = new Map();
    for (const track of tracks) {
      if (this.#stopping) { track.status = 'stopped'; continue; }
      track.status = 'uploading';
      this.current = track;
      this.#changed();
      try {
        // Kept from an earlier try that uploaded the file but could not add the track.
        track.path ??= this.#reuse(track) ?? await this.#place(track, await this.#open(track.folder, folders));
        await this.#add(track);
        track.status = 'added';
      } catch (err) {
        this.io.report(`Could not import ${track.fileName}`, err);
        track.status = 'failed';
      }
    }
    this.#finish();
  }

  /**
   * What is in a folder, read once per run and created if needed.
   * @returns {{taken: Map<string, string>, uploaded: Set<string>}} The paths there by
   *   file name, and the names this run added.
   */
  async #open(folder, folders) {
    const key = nameKey(folder);
    if (!folders.has(key)) {
      folders.set(key, null);
      try {
        const paths = await this.io.ensureFolder(folder);
        folders.set(key, { taken: new Map(paths.map(p => [nameKey(baseName(p)), p])), uploaded: new Set() });
      } catch (err) {
        this.folderFailed = folder;
        throw err;
      }
    }
    // Tried already in this run: fail the rest of its files without asking again.
    if (!folders.get(key)) throw new Error(`Could not open ${folder}`);
    return folders.get(key);
  }

  #finish() {
    this.current = null;
    this.status = 'done';
    this.#changed();
  }

  /** The path of the same song in another playlist, or uploaded earlier in this import. */
  #reuse({ existing, elsewhere, choice }) {
    if (existing || !elsewhere || choice !== 'reuse') return undefined;
    return elsewhere.path ?? elsewhere.twin.path;
  }

  /** Get the track's file onto the server without overwriting anything unasked. */
  async #place(track, { taken, uploaded }) {
    let name = safeFileName(track.fileName);
    const there = taken.get(nameKey(name));
    if (there) {
      // Only a file the user was told about may be reused or replaced. One from this
      // same import, or one that appeared since, is a different file with the same name.
      const choice = track.existing && !uploaded.has(nameKey(name)) ? track.choice : 'both';
      if (choice === 'reuse') return there;
      if (choice === 'replace') name = baseName(there);
      else name = uniqueName(name, n => taken.has(nameKey(n)));
    }
    const path = await this.io.upload(track.folder, track.file, name);
    taken.set(nameKey(name), path);
    uploaded.add(nameKey(name));
    track.uploaded = true;
    return path;
  }

  async #add(track) {
    const { target } = track;
    if (!target.playlistId) {
      target.playlistId = (await this.io.createPlaylist(target)).id;
      target.created = true;
    }
    const playlist = this.playlist(target);
    if (!playlist) throw new Error('The playlist no longer exists');
    target.sortBase ??= Math.max(0, ...Array.from(playlist.sounds, s => s.sort ?? 0));
    // Options the user left alone are left out, so Foundry's and other modules' defaults apply.
    track.soundId = await this.io.createSound(playlist, {
      name: track.name.trim() || track.fileName,
      path: track.path,
      sort: target.sortBase + ((this.tracks.indexOf(track) + 1) * SORT_STEP),
      ...(track.description && { description: track.description }),
      ...this.io.soundDefaults(target),
      ...this.options,
    });
  }

  #changed() { this.onChange?.(this); }
}

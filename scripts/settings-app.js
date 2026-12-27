import { ThemeManager } from './lib.js';
import { MODULE_ID, SETTINGS } from './constants.js';
import { playlistTypes } from './io.js';
import { folderProblem, normalizeFolder } from './files.js';
import { editablePlaylists, getSetting, otherImporters } from './settings.js';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const choices = (group, keys) => Object.fromEntries(keys.map(k => [k, game.i18n.localize(`SMI.Settings.${group}.${k}`)]));

export class SettingsApp extends HandlebarsApplicationMixin(ApplicationV2) {

  static DEFAULT_OPTIONS = {
    id: 'smi-settings',
    tag: 'form',
    classes: ['smi-window', 'smi-settings'],
    window: { title: 'SMI.Settings.Title', icon: 'fa-solid fa-gear' },
    position: { width: 640 },
    form: { handler: SettingsApp.#onSubmit },
    actions: { cancel: SettingsApp.#onCancel },
  };

  static PARTS = {
    body: { template: `modules/${MODULE_ID}/templates/settings.hbs`, scrollable: ['.smi-body'] },
  };

  /** Foundry would also let in players who may change world settings. */
  _canRender(options) {
    return game.user.isGM ? super._canRender(options) : false;
  }

  async _prepareContext(options) {
    const outside = choices('Outside', ['ask', 'new']);
    for (const playlist of editablePlaylists()) {
      outside[playlist.id] = game.i18n.format('SMI.Settings.Outside.playlist', { name: playlist.name });
    }
    const values = Object.fromEntries(Object.values(SETTINGS).map(k => [k, getSetting(k)]));
    if (!(values[SETTINGS.OUTSIDE] in outside)) values[SETTINGS.OUTSIDE] = 'ask'; // its playlist was deleted
    const others = otherImporters();
    return {
      ...await super._prepareContext(options),
      values,
      choices: {
        subfolders: choices('Subfolders', ['playlist', 'dropped', 'none']),
        duplicates: choices('Duplicates', ['reuse', 'both', 'replace', 'skip']),
        onDrop: choices('OnDrop', ['review', 'now']),
        outside,
        types: playlistTypes(),
        others: choices('Others', ['mine', 'theirs']),
      },
      others: others.length ? game.i18n.format('SMI.Settings.Others.Hint', { modules: new Intl.ListFormat(game.i18n.lang).format(others) }) : null,
    };
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    ThemeManager.applyToElement(this.element, MODULE_ID);
  }

  static async #onSubmit(_event, _form, formData) {
    const values = { ...formData.object };
    values[SETTINGS.FOLDER] = normalizeFolder(values[SETTINGS.FOLDER]);
    const problem = folderProblem(values[SETTINGS.FOLDER]);
    if (problem) {
      const note = this.element.querySelector('.smi-error');
      note.textContent = game.i18n.localize(`SMI.FolderError.${problem}`);
      note.hidden = false;
      return this.element.querySelector(`[name="${SETTINGS.FOLDER}"] input`)?.focus();
    }
    for (const key of Object.values(SETTINGS)) {
      if (key in values) await game.settings.set(MODULE_ID, key, values[key]);
    }
    await this.close();
  }

  static #onCancel() { return this.close(); }
}

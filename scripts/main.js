import { registerModule } from './lib.js';
import { MODULE_ID } from './constants.js';
import { registerSettings } from './settings.js';
import { onPlaylistMenu, onRenderPlaylists, onRenderSidebar } from './drop.js';
import { openImport, openUpdate } from './import-app.js';

registerModule({
  id: MODULE_ID,
  templates: ['import.hbs', 'settings.hbs'],
  settings: registerSettings,
  theme: { windowClass: 'smi-window' },
  api: () => ({ open: openImport, update: openUpdate }),
});

Hooks.on('renderPlaylistDirectory', onRenderPlaylists);
Hooks.on('renderSidebar', onRenderSidebar);
Hooks.on('getPlaylistContextOptions', onPlaylistMenu);

# Music Importer plan

Module id: `scorpious187s-music-importer`. Foundry v14, any game system. Requires `scorpious187s-lib`.

The [mockup](mockup/index.html) shows every screen described here.

## What it does

1. Drag audio files from your computer onto the Playlists tab.
2. Drop them on a playlist to add to it, or anywhere else on the tab to choose a playlist.
3. Check the names and destination in the import window, then import.

The files upload to your configured folder and appear in the playlist as ordinary Foundry tracks. If the module is later removed, the playlists and tracks keep working.

## Features

### Version 0.1: drop, review, import

| Feature | Behavior |
| --- | --- |
| Drop on a playlist | That playlist is selected in the import window. |
| Drop elsewhere on the tab | Uses the "Dropped outside a playlist" setting: ask, create a new playlist, or always use one playlist. |
| Import Music button | Opens the same window with a file picker. Also on each playlist's right-click menu. |
| Import window | Choose the playlist and folder, rename tracks, listen before uploading, leave tracks out. |
| Skip the review | Hold Shift while dropping, or turn the review off in settings. |
| Files already in the folder | Use the existing file (default), keep both, replace, or skip. |
| Track options | Volume, audio channel, fade, repeat. Anything left alone uses the normal default. |
| Progress | Per file. Closing the window does not stop the import. |
| Failures | One failed file does not stop the rest. Failed files can be retried. |
| Undo | Removes the tracks that were just added. Uploaded files stay, because Foundry cannot delete files. |

### Version 0.2: larger imports

- Drop a folder to make a playlist from it, or several folders to make several playlists
- Drop on a playlist folder to create the new playlist inside it
- Read titles and track numbers stored in the files
- Drag to reorder tracks before importing
- Hover over the Playlists tab icon while dragging to switch to that tab

### Not planned

Converting formats, changing loudness, downloading from links, and playback features. Other modules already handle playback well.

## Settings

| Setting | Default |
| --- | --- |
| Upload folder | `music`, shared by all worlds |
| Sort into subfolders | One per playlist |
| If a file already exists | Use the file already there |
| When files are dropped | Review before importing |
| Dropped outside a playlist | Ask which playlist |
| Clean up names | Remove track numbers, turn underscores into spaces |
| Other import modules | Music Importer handles drops. Shown only when one is active. |

All are world settings. Folders inside `modules/` and `systems/` are refused, because updates erase them.

Only people who can upload files and edit or create playlists see any part of the module. It uses Foundry's own permissions and adds none.

## Staying compatible with other playlist modules

Other modules replace the Playlists tab or patch its methods. This one does neither.

1. **Listen, don't replace.** It never sets `CONFIG.ui.playlists`, never patches `PlaylistDirectory`, and does not need libWrapper. It attaches listeners to the tab's outer element from the `renderPlaylistDirectory` hook, once per element, so a popped-out tab works too.
2. **Only react to files.** The listeners ignore any drag that does not contain files, so moving tracks and playlists around is untouched.
3. **One module acts on each drop.** File drops are caught in the capture phase and ended with `stopImmediatePropagation()`, so another module cannot upload the same files again.
4. **Use the tab's common markup.** Playlists are found by `.playlist[data-entry-id]`, which core, Monk's Sound Enhancements and Playlist Enchantment all keep. Nothing depends on another module's markup.
5. **Create tracks the normal way.** Tracks go through `createEmbeddedDocuments`, so other modules' hooks run. `volume` is left out unless the user sets it, because The Sound of Silence applies its own new-track volume only when it is missing.
6. **Keep styles separate.** Every class starts with `smi-`. The button uses Foundry's own button styles, so Foundry, the HUD and other modules can style it.

### What was checked

Checked on Foundry 14.371 with dnd5e 6.1.2 on 2026-12-26. "Tested" means a throwaway prototype of the listener ran in a test world, using simulated drop events. "Read" means source code only.

| Module | What it does to the tab | Result |
| --- | --- | --- |
| The Sound of Silence 14.16.1 | Wraps tab methods, adds buttons to each playlist | Tested. Drops land on the right playlist, its buttons still appear, dragging tracks still works. |
| Monk's Sound Enhancements 14.01 | Replaces the tab with its own version | Tested together with The Sound of Silence. Same result. |
| Playlist Enchantment 2.0.3 | Replaces the tab, **and uploads dropped files itself** | Read. Needs rule 3 and the "Other import modules" setting. |
| Playlist Importer 14.0.2 | Adds buttons, **and accepts dropped files itself** | Read. Same handling. |
| Dynamic Soundscapes 5.0.0 | Adds a button and changes playback buttons | Read. No overlap found. |
| Tabletop RPG Music Filter 2.0.1 | Adds a button and a menu entry | Read. No overlap found. |

Still to test: a real drag from the desktop, Playlist Enchantment and Playlist Importer running, and adding tracks to a playlist while it plays.

## Foundry behavior the module has to handle

- **Uploading a file with an existing name replaces it without a warning.** Confirmed in the test world. The module lists the folder first and compares names without regard to case.
- **Files cannot be moved, renamed or deleted afterwards.** This is why the folder and duplicates are settled before uploading.
- **New tracks all get the same sort position.** The module sets `sort` so that manually ordered playlists keep the import order. Playlists sort alphabetically by default.
- **Foundry accepts MIDI files, but browsers can't play them.** They are listed but cannot be selected.
- **Progress is per file.** Foundry's upload function does not report progress within a file. Uploads go through `CONFIG.ux.FilePicker` so that hosts that replace it still work.
- **Foundry already has a Bulk Import** for files that are on the server. This module covers files that are on your computer.

## Theming

- Windows register with the library through `registerModule({ theme: { windowClass: 'smi-window' } })` and read `--s187-*` variables directly. They follow the Family Theme, custom themes and Match My HUD.
- No colors, fonts or corner sizes are written into the stylesheet.
- Parts drawn on the tab while dragging use the same variables. The library sets them on the whole page, so they work outside its windows.
- Status is always written in words, with a colored dot as an extra.
- Small print is mixed from `--s187-text-primary`. `--s187-text-secondary` falls below the usual 4.5:1 contrast guideline in 11 of the library's 56 themes.
- Main buttons use the library's button colors. Arcane, Frost and Asylum are a little below that guideline (3.3 to 4.3). That is best fixed in the library, for every module at once.

## Files

```
module.json
scripts/
  main.js         startup, hooks, public API
  lib.js          the one import of scorpious187s-lib
  constants.js    ids and setting names
  settings.js     settings and the settings window
  drop.js         listeners and highlighting on the tab
  files.js        file types, names, duplicate check
  importer.js     upload queue, track creation, undo
  import-app.js   the import window
templates/  styles/  lang/en.json
```

`files.js` and the queue in `importer.js` do not touch the screen, so they can be tested in Node.

Other modules and macros get `game.modules.get('scorpious187s-music-importer').api.open({ playlist, files })`.

## Build order

1. Settings, folder check, duplicate check and upload queue, with Node tests
2. Import window
3. Drop listeners, button and menu entry
4. Test with each module in the table above, on D&D 5e and one Pathfinder or Starfinder world
5. Release 0.1.0 and add the module to the update feed
6. Version 0.2 features

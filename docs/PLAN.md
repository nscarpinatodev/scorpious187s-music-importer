# Music Importer plan

Module id: `scorpious187s-music-importer`. Foundry v14, any game system. Requires `scorpious187s-lib`.

Versions 0.1 to 0.3 are built. The [mockup](mockup/index.html) shows the original design.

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
| Import Music button | Opens the same window, where Add Files picks files from your computer. Also on each playlist's right-click menu. |
| Import window | Choose the playlist and folder, rename tracks, listen before uploading, leave tracks out. |
| Skip the review | Hold Shift while dropping, or turn the review off in settings. |
| Files already in the folder | Use the existing file (default), keep both, replace, or skip. |
| Track options | Volume, audio channel, fade, repeat. Anything left alone uses the normal default. |
| Progress | Per file. Closing the window does not stop the import. |
| Failures | One failed file does not stop the rest. Failed files can be retried. |
| Undo | Removes the tracks that were just added. Uploaded files stay, because Foundry cannot delete files. |

### Version 0.2: larger imports

| Feature | Behavior |
| --- | --- |
| Drop folders | Each folder that holds music becomes a playlist. "Disc 1", "CD2" and "Side A" folders count as part of the folder above them. Hidden files are ignored. |
| Drop folders on a playlist | Everything goes into that playlist. The window can still switch to one playlist per folder. |
| Drop on a folder of playlists | New playlists are made inside it. The window has the same choice. |
| Stored titles and numbers | Read from MP3, AAC, FLAC, Ogg, Opus, M4A and WAV files. Numbers set the order only when every track in a folder has its own. |
| Reorder | Drag by the handle or use the arrow keys. Tracks can move between new playlists. |
| Hover to open the tab | Half a second over the Playlists icon opens the tab. A drop on the icon works too. |

New playlists use manual sorting, because Foundry's default is by name and would hide the order of the import.

### Version 0.3: types, reuse, updates, credits

| Feature | Behavior |
| --- | --- |
| Gamemasters only | Only Gamemasters and Assistant GMs can use any part of the module. |
| Playlist types | Music in order, Music shuffled, Ambience, Soundboard. Sets mode, channel and fade, and repeats Ambience tracks. One for all, or one per dropped folder. |
| Songs already on the server | Tracks are compared with the files behind every playlist, and with each other. A match in file name or track name, plus the exact size, reuses the file. |
| Different file, same name | Kept beside the one in the folder instead of being mistaken for it. |
| Add New Files From Folder | Lists what a playlist's folder has that the playlist doesn't, including disc folders. Files used by other playlists start unselected. |
| Credits | Artist, album, copyright and license go in the track's description. Foundry shows descriptions as HTML, so the text is escaped. |

### Considered for later

- Even out volume by turning loud tracks down, without changing files.
- Drop music on a scene to place it as an ambient sound.

### Not planned

Converting formats, changing loudness, downloading from links, and playback features. Other modules already handle playback well.

## Settings

| Setting | Default |
| --- | --- |
| Upload folder | `music`, shared by all worlds |
| Sort into subfolders | One per playlist. Can also match the dropped folders. |
| If a file already exists | Use the file already there |
| When files are dropped | Review before importing |
| Dropped outside a playlist | Ask which playlist |
| New playlists are | Music, in order |
| Track names | Use stored titles and track numbers, remove track numbers from file names, turn underscores into spaces |
| Credits | Save them in each track's description |
| Other import modules | Music Importer handles drops. Shown only when one is active. |

All are world settings. Folders inside `modules/` and `systems/` are refused, because updates erase them.

Only Gamemasters and Assistant GMs see any part of the module. They also need Foundry's own permissions to browse and upload files and to edit or create playlists.

## Staying compatible with other playlist modules

Other modules replace the Playlists tab or patch its methods. This one does neither.

1. **Listen, don't replace.** It never sets `CONFIG.ui.playlists`, never patches `PlaylistDirectory`, and does not need libWrapper. It attaches listeners to the tab's outer element from the `renderPlaylistDirectory` hook, once per element, so a popped-out tab works too.
2. **Only react to files.** The listeners ignore any drag that does not contain files, so moving tracks and playlists around is untouched.
3. **One module acts on each drop.** File drops are caught in the capture phase and ended with `stopImmediatePropagation()`, so another module cannot upload the same files again.
4. **Use the tab's common markup.** Playlists are found by `.playlist[data-entry-id]`, which core, Monk's Sound Enhancements and Playlist Enchantment all keep. Nothing depends on another module's markup.
5. **Create tracks the normal way.** Tracks go through `createEmbeddedDocuments`, so other modules' hooks run. `volume` is left out unless the user sets it, because The Sound of Silence applies its own new-track volume only when it is missing.
6. **Keep styles separate.** Every class starts with `smi-`. The button uses Foundry's own button styles, so Foundry, the HUD and other modules can style it.

### What was checked

Checked on Foundry 14.371 with dnd5e 6.1.2 on 2026-12-26. "Tested" means the module ran in a test world with the module switched on, using simulated drops with real uploads. "Read" means source code only.

| Module | What it does to the tab | Result |
| --- | --- | --- |
| The Sound of Silence 14.16.1 | Wraps tab methods, adds buttons to each playlist | Tested. Drops land on the right playlist and dragging tracks still works. Its playlist buttons only appear after the tab redraws once, with or without this module. |
| Monk's Sound Enhancements 14.01 | Replaces the tab with its own version | Tested with the others on. Same result. |
| Playlist Enchantment 2.0.3 | Replaces the tab, **and uploads dropped files itself** | Tested with the others on. One drop made one upload and one track. |
| Playlist Importer 14.0.2 | Adds buttons, **and accepts dropped files itself** | Tested with the others on. Same result. |
| Dynamic Soundscapes 5.0.0 | Adds a button and changes playback buttons | Read. No overlap found. |
| Tabletop RPG Music Filter 2.0.1 | Adds a button and a menu entry | Read. No overlap found. |

Folder drops and the tab hover were tested with all four on together as well.

Also tested: a 200-file folder, dragging tracks to reorder with a real mouse, adding a track to a playlist while it plays, file and folder names with spaces and symbols, a popped-out tab, and a player without upload permission.

Version 0.3 was tested the same way: every type, reuse across and within imports, folder updates, retry and undo, and all four modules on together. A player with every upload, playlist and settings permission saw nothing, and an Assistant GM with the normal permissions saw everything. New text fits in all 57 library themes.

Every feature from 0.1 to 0.3 was then tested in a Pathfinder world (pf2e 8.7.2) and a Starfinder world (sf2e 1.7.2, about 70 other modules on), including playback, all four modules together and the Gamemaster-only limit. No changes were needed.

Dragging from the desktop was tested by hand. Still to test: large files and hosted servers.

## Foundry behavior the module has to handle

- **Uploading a file with an existing name replaces it without a warning.** Confirmed in the test world. The module lists the folder first and compares names without regard to case.
- **Files cannot be moved, renamed or deleted afterwards.** This is why the folder and duplicates are settled before uploading.
- **New tracks all get the same sort position.** The module sets `sort` so that manually ordered playlists keep the import order. Playlists sort alphabetically by default.
- **Foundry accepts MIDI files, but browsers can't play them.** They are listed but cannot be selected.
- **Progress is per file.** Foundry's upload function does not report progress within a file. Uploads go through `CONFIG.ux.FilePicker` so that hosts that replace it still work.
- **Storage is Foundry's user data only.** S3 and other storage are refused for now.
- **Foundry already has a Bulk Import** for files that are on the server. It adds everything in a folder by file name. Add New Files From Folder also reads titles, order and credits, and lets you choose.
- **Sizes come from the web server.** Comparing songs asks for each likely file's size with a HEAD request. If a host doesn't answer, the song just counts as new.
- **In a playlist that plays everything at once, tracks don't repeat on their own.** Ambience sets repeat on each track, and tracks added later follow the others.

## Theming

- Windows register with the library through `registerModule({ theme: { windowClass: 'smi-window' } })` and read `--s187-*` variables directly. They follow the Family Theme, custom themes and Match My HUD.
- No colors, fonts or corner sizes are written into the stylesheet.
- Parts drawn on the tab while dragging use the same variables. The library sets them on the whole page, so they work outside its windows.
- Status is always written in words, with a colored dot as an extra.
- Small print is mixed from `--s187-text-primary`. `--s187-text-secondary` falls below the usual 4.5:1 contrast guideline in 11 of the library's themes.
- Main buttons use the library's button colors. Arcane, Frost and Asylum are a little below that guideline (3.3 to 4.3). That is best fixed in the library, for every module at once.

## Files

```
module.json
scripts/
  main.js         startup, hooks, public API
  lib.js          the one import of scorpious187s-lib
  constants.js    ids and setting names
  settings.js     settings and permission checks
  settings-app.js the settings window
  drop.js         listeners and highlighting on the tab
  files.js        names, folders, order, duplicate check
  tags.js         titles, track numbers and credits stored in files
  importer.js     upload queue, track creation, undo
  io.js           the Foundry calls the queue makes, playlist types
  import-app.js   the import window
templates/  styles/  lang/en.json
```

`files.js`, `tags.js` and the queue in `importer.js` do not touch the screen, so they can be tested in Node.

Other modules and macros get `game.modules.get('scorpious187s-music-importer').api.open({ playlist, files })` and `api.update(playlist)`.

## Next steps

1. Release, and add the module to the update feed
2. Consider S3 and other storage, if anyone needs it

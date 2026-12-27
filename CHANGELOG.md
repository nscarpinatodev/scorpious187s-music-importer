# Changelog

## 0.3.0

- Only Gamemasters and Assistant GMs can use the module, whatever other permissions players have.
- Choose a type for new playlists: Music in order, Music shuffled, Ambience or Soundboard. This sets how the playlist plays, its audio channel and its fade. Each folder you drop can have its own type.
- Songs that another playlist already uses are found and reused instead of being uploaded again. The same goes for a song that is in one import twice.
- A file in the folder with the same name but different contents is no longer used in place of yours. Both are kept, unless you choose otherwise.
- **Add New Files From Folder** on a playlist's right-click menu adds music that is in its folder on the server but not in the playlist.
- Artist, album, copyright and license details stored in the files are saved in each track's description. This can be turned off in the settings.
- Tracks added to a playlist where every track repeats now repeat too.
- The import window is a little wider, so the choices for existing files are no longer cut off in some themes.

## 0.2.0

- Drop folders to turn each one into a playlist. Folders inside them count too, except discs of an album ("Disc 1", "CD2"), which stay together.
- Drop on a folder in the Playlists tab to put the new playlists inside it, or choose the folder in the import window.
- Track titles and numbers stored in the files are used for names and order. This can be turned off in the settings.
- Reorder tracks before importing by dragging them or with the arrow keys. You can also move them between new playlists.
- Hold files over the Playlists tab icon to open the tab, or drop them right on the icon.
- New setting to keep your dropped folder structure when uploading.
- New playlists are sorted manually, so they keep the order of the import.

## 0.1.0

First version. Requires Foundry v14 and Scorpious187's Module Library.

- Drop audio files on the Playlists tab to upload them and add them to a playlist. Drop on a playlist to add to it, or elsewhere on the tab to choose one.
- **Import Music** button on the tab, and **Import Music Here** on each playlist's right-click menu.
- Import window: choose the playlist and folder, rename tracks, listen before uploading, and leave tracks out.
- Track options for volume, audio channel, fade and repeat.
- Files already in the folder are never replaced unless you ask. Use the existing file, keep both, replace it, or skip it.
- Hold Shift while dropping to skip the review.
- Imports continue when you close the window. Failed files can be retried, and an import can be undone.
- Works alongside The Sound of Silence, Monk's Sound Enhancements, Playlist Enchantment and Playlist Importer.
- Follows the library's themes.

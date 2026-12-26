# Scorpious187's Music Importer

A Foundry VTT v14 module for adding music by dropping files on the Playlists tab. It uploads them to a folder you choose and adds them to the playlist you choose.

![The import window, with the destination playlist, folder, and track list](docs/screenshots/review.jpg)

## Using it

1. Drag audio files from your computer onto the Playlists tab.
2. Drop them on a playlist to add to it, or anywhere else on the tab to choose a playlist or make a new one.
3. Check the names and folder, then import.

You can also use the **Import Music** button on the tab, or right-click a playlist and choose **Import Music Here**.

### Folders

Drop a folder to make a playlist from it. If it holds other folders with music in them, each becomes its own playlist, except the discs of an album, which stay together. To put the music in one playlist instead, change **Add to playlist**, or drop the folder on a playlist to begin with.

Drop on a folder in the Playlists tab to put the new playlists inside it.

![Importing a folder that makes three playlists](docs/screenshots/folders.jpg)

### Order and names

Tracks are named and ordered by the titles and track numbers stored in the files. Files without a title are named after the file, and a folder where some tracks have no number is ordered by file name. Drag a track by its handle to move it, or select the handle and use the up and down arrow keys. Tracks can move between new playlists too.

Playlists made by an import are set to manual sorting so they keep this order. Playlists you already have keep their own sorting, which in Foundry is usually by name.

### Shortcuts

Hold files over the Playlists tab icon to open the tab, or drop them on the icon.

Hold **Shift** while dropping to import right away without the review. Undo is only offered in the import window, so it isn't available for these imports unless something fails.

<img src="docs/screenshots/dragging.jpg" width="300" alt="Dragging files over the Playlists tab, with one playlist highlighted">

## Settings

Open **Configure Settings**, find Music Importer, and choose **Configure Music Importer**.

Files go into a folder named `music`, shared by all your worlds, with one subfolder per playlist. You can change both, or keep the structure of the folders you drop, along with what happens to files that already exist, where files go when dropped outside a playlist, and how track names are tidied.

## Good to know

- Only people who can browse and upload files, and who can edit or create a playlist, see any part of this module.
- Foundry can't delete uploaded files. Undo Import removes the tracks but leaves the files in the folder.
- Browsers can't play MIDI, so MIDI files are listed but can't be imported.
- Files are stored in Foundry's user data. Amazon S3 and other storage aren't supported yet.
- If you remove the module, your playlists and tracks keep working.

## Other playlist modules

Tested with The Sound of Silence, Monk's Sound Enhancements, Playlist Enchantment and Playlist Importer all switched on together. The last two also accept dropped files. Music Importer handles drops by default, and a setting lets you leave them to the other module.

## Requirements

- Foundry VTT v14
- [Scorpious187's Module Library](https://github.com/nscarpinatodev/scorpious187s-lib) 0.6.0 or later, which supplies the themes

## For developers

`game.modules.get('scorpious187s-music-importer').api.open({ playlist, files })` opens the import window. Both options can be left out. `playlist` is a playlist or its id, and `files` is a list of `File` objects.

Run the tests with `node --test tests/*.test.mjs`. The [plan](docs/PLAN.md) explains the design and what comes next.

## License

[MIT](LICENSE)

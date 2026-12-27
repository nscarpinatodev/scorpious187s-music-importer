# Scorpious187's Music Importer

A Foundry VTT v14 module for adding music by dropping files on the Playlists tab. It uploads them to a folder you choose and adds them to the playlist you choose.

![The import window, with the destination playlist, folder, and track list](docs/screenshots/review.jpg)

## Installing

In Foundry's setup screen, open **Add-on Modules**, choose **Install Module**, and paste this into **Manifest URL**:

```
https://github.com/nscarpinatodev/scorpious187s-music-importer/releases/latest/download/module.json
```

Foundry offers to install Scorpious187's Module Library with it. Then turn both on in your world under **Manage Modules**.

## Using it

1. Drag audio files from your computer onto the Playlists tab.
2. Drop them on a playlist to add to it, or anywhere else on the tab to choose a playlist or make a new one.
3. Check the names and folder, then import.

You can also use the **Import Music** button on the tab, or right-click a playlist and choose **Import Music Here**.

### Playlist types

A new playlist can be one of these. You can change it later in Foundry like any other playlist.

| Type | What it does |
| --- | --- |
| Music, in order | One track after another, with a 2-second fade |
| Music, shuffled | The same, in random order |
| Ambience | All tracks together on repeat, on the Environment channel, with a 2-second fade |
| Soundboard | Each sound plays only when you click it, on the Environment channel |

### Folders

Drop a folder to make a playlist from it. If it holds other folders with music in them, each becomes its own playlist, except the discs of an album, which stay together. To put the music in one playlist instead, change **Add to playlist**, or drop the folder on a playlist to begin with.

Drop on a folder in the Playlists tab to put the new playlists inside it.

![Importing a folder that makes three playlists](docs/screenshots/folders.jpg)

When a drop makes several playlists, each can have its own type.

### Songs you already have

If another playlist already uses a song, its file is used again instead of being uploaded twice. The list says so, and lets you upload a copy or skip the track. Songs count as the same when the file name or track name matches and the files are exactly the same size.

If the upload folder has a different file with the same name, both are kept.

### Music that is already on the server

Right-click a playlist and choose **Add New Files From Folder** to see the music in its folder that it doesn't have yet. You can pick another folder in the window. Files that another playlist uses are listed but not selected. Disc folders are included, and other folders inside it are not.

### Order and names

Tracks are named and ordered by the titles and track numbers stored in the files. Files without a title are named after the file, and a folder where some tracks have no number is ordered by file name. Drag a track by its handle to move it, or select the handle and use the up and down arrow keys. Tracks can move between new playlists too.

Playlists made by an import are set to manual sorting so they keep this order. Playlists you already have keep their own sorting, which in Foundry is usually by name.

Artist, album, copyright and license details in the files are saved in each track's description. Edit a track to see them.

### Shortcuts

Hold files over the Playlists tab icon to open the tab, or drop them on the icon.

Hold **Shift** while dropping to import right away without the review. Undo is only offered in the import window, so it isn't available for these imports unless something fails.

<img src="docs/screenshots/dragging.jpg" width="300" alt="Dragging files over the Playlists tab, with one playlist highlighted">

## Settings

Open **Configure Settings**, find Music Importer, and choose **Configure Music Importer**.

Files go into a folder named `music`, shared by all your worlds, with one subfolder per playlist. You can change both, or keep the structure of the folders you drop, along with what happens to files that already exist, where files go when dropped outside a playlist, the usual type for new playlists, how track names are tidied, and whether credits are saved.

## Good to know

- Only Gamemasters and Assistant GMs can use this module. Players never see it, even if they are allowed to upload files. Foundry's own permissions to browse and upload files apply as well.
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

`game.modules.get('scorpious187s-music-importer').api.open({ playlist, files })` opens the import window. Both options can be left out. `playlist` is a playlist or its id, and `files` is a list of `File` objects. `api.update(playlist)` opens Add New Files From Folder.

Run the tests with `node --test tests/*.test.mjs`. The [plan](docs/PLAN.md) explains the design and what comes next.

## License

[MIT](LICENSE)

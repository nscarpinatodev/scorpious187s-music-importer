/**
 * Titles, track numbers and credits stored inside audio files. Reads only the parts of a
 * file it needs, and nothing here touches Foundry or the page.
 *
 * Covers ID3v2 (MP3, AAC, WAV), FLAC, Ogg Vorbis, Opus, MP4 and WAV INFO.
 */

const CHUNK = 65536;

/** Limits for damaged files: parts walked, and bytes of tag text held at once. */
const MAX_PARTS = 2000;
const MAX_TAG = 4 * 1048576;
const MAX_TEXT = 500;

/** Keep the first of each tag, except artists: a file can name each on its own. */
function put(tags, key, value) {
  if (key === 'artist' && tags.artist) tags.artist += `, ${value}`;
  else tags[key] ??= value;
}

/** Reads pieces of a file, keeping the last chunk because most reads are close together. */
class Reader {
  constructor(blob) {
    this.blob = blob;
    this.size = blob.size;
  }

  #start = 0;
  #data = new Uint8Array(0);

  /** Returns fewer bytes than asked for at the end of the file. */
  async read(position, length) {
    const wanted = Math.min(length, this.size - position);
    if (!(wanted > 0)) return new Uint8Array(0);
    if (position < this.#start || position + wanted > this.#start + this.#data.length) {
      this.#data = new Uint8Array(await this.blob.slice(position, position + Math.max(wanted, CHUNK)).arrayBuffer());
      this.#start = position;
    }
    return this.#data.subarray(position - this.#start, position - this.#start + wanted);
  }
}

/**
 * @param {Blob} blob
 * @returns {Promise<{title?: string, track?: number, disc?: number, artist?: string,
 *   album?: string, copyright?: string, license?: string}>} Only what the file has. Never rejects for a damaged file.
 */
export async function readTags(blob) {
  try {
    const reader = new Reader(blob);
    let found = {};
    let start = 0;
    if (ascii(await reader.read(0, 3)) === 'ID3') {
      const id3 = await readId3(reader, 0);
      found = id3.tags;
      start = id3.end;
    }
    const head = await reader.read(start, 12);
    let more = {};
    if (ascii(head, 0, 4) === 'fLaC') more = await readFlac(reader, start + 4);
    else if (ascii(head, 0, 4) === 'OggS') more = await readOgg(reader, start);
    else if (ascii(head, 4, 8) === 'ftyp') more = await readMp4(reader);
    else if (ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 12) === 'WAVE') more = await readWav(reader);
    return tidy({ ...found, ...more });
  } catch {
    return {};
  }
}

/** Drop empty values, and take 3 from "3/12". */
function tidy({ track, disc, ...texts }) {
  const number = value => {
    const n = parseInt(value, 10);
    return n > 0 ? n : undefined;
  };
  const text = value => value?.replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT) || undefined;
  const tags = { track: number(track), disc: number(disc) };
  for (const [key, value] of Object.entries(texts)) tags[key] = text(value);
  return Object.fromEntries(Object.entries(tags).filter(([, value]) => value !== undefined));
}

/* -------------------------------------------- */
/*  Numbers and text                            */
/* -------------------------------------------- */

const ascii = (bytes, from = 0, to = bytes.length) => String.fromCharCode(...bytes.subarray(from, to));
const be = (bytes, at, length) => { let n = 0; for (let i = 0; i < length; i++) n = (n * 256) + (bytes[at + i] ?? 0); return n; };
const le = (bytes, at, length) => { let n = 0; for (let i = length - 1; i >= 0; i--) n = (n * 256) + (bytes[at + i] ?? 0); return n; };
/** ID3 sizes use seven bits of each byte. */
const syncsafe = (bytes, at) => [0, 1, 2, 3].reduce((n, i) => (n * 128) + (bytes[at + i] & 127), 0);
const utf8 = bytes => new TextDecoder('utf-8').decode(bytes);

/* -------------------------------------------- */
/*  ID3v2                                       */
/* -------------------------------------------- */

const ID3_FRAMES = {
  TIT2: 'title', TT2: 'title', TRCK: 'track', TRK: 'track', TPOS: 'disc', TPA: 'disc', TPE1: 'artist', TP1: 'artist',
  TALB: 'album', TAL: 'album', TCOP: 'copyright', TCR: 'copyright', WCOP: 'license', WCP: 'license',
};

/** Undo ID3's "unsynchronisation", which adds a zero after each 0xFF. */
function resync(bytes) {
  const out = new Uint8Array(bytes.length);
  let n = 0;
  for (let i = 0; i < bytes.length; i++) {
    out[n++] = bytes[i];
    if (bytes[i] === 0xff && bytes[i + 1] === 0) i++;
  }
  return out.subarray(0, n);
}

const latin = bytes => new TextDecoder('windows-1252').decode(bytes);

/** A text frame: one byte for the encoding, then values with an empty character between them. */
function id3Text(bytes) {
  const encoding = bytes[0];
  let body = bytes.subarray(1);
  if (encoding === 0) return latin(body).split('\0');
  if (encoding === 3) return utf8(body).split('\0');
  let bigEndian = encoding === 2;
  if (body[0] === 0xff && body[1] === 0xfe) { body = body.subarray(2); bigEndian = false; }
  else if (body[0] === 0xfe && body[1] === 0xff) { body = body.subarray(2); bigEndian = true; }
  return new TextDecoder(bigEndian ? 'utf-16be' : 'utf-16le').decode(body).split('\0');
}

async function readId3(reader, start) {
  const header = await reader.read(start, 10);
  const version = header[3];
  const flags = header[5];
  const size = syncsafe(header, 6);
  const tags = {};
  const end = start + 10 + size + (flags & 0x10 ? 10 : 0);
  if (version < 2 || version > 4) return { tags, end };

  // Before 2.4 the whole tag is altered at once, so it has to be restored first.
  let source = reader;
  let position = start + 10;
  let limit = position + size;
  if (flags & 0x80 && version < 4) {
    source = new Reader(new Blob([resync(await reader.read(position, Math.min(size, MAX_TAG)))]));
    position = 0;
    limit = source.size;
  }
  if (flags & 0x40 && version > 2) {
    const extended = await source.read(position, 4);
    position += version === 4 ? syncsafe(extended, 0) : 4 + be(extended, 0, 4);
  }

  const old = version === 2;
  const headerSize = old ? 6 : 10;
  for (let i = 0; i < MAX_PARTS && position + headerSize < limit; i++) {
    const frame = await source.read(position, headerSize);
    if (!frame[0]) break; // padding
    const id = ascii(frame, 0, old ? 3 : 4);
    const length = old ? be(frame, 3, 3) : version === 4 ? syncsafe(frame, 4) : be(frame, 4, 4);
    const frameFlags = old ? 0 : frame[9];
    const key = ID3_FRAMES[id];
    if (key && length > 1 && length < CHUNK) {
      let data = await source.read(position + headerSize, length);
      if (version === 4) {
        if (frameFlags & 0x01) data = data.subarray(4);
        if (frameFlags & 0x02 || flags & 0x80) data = resync(data);
      }
      // Skip compressed and encrypted frames.
      if (!(frameFlags & (version === 4 ? 0x0c : 0xc0))) {
        // Links have no encoding byte.
        const values = key === 'license' ? latin(data).split('\0') : id3Text(data);
        put(tags, key, key === 'artist' ? values.filter(Boolean).join(', ') : values[0]);
      }
    }
    position += headerSize + length;
  }
  return { tags, end };
}

/* -------------------------------------------- */
/*  FLAC and Ogg                                */
/* -------------------------------------------- */

const COMMENTS = {
  TITLE: 'title', TRACKNUMBER: 'track', DISCNUMBER: 'disc', ARTIST: 'artist', ALBUM: 'album', COPYRIGHT: 'copyright', LICENSE: 'license',
};

function vorbisComments(bytes) {
  const tags = {};
  let position = 4 + le(bytes, 0, 4);
  const count = Math.min(le(bytes, position, 4), MAX_PARTS);
  position += 4;
  for (let i = 0; i < count && position + 4 <= bytes.length; i++) {
    const length = le(bytes, position, 4);
    position += 4;
    if (length < CHUNK) {
      const text = utf8(bytes.subarray(position, position + length));
      const split = text.indexOf('=');
      const key = COMMENTS[text.slice(0, split).toUpperCase()];
      if (key) put(tags, key, text.slice(split + 1));
    }
    position += length;
  }
  return tags;
}

async function readFlac(reader, position) {
  for (let i = 0; i < MAX_PARTS; i++) {
    const header = await reader.read(position, 4);
    if (header.length < 4) break;
    const length = be(header, 1, 3);
    if ((header[0] & 127) === 4) return vorbisComments(await reader.read(position + 4, Math.min(length, MAX_TAG)));
    if (header[0] & 128) break;
    position += 4 + length;
  }
  return {};
}

/** The comments are the second packet, which can run across several pages. */
async function readOgg(reader, position) {
  const parts = [];
  let total = 0;
  let packet = 0;
  pages: for (let i = 0; i < MAX_PARTS && total < MAX_TAG; i++) {
    const header = (await reader.read(position, 27)).slice();
    if (ascii(header, 0, 4) !== 'OggS') break;
    const segments = (await reader.read(position + 27, header[26])).slice();
    position += 27 + segments.length;
    for (const length of segments) {
      if (packet === 1) {
        parts.push((await reader.read(position, length)).slice());
        total += length;
      }
      position += length;
      if (length < 255 && ++packet === 2) break pages;
    }
  }
  const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
  if (ascii(bytes, 1, 7) === 'vorbis') return vorbisComments(bytes.subarray(7));
  if (ascii(bytes, 0, 8) === 'OpusTags') return vorbisComments(bytes.subarray(8));
  if ((bytes[0] & 127) === 4) return vorbisComments(bytes.subarray(4)); // FLAC in Ogg
  return {};
}

/* -------------------------------------------- */
/*  MP4                                         */
/* -------------------------------------------- */

/** The atoms between two positions, as [name, start of contents, end]. */
async function* atoms(reader, position, end) {
  for (let i = 0; i < MAX_PARTS && position + 8 <= end; i++) {
    const header = await reader.read(position, 16);
    let size = be(header, 0, 4);
    let start = position + 8;
    if (size === 1) { size = be(header, 8, 8); start += 8; }
    else if (size === 0) size = end - position;
    if (size < start - position) return;
    yield [ascii(header, 4, 8), start, Math.min(position + size, end)];
    position += size;
  }
}

const MP4_ATOMS = {
  '\u00a9nam': 'title', trkn: 'track', disk: 'disc', '\u00a9ART': 'artist', '\u00a9alb': 'album', cprt: 'copyright',
};

async function readMp4(reader) {
  let range = [0, reader.size];
  for (const name of ['moov', 'udta', 'meta', 'ilst']) {
    let found = null;
    for await (const [id, start, end] of atoms(reader, ...range)) {
      if (id === name) { found = [name === 'meta' ? start + 4 : start, end]; break; }
    }
    if (!found) return {};
    range = found;
  }
  const tags = {};
  for await (const [id, start, end] of atoms(reader, ...range)) {
    const key = MP4_ATOMS[id];
    if (!key || end - start > CHUNK) continue;
    // A "data" atom: size, name, type and language, then the value.
    const value = (await reader.read(start, end - start)).subarray(16);
    tags[key] = key === 'track' || key === 'disc' ? be(value, 2, 2) : utf8(value);
  }
  return tags;
}

/* -------------------------------------------- */
/*  WAV                                         */
/* -------------------------------------------- */

const INFO = { INAM: 'title', ITRK: 'track', IPRT: 'track', IART: 'artist', IPRD: 'album', ICOP: 'copyright' };

async function readWav(reader) {
  let info = {};
  let id3 = {};
  let position = 12;
  for (let i = 0; i < MAX_PARTS && position + 8 <= reader.size; i++) {
    const header = await reader.read(position, 12);
    const id = ascii(header, 0, 4);
    const length = le(header, 4, 4);
    if (id === 'LIST' && ascii(header, 8, 12) === 'INFO') {
      info = readInfo(await reader.read(position + 12, Math.min(length - 4, MAX_TAG)));
    }
    else if (id.toLowerCase() === 'id3 ') id3 = (await readId3(reader, position + 8)).tags;
    position += 8 + length + (length % 2);
  }
  return { ...info, ...id3 };
}

function readInfo(bytes) {
  const tags = {};
  for (let at = 0; at + 8 <= bytes.length;) {
    const length = le(bytes, at + 4, 4);
    const key = INFO[ascii(bytes, at, at + 4)];
    if (key) tags[key] ??= utf8(bytes.subarray(at + 8, at + 8 + length)).split('\0')[0];
    at += 8 + length + (length % 2);
  }
  return tags;
}

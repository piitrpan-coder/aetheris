/**
 * Lehký offline parser metadat audiosouborů (bez externích knihoven).
 * Podporuje: MP3 (ID3v2.3/v2.4 + ID3v1), MP4/M4B/M4A (atomy moov/udta/meta/ilst),
 * FLAC (Vorbis comments + PICTURE) a OGG/Opus (Vorbis comments).
 */

const utf8Decoder = new TextDecoder('utf-8');
const latin1Decoder = new TextDecoder('iso-8859-1');
const utf16leDecoder = new TextDecoder('utf-16le');
const utf16beDecoder = new TextDecoder('utf-16be');

function cleanString(str) {
    return (str || '').replace(/\0+$/g, '').replace(/^\0+/g, '').trim();
}

function readAscii(bytes, start, end) {
    let out = '';
    const limit = Math.min(bytes.length, end);
    for (let i = start; i < limit; i++) {
        out += String.fromCharCode(bytes[i]);
    }
    return out;
}

function parseTrackInt(str) {
    if (!str) return null;
    const match = String(str).trim().match(/^(\d+)/);
    if (!match) return null;
    const n = parseInt(match[1], 10);
    return Number.isFinite(n) && n > 0 ? n : null;
}

function decodeId3Text(bytes, encoding) {
    if (!bytes || bytes.length === 0) return '';
    if (encoding === 0) {
        return cleanString(latin1Decoder.decode(bytes));
    }
    if (encoding === 1) {
        if (bytes.length >= 2) {
            if (bytes[0] === 0xff && bytes[1] === 0xfe) {
                return cleanString(utf16leDecoder.decode(bytes.subarray(2)));
            }
            if (bytes[0] === 0xfe && bytes[1] === 0xff) {
                return cleanString(utf16beDecoder.decode(bytes.subarray(2)));
            }
        }
        return cleanString(utf16leDecoder.decode(bytes));
    }
    if (encoding === 2) {
        return cleanString(utf16beDecoder.decode(bytes));
    }
    return cleanString(utf8Decoder.decode(bytes));
}

function findNullTerminator(bytes, start, twoBytes = false) {
    if (!twoBytes) {
        for (let i = start; i < bytes.length; i++) {
            if (bytes[i] === 0) return i;
        }
        return bytes.length;
    }
    for (let i = start; i + 1 < bytes.length; i += 2) {
        if (bytes[i] === 0 && bytes[i + 1] === 0) return i;
    }
    return bytes.length;
}

function decodeHexStringToBytes(bytes, start) {
    // Dekóduje souvislý řetězec ASCII hex znaků (0-9, A-F, a-f) na Uint8Array
    const hexChars = [];
    for (let i = start; i < bytes.length; i++) {
        const c = bytes[i];
        const isHex = (c >= 48 && c <= 57) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102);
        if (!isHex) break;
        hexChars.push(c);
    }
    const pairCount = Math.floor(hexChars.length / 2);
    if (pairCount < 16) return null;

    const out = new Uint8Array(pairCount);
    const hexVal = code => (code >= 97 ? code - 87 : code >= 65 ? code - 55 : code - 48);
    for (let i = 0; i < pairCount; i++) {
        out[i] = (hexVal(hexChars[i * 2]) << 4) | hexVal(hexChars[i * 2 + 1]);
    }
    return out;
}

function tryParseHexApic(frameBytes) {
    if (frameBytes.length < 40) return null;
    const sample = readAscii(frameBytes, 1, Math.min(frameBytes.length, 64));
    if (!/^[0-9A-Fa-f]{16,}$/.test(sample.slice(0, 16))) return null;

    const upperSample = sample.toUpperCase();
    let hexOffset = upperSample.indexOf('FFD8');
    let mime = 'image/jpeg';
    if (hexOffset === -1) {
        hexOffset = upperSample.indexOf('89504E47');
        mime = 'image/png';
    }
    if (hexOffset === -1) return null;

    const imgBytes = decodeHexStringToBytes(frameBytes, 1 + hexOffset);
    if (!imgBytes) return null;
    return {
        picType: 3,
        blob: new Blob([imgBytes], { type: mime })
    };
}

function parseId3Apic(frameBytes) {
    if (frameBytes.length < 4) return null;

    // Některé e-shopy (např. OneHotBook/Kosmas) ukládají APIC payload jako ASCII hex
    const hexCover = tryParseHexApic(frameBytes);
    if (hexCover) return hexCover;

    const encoding = frameBytes[0];
    const mimeEnd = findNullTerminator(frameBytes, 1, false);
    const mimeRaw = readAscii(frameBytes, 1, mimeEnd).toLowerCase();
    if (mimeRaw === '-->') return null;

    const picTypeOffset = mimeEnd + 1;
    if (picTypeOffset >= frameBytes.length) return null;
    const picType = frameBytes[picTypeOffset];

    const descStart = picTypeOffset + 1;
    const twoByteEnc = encoding === 1 || encoding === 2;
    const descEnd = findNullTerminator(frameBytes, descStart, twoByteEnc);
    const dataStart = descEnd + (twoByteEnc ? 2 : 1);
    if (dataStart >= frameBytes.length) return null;

    const mime = mimeRaw.includes('/') ? mimeRaw : (mimeRaw === 'png' ? 'image/png' : 'image/jpeg');
    return {
        picType,
        blob: new Blob([frameBytes.subarray(dataStart)], { type: mime })
    };
}

function isValidFrameIdOrPadding(bytes) {
    if (!bytes || bytes.length === 0) return false;
    if (bytes[0] === 0) return true;
    if (bytes.length < 4) return false;
    const id = readAscii(bytes, 0, 4);
    return /^[A-Z0-9]{4}$/.test(id);
}

async function resolveId3v24FrameSize(readRange, pos, headerLen, bytes, view, tagEnd) {
    const b4 = bytes[4], b5 = bytes[5], b6 = bytes[6], b7 = bytes[7];
    const rawSize = view.getUint32(4, false);
    if ((b4 | b5 | b6 | b7) & 0x80) {
        return rawSize;
    }
    const synchSize = ((b4 & 0x7f) << 21) | ((b5 & 0x7f) << 14) | ((b6 & 0x7f) << 7) | (b7 & 0x7f);
    if (synchSize === rawSize) {
        return synchSize;
    }

    const synchNext = pos + headerLen + synchSize;
    if (synchNext < tagEnd) {
        const peekSynch = await readRange(synchNext, 4);
        if (isValidFrameIdOrPadding(peekSynch)) {
            return synchSize;
        }
        const rawNext = pos + headerLen + rawSize;
        if (rawNext === tagEnd) return rawSize;
        if (rawNext < tagEnd) {
            const peekRaw = await readRange(rawNext, 4);
            if (isValidFrameIdOrPadding(peekRaw)) {
                return rawSize;
            }
        }
    }
    return synchSize;
}

const WANTED_ID3_TEXT_FRAMES = new Set([
    'TIT2', 'TT2', 'TALB', 'TAL', 'TPE1', 'TP1', 'TPE2', 'TP2', 'TRCK', 'TRK'
]);

async function parseId3v1(file) {
    if (file.size < 128) return {};
    const buf = await file.slice(file.size - 128, file.size).arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (readAscii(bytes, 0, 3) !== 'TAG') return {};

    const title = cleanString(latin1Decoder.decode(bytes.subarray(3, 33)));
    const artist = cleanString(latin1Decoder.decode(bytes.subarray(33, 63)));
    const album = cleanString(latin1Decoder.decode(bytes.subarray(63, 93)));
    const trackNumber = bytes[125] === 0 && bytes[126] > 0 ? bytes[126] : null;

    return {
        title: title || undefined,
        artist: artist || undefined,
        album: album || undefined,
        trackNumber: trackNumber || undefined
    };
}

async function parseMp3(file, headerBytes, includeCover) {
    const result = {};
    if (readAscii(headerBytes, 0, 3) === 'ID3' && headerBytes.length >= 10) {
        const versionMajor = headerBytes[3];
        const flags = headerBytes[5];
        const tagSize =
            ((headerBytes[6] & 0x7f) << 21) |
            ((headerBytes[7] & 0x7f) << 14) |
            ((headerBytes[8] & 0x7f) << 7) |
            (headerBytes[9] & 0x7f);

        const tagEnd = Math.min(file.size, 10 + Math.min(tagSize, 16 * 1024 * 1024));

        // Pro menší tagy (<= 256 KB) načteme hlavičku najednou; velké tagy (např. s APIC) čteme po rámcích
        let cachedBytes = null;
        if (tagEnd <= 256 * 1024) {
            cachedBytes = new Uint8Array(await file.slice(0, tagEnd).arrayBuffer());
        }

        const readRange = async (start, len) => {
            const end = Math.min(tagEnd, start + len);
            if (start >= end) return new Uint8Array(0);
            if (cachedBytes) {
                return cachedBytes.subarray(start, end);
            }
            return new Uint8Array(await file.slice(start, end).arrayBuffer());
        };

        let pos = 10;
        // Přeskočení volitelné rozšířené hlavičky
        if ((flags & 0x40) !== 0 && pos + 4 <= tagEnd) {
            const extBytes = await readRange(pos, 4);
            const extView = new DataView(extBytes.buffer, extBytes.byteOffset, extBytes.byteLength);
            const extSize = versionMajor === 4
                ? ((extBytes[0] & 0x7f) << 21) | ((extBytes[1] & 0x7f) << 14) | ((extBytes[2] & 0x7f) << 7) | (extBytes[3] & 0x7f)
                : extView.getUint32(0, false);
            pos += versionMajor === 4 ? extSize : extSize + 4;
        }

        const isV22 = versionMajor === 2;
        const headerLen = isV22 ? 6 : 10;
        let coverScore = -1;

        while (pos + headerLen <= tagEnd) {
            const hdrBytes = await readRange(pos, headerLen);
            if (hdrBytes.length < headerLen || hdrBytes[0] === 0) break;

            const frameId = readAscii(hdrBytes, 0, isV22 ? 3 : 4);
            if (!/^[A-Z0-9]{3,4}$/.test(frameId)) break;

            const hdrView = new DataView(hdrBytes.buffer, hdrBytes.byteOffset, hdrBytes.byteLength);
            let frameSize = 0;
            if (isV22) {
                frameSize = (hdrBytes[3] << 16) | (hdrBytes[4] << 8) | hdrBytes[5];
            } else if (versionMajor === 4) {
                frameSize = await resolveId3v24FrameSize(readRange, pos, headerLen, hdrBytes, hdrView, tagEnd);
            } else {
                frameSize = hdrView.getUint32(4, false);
            }

            pos += headerLen;
            if (frameSize <= 0 || pos + frameSize > tagEnd) break;

            const isWantedText = WANTED_ID3_TEXT_FRAMES.has(frameId);
            const isWantedCover = includeCover && frameId === 'APIC' && frameSize <= 8 * 1024 * 1024;

            if (isWantedText || isWantedCover) {
                const payload = await readRange(pos, frameSize);
                if (frameId === 'TIT2' || frameId === 'TT2') {
                    result.title = decodeId3Text(payload.subarray(1), payload[0]) || result.title;
                } else if (frameId === 'TALB' || frameId === 'TAL') {
                    result.album = decodeId3Text(payload.subarray(1), payload[0]) || result.album;
                } else if (frameId === 'TPE1' || frameId === 'TP1') {
                    result.artist = decodeId3Text(payload.subarray(1), payload[0]) || result.artist;
                } else if ((frameId === 'TPE2' || frameId === 'TP2') && !result.artist) {
                    result.artist = decodeId3Text(payload.subarray(1), payload[0]) || result.artist;
                } else if (frameId === 'TRCK' || frameId === 'TRK') {
                    const trk = parseTrackInt(decodeId3Text(payload.subarray(1), payload[0]));
                    if (trk) result.trackNumber = trk;
                } else if (isWantedCover) {
                    const parsedCover = parseId3Apic(payload);
                    if (parsedCover) {
                        const score = parsedCover.picType === 3 ? 2 : 1;
                        if (score > coverScore) {
                            coverScore = score;
                            result.coverBlob = parsedCover.blob;
                        }
                    }
                }
            }

            pos += frameSize;
        }
    }

    if (!result.title || !result.album || !result.artist) {
        const v1 = await parseId3v1(file);
        if (!result.title && v1.title) result.title = v1.title;
        if (!result.album && v1.album) result.album = v1.album;
        if (!result.artist && v1.artist) result.artist = v1.artist;
        if (!result.trackNumber && v1.trackNumber) result.trackNumber = v1.trackNumber;
    }

    return result;
}

// ==========================================
// MP4 / M4B / M4A ATOM PARSER
// ==========================================
async function findChildAtom(file, start, end, targetName) {
    let pos = start;
    while (pos + 8 <= end) {
        const headBuf = await file.slice(pos, Math.min(end, pos + 16)).arrayBuffer();
        if (headBuf.byteLength < 8) break;
        const view = new DataView(headBuf);
        const bytes = new Uint8Array(headBuf);

        let size = view.getUint32(0, false);
        const name = readAscii(bytes, 4, 8);
        let headerSize = 8;

        if (size === 1) {
            if (headBuf.byteLength < 16) break;
            const hi = view.getUint32(8, false);
            const lo = view.getUint32(12, false);
            size = hi * 4294967296 + lo;
            headerSize = 16;
        } else if (size === 0) {
            size = end - pos;
        }

        if (size < headerSize || pos + size > end + 8) break;

        if (name === targetName) {
            return { start: pos + headerSize, end: Math.min(end, pos + size) };
        }
        pos += size;
    }
    return null;
}

function parseMp4Ilst(bytes, includeCover) {
    const result = {};
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let pos = 0;
    let albumArtist = '';

    while (pos + 8 <= bytes.length) {
        const itemSize = view.getUint32(pos, false);
        if (itemSize < 8 || pos + itemSize > bytes.length) break;

        // Název atomu může obsahovat © (0xA9)
        const b0 = bytes[pos + 4];
        const b1 = bytes[pos + 5];
        const b2 = bytes[pos + 6];
        const b3 = bytes[pos + 7];
        const itemName = String.fromCharCode(b0, b1, b2, b3);

        // Hledání vnitřního 'data' atomu
        let inner = pos + 8;
        const itemEnd = pos + itemSize;
        while (inner + 16 <= itemEnd) {
            const subSize = view.getUint32(inner, false);
            const subName = readAscii(bytes, inner + 4, inner + 8);
            if (subSize < 8 || inner + subSize > itemEnd) break;

            if (subName === 'data' && subSize >= 16) {
                const dataType = view.getUint32(inner + 8, false) & 0xffffff;
                const payload = bytes.subarray(inner + 16, inner + subSize);

                if (itemName === '\xA9nam') {
                    result.title = cleanString((dataType === 2 ? utf16beDecoder : utf8Decoder).decode(payload));
                } else if (itemName === '\xA9alb') {
                    result.album = cleanString((dataType === 2 ? utf16beDecoder : utf8Decoder).decode(payload));
                } else if (itemName === '\xA9ART') {
                    result.artist = cleanString((dataType === 2 ? utf16beDecoder : utf8Decoder).decode(payload));
                } else if (itemName === 'aART') {
                    albumArtist = cleanString((dataType === 2 ? utf16beDecoder : utf8Decoder).decode(payload));
                } else if (itemName === 'trkn' && payload.length >= 4) {
                    const trk = (payload[2] << 8) | payload[3];
                    if (trk > 0) result.trackNumber = trk;
                } else if (includeCover && itemName === 'covr' && payload.length > 0 && !result.coverBlob) {
                    const mime = dataType === 14 ? 'image/png' : 'image/jpeg';
                    result.coverBlob = new Blob([payload], { type: mime });
                }
            }
            inner += subSize;
        }
        pos += itemSize;
    }

    if (!result.artist && albumArtist) {
        result.artist = albumArtist;
    }
    return result;
}

async function parseMp4(file, includeCover) {
    const moov = await findChildAtom(file, 0, file.size, 'moov');
    if (!moov) return {};
    const udta = await findChildAtom(file, moov.start, moov.end, 'udta');
    if (!udta) return {};
    const meta = await findChildAtom(file, udta.start, udta.end, 'meta');
    if (!meta || meta.start + 4 >= meta.end) return {};

    // 'meta' je FullBox (4 bajty version/flags před podatomy)
    const ilst = await findChildAtom(file, meta.start + 4, meta.end, 'ilst');
    if (!ilst) return {};

    const ilstLen = Math.min(ilst.end - ilst.start, includeCover ? 4 * 1024 * 1024 : 256 * 1024);
    const buf = await file.slice(ilst.start, ilst.start + ilstLen).arrayBuffer();
    return parseMp4Ilst(new Uint8Array(buf), includeCover);
}

// ==========================================
// VORBIS COMMENTS (FLAC & OGG)
// ==========================================
function parseVorbisCommentBlock(bytes) {
    const result = {};
    if (bytes.length < 8) return result;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    let pos = 0;
    const vendorLen = view.getUint32(pos, true);
    pos += 4 + vendorLen;
    if (pos + 4 > bytes.length) return result;

    const count = view.getUint32(pos, true);
    pos += 4;
    let albumArtist = '';

    for (let i = 0; i < count && pos + 4 <= bytes.length; i++) {
        const len = view.getUint32(pos, true);
        pos += 4;
        if (len === 0 || pos + len > bytes.length) break;
        const entry = utf8Decoder.decode(bytes.subarray(pos, pos + len));
        pos += len;

        const eqIdx = entry.indexOf('=');
        if (eqIdx === -1) continue;
        const key = entry.slice(0, eqIdx).trim().toUpperCase();
        const val = cleanString(entry.slice(eqIdx + 1));
        if (!val) continue;

        if (key === 'TITLE') result.title = val;
        else if (key === 'ALBUM') result.album = val;
        else if (key === 'ARTIST') result.artist = val;
        else if (key === 'ALBUMARTIST') albumArtist = val;
        else if (key === 'TRACKNUMBER') {
            const trk = parseTrackInt(val);
            if (trk) result.trackNumber = trk;
        }
    }

    if (!result.artist && albumArtist) {
        result.artist = albumArtist;
    }
    return result;
}

async function parseFlac(file, includeCover) {
    const result = {};
    let pos = 4;
    const maxPos = Math.min(file.size, includeCover ? 4 * 1024 * 1024 : 256 * 1024);

    while (pos + 4 <= maxPos) {
        const headBuf = await file.slice(pos, pos + 4).arrayBuffer();
        const h = new Uint8Array(headBuf);
        const isLast = (h[0] & 0x80) !== 0;
        const blockType = h[0] & 0x7f;
        const blockLen = (h[1] << 16) | (h[2] << 8) | h[3];
        pos += 4;

        if (blockLen <= 0 || pos + blockLen > file.size) break;

        if (blockType === 4) {
            const buf = await file.slice(pos, pos + blockLen).arrayBuffer();
            Object.assign(result, parseVorbisCommentBlock(new Uint8Array(buf)));
        } else if (includeCover && blockType === 6 && blockLen <= 4 * 1024 * 1024) {
            const buf = await file.slice(pos, pos + blockLen).arrayBuffer();
            const view = new DataView(buf);
            const bytes = new Uint8Array(buf);
            let p = 4;
            if (p + 4 <= bytes.length) {
                const mimeLen = view.getUint32(p, false);
                p += 4;
                const mime = readAscii(bytes, p, p + mimeLen) || 'image/jpeg';
                p += mimeLen;
                if (p + 4 <= bytes.length) {
                    const descLen = view.getUint32(p, false);
                    p += 4 + descLen + 16; // přeskočit width, height, depth, colors
                    if (p + 4 <= bytes.length) {
                        const dataLen = view.getUint32(p, false);
                        p += 4;
                        if (p + dataLen <= bytes.length && mime !== '-->') {
                            result.coverBlob = new Blob([bytes.subarray(p, p + dataLen)], { type: mime });
                        }
                    }
                }
            }
        }

        pos += blockLen;
        if (isLast) break;
    }

    return result;
}

async function parseOgg(file) {
    const readLen = Math.min(file.size, 64 * 1024);
    const buf = await file.slice(0, readLen).arrayBuffer();
    const bytes = new Uint8Array(buf);

    // Hledání Vorbis comment nebo OpusTags podpisu
    const markers = ['\x03vorbis', 'OpusTags'];
    for (const marker of markers) {
        const mLen = marker.length;
        for (let i = 0; i <= bytes.length - mLen - 8; i++) {
            let match = true;
            for (let j = 0; j < mLen; j++) {
                if (bytes[i + j] !== marker.charCodeAt(j)) {
                    match = false;
                    break;
                }
            }
            if (match) {
                return parseVorbisCommentBlock(bytes.subarray(i + mLen));
            }
        }
    }
    return {};
}

/**
 * Načte dostupná metadata z audio souboru. Nikdy nevyhazuje chybu.
 */
export async function readAudioMetadata(file, { includeCover = false } = {}) {
    try {
        if (!file || file.size < 16) return {};
        const headBuf = await file.slice(0, Math.min(16, file.size)).arrayBuffer();
        const head = new Uint8Array(headBuf);
        const magic4 = readAscii(head, 0, 4);

        if (readAscii(head, 0, 3) === 'ID3' || /\.mp3$/i.test(file.name)) {
            return await parseMp3(file, head, includeCover);
        }
        if (readAscii(head, 4, 8) === 'ftyp') {
            return await parseMp4(file, includeCover);
        }
        if (magic4 === 'fLaC') {
            return await parseFlac(file, includeCover);
        }
        if (magic4 === 'OggS') {
            return await parseOgg(file);
        }
        return {};
    } catch (_) {
        return {};
    }
}

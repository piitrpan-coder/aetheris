/**
 * Knihy na Google Disku. Aplikace vidí jen soubory, které uživatel povolil v okně Googlu
 * (disk.html); každá složka s nimi je jedna kniha. Seznam se pamatuje, aby se ukázal hned.
 * Klíče nezačínají `aetheris_`, aby se nedostaly do záloh.
 */
import { readAudioMetadata } from './audio-metadata.js';

const BOOKS_KEY = 'aetherisdrive_books';
const HIDDEN_KEY = 'aetherisdrive_hidden';
const AUTH_KEY = 'aetherisdrive_v1';
export const AUTH_CACHE = 'aetheris-drive-auth';
const HEAD_BYTES = 128 * 1024;
const COVER_BYTES = 768 * 1024;
const AUDIO_NAME = /\.(mp3|m4a|m4b|aac|ogg|opus|flac|wav)$/i;
const collator = new Intl.Collator('cs', { numeric: true, sensitivity: 'base' });

function readJson(storage, key, fallback) {
    try {
        return JSON.parse(storage.getItem(key)) || fallback;
    } catch (_) {
        return fallback;
    }
}

const stem = name => name.replace(/\.[^/.]+$/, '').replace(/_+/g, ' ').trim();

/** Název knihy z názvů souborů: bez pořadového čísla na začátku i na konci, když se zbytek shoduje. */
export function titleFromNames(names) {
    const cores = names.map(name => stem(name)
        .replace(/^\d+\s*[.)\-–]*\s*/, '')
        .replace(/\s*[-–(]*\s*\d+\)?$/, '')
        .trim());
    const counts = new Map();
    for (const core of cores) counts.set(core, (counts.get(core) || 0) + 1);
    const [best, count] = [...counts].sort((a, b) => b[1] - a[1])[0];
    return best.length >= 3 && count > names.length / 2 ? best : stem(names[0]);
}

/** Soubory z Disku rozdělené podle složek, kapitoly seřazené podle názvu. */
export function groupByFolder(files) {
    const folders = new Map();
    for (const file of files) {
        if (!file.mimeType?.startsWith('audio/') && !AUDIO_NAME.test(file.name)) continue;
        const key = file.parents?.[0] || file.id;
        if (!folders.has(key)) folders.set(key, []);
        folders.get(key).push(file);
    }
    return [...folders].map(([key, list]) => ({ key, files: list.sort((a, b) => collator.compare(a.name, b.name)) }));
}

/** Stejné pravidlo jako u místních souborů, aby kniha měla všude stejné číslo. */
function byTrackNumber(chapters) {
    const numbers = chapters.map(c => c.trackNumber);
    const usable = numbers.every(n => Number.isInteger(n) && n > 0) && new Set(numbers).size === numbers.length;
    return usable ? [...chapters].sort((a, b) => a.trackNumber - b.trackNumber) : chapters;
}

export const streamUrl = chapter =>
    `drive-stream/${encodeURIComponent(chapter.id)}?${new URLSearchParams({ size: chapter.size, type: chapter.type })}`;

export function createDriveBooks({ client, storage, makeCover = async () => '' }) {
    let running = null;

    const stored = () => readJson(storage, BOOKS_KEY, []);
    const hidden = () => readJson(storage, HIDDEN_KEY, []);
    const list = () => (client.isConnected() ? stored().filter(book => !hidden().includes(book.key)) : []);

    /** Worker si přihlášení nepřečte z localStorage, dostává ho proto přes Cache Storage. */
    async function shareAuth() {
        if (!globalThis.caches) return;
        const cache = await caches.open(AUTH_CACHE);
        if (client.isConnected()) await cache.put('auth', new Response(storage.getItem(AUTH_KEY)));
        else await cache.delete('auth');
    }

    async function readChapter(file, withCover) {
        const chapter = {
            id: file.id,
            name: file.name,
            size: Number(file.size) || 0,
            type: file.mimeType || 'audio/mpeg',
            title: stem(file.name),
            trackNumber: null
        };
        let meta = {};
        try {
            const head = await client.readHead(file.id, withCover ? COVER_BYTES : HEAD_BYTES);
            meta = await readAudioMetadata(new File([head], file.name), { includeCover: withCover });
            chapter.read = true;
        } catch (_) {} // příště se zkusí znovu
        chapter.title = meta.title || chapter.title;
        chapter.trackNumber = meta.trackNumber || null;
        return { chapter, meta };
    }

    async function buildBook({ key, files }, previous) {
        const known = new Map((previous?.chapters || []).map(c => [c.id, c]));
        const unchanged = previous && files.length === known.size
            && files.every(f => known.get(f.id)?.read && known.get(f.id).size === (Number(f.size) || 0));
        if (unchanged) return previous;

        const chapters = [];
        let first = null;
        for (let i = 0; i < files.length; i += 4) {
            const part = await Promise.all(files.slice(i, i + 4).map((file, n) => {
                const old = known.get(file.id);
                if (old?.read && !(i + n === 0 && !previous.cover)) return { chapter: old, meta: null };
                return readChapter(file, i + n === 0);
            }));
            first ||= part[0].meta;
            chapters.push(...part.map(p => p.chapter));
        }
        let cover = previous?.cover || '';
        if (!cover && first?.coverBlob) {
            try {
                cover = await makeCover(first.coverBlob);
            } catch (_) {}
        }
        return {
            key,
            title: first?.album || previous?.title || titleFromNames(files.map(f => f.name)),
            author: first?.artist || previous?.author || '',
            cover,
            size: chapters.reduce((sum, c) => sum + c.size, 0),
            chapters: byTrackNumber(chapters)
        };
    }

    async function load() {
        const previous = new Map(stored().map(book => [book.key, book]));
        const books = [];
        for (const group of groupByFolder(await client.listAudio())) {
            books.push(await buildBook(group, previous.get(group.key)));
        }
        const changed = JSON.stringify(books) !== JSON.stringify(stored());
        if (changed) storage.setItem(BOOKS_KEY, JSON.stringify(books));
        return changed;
    }

    /** Načte seznam z Disku; vrací true, když se něco změnilo. */
    function refresh() {
        if (!client.isConnected()) return Promise.resolve(false);
        running ||= load().finally(() => { running = null; });
        return running;
    }

    return {
        list,
        refresh,
        shareAuth,
        find: key => list().find(book => book.key === key) || null,
        hide(key) {
            storage.setItem(HIDDEN_KEY, JSON.stringify([...new Set([...hidden(), key])]));
        }
    };
}

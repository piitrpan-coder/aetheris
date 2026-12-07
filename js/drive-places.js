/**
 * Místa v knihách pro synchronizaci: sběr z úložiště, sloučení a zápis zpět.
 * Kniha se pozná podle názvů a velikostí souborů, takže stejné nahrávky mají všude stejné číslo.
 */
const PROGRESS_PREFIX = 'aetheris_audiobook_v1_';
const MARKS_PREFIX = 'aetheris_chapters_v1_';

function parseJson(raw) {
    try {
        return JSON.parse(raw);
    } catch (_) {
        return null;
    }
}

function isPlace(p) {
    return Boolean(p) && Number.isInteger(p.chapterIndex) && p.chapterIndex >= 0
        && Number.isFinite(p.currentTime) && p.currentTime >= 0 && Number.isFinite(p.updatedAt) && p.updatedAt > 0;
}

function clean(place, marks) {
    return {
        chapterIndex: place.chapterIndex,
        currentTime: place.currentTime,
        playbackRate: Number.isFinite(place.playbackRate) ? place.playbackRate : 1,
        updatedAt: place.updatedAt,
        marks: { pos: { ...marks?.pos }, done: { ...marks?.done } }
    };
}

/** @param nativePlace vrací záznam nativního přehrávače v tabletu (ten běží i se zhasnutým displejem) */
export function collectPlaces(storage, nativePlace = null) {
    const places = {};
    for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (!key?.startsWith(PROGRESS_PREFIX)) continue;
        const bookId = key.slice(PROGRESS_PREFIX.length);
        const web = parseJson(storage.getItem(key));
        const native = nativePlace?.(bookId);
        const best = [web, native].filter(isPlace).sort((a, b) => b.updatedAt - a.updatedAt)[0];
        if (!best) continue;
        const marks = parseJson(storage.getItem(MARKS_PREFIX + bookId)) || {};
        const done = { ...marks.done };
        for (const index of Array.isArray(native?.done) ? native.done : []) done[index] = true;
        places[bookId] = clean(best, { pos: marks.pos, done });
    }
    return places;
}

export function parsePlaces(text) {
    const data = parseJson(text);
    if (data?.app !== 'aetheris' || data.format !== 1 || !data.books || typeof data.books !== 'object') return {};
    return Object.fromEntries(
        Object.entries(data.books).filter(([, p]) => isPlace(p)).map(([id, p]) => [id, clean(p, p.marks)])
    );
}

export function serializePlaces(books) {
    return JSON.stringify({ app: 'aetheris', format: 1, books });
}

/**
 * U každé knihy vyhrává novější záznam celý (i se stavem kapitol).
 * @returns merged = nový stav, incoming = co převzít sem, upload = je potřeba zapsat na Drive
 */
export function mergePlaces(local, remote) {
    const merged = { ...remote };
    const incoming = {};
    let upload = false;
    for (const [id, place] of Object.entries(local)) {
        if (!remote[id] || place.updatedAt > remote[id].updatedAt) {
            merged[id] = place;
            upload = true;
        }
    }
    for (const [id, place] of Object.entries(remote)) {
        if (!local[id] || place.updatedAt > local[id].updatedAt) incoming[id] = place;
    }
    return { merged, incoming, upload };
}

export function storePlace(storage, bookId, place) {
    const { marks, ...progress } = place;
    storage.setItem(PROGRESS_PREFIX + bookId, JSON.stringify(progress));
    storage.setItem(MARKS_PREFIX + bookId, JSON.stringify(marks));
}

/**
 * Vlastní údaje o knihách (název, autor, obal, ruční stav) a odvození stavu z uložených pozic.
 */
export const META_KEY = 'aetheris_bookmeta_v1';
const PROGRESS_PREFIX = 'aetheris_audiobook_v1_';
const MARKS_PREFIX = 'aetheris_chapters_v1_';
const NEW_LIMIT_SEC = 5;

function readJson(storage, key) {
    try {
        return JSON.parse(storage.getItem(key));
    } catch (_) {
        return null;
    }
}

export function allBookMeta(storage = localStorage) {
    const parsed = readJson(storage, META_KEY);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
}

export function getBookMeta(bookId, storage = localStorage) {
    return allBookMeta(storage)[bookId] || {};
}

/** Prázdná hodnota (undefined, null, '') údaj smaže. Vyhodí chybu, když dojde místo v úložišti. */
export function setBookMeta(bookId, patch, storage = localStorage) {
    const all = allBookMeta(storage);
    const next = { ...all[bookId], ...patch };
    for (const [key, value] of Object.entries(next)) {
        if (value === undefined || value === null || value === '') delete next[key];
    }
    if (Object.keys(next).length) all[bookId] = next;
    else delete all[bookId];
    storage.setItem(META_KEY, JSON.stringify(all));
    return next;
}

/** Sloučí údaje ze zálohy se současnými; u knih ze zálohy vyhraje záloha. */
export function mergeBookMeta(currentRaw, restoredRaw) {
    const parse = raw => {
        try {
            const value = JSON.parse(raw);
            return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
        } catch (_) {
            return {};
        }
    };
    return JSON.stringify({ ...parse(currentRaw), ...parse(restoredRaw) });
}

/**
 * Uložené místo a doposlechnuté kapitoly knihy. `native` je záznam nativního přehrávače,
 * novější z obou vyhrává.
 */
export function readBookProgress(bookId, native = null, storage = localStorage) {
    let saved = readJson(storage, PROGRESS_PREFIX + bookId);
    if (native && Number.isInteger(native.chapterIndex)
        && (!saved || (native.updatedAt || 0) > (saved.updatedAt || 0))) {
        saved = native;
    }
    const done = { ...readJson(storage, MARKS_PREFIX + bookId)?.done };
    for (const index of Array.isArray(native?.done) ? native.done : []) done[index] = true;
    return {
        chapterIndex: Number.isInteger(saved?.chapterIndex) ? saved.chapterIndex : 0,
        currentTime: Number.isFinite(saved?.currentTime) ? saved.currentTime : 0,
        playbackRate: Number.isFinite(saved?.playbackRate) ? saved.playbackRate : 1,
        updatedAt: saved?.updatedAt || 0,
        done
    };
}

/**
 * Stav knihy: 'new' | 'started' | 'finished', podíl hotového a zbývající sekundy (0 = neznámé).
 * `durations` jsou délky kapitol v sekundách, pokud je známe.
 */
export function describeProgress({ progress, chapterCount, durations = [], meta = {} }) {
    const last = Math.max(0, chapterCount - 1);
    const index = Math.min(last, Math.max(0, progress.chapterIndex));
    const doneCount = Object.keys(progress.done).filter(k => progress.done[k]).length;
    const untouched = index === 0 && progress.currentTime < NEW_LIMIT_SEC && doneCount === 0;
    const reachedEnd = Boolean(progress.done[last]) && index === last;

    let status = untouched ? 'new' : 'started';
    if (meta.finished === true || (meta.finished !== false && reachedEnd)) status = 'finished';

    const timed = durations.length === chapterCount && durations.every(d => d > 0);
    let fraction = 0;
    let remainingSec = 0;
    if (timed) {
        const total = durations.reduce((a, b) => a + b, 0);
        const elapsed = durations.slice(0, index).reduce((a, b) => a + b, 0)
            + Math.min(durations[index], Math.max(0, progress.currentTime));
        fraction = elapsed / total;
        remainingSec = Math.max(0, total - elapsed) / (progress.playbackRate || 1);
    } else if (chapterCount > 0) {
        fraction = index / chapterCount;
    }
    if (status === 'finished') {
        fraction = 1;
        remainingSec = 0;
    } else if (status === 'new') {
        fraction = 0;
    }
    return { status, index, time: progress.currentTime, fraction: Math.min(1, Math.max(0, fraction)), remainingSec };
}

/** Text pro hledání bez háčků a velikosti písmen. */
export function searchKey(text) {
    return String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

export function matchesSearch(query, ...fields) {
    const haystack = searchKey(fields.join(' '));
    return searchKey(query).split(/\s+/).every(word => haystack.includes(word));
}

export function formatDuration(seconds) {
    const minutes = Math.round(seconds / 60);
    if (minutes < 1) return 'méně než minuta';
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    if (!h) return `${m} min`;
    return m ? `${h} h ${m} min` : `${h} h`;
}

/** Zmenší vybraný obrázek na obal, který se vejde do úložiště i do zálohy. */
export async function imageToCover(file, maxSide = 360) {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas.toDataURL('image/jpeg', 0.82);
}

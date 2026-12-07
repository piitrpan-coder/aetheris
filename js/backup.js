/**
 * Záloha a obnova rozposlouchaných míst, údajů o knihách, záložek, stavu kapitol, nastavení a vlastních scén.
 * Samotné nahrávky v záloze nejsou. Formát čte i zapisuje také nativní BackupStore.java.
 */
import { META_KEY, mergeBookMeta } from './book-meta.js';
import { parseStats, totalSeconds } from './listen-stats.js';

const KEY_PREFIX = 'aetheris_';
const PROGRESS_PREFIX = 'aetheris_audiobook_v1_';
const MARKS_PREFIX = 'aetheris_chapters_v1_';
const BOOKMARKS_PREFIX = 'aetheris_bookmarks_v1_';
const SCENES_KEY = 'aetheris_custom_scenes_v1';
const FORMAT = 1;

function parseJson(raw) {
    try {
        return JSON.parse(raw);
    } catch (_) {
        return null;
    }
}

function isObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isProgress(p) {
    return isObject(p) && Number.isInteger(p.chapterIndex) && p.chapterIndex >= 0 && Number.isFinite(p.currentTime);
}

export function collectWebData(storage = localStorage) {
    const keys = [];
    for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key && key.startsWith(KEY_PREFIX)) keys.push(key);
    }
    return Object.fromEntries(keys.sort().map(key => [key, storage.getItem(key)]));
}

export function buildBackup(storage = localStorage, now = Date.now()) {
    return { app: 'aetheris', format: FORMAT, createdAt: now, web: collectWebData(storage), native: {}, stats: parseStats() };
}

function bookKeys(backup) {
    const keys = new Set(Object.keys(backup.native));
    for (const key of Object.keys(backup.web)) {
        if (key.startsWith(PROGRESS_PREFIX)) keys.add(key.slice(PROGRESS_PREFIX.length));
    }
    return [...keys];
}

export function parseBackup(text) {
    const data = parseJson(text);
    if (!isObject(data) || data.app !== 'aetheris' || !isObject(data.web)) {
        throw new Error('Tento soubor není záloha aplikace Aetheris.');
    }
    if (data.format !== FORMAT) {
        throw new Error('Záloha je z jiné verze aplikace a nelze ji načíst.');
    }
    const web = Object.fromEntries(
        Object.entries(data.web).filter(([k, v]) => k.startsWith(KEY_PREFIX) && typeof v === 'string')
    );
    const native = Object.fromEntries(
        Object.entries(isObject(data.native) ? data.native : {}).filter(([, v]) => isProgress(v))
    );
    return { app: 'aetheris', format: FORMAT, createdAt: Number(data.createdAt) || 0, web, native, stats: parseStats(data.stats) };
}

export function summarizeBackup(backup) {
    let bookmarks = 0;
    for (const [key, value] of Object.entries(backup.web)) {
        if (!key.startsWith(BOOKMARKS_PREFIX)) continue;
        const list = parseJson(value);
        if (Array.isArray(list)) bookmarks += list.length;
    }
    return { createdAt: backup.createdAt, books: bookKeys(backup).length, bookmarks, listenedSec: totalSeconds(backup.stats) };
}

/** Názvy vlastních scén ze zálohy, jejichž kód v aplikaci zatím není. */
export function newScenesInBackup(backup, storage = localStorage) {
    const records = raw => {
        const list = parseJson(raw);
        return Array.isArray(list) ? list.filter(r => isObject(r) && r.code) : [];
    };
    const known = new Set(records(storage.getItem(SCENES_KEY)).map(r => r.code));
    return records(backup.web[SCENES_KEY])
        .filter(r => !known.has(r.code))
        .map(r => String(r.name || r.id || 'bez názvu'));
}

/**
 * Zapíše zálohu do úložiště. Místa knih ze zálohy přepíšou současná, knihy mimo zálohu
 * zůstanou, záložky se sloučí. Vrací záznamy pro nativní přehrávač.
 */
export function applyBackup(backup, storage = localStorage, now = Date.now()) {
    for (const [key, value] of Object.entries(backup.web)) {
        if (key.startsWith(PROGRESS_PREFIX) || key.startsWith(MARKS_PREFIX)) continue;
        if (key.startsWith(BOOKMARKS_PREFIX)) {
            const restored = parseJson(value);
            if (!Array.isArray(restored)) continue;
            const current = parseJson(storage.getItem(key));
            const ids = new Set(restored.map(b => b?.id));
            const extra = Array.isArray(current) ? current.filter(b => !ids.has(b?.id)) : [];
            storage.setItem(key, JSON.stringify([...restored, ...extra]));
            continue;
        }
        storage.setItem(key, key === META_KEY ? mergeBookMeta(storage.getItem(key), value) : value);
    }

    const nativeRecords = {};
    for (const book of bookKeys(backup)) {
        const fromWeb = parseJson(backup.web[PROGRESS_PREFIX + book]);
        const fromNative = backup.native[book];
        const candidates = [fromWeb, fromNative].filter(isProgress);
        if (!candidates.length) continue;
        const best = candidates.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
        // Čas „teď“ zajistí, že obnovené místo nepřebije žádný starší záznam
        const progress = {
            chapterIndex: best.chapterIndex,
            currentTime: Math.max(0, best.currentTime),
            playbackRate: Number.isFinite(best.playbackRate) ? best.playbackRate : 1,
            updatedAt: now
        };
        storage.setItem(PROGRESS_PREFIX + book, JSON.stringify(progress));

        const savedMarks = parseJson(backup.web[MARKS_PREFIX + book]);
        const marks = { pos: { ...savedMarks?.pos }, done: { ...savedMarks?.done } };
        for (const index of Array.isArray(fromNative?.done) ? fromNative.done : []) {
            marks.done[index] = true;
            delete marks.pos[index];
        }
        storage.setItem(MARKS_PREFIX + book, JSON.stringify(marks));

        nativeRecords[book] = { ...progress, done: Object.keys(marks.done).map(Number) };
    }
    return nativeRecords;
}

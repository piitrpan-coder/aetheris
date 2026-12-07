/**
 * Výpočty nad statistikami poslechu. Data zapisuje nativní ListenStats.java:
 * `{ days: { 'RRRR-MM-DD': { bookId: ms } }, titles: { bookId: název } }`.
 */
import { formatDuration } from './book-meta.js';

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
const WEEK = 7;
const PACE_WINDOW = 14;       // z kolika posledních dnů se počítá tempo
const PACE_MIN_DAYS = 2;      // z jediného dne se tempo odhadnout nedá
const PACE_MIN_DAY_MS = 60_000;
const PACE_MAX_AHEAD = 365;

function isObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Z čehokoli (i z cizí zálohy) vybere jen platné záznamy. */
export function parseStats(raw) {
    const days = {};
    for (const [day, books] of Object.entries(isObject(raw?.days) ? raw.days : {})) {
        if (!DAY_KEY.test(day) || !isObject(books)) continue;
        const valid = Object.entries(books).filter(([, ms]) => Number.isFinite(ms) && ms > 0);
        if (valid.length) days[day] = Object.fromEntries(valid.map(([id, ms]) => [id, Math.round(ms)]));
    }
    const titles = Object.fromEntries(
        Object.entries(isObject(raw?.titles) ? raw.titles : {}).filter(([, t]) => typeof t === 'string')
    );
    return { days, titles };
}

export function dayKey(date) {
    const two = n => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

export function totalSeconds(stats) {
    let ms = 0;
    for (const books of Object.values(stats.days)) {
        for (const value of Object.values(books)) ms += value;
    }
    return ms / 1000;
}

/** Dnešek, posledních 7 dní (včetně dneška), celkem a po knihách od nejposlouchanější. */
export function summarizeStats(stats, now = new Date()) {
    const week = [];
    for (let back = WEEK - 1; back >= 0; back--) {
        // Poledne, aby posun o den nerozhodil přechod na letní čas
        const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back, 12);
        const key = dayKey(date);
        const ms = Object.values(stats.days[key] || {}).reduce((a, b) => a + b, 0);
        week.push({ key, date, seconds: ms / 1000 });
    }
    const inWeek = new Set(week.map(d => d.key));

    const books = new Map();
    for (const [day, entries] of Object.entries(stats.days)) {
        for (const [bookId, ms] of Object.entries(entries)) {
            const book = books.get(bookId) || { bookId, title: stats.titles[bookId] || '', totalSec: 0, weekSec: 0 };
            book.totalSec += ms / 1000;
            if (inWeek.has(day)) book.weekSec += ms / 1000;
            books.set(bookId, book);
        }
    }
    return {
        todaySec: week[WEEK - 1].seconds,
        weekSec: week.reduce((a, d) => a + d.seconds, 0),
        totalSec: totalSeconds(stats),
        week,
        books: [...books.values()].sort((a, b) => b.totalSec - a.totalSec)
    };
}

/** Na rozdíl od formatDuration ukazuje i nulu a necelou minutu krátce. */
export function formatListened(seconds) {
    if (seconds < 1) return '0 min';
    if (seconds < 60) return '<1 min';
    return formatDuration(Math.floor(seconds / 60) * 60);
}

/**
 * Kdy knihu doposlechneš tempem posledních dnů. `remainingSec` je čas poslechu (už přepočtený
 * rychlostí). Dny bez poslechu od prvního poslouchaného dne se do průměru počítají.
 * Vrací null, když je dat málo nebo by to trvalo déle než rok.
 */
export function estimateFinish(stats, bookId, remainingSec, now = new Date()) {
    if (!(remainingSec > 0)) return null;
    const dayAt = offset => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 12);
    let ms = 0;
    let listened = 0;
    let span = 0;
    for (let back = 0; back < PACE_WINDOW; back++) {
        const value = stats.days[dayKey(dayAt(-back))]?.[bookId] || 0;
        ms += value;
        if (value >= PACE_MIN_DAY_MS) {
            listened++;
            span = back + 1;
        }
    }
    if (listened < PACE_MIN_DAYS) return null;
    const perDaySec = ms / 1000 / span;
    const days = Math.ceil(remainingSec / perDaySec);
    if (days > PACE_MAX_AHEAD) return null;
    return { days, date: dayAt(days), perDaySec };
}

export function formatFinish(estimate, now = new Date()) {
    const { days, date, perDaySec } = estimate;
    const year = date.getFullYear() === now.getFullYear() ? '' : ` ${date.getFullYear()}`;
    const when = days === 1 ? 'zítra' : `kolem ${date.getDate()}. ${date.getMonth() + 1}.${year}`;
    return `Tímhle tempem (${formatListened(perDaySec)} denně) doposlechneš ${when}`;
}

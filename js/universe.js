/**
 * Knihovna jako vesmír: z knih a statistik poslechu spočítá souhvězdí a jejich místo na obloze.
 * Jedna hvězda je kapitola (u dlouhých knih skupina kapitol), svítí ty, které už zazněly.
 * Čisté výpočty bez kreslení; kreslí `scenes/universe-draw.js`.
 */
import { rng, hashText, clamp } from '../scenes/scene-kit.js';
import { formatListened } from './listen-stats.js';

const MIN_STARS = 5;
const MAX_STARS = 36;
export const RADIUS = 100;              // poloměr souhvězdí v jednotkách vesmíru
const SPACING = 202;                    // rozestup ve spirále
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const BRIGHT_HOURS = 20;                // tolik poslechu rozsvítí záři naplno
const WEEK_MS = 7 * 24 * 3600 * 1000;

/** Doplní knihám z knihovny, kolik se jich opravdu poslouchalo. `stats` je výsledek `parseStats`. */
export function universeBooks(entries, stats = { days: {} }, now = new Date()) {
    const heard = new Map();
    for (const [day, books] of Object.entries(stats.days || {})) {
        const recent = now - new Date(`${day}T12:00:00`) < WEEK_MS;
        for (const [id, ms] of Object.entries(books)) {
            const record = heard.get(id) || { listenedSec: 0, weekSec: 0, firstDay: day };
            record.listenedSec += ms / 1000;
            if (recent) record.weekSec += ms / 1000;
            if (day < record.firstDay) record.firstDay = day;
            heard.set(id, record);
        }
    }
    return entries.filter(e => !e.other).map(e => ({
        id: e.bookId,
        title: e.title,
        author: e.author || '',
        chapterCount: e.chapterCount,
        fraction: e.status === 'finished' ? 1 : clamp(e.fraction || 0),
        status: e.status,
        listenedSec: 0,
        weekSec: 0,
        firstDay: '',
        ...heard.get(e.bookId)
    }));
}

const collator = new Intl.Collator('cs', { numeric: true, sensitivity: 'base' });

/**
 * Pořadí od středu: nejdřív knihy podle dne prvního poslechu (vesmír roste, jak se čte),
 * potom rozposlouchané bez záznamu a nakonec nedotčené podle názvu.
 */
export function orderBooks(books) {
    const rank = b => (b.firstDay ? 0 : b.status === 'new' ? 2 : 1);
    return [...books].sort((a, b) => rank(a) - rank(b)
        || a.firstDay.localeCompare(b.firstDay)
        || collator.compare(a.title, b.title)
        || a.id.localeCompare(b.id));
}

export const starCount = chapters => Math.round(clamp(chapters || 1, MIN_STARS, MAX_STARS));

/** Tvar souhvězdí knihy: hvězdy v pořadí čtení uvnitř jednotkového kruhu a spojnice mezi nimi. */
export function constellation(id, chapters) {
    const random = rng(hashText(`souhvezdi:${id}`));
    const count = starCount(chapters);
    const step = 1.55 / Math.sqrt(count);
    const stars = [{ x: -0.55 + random() * 0.2, y: (random() - 0.5) * 0.8, size: 0.8 + random() * 0.5 }];
    const edges = [];
    let heading = (random() - 0.5) * 1.2;
    for (let i = 1; i < count; i++) {
        let best = null;
        for (let attempt = 0; attempt < 14; attempt++) {
            // většinou pokračuje od poslední hvězdy, občas se větví od starší
            const from = attempt < 8 || i < 3 ? i - 1 : Math.floor(random() * i);
            const angle = heading + (random() - 0.5) * (1.8 + attempt * 0.35);
            const length = step * (0.7 + random() * 0.6);
            const x = stars[from].x + Math.cos(angle) * length;
            const y = stars[from].y + Math.sin(angle) * length;
            const room = Math.min(...stars.map(s => Math.hypot(s.x - x, s.y - y)));
            const score = Math.min(room, step) - Math.max(0, Math.hypot(x, y) - 0.95) * 4;
            if (!best || score > best.score) best = { x, y, from, angle, score };
            if (score > step * 0.65) break;
        }
        const reach = Math.hypot(best.x, best.y);
        const shrink = reach > 1 ? 1 / reach : 1;
        stars.push({ x: best.x * shrink, y: best.y * shrink, size: 0.7 + random() * 0.6 });
        edges.push([best.from, i]);
        // u okraje se cesta stáčí zpátky ke středu
        heading = reach > 0.75 ? Math.atan2(-best.y, -best.x) + (random() - 0.5) : best.angle;
    }
    return { stars, edges };
}

/**
 * Rozmístí knihy do spirály od středu; stejná knihovna dá vždy stejnou oblohu.
 * `aspect` (šířka / výška plochy) spirálu protáhne, aby na výšku neležela napříč.
 */
export function layoutUniverse(books, aspect = 1.4) {
    const stretch = clamp(Math.sqrt(aspect), 0.72, 1.3);
    return orderBooks(books).map((book, i) => {
        const random = rng(hashText(`misto:${book.id}`));
        const radius = SPACING * Math.sqrt(i);
        const angle = i * GOLDEN;
        return {
            book,
            x: Math.cos(angle) * radius * stretch + (random() - 0.5) * 30,
            y: Math.sin(angle) * radius / stretch + (random() - 0.5) * 30,
            hue: hashText(book.id) % 6,
            shape: constellation(book.id, book.chapterCount)
        };
    });
}

/** Kolik hvězd svítí; zlomek je rozsvěcující se hvězda, na které se právě pracuje. */
export const litStars = (fraction, count) => clamp(fraction) * count;

/** Síla mlhoviny kolem knihy podle odposlouchaného času (0–1, roste zvolna). */
export const glowOf = seconds => clamp(Math.log1p(Math.max(0, seconds) / 600) / Math.log1p(BRIGHT_HOURS * 6));

export function bounds(layout) {
    const box = { left: -RADIUS, right: RADIUS, top: -RADIUS, bottom: RADIUS };
    for (const { x, y } of layout) {
        box.left = Math.min(box.left, x - RADIUS);
        box.right = Math.max(box.right, x + RADIUS);
        box.top = Math.min(box.top, y - RADIUS);
        box.bottom = Math.max(box.bottom, y + RADIUS);
    }
    return box;
}

/** Kamera `{ x, y, zoom }`, která ukáže celý vesmír na ploše dané velikosti. */
export function fitCamera(layout, width, height, margin = 0.92) {
    const b = bounds(layout);
    const zoom = Math.min(width / (b.right - b.left), height / (b.bottom - b.top)) * margin;
    return { x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2, zoom: Math.min(zoom, 1.8) };
}

export const toScreen = (camera, x, y, width, height) =>
    [width / 2 + (x - camera.x) * camera.zoom, height / 2 + (y - camera.y) * camera.zoom];

export const toWorld = (camera, sx, sy, width, height) =>
    [camera.x + (sx - width / 2) / camera.zoom, camera.y + (sy - height / 2) / camera.zoom];

/** Kniha pod daným místem vesmíru, nebo null. */
export function pickBook(layout, x, y, reach = RADIUS * 1.15) {
    let best = null;
    let distance = reach;
    for (const item of layout) {
        const d = Math.hypot(item.x - x, item.y - y);
        if (d < distance) {
            best = item;
            distance = d;
        }
    }
    return best;
}

export function describeBook(book) {
    const count = starCount(book.chapterCount);
    const lit = Math.floor(litStars(book.fraction, count) + 1e-6);
    const parts = [`svítí ${lit} z ${count} hvězd`];
    if (book.listenedSec >= 60) parts.push(`poslechnuto ${formatListened(book.listenedSec)}`);
    return parts.join(' · ');
}

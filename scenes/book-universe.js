/**
 * Souhvězdí knih — knihovna jako vesmír (Aetheris Scene Plugin API v2).
 * Při poslechu se kamera drží u souhvězdí rozposlouchané knihy a hlas rozsvěcí další hvězdu;
 * v pauze odlétá a ukáže celou knihovnu. Přidržením a tahem se dá po vesmíru dívat.
 * Knihy a statistiky dává `api.library`.
 */
import { clamp, lerp, smooth, titleCard } from './scene-kit.js';
import { layoutUniverse, fitCamera, toWorld, pickBook, describeBook, RADIUS } from '../js/universe.js';
import { createUniverseArt, drawBackdrop, drawConstellation, drawLabel } from './universe-draw.js';

/** Do náhledu a na chvíli, než se knihovna načte. */
const SAMPLE = [
    ['Ostrov pokladů', 24, 0.62, 21000], ['Malý princ', 12, 1, 9000], ['Duna', 36, 0.28, 30000],
    ['Proměna', 6, 1, 7000], ['Solaris', 18, 0, 0], ['Momo', 20, 0.4, 4000], ['Sto roků samoty', 30, 0, 0]
].map(([title, chapterCount, fraction, listenedSec], i) => ({
    id: `ukazka-${i}`, title, author: '', chapterCount, fraction,
    status: fraction === 1 ? 'finished' : fraction ? 'started' : 'new',
    listenedSec, weekSec: i % 3 === 0 ? listenedSec / 3 : 0, firstDay: listenedSec ? `2026-01-0${i + 1}` : ''
}));

/** Knihy ze seznamu, u hrající knihy s živým postupem; co v knihovně není, dostane souhvězdí navíc. */
function booksNow(api) {
    const list = api.library;
    const playing = api.book;
    // bez seznamu knih (náhled, cizí scéna) ukázka; prázdná knihovna zůstane prázdná
    if (!list && !playing) return { books: SAMPLE, current: SAMPLE[0].id };
    const books = (list || []).map(b => b.id === playing?.id
        ? { ...b, fraction: playing.progress, status: b.status === 'finished' && playing.progress > 0.98 ? 'finished' : 'started' }
        : b);
    if (playing && !books.some(b => b.id === playing.id)) {
        books.push({
            id: playing.id, title: playing.title || 'Tahle kniha', author: '',
            chapterCount: playing.external ? 24 : playing.chapterCount,
            fraction: playing.progress, status: 'started', listenedSec: 0, weekSec: 0, firstDay: ''
        });
    }
    const current = playing?.id
        ?? books.reduce((a, b) => (b.weekSec > (a?.weekSec || 0) ? b : a), null)?.id
        ?? books[0]?.id;
    return { books, current };
}

/** Rozložení se přepočítá, jen když se knihovna opravdu změnila. */
function arrange(s, api) {
    const { books, current } = booksNow(api);
    const aspect = api.width / api.height;
    const key = `${aspect.toFixed(2)}|${books.map(b => `${b.id}:${b.chapterCount}:${b.firstDay}:${b.status === 'new'}`).join('|')}`;
    if (key !== s.key) {
        s.key = key;
        s.layout = layoutUniverse(books, aspect);
    }
    const fresh = new Map(books.map(b => [b.id, b]));
    for (const item of s.layout) item.book = fresh.get(item.book.id) || item.book;
    s.current = s.layout.find(item => item.book.id === current) || s.layout[0];
}

export default {
    id: 'book-universe',
    name: 'Souhvězdí knih',
    icon: '✨',
    category: 'animated',
    apiVersion: 2,
    renderer: '2d',
    opaque: true,
    touch: true,
    library: true,

    init(api) {
        const s = api.state;
        s.art = createUniverseArt(api.createLayer);
        s.key = null;
        s.layout = [];
        s.camera = null;
        s.voice = 0;
        s.pulse = 0;
        s.away = 0;
        s.quiet = 0;
        s.held = 0;
        s.look = { x: 0, y: 0 };
    },

    render(ctx, api) {
        const s = api.state;
        const { width: w, height: h, bands, dt, time, pointer, book } = api;
        const base = ctx.globalAlpha;
        arrange(s, api);
        if (!s.current) {
            drawBackdrop(ctx, s.art, { x: 0, y: 0, zoom: 1 }, w, h, time, base);
            titleCard(ctx, api, s, base, 'Vesmír je zatím prázdný', 'první kniha rozsvítí první souhvězdí', 'prazdno');
            return;
        }

        const target = clamp(bands.voiceNorm || 0);
        s.voice = lerp(s.voice, target, Math.min(1, dt * (target > s.voice ? 12 : 4)));
        s.pulse = Math.max(0, s.pulse - dt * 0.9);
        if (api.isBeat && s.pulse < 0.15) s.pulse = 1;

        // krátká odmlka kameru nehne, teprve pauza ji pošle ven
        s.quiet = api.isPlaying === false ? s.quiet + dt : 0;
        const wantAway = s.quiet > 2.5 || pointer ? 1 : 0;
        s.away += (wantAway - s.away) * Math.min(1, dt * (wantAway ? 1.1 : 0.9));
        s.held += ((pointer ? 1 : 0) - s.held) * Math.min(1, dt * 3);

        const all = fitCamera(s.layout, w, h * 0.78);
        const near = {
            x: s.current.x + Math.sin(time * 0.071) * 14,
            y: s.current.y + Math.cos(time * 0.053) * 10,
            zoom: Math.min(w, h * 0.8) / (RADIUS * 3.5) * (1 + Math.sin(time * 0.043) * 0.07)
        };
        const out = smooth(0, 1, s.away);
        const goal = {
            x: lerp(near.x, all.x, out),
            y: lerp(near.y, all.y, out),
            zoom: near.zoom * Math.pow(Math.min(all.zoom, near.zoom) / near.zoom, out)
        };
        if (pointer) {
            // pod prstem se kamera přiblíží k místu, kam ukazuje na mapě celé knihovny
            const [px, py] = toWorld(all, pointer.x, pointer.y, w, h);
            s.look.x = px;
            s.look.y = py;
        }
        if (s.held > 0.01) {
            const zoom = lerp(all.zoom, near.zoom, 0.55);
            goal.x = lerp(goal.x, s.look.x, s.held);
            goal.y = lerp(goal.y, s.look.y, s.held);
            goal.zoom = lerp(goal.zoom, zoom, s.held);
        }
        s.camera ||= { ...goal };
        const ease = Math.min(1, dt * (pointer ? 3.5 : 1.8));
        s.camera.x += (goal.x - s.camera.x) * ease;
        s.camera.y += (goal.y - s.camera.y) * ease;
        s.camera.zoom *= Math.pow(goal.zoom / s.camera.zoom, ease);

        const seen = pointer ? pickBook(s.layout, s.camera.x, s.camera.y, RADIUS * 1.6) : null;

        ctx.save();
        drawBackdrop(ctx, s.art, s.camera, w, h, time, base);
        for (const item of s.layout) {
            const playing = item === s.current;
            drawConstellation(ctx, s.art, item, s.camera, w, h, {
                time, base,
                focus: playing ? 1 : item === seen ? 0.6 : 0,
                voice: playing ? s.voice : 0,
                pulse: playing ? s.pulse : 0
            });
        }
        // názvy se ukazují, když je vidět víc knih najednou
        const wide = Math.max(out, s.held);
        for (const item of s.layout) {
            const chosen = item === seen || (!pointer && item === s.current);
            if (item === s.current && !pointer && wide < 0.5) continue;
            const room = clamp((s.camera.zoom - 0.16) / 0.14);
            const alpha = base * wide * (chosen ? 1 : 0.7 * room);
            drawLabel(ctx, item, s.camera, w, h, alpha, chosen ? describeBook(item.book) : '');
        }
        ctx.restore();

        if (wide < 0.5) {
            titleCard(ctx, api, s, base, s.current.book.title, describeBook(s.current.book),
                `${s.current.book.id}|${book?.chapterIndex ?? 0}`, { top: 0.12 });
        } else {
            s.cardKey = null;
        }
    }
};

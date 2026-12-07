/**
 * Obrazovka Vesmír v knihovně: knihy jako souhvězdí. Tahem se posouvá, dvěma prsty
 * (nebo kolečkem) přibližuje, klepnutím na souhvězdí se otevře karta knihy.
 */
import { parseStats } from './listen-stats.js';
import { universeBooks, layoutUniverse, fitCamera, toWorld, pickBook, describeBook, RADIUS } from './universe.js';
import { createUniverseArt, drawBackdrop, drawConstellation, drawLabel } from '../scenes/universe-draw.js';

const TAP_SLOP = 10;
const MAX_ZOOM = 2.6;

function createLayer(width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return { canvas, ctx: canvas.getContext('2d') };
}

const STATUS = { started: 'Rozposlouchaná', new: 'Nová', finished: 'Doposlechnutá' };

/** `entries` vrací knihy tak, jak je zná knihovna; `open` knihu pustí. */
export function createUniverseUI({ entries, loadStats, open }) {
    const $ = id => document.getElementById(id);
    const view = $('universeView');
    const canvas = $('universeCanvas');
    const card = $('universeCard');
    const hint = $('universeHint');
    const ctx = canvas.getContext('2d');
    const art = createUniverseArt(createLayer);

    let layout = [];
    let books = [];
    let byId = new Map();
    let camera = null;
    let goal = null;
    let minZoom = 0.1;
    let selected = null;
    let frame = 0;
    let last = 0;
    let width = 0;
    let height = 0;
    const fingers = new Map();
    let gesture = null;

    function resize() {
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        width = view.clientWidth;
        height = view.clientHeight;
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function overview() {
        const fit = fitCamera(layout, width, height * 0.74);
        // karta i nadpis potřebují místo, obloha proto sedí mírně nad středem
        minZoom = fit.zoom * 0.7;
        return fit;
    }

    function select(item) {
        selected = item;
        card.classList.toggle('is-hidden', !item);
        hint.classList.toggle('is-hidden', Boolean(item));
        if (!item) return;
        const book = item.book;
        $('universeTitle').textContent = book.title;
        $('universeAuthor').textContent = book.author;
        $('universeInfo').textContent = `${STATUS[book.status]} · ${describeBook(book)}`;
        $('universePlay').textContent = book.status === 'started' ? 'Pokračovat' : 'Poslouchat';
        const zoom = Math.max(camera.zoom, Math.min(width, height) / (RADIUS * 4));
        // vybrané souhvězdí se usadí nad kartou
        goal = { x: item.x, y: item.y + height * 0.12 / zoom, zoom };
    }

    function draw(now) {
        frame = requestAnimationFrame(draw);
        const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
        last = now;
        if (goal) {
            const ease = Math.min(1, dt * 5);
            camera.x += (goal.x - camera.x) * ease;
            camera.y += (goal.y - camera.y) * ease;
            camera.zoom *= Math.pow(goal.zoom / camera.zoom, ease);
            if (Math.abs(goal.x - camera.x) + Math.abs(goal.y - camera.y) < 0.5
                && Math.abs(goal.zoom / camera.zoom - 1) < 0.005) goal = null;
        }
        const time = now / 1000;
        drawBackdrop(ctx, art, camera, width, height, time);
        for (const item of layout) {
            drawConstellation(ctx, art, item, camera, width, height, { time, focus: item === selected ? 1 : 0 });
        }
        const room = Math.min(1, Math.max(0, (camera.zoom - 0.14) / 0.12));
        for (const item of layout) {
            if (item !== selected) drawLabel(ctx, item, camera, width, height, room * (selected ? 0.5 : 0.95));
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
    }

    function show() {
        const list = entries();
        byId = new Map(list.map(e => [e.bookId, e]));
        view.classList.remove('is-closed');
        resize();
        books = universeBooks(list, parseStats(loadStats?.()));
        layout = layoutUniverse(books, width / height);
        camera = overview();
        goal = null;
        select(null);
        $('universeEmpty').classList.toggle('is-hidden', layout.length > 0);
        hint.classList.toggle('is-hidden', !layout.length);
        cancelAnimationFrame(frame);
        last = 0;
        frame = requestAnimationFrame(draw);
    }

    function close() {
        cancelAnimationFrame(frame);
        fingers.clear();
        gesture = null;
        view.classList.add('is-closed');
    }

    function zoomAt(sx, sy, factor) {
        const [wx, wy] = toWorld(camera, sx, sy, width, height);
        camera.zoom = Math.min(MAX_ZOOM, Math.max(minZoom, camera.zoom * factor));
        camera.x = wx - (sx - width / 2) / camera.zoom;
        camera.y = wy - (sy - height / 2) / camera.zoom;
    }

    const point = e => {
        const box = canvas.getBoundingClientRect();
        return { x: e.clientX - box.left, y: e.clientY - box.top };
    };

    function measure() {
        const list = [...fingers.values()];
        const x = list.reduce((a, p) => a + p.x, 0) / list.length;
        const y = list.reduce((a, p) => a + p.y, 0) / list.length;
        const spread = list.length > 1 ? Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y) : 0;
        return { x, y, spread };
    }

    canvas.addEventListener('pointerdown', e => {
        const p = point(e);
        const tap = fingers.size === 0 ? p : null;
        fingers.set(e.pointerId, p);
        try {
            canvas.setPointerCapture(e.pointerId);
        } catch (_) {}
        goal = null;
        gesture = { ...measure(), tap };
    });

    canvas.addEventListener('pointermove', e => {
        if (!fingers.has(e.pointerId)) return;
        fingers.set(e.pointerId, point(e));
        const now = measure();
        if (gesture.tap && Math.hypot(now.x - gesture.tap.x, now.y - gesture.tap.y) < TAP_SLOP) return;
        camera.x -= (now.x - gesture.x) / camera.zoom;
        camera.y -= (now.y - gesture.y) / camera.zoom;
        if (now.spread > 0 && gesture.spread > 0) zoomAt(now.x, now.y, now.spread / gesture.spread);
        gesture = { ...now, tap: null };
    });

    function release(e) {
        if (!fingers.delete(e.pointerId)) return;
        if (fingers.size) {
            gesture = { ...measure(), tap: null };
            return;
        }
        if (e.type === 'pointerup' && gesture?.tap) {
            const [x, y] = toWorld(camera, gesture.tap.x, gesture.tap.y, width, height);
            const item = pickBook(layout, x, y, Math.max(RADIUS * 1.15, 32 / camera.zoom));
            if (item) select(item);
            else if (selected) select(null);
            else goal = overview();
        }
        gesture = null;
    }
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('wheel', e => {
        e.preventDefault();
        goal = null;
        const p = point(e);
        zoomAt(p.x, p.y, Math.exp(-e.deltaY * 0.0015));
    }, { passive: false });

    window.addEventListener('resize', () => {
        if (view.classList.contains('is-closed')) return;
        resize();
        layout = layoutUniverse(books, width / height);
        camera = overview();
        goal = null;
        select(null);
    });
    window.addEventListener('keydown', e => {
        if (e.key === 'Escape' && !view.classList.contains('is-closed')) close();
    });

    $('btnUniverseClose').addEventListener('click', close);
    $('universePlay').addEventListener('click', () => {
        const entry = selected && byId.get(selected.book.id);
        close();
        if (entry) open(entry);
    });

    return { show, close };
}

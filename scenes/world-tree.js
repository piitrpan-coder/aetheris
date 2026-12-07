/**
 * Světostrom — celá kniha jako jeden strom (Aetheris Scene Plugin API v2).
 * Roste s postupem v knize (`api.book.progress`), záložky na něm visí jako plody
 * a tečky v kruhu kolem koruny jsou kapitoly. Hlas pumpuje světelnou mízu.
 * Každá kniha má vlastní tvar stromu odvozený ze svého id.
 */
import { TAU, clamp, lerp, mix, rgb, rng, hashText, fbm, glowSprite, cloudMask, tint, screenLayer, titleCard } from './scene-kit.js';

const MAX_DEPTH = 10;
const MAX_FRUITS = 40;
const GROUND = 628;             // v souřadnicích návrhu 1340×800
const grownAt = progress => 0.22 + 0.78 * clamp(progress);

/** Celý dorostlý strom; `born` říká, při jakém vzrůstu se která větev objeví. */
function buildTree(seed) {
    const random = rng(seed);
    const branches = [];
    function branch(x, y, angle, length, width, depth, born) {
        if (depth > MAX_DEPTH || born >= 1) return;
        const bend = (random() - 0.5) * 0.5;
        const node = { x, y, angle, length, width, depth, born, bend, hue: random(), phase: random() * TAU };
        branches.push(node);
        const ex = x + Math.cos(angle) * length, ey = y + Math.sin(angle) * length;
        const kids = depth < 2 ? 3 : (random() > 0.72 ? 3 : 2);
        for (let i = 0; i < kids; i++) {
            let next = angle + (i - (kids - 1) / 2) * (0.62 + random() * 0.3) + (random() - 0.5) * 0.35;
            next = lerp(next, -Math.PI / 2, depth < 3 ? 0.12 : -0.04);
            branch(ex, ey, next, length * (0.74 + random() * 0.12), width * 0.62, depth + 1, born + 0.075 + random() * 0.035);
        }
    }
    branch(0, 4, -Math.PI / 2, 128, 52, 0, 0);
    return branches;
}

/** Tvar větve při daném vzrůstu; větve vyrůstají z konce rodiče. */
function shapeAt(tree, grow) {
    const shown = [];
    for (const b of tree) {
        const vis = clamp((grow - b.born) / 0.12);
        if (vis <= 0) continue;
        const L = b.length * vis;
        shown.push({
            b, vis,
            mx: b.x + Math.cos(b.angle - b.bend) * L * 0.55,
            my: b.y + Math.sin(b.angle - b.bend) * L * 0.55,
            ex: b.x + Math.cos(b.angle) * L,
            ey: b.y + Math.sin(b.angle) * L,
            width: b.width * (0.5 + 0.5 * vis)
        });
    }
    return shown;
}

/** Větev, na které visí plod pro dané místo v knize; pořád stejná, i když strom dál roste. */
function fruitSpot(tree, position) {
    const grow = grownAt(position);
    let candidates = tree.filter(b => (b.depth === 4 || b.depth === 5) && b.born + 0.12 <= grow);
    if (!candidates.length) candidates = tree.filter(b => b.depth >= 1 && b.depth <= 3 && b.born < grow);
    if (!candidates.length) candidates = [tree[0]];
    const b = candidates[hashText(position.toFixed(5)) % candidates.length];
    const hang = 16 + (hashText(`h${position.toFixed(5)}`) % 22);
    return { x: b.x + Math.cos(b.angle) * b.length, y: b.y + Math.sin(b.angle) * b.length, hang, phase: b.phase };
}

function leafSprite(api, color, seed) {
    const layer = api.createLayer(72, 72);
    const c = layer.ctx;
    const random = rng(seed);
    c.scale(1.2, 1.2);
    for (let i = 0; i < 9; i++) {
        const a = random() * TAU, d = Math.sqrt(random()) * 24;
        c.fillStyle = rgb(mix(color, [215, 255, 235], 0.12 + random() * random() * 0.6), 0.4 + random() * 0.55);
        c.beginPath();
        c.ellipse(30 + Math.cos(a) * d, 30 + Math.sin(a) * d * 0.8, 3 + random() * 2.4, 1.4 + random(), random() * TAU, 0, TAU);
        c.fill();
    }
    return layer.canvas;
}

function placement(w, h) {
    const k = Math.max(Math.min(w / 1340, h / 800), Math.min(w / 840, h / 800));
    return { k, cx: w / 2, ground: h * (h > w ? 0.72 : GROUND / 800) };
}

function paintSky(s, api) {
    const { width: w, height: h, colors } = api;
    const { k, cx, ground } = s.place;
    const c = s.sky.ctx;
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, rgb(mix([7, 10, 30], colors.skyTop, 0.2)));
    g.addColorStop(0.55, rgb(mix([20, 16, 52], colors.skyMid, 0.18)));
    g.addColorStop(ground / h + 0.03, rgb(mix([104, 60, 82], colors.skyBot, 0.25)));
    g.addColorStop(1, '#0a0812');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    tint(s.nebulaA, s.maskA, mix([110, 80, 190], colors.skyMid, 0.3));
    tint(s.nebulaB, s.maskB, mix([40, 170, 170], colors.accent, 0.2));
    c.globalAlpha = 0.34;
    c.drawImage(s.nebulaA.canvas, -50, 0, w + 100, ground * 0.85);
    c.globalAlpha = 0.22;
    c.drawImage(s.nebulaB.canvas, 0, 40, w, ground * 0.76);
    const random = rng(5);
    for (let i = 0; i < 520; i++) {
        const x = random() * w, y = random() * ground, b = random();
        c.globalAlpha = 0.15 + b * b * 0.75;
        c.fillStyle = '#e1e8ff';
        c.fillRect(x, y, b > 0.97 ? 2.2 : 1.1, b > 0.97 ? 2.2 : 1.1);
    }
    c.globalAlpha = 0.24;
    c.drawImage(s.violet, cx - 520 * k, ground - 520 * k, 1040 * k, 1040 * k);
    c.globalAlpha = 1;
    const hills = (offset, amp, freq, seed, color) => {
        c.beginPath();
        c.moveTo(0, h);
        for (let x = 0; x <= w + 6; x += 6) c.lineTo(x, ground + offset * k - (fbm(x / k * freq + seed, seed * 0.7, 5) - 0.48) * amp * 2 * k);
        c.lineTo(w, h);
        c.fillStyle = color;
        c.fill();
    };
    hills(-6, 60, 0.004, 2, '#171330');
    hills(32, 40, 0.006, 8, '#0f0d22');
}

function paintTree(s, api) {
    const { width: w, height: h } = api;
    const { k, cx, ground } = s.place;
    const c = s.wood.ctx;
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, s.wood.width, s.wood.height);
    c.restore();
    s.shown = shapeAt(s.tree, s.grow);
    c.save();
    c.translate(cx, ground);
    c.scale(k, k);
    // Měkká záře koruny
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha = 0.1;
    for (const n of s.shown) {
        if (n.b.depth === 6 && (n.b.hue * 13) % 1 < 0.2) c.drawImage(s.teal, n.ex - 46, n.ey - 46, 92, 92);
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
    // Listí za větvemi
    s.tips = [];
    for (const n of s.shown) {
        if (n.b.depth < 4) continue;
        if (n.b.depth < 6 || (n.b.hue * 7) % 1 > 0.45) {
            const sprite = s.leaves[n.b.hue < 0.66 ? 0 : n.b.hue < 0.86 ? 1 : 2];
            const size = 66 * (0.5 + 0.5 * n.vis);
            c.save();
            c.translate(n.ex, n.ey);
            c.rotate(n.b.phase);
            c.globalAlpha = 0.92;
            c.drawImage(sprite, -size / 2, -size / 2, size, size);
            c.restore();
        }
        if (n.b.depth === 5) s.tips.push(n);
    }
    c.lineCap = 'round';
    c.strokeStyle = '#0b0716';
    for (const n of s.shown) {
        c.lineWidth = n.width;
        c.beginPath();
        c.moveTo(n.b.x, n.b.y);
        c.quadraticCurveTo(n.mx, n.my, n.ex, n.ey);
        c.stroke();
    }
    c.restore();

    // Země, kořeny a čtenář
    const g = s.ground.ctx;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, s.ground.width, s.ground.height);
    g.restore();
    g.fillStyle = '#07060f';
    g.beginPath();
    g.moveTo(0, h);
    for (let x = 0; x <= w + 6; x += 6) g.lineTo(x, ground + 84 * k - (fbm(x / k * 0.007 + 17, 12, 5) - 0.48) * 52 * k);
    g.lineTo(w, h);
    g.fill();
    g.save();
    g.translate(cx, ground);
    g.scale(k, k);
    const random = rng(8);
    const reach = 0.55 + 0.45 * s.grow;
    for (let i = 0; i < 17; i++) {
        const dir = (i / 16 - 0.5) * 2;
        const ex = dir * (140 + random() * 360) * reach, ey = 30 + random() * 105;
        const root = () => {
            g.beginPath();
            g.moveTo(dir * 20 * reach, -6);
            g.bezierCurveTo(dir * 90 * reach, 22, lerp(dir * 20, ex, 0.7), ey - 30 + Math.sin(i * 3) * 18, ex, ey);
            g.stroke();
        };
        g.strokeStyle = '#090612';
        g.lineWidth = 11 * (1 - Math.abs(dir) * 0.5) * reach;
        root();
        g.strokeStyle = `rgba(255,170,95,${0.2 + random() * 0.35})`;
        g.lineWidth = 1.4;
        root();
    }
    g.translate(-152, 52);
    g.globalAlpha = 0.55;
    g.drawImage(s.amber, -64, -100, 180, 180);
    g.globalAlpha = 1;
    g.fillStyle = '#05040a';
    g.beginPath();
    g.arc(0, -40, 9, 0, TAU);
    g.fill();
    g.beginPath();
    g.moveTo(-20, 4);
    g.quadraticCurveTo(-18, -34, 0, -32);
    g.quadraticCurveTo(14, -26, 12, -8);
    g.lineTo(32, -4);
    g.lineTo(30, 4);
    g.fill();
    g.fillStyle = '#ffd890';
    g.beginPath();
    g.arc(27, -14, 3.5, 0, TAU);
    g.fill();
    g.restore();
    freeze(s);
}

/**
 * Hotový strom se převede na obrázek: tisíce tahů se tak spočítají jen jednou,
 * jinak je slabší tablet může při každém snímku zpracovávat znovu.
 */
function freeze(s) {
    s.woodImage?.close?.();
    s.woodImage = s.wood.canvas.transferToImageBitmap?.() ?? null;
}

export default {
    id: 'world-tree',
    name: 'Světostrom',
    icon: '🌳',
    category: 'animated',
    apiVersion: 2,
    renderer: '2d',
    opaque: true,
    postProcess: { bloom: 0.34, vignette: 0.4, grain: 0.025, saturation: 1.07, contrast: 1.03 },

    init(api) {
        const s = api.state;
        s.amber = glowSprite(api, [255, 180, 70]);
        s.cyan = glowSprite(api, [120, 220, 255], 48);
        s.violet = glowSprite(api, [110, 90, 220]);
        s.teal = glowSprite(api, [60, 220, 190], 96);
        s.leaves = [leafSprite(api, [40, 190, 160], 71), leafSprite(api, [120, 110, 255], 72), leafSprite(api, [255, 175, 80], 73)];
        s.maskA = cloudMask(api, 3.1, 0.4, 1.7);
        s.maskB = cloudMask(api, 9.4, 0.48, 2.0);
        s.nebulaA = api.createLayer(360, 130);
        s.nebulaB = api.createLayer(360, 130);
        s.spores = Array.from({ length: 90 }, () => ({ x: Math.random(), y: Math.random(), r: 3 + Math.random() * 7, v: 0.006 + Math.random() * 0.018, phase: Math.random() * TAU, warm: Math.random() < 0.65 }));
        s.clock = 0;
        s.flow = 0;
        s.bursts = [];
    },

    dispose(api) {
        api.state.woodImage?.close?.();
        api.state.woodImage = null;
    },

    render(ctx, api) {
        const s = api.state;
        const { width: w, height: h, bands, dt, book } = api;
        const voice = clamp(bands.voiceNorm || 0);
        const presence = clamp(bands.speechPresence || 0);
        const highs = clamp(bands.highs || 0);
        const base = ctx.globalAlpha;
        s.clock += dt;
        s.flow += dt * (8 + presence * 55);

        // Bez otevřené knihy (mikrofon, náhled) stojí ukázkový dorostlejší strom
        const bookId = book?.id ?? '';
        const progress = book ? book.progress : 0.82;
        const marks = (book ? book.bookmarks : [0.12, 0.31, 0.47, 0.6, 0.74]).slice(-MAX_FRUITS);

        const size = `${w}x${h}`;
        if (s.size !== size) {
            s.size = size;
            s.place = placement(w, h);
            for (const name of ['sky', 'wood', 'ground']) {
                s[name]?.dispose();
                s[name] = screenLayer(api);
            }
            s.skyStamp = s.painted = null;
        }
        if (s.bookId !== bookId) {
            s.bookId = bookId;
            s.tree = buildTree(bookId ? hashText(bookId) : 21);
            s.grow = grownAt(progress);
            s.knownMarks = new Set(marks.map(m => m.toFixed(5)));
            s.painted = null;
        }
        const target = grownAt(progress);
        s.grow += (target - s.grow) * Math.min(1, dt * 1.2);

        const stamp = `${api.colors.skyTop.map(v => v >> 2)}|${api.colors.skyBot.map(v => v >> 2)}`;
        if (s.skyStamp !== stamp) {
            paintSky(s, api);
            s.skyStamp = stamp;
        }
        // Strom se překresluje, jen když znatelně povyrostl
        s.paintWait = (s.paintWait || 0) - dt;
        const behind = s.painted === null ? 1 : Math.abs(s.grow - s.painted);
        if (s.painted === null || (behind > 0.005 && s.paintWait <= 0)) {
            paintTree(s, api);
            s.painted = s.grow;
            s.paintWait = behind > 0.03 ? 0.35 : 1.5;
        }

        const { k, cx, ground } = s.place;
        ctx.drawImage(s.sky.canvas, 0, 0, w, h);

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const crownY = ground - 298 * k;
        const aura = (330 + voice * 110) * k;
        ctx.globalAlpha = base * (0.1 + 0.18 * progress + voice * 0.14);
        ctx.drawImage(s.amber, cx - aura, crownY - aura, aura * 2, aura * 2);
        // Kruh kapitol
        // U cizího přehrávače kapitoly neznáme, tečky pak ukazují postup ve stopě
        const count = book ? (book.external ? 60 : book.chapterCount) : 65;
        const index = book ? (book.external ? Math.min(59, Math.floor(book.progress * 60)) : book.chapterIndex) : 53;
        const dots = Math.min(count, 120);
        const current = Math.floor(index / count * dots);
        const radius = Math.min(300 * k, w * 0.47);
        ctx.globalAlpha = base;
        ctx.strokeStyle = 'rgba(255,214,150,0.12)';
        ctx.lineWidth = 1;
        for (let i = 0; i < 2; i++) {
            ctx.beginPath();
            ctx.arc(cx, crownY, radius + i * 34 * k, 0, TAU);
            ctx.stroke();
        }
        for (let i = 0; i < dots; i++) {
            const a = -Math.PI / 2 + i / dots * TAU;
            const x = cx + Math.cos(a) * radius, y = crownY + Math.sin(a) * radius;
            const done = i <= current;
            ctx.fillStyle = done ? 'rgba(255,220,150,0.9)' : 'rgba(180,170,220,0.28)';
            ctx.beginPath();
            ctx.arc(x, y, (done ? 2.6 : 1.6) * Math.max(0.8, k), 0, TAU);
            ctx.fill();
            if (i === current) {
                const r = (16 + voice * 14 + Math.sin(s.clock * 2.4) * 3) * k;
                ctx.drawImage(s.amber, x - r, y - r, r * 2, r * 2);
            }
        }
        ctx.restore();

        // Strom se sotva znatelně kolébá; míza, plody i listí se hýbou s ním
        ctx.save();
        ctx.translate(cx, ground);
        ctx.transform(1, 0, Math.sin(s.clock * 0.45) * 0.004, 1, 0, 0);
        ctx.translate(-cx, -ground);
        ctx.drawImage(s.woodImage ?? s.wood.canvas, 0, 0, w, h);
        ctx.translate(cx, ground);
        ctx.scale(k, k);
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';

        // Míza: čím hlasitější řeč, tím jasnější a rychlejší
        for (let group = 0; group < 3; group++) {
            ctx.strokeStyle = `rgba(255,${165 + group * 32},${80 + group * 20},${0.14 + voice * 0.5 + group * 0.05})`;
            ctx.lineWidth = 0.9 + group * 0.45 + voice * 0.8;
            ctx.setLineDash([16 + group * 17, 24 + group * 13]);
            ctx.lineDashOffset = -s.flow * (1 + group * 0.28) - group * 31;
            ctx.beginPath();
            let n = 0;
            for (const item of s.shown) {
                // Přerušované čáry jsou na tabletu drahé, míza proto teče jen silnými větvemi
                if (item.b.depth > 3) continue;
                if (item.b.depth > 2 && n++ % 3 !== group) continue;
                const o = (group - 1) * item.width * 0.22;
                ctx.moveTo(item.b.x + o, item.b.y);
                ctx.quadraticCurveTo(item.mx + o * 1.3, item.my, item.ex + o * 0.6, item.ey);
            }
            ctx.stroke();
        }
        ctx.setLineDash([]);

        // Třpyt v koruně podle výšek
        if (s.tips.length) {
            for (let i = 0; i < 22; i++) {
                const tip = s.tips[(i * 97 + 13) % s.tips.length];
                const glint = Math.max(0, Math.sin(s.clock * (1.1 + i % 5 * 0.23) + i * 2.1));
                const r = (7 + highs * 18) * glint;
                if (r < 1) continue;
                ctx.globalAlpha = base * glint * (0.3 + highs * 0.6);
                ctx.drawImage(s.cyan, tip.ex - r, tip.ey - r, r * 2, r * 2);
            }
        }

        // Plody = záložky
        for (const mark of marks) {
            const key = mark.toFixed(5);
            const spot = fruitSpot(s.tree, mark);
            const sway = Math.sin(s.clock * 1.3 + spot.phase) * 3;
            const x = spot.x + sway, y = spot.y + spot.hang;
            if (!s.knownMarks.has(key)) {
                s.knownMarks.add(key);
                s.bursts.push({ x, y, life: 1 });
            }
            ctx.globalAlpha = base;
            ctx.strokeStyle = 'rgba(255,220,160,0.55)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(spot.x, spot.y);
            ctx.lineTo(x, y);
            ctx.stroke();
            const r = 32 + voice * 22 + Math.sin(s.clock * 2 + spot.phase) * 4;
            ctx.globalAlpha = base * 0.8;
            ctx.drawImage(s.amber, x - r, y + 5 - r, r * 2, r * 2);
            ctx.globalAlpha = base;
            ctx.fillStyle = '#fff0c4';
            ctx.beginPath();
            ctx.ellipse(x, y + 6, 4.5, 6.5, 0, 0, TAU);
            ctx.fill();
        }
        for (const burst of s.bursts) {
            burst.life -= dt * 0.45;
            const r = (1 - burst.life) * 130 + 10;
            ctx.globalAlpha = base * Math.max(0, burst.life);
            ctx.drawImage(s.amber, burst.x - r * 0.6, burst.y - r * 0.6, r * 1.2, r * 1.2);
            ctx.strokeStyle = '#ffe0a0';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(burst.x, burst.y, r, 0, TAU);
            ctx.stroke();
        }
        s.bursts = s.bursts.filter(b => b.life > 0);
        ctx.restore();

        ctx.drawImage(s.ground.canvas, 0, 0, w, h);

        // Světelné spory stoupající z koruny
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (const spore of s.spores) {
            spore.y -= spore.v * dt * (1 + presence * 2.2);
            if (spore.y < 0) {
                spore.y = 1;
                spore.x = Math.random();
            }
            const x = cx + (spore.x - 0.5) * Math.min(w, 1100 * k) + Math.sin(s.clock * 0.5 + spore.phase) * 14;
            const y = ground + 80 * k - (1 - spore.y) * 620 * k;
            const r = spore.r * k * (1 + voice * 0.6);
            ctx.globalAlpha = base * Math.sin(spore.y * Math.PI) * (0.4 + 0.4 * Math.abs(Math.sin(s.clock + spore.phase)));
            ctx.drawImage(spore.warm ? s.amber : s.cyan, x - r, y - r, r * 2, r * 2);
        }
        // Čtenářova lucerna dýchá s hlasem
        const lr = (46 + voice * 40) * k;
        ctx.globalAlpha = base * (0.35 + voice * 0.45);
        ctx.drawImage(s.amber, cx - 125 * k - lr, ground + 38 * k - lr, lr * 2, lr * 2);
        ctx.restore();

        if (book) {
            const percent = Math.round(book.progress * 100);
            titleCard(ctx, api, s, base, book.external ? book.title : `Kapitola ${book.chapterIndex + 1} z ${book.chapterCount}`, `strom knihy vyrostl z ${percent} %`, `${bookId}|${book.chapterIndex}`,
                // Na šířku vlevo vedle koruny; dole by ho zakryl ovládací panel
                w > h ? { left: true, top: 0.2 } : {});
        }
    }
};

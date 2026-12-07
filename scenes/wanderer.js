/**
 * Poutník — kapitola jako cesta o třech dějstvích (Aetheris Scene Plugin API v2).
 * Vyjde se za úsvitu z údolí, v půlce přijde bouře v průsmyku a na konci noc
 * s polární září u citadely. Řídí se `api.journey`; bez něj se příběh točí dokola.
 * Hlas rozsvěcí lucernu, která vysílá prstence světla.
 */
import { TAU, clamp, lerp, smooth, mix, rgb, rng, fbm, glowSprite, cloudMask, tint, screenLayer, titleCard } from './scene-kit.js';

const ACTS = {
    top: [[48, 74, 120], [26, 30, 46], [5, 10, 32]],
    mid: [[196, 132, 132], [84, 80, 96], [24, 46, 82]],
    hor: [[255, 206, 140], [190, 120, 82], [70, 118, 130]],
    cloudHigh: [[255, 190, 160], [34, 34, 50], [30, 60, 90]],
    cloudLow: [[255, 225, 180], [190, 130, 100], [60, 110, 120]]
};
const TOWERS = [[-82, 60, 20], [-55, 118, 24], [-24, 90, 18], [4, 205, 34], [34, 128, 20], [60, 92, 26], [88, 52, 18], [-112, 12, 16]];
const byAct = (p, k) => p < 0.5 ? mix(ACTS[k][0], ACTS[k][1], p * 2) : mix(ACTS[k][1], ACTS[k][2], p * 2 - 1);

function layout(w, h) {
    const k = Math.max(Math.min(w / 1340, h / 800), Math.min(w, h) / 920);
    const tall = h > w;
    const pilgrim = { x: Math.max(w * 0.14, 80 * k), y: h * 0.795 };
    const castle = { x: w * (tall ? 0.66 : 0.7), y: h * 0.565 };
    return { w, h, k, pilgrim, castle };
}

/** Bod cesty od poutníka k bráně, t = 0–1. */
function pathPoint(L, t) {
    const x0 = L.pilgrim.x + 62 * L.k;
    const x = lerp(x0, L.castle.x - 8, t) + Math.sin(t * 11) * 150 * L.k * (1 - t) * smooth(0, 0.15, t);
    const y = lerp(L.h * 0.928, L.castle.y + 22 * L.k, Math.pow(t, 0.72));
    return [x, y];
}

function ridgePoints(seed, freq) {
    const points = [];
    for (let i = 0; i <= 200; i++) points.push(fbm(i / 200 * 1340 * freq + seed, seed * 0.7, 6) - 0.48);
    return points;
}

function drawRidge(c, L, points, base, amp, color) {
    c.beginPath();
    c.moveTo(0, L.h);
    points.forEach((v, i) => c.lineTo(i / 200 * L.w, L.h * base - v * amp * 2 * L.k));
    c.lineTo(L.w, L.h);
    c.closePath();
    c.fillStyle = color;
    c.fill();
}

function drawCastle(c, L, p, haze, night, glowImg) {
    const k = L.k * (0.5 + 0.75 * p);
    c.save();
    c.translate(L.castle.x, L.castle.y);
    c.scale(k, k);
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha = 0.22 + 0.3 * night;
    c.drawImage(glowImg, -230, -380, 460, 460);
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
    const stone = rgb(mix(haze, [22, 20, 44], 0.66));
    c.fillStyle = stone;
    c.beginPath();
    [[-420, 420], [-230, 150], [-150, 20], [-108, 34], [-78, -26], [82, -30], [118, 24], [165, 10], [250, 150], [440, 420]].forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y));
    c.fill();
    for (const [x, h, w] of TOWERS) {
        c.fillRect(x - w / 2, -26 - h, w, h + 14);
        c.beginPath();
        c.moveTo(x - w * 0.72, -26 - h);
        c.lineTo(x, -26 - h - w * 2.2);
        c.lineTo(x + w * 0.72, -26 - h);
        c.fill();
    }
    const random = rng(12);
    c.fillStyle = '#ffd78c';
    for (const [x, h, w] of TOWERS) {
        for (let i = 0; i < h / 17; i++) {
            const lit = random() < 0.25 + night * 0.55;
            const wx = x - w * 0.25 + random() * w * 0.4;
            const wy = -32 - random() * h;
            if (lit) c.fillRect(wx, wy, 2.4, 5);
        }
    }
    c.restore();
}

/** Statické části krajiny; překreslují se jen když se posune příběh nebo paleta. */
function paintScenery(s, api, L, p) {
    const { colors } = api;
    const own = (k, key) => mix(byAct(p, k), colors[key], 0.22);
    const top = own('top', 'skyTop'), mid = own('mid', 'skyMid'), haze = own('hor', 'skyBot');
    const night = smooth(0.62, 0.95, p);
    const storm = Math.exp(-Math.pow((p - 0.55) / 0.2, 2));
    const { w, h, k } = L;

    const sky = s.sky.ctx;
    const g = sky.createLinearGradient(0, 0, 0, h * 0.75);
    g.addColorStop(0, rgb(top));
    g.addColorStop(0.55, rgb(mid));
    g.addColorStop(1, rgb(haze));
    sky.fillStyle = g;
    sky.fillRect(0, 0, w, h);
    const random = rng(3);
    for (let i = 0; i < 420; i++) {
        const x = random() * w, y = random() * h * 0.54, b = random();
        sky.fillStyle = `rgba(235,240,255,${night * (0.2 + b * 0.8)})`;
        sky.fillRect(x, y, b > 0.96 ? 2.2 : 1.1, b > 0.96 ? 2.2 : 1.1);
    }
    const sunX = lerp(w * 0.18, w * 0.86, p), sunY = h * (0.54 - Math.sin(p * Math.PI) * 0.31);
    const sunAlpha = (1 - storm * 0.8) * smooth(0.74, 0.64, p);
    const moonAlpha = smooth(0.68, 0.8, p);
    const disc = (x, y, r, color, halo, alpha) => {
        if (alpha <= 0) return;
        sky.globalAlpha = alpha * 0.55;
        sky.drawImage(halo, x - r * 11, y - r * 11, r * 22, r * 22);
        sky.globalAlpha = alpha;
        sky.fillStyle = color;
        sky.beginPath();
        sky.arc(x, y, r, 0, TAU);
        sky.fill();
        sky.globalAlpha = 1;
    };
    disc(sunX, sunY, 34 * k, '#ffeece', s.warmGlow, sunAlpha);
    disc(w * 0.18, h * 0.19, 30 * k, '#eaf0ff', s.coolGlow, moonAlpha);

    tint(s.cloudHigh, s.maskHigh, own('cloudHigh', 'skyMid'));
    tint(s.cloudLow, s.maskLow, own('cloudLow', 'skyBot'));
    tint(s.mistFar, s.maskMist, haze);
    tint(s.mistNear, s.maskMist, mix(haze, [200, 200, 230], 0.3));

    const far = s.far.ctx;
    far.clearRect(0, 0, w, h);
    drawRidge(far, L, s.ridges[0], 0.54, 150, rgb(mix(haze, [60, 60, 100], 0.35)));
    drawCastle(far, L, p, haze, night, s.warmGlow);

    const middle = s.middle.ctx;
    middle.clearRect(0, 0, w, h);
    drawRidge(middle, L, s.ridges[1], 0.675, 120, rgb(mix(haze, [30, 30, 62], 0.62)));

    const near = s.near.ctx;
    near.clearRect(0, 0, w, h);
    drawRidge(near, L, s.ridges[2], 0.78, 90, rgb(mix(haze, [16, 14, 34], 0.82)));
    // Cesta: ušlá část svítí, zbytek se jen tuší
    const stones = rng(6);
    for (let i = 0; i <= 220; i++) {
        const t = i / 220;
        const [x, y] = pathPoint(L, t);
        const size = lerp(7, 1.2, t) * k;
        near.fillStyle = t <= p ? 'rgba(255,205,130,0.78)' : 'rgba(220,215,240,0.17)';
        near.beginPath();
        near.ellipse(x + (stones() - 0.5) * size, y, size * 0.75, size * 0.32, 0, 0, TAU);
        near.fill();
    }
    // Skalní ostroh pod poutníkem
    const { x: px, y: py } = L.pilgrim;
    near.fillStyle = '#080712';
    near.beginPath();
    near.moveTo(0, h);
    for (let i = 0; i <= 90; i++) {
        const dx = -px + i / 90 * (px + 370 * k);
        const x = px + dx;
        const edge = dx < 70 * k ? py + 3 * k + dx * 0.16 : py + 14 * k + (dx - 70 * k) * 0.72;
        near.lineTo(x, edge + (fbm(x * 0.03, 4) - 0.5) * 30 * k * smooth(30 * k, 90 * k, Math.abs(dx)));
    }
    near.lineTo(px + 370 * k + (h - py) * 1.4, h + 40);
    near.fill();
    drawRidge(near, L, s.ridges[3], 0.985, 28, '#080712');
}

function drawPilgrim(ctx, L, s, api, base, voice) {
    const { x, y } = L.pilgrim;
    const k = L.k;
    const breathe = Math.sin(s.clock * 1.5) * 1.4;
    const flutter = Math.sin(s.clock * 2.6) * 5 + Math.sin(s.clock * 4.1) * 2.5;
    const lx = x + 52 * k, ly = y + (-66 + breathe) * k;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = base * (0.45 + voice * 0.4);
    const r = (150 + voice * 90) * k;
    ctx.drawImage(s.lampGlow, lx - r, ly - r, r * 2, r * 2);
    // Hlas se šíří z lucerny v prstencích
    ctx.lineWidth = 1.4;
    for (const ring of s.rings) {
        ctx.globalAlpha = base * ring.life * 0.45;
        ctx.strokeStyle = '#ffc878';
        ctx.beginPath();
        for (let i = 0; i <= 56; i++) {
            const a = i / 56 * TAU;
            const rr = (ring.r + Math.sin(a * 9 + ring.phase) * 3.2) * k;
            ctx.lineTo(lx + Math.cos(a) * rr, ly + Math.sin(a) * rr);
        }
        ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.translate(x, y);
    ctx.scale(k, k);
    const b = breathe;
    ctx.fillStyle = ctx.strokeStyle = '#04030a';
    ctx.beginPath();
    ctx.moveTo(-52 - flutter, 4);
    ctx.bezierCurveTo(-34 - flutter * 0.5, -20, -28, -74 + b, -4, -92 + b);
    ctx.quadraticCurveTo(22, -86 + b, 22, -58 + b);
    ctx.lineTo(30, 8);
    ctx.lineTo(14, 8);
    ctx.lineTo(4, -20);
    ctx.lineTo(-12, 8);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(4, -101 + b, 14, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-12, -96 + b);
    ctx.quadraticCurveTo(0, -128 + b, 22, -101 + b);
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(12, -70 + b);
    ctx.lineTo(52, -82 + b);
    ctx.stroke();
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(46, 14);
    ctx.lineTo(54, -118 + b);
    ctx.stroke();
    ctx.fillStyle = rgb(mix([255, 214, 150], [255, 248, 222], clamp(voice * 1.3)));
    ctx.fillRect(47, -74 + b, 11, 15);
    ctx.lineWidth = 3;
    ctx.strokeRect(45, -77 + b, 15, 20);
    ctx.strokeStyle = 'rgba(255,190,120,0.55)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(6, -114 + b);
    ctx.quadraticCurveTo(24, -92 + b, 23, -56 + b);
    ctx.lineTo(29, 4);
    ctx.stroke();
    ctx.restore();
}

/** Přenese jen obdélník vrstvy, ve kterém něco je; slabší GPU nemíchá prázdné plochy. */
function blit(ctx, layer, L, x, y, width, height) {
    const sx = layer.width / L.w, sy = layer.height / L.h;
    // Zaokrouhlené hrany: sousední výřezy se nesmí překrýt, jinak je vidět linka
    const x0 = Math.max(0, Math.round(x * sx)), y0 = Math.max(0, Math.round(y * sy));
    const x1 = Math.min(layer.width, Math.round((x + width) * sx)), y1 = Math.min(layer.height, Math.round((y + height) * sy));
    if (x1 <= x0 || y1 <= y0) return;
    ctx.drawImage(layer.canvas, x0, y0, x1 - x0, y1 - y0, x0 / sx, y0 / sy, (x1 - x0) / sx, (y1 - y0) / sy);
}

function drawDrift(ctx, image, offset, y, w, height) {
    // Dlaždice na celé body: překryv i mezera by byly vidět jako svislá čára
    const span = Math.round(Math.max(w * 1.15, height * 2.4));
    let x = -Math.round(((offset % span) + span) % span);
    for (; x < w; x += span) ctx.drawImage(image, x, y, span, height);
}

function buildAurora(api) {
    const w = 480, h = 240;
    const layer = api.createLayer(w, h);
    const c = layer.ctx;
    for (let band = 0; band < 3; band++) {
        for (let x = 0; x < w; x += 2) {
            const y = 70 + band * 52 + Math.sin(x / w * TAU * 1.3 + band * 2) * 24 + fbm(x * 0.02, band) * 26;
            const height = 30 + fbm(x * 0.03, band + 5) * 80;
            const alpha = 0.4 * smooth(0.28, 0.75, fbm(x * 0.022, band + 9)) * smooth(0, 40, x) * smooth(w, w - 40, x);
            const g = c.createLinearGradient(0, y - height, 0, y + 9);
            g.addColorStop(0, 'rgba(110,80,220,0)');
            g.addColorStop(0.76, `rgba(60,240,175,${alpha})`);
            g.addColorStop(1, 'rgba(60,240,175,0)');
            c.fillStyle = g;
            c.fillRect(x, y - height, 2, height + 9);
        }
    }
    return layer;
}

function newBolt(s, L) {
    const points = [];
    let x = L.w * (0.25 + Math.random() * 0.4), y = L.h * 0.04;
    for (let i = 0; i < 13; i++) {
        points.push([x, y]);
        x += (Math.random() - 0.5) * 52 * L.k;
        y += L.h * 0.031;
    }
    s.bolt = { points, life: 1 };
}

export default {
    id: 'wanderer',
    name: 'Poutník',
    icon: '🏮',
    category: 'animated',
    apiVersion: 2,
    renderer: '2d',
    opaque: true,
    postProcess: { bloom: 0.34, vignette: 0.38, grain: 0.025, saturation: 1.06, contrast: 1.03 },

    init(api) {
        const s = api.state;
        s.warmGlow = glowSprite(api, [255, 196, 130]);
        s.coolGlow = glowSprite(api, [170, 200, 255]);
        s.lampGlow = glowSprite(api, [255, 165, 70], 192);
        s.maskHigh = cloudMask(api, 4.2, 0.43, 2.2);
        s.maskLow = cloudMask(api, 12.7, 0.5, 3.0);
        s.maskMist = cloudMask(api, 21, 0.36, 2.8);
        for (const name of ['cloudHigh', 'cloudLow', 'mistFar', 'mistNear']) s[name] = api.createLayer(360, 130);
        s.aurora = buildAurora(api);
        s.ridges = [ridgePoints(31, 0.0042), ridgePoints(14, 0.0036), ridgePoints(52, 0.0048), ridgePoints(90, 0.012)];
        s.drops = Array.from({ length: 260 }, () => ({ x: Math.random(), y: Math.random(), v: 0.8 + Math.random() * 0.7 }));
        s.twinkle = Array.from({ length: 40 }, () => ({ x: Math.random(), y: Math.random() * 0.45, phase: Math.random() * TAU }));
        s.birds = Array.from({ length: 13 }, () => ({ x: Math.random(), y: Math.random(), size: 4 + Math.random() * 7, phase: Math.random() * TAU }));
        s.rings = [];
        s.bolt = null;
        s.clock = 0;
        s.ringWait = 0;
        s.boltWait = 3;
    },

    render(ctx, api) {
        const s = api.state;
        const { width: w, height: h, bands, dt } = api;
        const voice = clamp(bands.voiceNorm || 0);
        const presence = clamp(bands.speechPresence || 0);
        // Bez postupu v kapitole (mikrofon, vypnuté proměny, náhled) běží příběh sám dokola
        const p = api.journey ?? (api.time * 0.004 + 0.82) % 1;
        const base = ctx.globalAlpha;
        s.clock += dt;
        const night = smooth(0.62, 0.95, p);
        const storm = Math.exp(-Math.pow((p - 0.55) / 0.2, 2));

        const size = `${w}x${h}`;
        if (s.size !== size) {
            s.size = size;
            s.L = layout(w, h);
            for (const name of ['sky', 'far', 'middle', 'near']) {
                s[name]?.dispose();
                s[name] = screenLayer(api);
            }
            s.painted = null;
        }
        const L = s.L;
        const jumped = Math.abs(p - (s.paintedAt ?? p)) > 0.02;
        const stamp = `${Math.round(p * 300)}|${api.colors.skyTop.map(v => v >> 2)}|${api.colors.skyBot.map(v => v >> 2)}`;
        s.paintWait = (s.paintWait || 0) - dt;
        // Plynulý postup stačí překreslit po chvíli; po přeskočení se krajina dohání rychleji
        if (s.painted !== stamp && (s.painted === null || s.paintWait <= 0)) {
            paintScenery(s, api, L, p);
            s.painted = stamp;
            s.paintedAt = p;
            s.paintWait = jumped ? 0.15 : 0.9;
        }

        ctx.drawImage(s.sky.canvas, 0, 0, w, h);

        if (night > 0.01) {
            ctx.save();
            for (const star of s.twinkle) {
                ctx.globalAlpha = base * night * (0.25 + 0.75 * Math.abs(Math.sin(s.clock * 0.9 + star.phase)));
                ctx.fillStyle = '#f2f5ff';
                ctx.fillRect(star.x * w, star.y * h, 2, 2);
            }
            ctx.globalCompositeOperation = 'lighter';
            for (let i = 0; i < 2; i++) {
                ctx.globalAlpha = base * night * (0.5 + presence * 0.3 + Math.sin(s.clock * 0.35 + i * 2.4) * 0.12);
                const shift = Math.sin(s.clock * 0.07 + i * 3) * w * 0.09;
                ctx.drawImage(s.aurora.canvas, -w * 0.12 + shift, -h * (0.04 + i * 0.03), w * 1.24, h * (0.52 + voice * 0.04));
            }
            ctx.restore();
        }

        ctx.save();
        ctx.globalAlpha = base * Math.min(1, 0.55 + storm * 0.4);
        drawDrift(ctx, s.cloudHigh.canvas, s.clock * (6 + storm * 30), h * 0.02, w, h * 0.52);
        ctx.globalAlpha = base * 0.4;
        drawDrift(ctx, s.cloudLow.canvas, s.clock * (11 + storm * 40) + 300, h * 0.24, w, h * 0.35);
        ctx.restore();

        const castleScale = L.k * (0.5 + 0.75 * p);
        const ridgeTop = h * 0.54 - 160 * L.k;
        blit(ctx, s.far, L, L.castle.x - 240 * castleScale, L.castle.y - 390 * castleScale, 500 * castleScale, ridgeTop - (L.castle.y - 390 * castleScale));
        blit(ctx, s.far, L, 0, ridgeTop, w, h - ridgeTop);

        // Paprsek z nejvyšší věže sílí s hlasem
        const ck = L.k * (0.5 + 0.75 * p);
        const tipY = L.castle.y - 305 * ck;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const beam = ctx.createLinearGradient(0, tipY, 0, tipY - 340 * ck);
        beam.addColorStop(0, `rgba(255,230,170,${0.18 + 0.3 * night + voice * 0.35})`);
        beam.addColorStop(1, 'rgba(255,230,170,0)');
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.moveTo(L.castle.x + 1 * ck, tipY);
        ctx.lineTo(L.castle.x - (12 + voice * 8) * ck, tipY - 360 * ck);
        ctx.lineTo(L.castle.x + (20 + voice * 8) * ck, tipY - 360 * ck);
        ctx.lineTo(L.castle.x + 7 * ck, tipY);
        ctx.fill();
        ctx.restore();

        ctx.save();
        ctx.globalAlpha = base * 0.8;
        drawDrift(ctx, s.mistFar.canvas, s.clock * 8, h * 0.47, w, h * 0.23);
        ctx.restore();
        blit(ctx, s.middle, L, 0, h * 0.675 - 130 * L.k, w, h);
        ctx.save();
        ctx.globalAlpha = base * 0.55;
        drawDrift(ctx, s.mistNear.canvas, -s.clock * 13, h * 0.6, w, h * 0.19);
        ctx.restore();

        // Ptáci doprovázejí první dvě dějství
        if (night < 0.9) {
            ctx.save();
            ctx.globalAlpha = base * (1 - night) * 0.85;
            ctx.strokeStyle = '#0c0a18';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            for (const bird of s.birds) {
                const x = ((bird.x * 0.22 + 0.36 + s.clock * 0.006 + p * 0.1) % 1.1) * w;
                const y = h * (0.2 + bird.y * 0.13) + Math.sin(s.clock + bird.phase) * 5;
                const b = bird.size * L.k, flap = Math.sin(s.clock * 6 + bird.phase) * 0.45;
                ctx.moveTo(x - b, y - b * (0.4 + flap));
                ctx.quadraticCurveTo(x - b * 0.4, y - b * 0.6, x, y);
                ctx.quadraticCurveTo(x + b * 0.4, y - b * 0.6, x + b, y - b * (0.4 + flap));
            }
            ctx.stroke();
            ctx.restore();
        }

        const nearTop = Math.min(L.castle.y, L.pilgrim.y - 30 * L.k, h * 0.78 - 95 * L.k);
        blit(ctx, s.near, L, 0, nearTop, w, h);

        // Světla na ušlé cestě a bludička na místě, kam se došlo
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let t = 0.05; t < p; t += 0.075) {
            const [x, y] = pathPoint(L, t);
            const r = (16 + (1 - t) * 20) * L.k;
            ctx.globalAlpha = base * (0.35 + 0.2 * Math.sin(s.clock * 2 + t * 40) + voice * 0.2);
            ctx.drawImage(s.lampGlow, x - r, y - r - 3, r * 2, r * 2);
        }
        const [hx, hy] = pathPoint(L, clamp(p));
        const hr = (30 + voice * 26 + Math.sin(s.clock * 3) * 4) * L.k * (1.2 - p * 0.5);
        ctx.globalAlpha = base;
        ctx.drawImage(s.warmGlow, hx - hr, hy - hr - 5, hr * 2, hr * 2);
        ctx.restore();

        s.ringWait -= dt;
        if (presence > 0.3 && s.ringWait <= 0) {
            s.rings.push({ r: 20, life: 0.35 + voice * 0.65, phase: Math.random() * TAU });
            s.ringWait = 0.75 - voice * 0.35;
        }
        for (const ring of s.rings) {
            ring.r += dt * 62;
            ring.life -= dt * 0.38;
        }
        s.rings = s.rings.filter(r => r.life > 0);
        drawPilgrim(ctx, L, s, api, base, voice);

        // Bouře v průsmyku
        if (storm > 0.25) {
            ctx.save();
            ctx.globalAlpha = base * storm;
            ctx.strokeStyle = 'rgba(190,205,240,0.32)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            for (const drop of s.drops) {
                drop.y = (drop.y + dt * drop.v * 1.3) % 1;
                drop.x = (drop.x - dt * drop.v * 0.22 + 1) % 1;
                const x = drop.x * w * 1.15, y = drop.y * h;
                ctx.moveTo(x, y);
                ctx.lineTo(x - 11, y + 32);
            }
            ctx.stroke();
            ctx.restore();
            s.boltWait -= dt * (1 + voice);
            if (s.boltWait <= 0 && storm > 0.6) {
                newBolt(s, L);
                s.boltWait = 5 + Math.random() * 7;
            }
        }
        if (s.bolt) {
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = base * s.bolt.life * storm;
            const [bx, by] = s.bolt.points[5];
            ctx.drawImage(s.coolGlow, bx - 230, by - 230, 460, 460);
            ctx.strokeStyle = '#e1ebff';
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            s.bolt.points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
            ctx.stroke();
            ctx.restore();
            s.bolt.life -= dt * 2.6;
            if (s.bolt.life <= 0) s.bolt = null;
        }

        if (api.journey !== null) {
            const act = p < 0.35 ? 0 : p < 0.72 ? 1 : 2;
            const names = ['I. dějství — Vykročení', 'II. dějství — Průsmyk bouří', 'III. dějství — Brána pod polární září'];
            const left = api.book?.chapterRemainingSec;
            const minutes = Math.max(1, Math.round(left / 60));
            // U cizího přehrávače se zbývající čas týká celé nahrávky, takže bývá i v hodinách.
            const span = minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
            titleCard(ctx, api, s, base, names[act], left > 0 ? `${api.book?.external ? 'zbývá' : 'do konce kapitoly'} ${span}` : 'cesta pokračuje', `${act}`);
        }
    }
};

/**
 * Malba pro Živý obraz: údolí s jezerem za soumraku. Současně vzniká barva a mapa
 * (R hloubka 0 = obloha … 1 = nejblíž, G voda, B pořadí rozsvícení světla).
 * Každá knižka má podle svého semínka trochu jiné hory, ves i stromy.
 */
import { TAU, clamp, lerp, mix, rgb, smooth, rng, fbm } from './scene-kit.js';

/** Hloubka vsi; kolem ní se kamera otáčí. */
export const FOCUS_DEPTH = 0.34;

const gray = v => rgb([v * 255, v * 255, v * 255]);

/** Obrys krajiny od kraje ke kraji; vrací body v poměrných souřadnicích. */
function ridge(seed, base, height, roughness, shape = () => 0) {
    const points = [];
    for (let i = 0; i <= 160; i++) {
        const x = -0.02 + i / 160 * 1.04;
        const n = fbm(x * roughness + seed, seed * 0.37, 5) - 0.48;
        points.push([x, base - n * height - shape(x)]);
    }
    return points;
}

const heightAt = (points, x) => {
    const i = clamp(Math.round((x + 0.02) / 1.04 * 160), 0, 160);
    return points[i][1];
};

function polygon(ctx, w, h, points, bottom) {
    ctx.beginPath();
    ctx.moveTo(points[0][0] * w, bottom * h);
    for (const [x, y] of points) ctx.lineTo(x * w, y * h);
    ctx.lineTo(points.at(-1)[0] * w, bottom * h);
    ctx.closePath();
}

/** Tahy štětce uvnitř právě nastaveného ořezu. */
function brush(ctx, random, count, area, colors, size, flat = 3.2, alpha = 0.14) {
    for (let i = 0; i < count; i++) {
        const x = area[0] + random() * area[2], y = area[1] + random() * area[3];
        const long = size * (0.5 + random());
        ctx.fillStyle = rgb(colors[(random() * colors.length) | 0], alpha * (0.4 + random() * 0.8));
        ctx.beginPath();
        ctx.ellipse(x, y, long, long / flat, (random() - 0.5) * 0.35, 0, TAU);
        ctx.fill();
    }
}

function pine(ctx, x, y, tall, color, random) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x, y - tall);
    const tiers = 8;
    for (const side of [1, -1]) {
        for (let k = 1; k <= tiers; k++) {
            const i = side === 1 ? k : tiers + 1 - k;
            const wide = tall * 0.2 * (i / tiers) * (0.8 + random() * 0.4);
            const at = y - tall + tall * 0.94 * i / tiers;
            ctx.lineTo(x + side * wide, at);
            ctx.lineTo(x + side * wide * 0.4, at - tall * 0.035);
        }
        if (side === 1) {
            ctx.lineTo(x + tall * 0.02, y + tall * 0.03);
            ctx.lineTo(x - tall * 0.02, y + tall * 0.03);
        }
    }
    ctx.closePath();
    ctx.fill();
}

export function paintValley(api, w, h, seed) {
    const random = rng(seed);
    const color = api.createLayer(w, h), depth = api.createLayer(w, h);
    const water = api.createLayer(w, h), light = api.createLayer(w, h);
    const c = color.ctx, d = depth.ctx;
    for (const layer of [depth, water, light]) {
        layer.ctx.fillStyle = '#000';
        layer.ctx.fillRect(0, 0, w, h);
    }
    const unit = Math.min(w, h);
    const horizon = 0.6;                    // hladina jezera
    const offset = (seed % 997) / 31;
    const lights = [], mists = [];

    // obloha
    const sky = c.createLinearGradient(0, 0, 0, h * horizon);
    [[0, '#141a3a'], [0.35, '#35356a'], [0.62, '#84568a'], [0.82, '#d9807a'], [1, '#ffc98a']].forEach(([at, tone]) => sky.addColorStop(at, tone));
    c.fillStyle = sky;
    c.fillRect(0, 0, w, h * horizon);
    brush(c, random, 700, [0, 0, w, h * 0.45], [[70, 66, 128], [132, 86, 140], [40, 46, 96]], unit * 0.07, 5, 0.1);
    // mraky v pruzích, zespodu nasvícené zapadlým sluncem
    for (let band = 0; band < 7; band++) {
        const cy = h * (0.12 + band * 0.056 + random() * 0.025), cx = w * random(), wide = w * (0.12 + random() * 0.22);
        for (let i = 0; i < 90; i++) {
            const t = random() - 0.5, px = cx + t * wide * 2, thick = unit * 0.02 * (1 - Math.abs(t) * 1.7);
            if (thick <= 0) continue;
            const py = cy + (random() - 0.5) * thick * 1.4;
            const under = clamp((py - cy) / thick + 0.5);
            c.fillStyle = rgb(mix([88, 66, 118], [255, 168, 128], under * (0.4 + band / 10)), 0.2);
            c.beginPath();
            c.ellipse(px, py, unit * (0.025 + random() * 0.045), thick * (0.3 + random() * 0.5), 0, 0, TAU);
            c.fill();
        }
    }
    const sunX = w * (0.28 + random() * 0.12);
    const glow = c.createRadialGradient(sunX, h * 0.52, 0, sunX, h * 0.52, w * 0.42);
    glow.addColorStop(0, 'rgba(255,222,160,0.85)');
    glow.addColorStop(0.25, 'rgba(255,170,130,0.32)');
    glow.addColorStop(1, 'rgba(255,150,130,0)');
    c.fillStyle = glow;
    c.fillRect(0, 0, w, h * horizon);

    /** Jedna vrstva krajiny: barva s tahy štětce a stejný tvar do hloubkové mapy. */
    function land(points, far, near, top, bottom, level, strokes) {
        const peak = Math.min(...points.map(p => p[1]));
        const fill = c.createLinearGradient(0, peak * h, 0, bottom * h);
        fill.addColorStop(0, rgb(top));
        fill.addColorStop(1, rgb(far));
        c.save();
        polygon(c, w, h, points, bottom);
        c.fillStyle = fill;
        c.fill();
        c.clip();
        brush(c, random, strokes, [0, peak * h, w, (bottom - peak) * h], [top, far, near], unit * 0.022, 3.6, 0.2);
        c.restore();
        polygon(d, w, h, points, bottom);
        d.fillStyle = gray(level);
        d.fill();
    }

    const peakAt = 0.62 + random() * 0.16;
    const massif = x => 0.2 * Math.exp(-(((x - peakAt) / 0.14) ** 2)) + 0.07 * Math.exp(-(((x - 0.1) / 0.11) ** 2));
    const farRidge = ridge(offset + 3, 0.5, 0.17, 4.2, massif);
    land(farRidge, [196, 128, 142], [226, 156, 146], [104, 90, 142], horizon, 0.07, 900);
    // sníh na vrcholu
    c.save();
    polygon(c, w, h, farRidge, horizon);
    c.clip();
    const summit = Math.min(...farRidge.map(p => p[1]));
    for (let i = 0; i < 300; i++) {
        const x = peakAt + (random() - 0.5) * 0.17;
        const y = heightAt(farRidge, x) + random() ** 2.4 * 0.065;
        if (y > summit + 0.1) continue;
        // strana ke slunci je teplá, odvrácená do fialova
        const side = x < peakAt ? [255, 196, 180] : [160, 148, 198];
        c.fillStyle = rgb(mix(side, [196, 164, 196], random()), 0.2);
        c.beginPath();
        c.ellipse(x * w, y * h, unit * (0.004 + random() * 0.006), unit * (0.006 + random() * 0.012), (x - peakAt) * -7, 0, TAU);
        c.fill();
    }
    c.restore();
    mists.push({ y: 0.5, depth: 0.1, width: 0.7, height: 0.1, alpha: 0.5, speed: 0.0042 });

    const midRidge = ridge(offset + 11, 0.535, 0.12, 6.5, x => 0.07 * Math.exp(-(((x - 0.95) / 0.2) ** 2)));
    land(midRidge, [120, 90, 128], [142, 104, 140], [66, 60, 104], horizon, 0.16, 900);
    mists.push({ y: 0.555, depth: 0.2, width: 0.62, height: 0.085, alpha: 0.55, speed: 0.0068 });

    // návrší se vsí
    const hillAt = 0.6 + random() * 0.12;
    const hill = ridge(offset + 23, 0.605, 0.03, 9, x => 0.13 * Math.exp(-(((x - hillAt) / 0.17) ** 2)) + 0.05 * Math.exp(-(((x - 0.04) / 0.09) ** 2)));
    land(hill, [48, 40, 66], [72, 56, 82], [40, 36, 62], horizon, FOCUS_DEPTH, 800);
    for (let i = 0; i < 420; i++) {
        const x = random();
        const top = heightAt(hill, x), rise = horizon - top;
        if (rise < 0.03 && fbm(x * 24 + offset, 4, 3) < 0.56) continue;      // na rovině jen háje
        const y = lerp(top, horizon, random() ** 0.8);
        const tall = unit * (0.012 + random() * 0.016) * (0.7 + rise * 3);
        const tone = rgb(mix([28, 28, 50], [58, 48, 76], random())), shape = (random() * 1e9) | 0;
        // koruny nad hřebenem musí mít hloubku vsi, jinak se při pohybu ohýbají s oblohou
        pine(c, x * w, y * h, tall, tone, rng(shape));
        pine(d, x * w, y * h, tall, gray(FOCUS_DEPTH), rng(shape));
    }

    /** Okno: tmavé v malbě, do mapy se zapíše, kdy se rozsvítí. */
    function windowAt(x, y, wide, tall, order, size, level) {
        c.fillStyle = 'rgb(38,30,46)';
        c.fillRect(x * w, y * h, wide, tall);
        light.ctx.fillStyle = gray(order);
        light.ctx.fillRect(Math.floor(x * w), Math.floor(y * h), Math.ceil(wide), Math.ceil(tall));
        const cx = x + wide / 2 / w, cy = y + tall / 2 / h;
        lights.push({ x: cx, y: cy, order, size, depth: level, mirror: cy < horizon ? horizon + (horizon - cy) * 0.9 : 0 });
    }

    function house(x, y, wide, tall, orders) {
        const px = x * w, py = y * h;
        for (const [ctx, wall, roof] of [[c, rgb(mix([92, 68, 90], [132, 92, 100], random())), rgb([44, 30, 52])], [d, gray(FOCUS_DEPTH + 0.02), gray(FOCUS_DEPTH + 0.02)]]) {
            ctx.fillStyle = wall;
            ctx.fillRect(px, py - tall, wide, tall);
            ctx.fillStyle = roof;
            ctx.beginPath();
            ctx.moveTo(px - wide * 0.12, py - tall);
            ctx.lineTo(px + wide * 0.5, py - tall * 1.75);
            ctx.lineTo(px + wide * 1.12, py - tall);
            ctx.fill();
        }
        orders.forEach((order, i) => windowAt(x + wide * (0.2 + i * 0.42) / w, y - tall * 0.68 / h, wide * 0.2, tall * 0.34, order, 0.022, FOCUS_DEPTH + 0.02));
    }

    const houses = Array.from({ length: 17 }, () => {
        const x = hillAt + (random() - 0.5) * 0.3;
        return { x, y: lerp(heightAt(hill, x), horizon - 0.006, 0.22 + random() * 0.78) };
    }).sort((a, b) => a.y - b.y);
    // pořadí světel je rozházené po celé vsi
    const orders = Array.from({ length: houses.length * 2 }, (_, i) => 0.06 + i / (houses.length * 2) * 0.9)
        .map(v => [random(), v]).sort((a, b) => a[0] - b[0]).map(v => v[1]);
    houses.forEach((item, i) => house(item.x, item.y, unit * (0.02 + random() * 0.016), unit * (0.016 + random() * 0.01), [orders[i * 2], orders[i * 2 + 1]]));
    // věž na vrcholu
    const towerY = heightAt(hill, hillAt) + 0.012, towerW = unit * 0.026, towerH = unit * 0.12;
    for (const [ctx, wall, roof] of [[c, 'rgb(84,62,92)', 'rgb(40,28,52)'], [d, gray(FOCUS_DEPTH + 0.015), gray(FOCUS_DEPTH + 0.015)]]) {
        ctx.fillStyle = wall;
        ctx.fillRect(hillAt * w - towerW / 2, towerY * h - towerH, towerW, towerH);
        ctx.fillStyle = roof;
        ctx.beginPath();
        ctx.moveTo(hillAt * w - towerW * 0.8, towerY * h - towerH);
        ctx.lineTo(hillAt * w, towerY * h - towerH - unit * 0.055);
        ctx.lineTo(hillAt * w + towerW * 0.8, towerY * h - towerH);
        ctx.fill();
    }
    windowAt(hillAt - towerW * 0.18 / w, towerY - towerH * 0.84 / h, towerW * 0.36, towerW * 0.55, 0.05, 0.05, FOCUS_DEPTH + 0.015);

    // jezero: zrcadlo toho, co je nad ním, ztmavené a rozčesané tahy
    const shore = Math.round(horizon * h);
    c.save();
    c.beginPath();
    c.rect(0, shore, w, h - shore);
    c.clip();
    c.translate(0, shore * 2);
    c.scale(1, -1);
    c.drawImage(color.canvas, 0, 0, w, shore, 0, 0, w, shore);
    c.restore();
    const deep = c.createLinearGradient(0, shore, 0, h);
    deep.addColorStop(0, 'rgba(46,40,86,0.22)');
    deep.addColorStop(1, 'rgba(10,14,38,0.86)');
    c.fillStyle = deep;
    c.fillRect(0, shore, w, h - shore);
    for (let i = 0; i < 520; i++) {
        const t = random() ** 1.6, y = shore + t * (h - shore);
        const x = random() < 0.4 ? sunX + (random() - 0.5) * w * (0.08 + t * 0.25) : random() * w;
        const bright = Math.abs(x - sunX) < w * 0.16;
        c.fillStyle = rgb(bright ? [255, 188, 138] : [140, 120, 182], (bright ? 0.3 : 0.13) * (1 - t * 0.6));
        c.fillRect(x, y, unit * (0.01 + random() * 0.06) * (0.4 + t), Math.max(1, unit * 0.0022 * (0.5 + t)));
    }
    water.ctx.fillStyle = '#fff';
    water.ctx.fillRect(0, shore, w, h - shore);
    // hladina se k divákovi plynule přibližuje
    const plane = d.createLinearGradient(0, shore, 0, h);
    plane.addColorStop(0, gray(FOCUS_DEPTH - 0.02));
    plane.addColorStop(1, gray(0.7));
    d.fillStyle = plane;
    d.fillRect(0, shore, w, h - shore);
    mists.push({ y: horizon + 0.012, depth: 0.37, width: 0.55, height: 0.055, alpha: 0.5, speed: 0.0095 });

    /** Popředí zakryje vodu, takže se tam vlnit nesmí a nesvítí tam cizí odraz. */
    function cover(draw) {
        draw(water.ctx, '#000');
        draw(light.ctx, '#000');
    }

    // loďka s lucernou
    const boatX = 0.43 + random() * 0.1, boatY = 0.74;
    const boat = (ctx, tone) => {
        ctx.fillStyle = tone;
        ctx.beginPath();
        ctx.moveTo((boatX - 0.035) * w, boatY * h);
        ctx.quadraticCurveTo(boatX * w, boatY * h + unit * 0.034, (boatX + 0.038) * w, boatY * h - unit * 0.004);
        ctx.closePath();
        ctx.fill();
        ctx.fillRect(boatX * w, boatY * h - unit * 0.052, Math.max(2, unit * 0.004), unit * 0.054);
        // veslař
        ctx.beginPath();
        ctx.ellipse((boatX - 0.012) * w, boatY * h - unit * 0.012, unit * 0.008, unit * 0.017, 0.15, 0, TAU);
        ctx.arc((boatX - 0.011) * w, boatY * h - unit * 0.033, unit * 0.0065, 0, TAU);
        ctx.fill();
    };
    boat(c, 'rgb(20,16,34)');
    boat(d, gray(0.55));
    cover(boat);
    windowAt(boatX + unit * 0.004 / w, boatY - unit * 0.058 / h, unit * 0.012, unit * 0.017, 0.05, 0.075, 0.55);
    lights.at(-1).mirror = boatY + 0.06;

    // břehy v popředí: levý s chatou, pravý s vysokými smrky
    const leftBank = x => x < 0.46 ? 0.8 + smooth(0.06, 0.46, x) * 0.24 + (fbm(x * 14 + offset, 2, 4) - 0.5) * 0.035 : 1.06;
    const rightBank = x => x > 0.6 ? 0.84 + smooth(0.96, 0.6, x) * 0.2 + (fbm(x * 12 + offset, 9, 4) - 0.5) * 0.04 : 1.06;
    for (const [shape, level] of [[leftBank, 0.8], [rightBank, 0.85]]) {
        const points = Array.from({ length: 161 }, (_, i) => {
            const x = -0.02 + i / 160 * 1.04;
            return [x, shape(x)];
        });
        land(points, [10, 10, 24], [44, 34, 58], [34, 28, 50], 1.06, level, 260);
        cover((ctx, tone) => {
            polygon(ctx, w, h, points, 1.06);
            ctx.fillStyle = tone;
            ctx.fill();
        });
    }

    const cabinX = 0.11 + random() * 0.04, cabinY = leftBank(cabinX) + 0.012;
    const cabinW = unit * 0.11, cabinH = unit * 0.07;
    const cabin = (wall, roof) => ctx => {
        ctx.fillStyle = wall;
        ctx.fillRect(cabinX * w, cabinY * h - cabinH, cabinW, cabinH);
        ctx.fillStyle = roof;
        ctx.beginPath();
        ctx.moveTo(cabinX * w - cabinW * 0.14, cabinY * h - cabinH);
        ctx.lineTo(cabinX * w + cabinW * 0.5, cabinY * h - cabinH * 1.8);
        ctx.lineTo(cabinX * w + cabinW * 1.14, cabinY * h - cabinH);
        ctx.fill();
        ctx.fillStyle = roof;
        ctx.fillRect(cabinX * w + cabinW * 0.72, cabinY * h - cabinH * 1.72, cabinW * 0.13, cabinH * 0.5);
    };
    cabin('rgb(52,34,44)', 'rgb(22,16,32)')(c);
    cabin(gray(0.8), gray(0.8))(d);
    cover((ctx, tone) => cabin(tone, tone)(ctx));
    for (const [at, order] of [[0.16, 0.05], [0.6, 0.45]]) {
        windowAt(cabinX + cabinW * at / w, cabinY - cabinH * 0.7 / h, cabinW * 0.22, cabinH * 0.38, order, 0.085, 0.8);
        lights.at(-1).mirror = 0;
    }

    /** Smrk v popředí včetně hloubky. */
    function tree(x, y, tall, level, tone) {
        const twin = rng((x * 1e5) | 0), again = rng((x * 1e5) | 0), third = rng((x * 1e5) | 0), fourth = rng((x * 1e5) | 0);
        pine(c, x * w, y * h, tall, tone, twin);
        pine(d, x * w, y * h, tall, gray(level), again);
        pine(water.ctx, x * w, y * h, tall, '#000', third);
        pine(light.ctx, x * w, y * h, tall, '#000', fourth);
    }
    for (let i = 0; i < 9; i++) {
        const x = 0.74 + random() * 0.28;
        tree(x, rightBank(x) + 0.04, unit * (0.12 + random() * 0.18) * (0.6 + smooth(0.7, 1, x)), 0.84 + random() * 0.05, rgb(mix([12, 12, 26], [30, 24, 44], random())));
    }
    tree(0.965, 1.05, unit * 0.62, 0.97, 'rgb(8,8,20)');
    tree(0.015, 1.02, unit * 0.46, 0.95, 'rgb(9,9,22)');
    tree(0.065, 0.9, unit * 0.2, 0.84, 'rgb(14,13,30)');
    for (let i = 0; i < 340; i++) {
        const left = random() < 0.5;
        const x = left ? random() * 0.4 : 0.64 + random() * 0.37;
        const y = (left ? leftBank(x) : rightBank(x)) + random() ** 2 * 0.12;
        if (y > 1) continue;
        const tall = unit * (0.008 + random() * 0.024), lean = (random() - 0.5) * tall;
        for (const [ctx, tone] of [[c, rgb(mix([14, 14, 30], [70, 50, 72], random() ** 3))], [d, gray(left ? 0.82 : 0.87)]]) {
            ctx.strokeStyle = tone;
            ctx.lineWidth = Math.max(1, unit * 0.0022);
            ctx.beginPath();
            ctx.moveTo(x * w, y * h + 2);
            ctx.quadraticCurveTo(x * w, y * h - tall * 0.5, x * w + lean, y * h - tall);
            ctx.stroke();
        }
    }

    // mapa: bližší tvary o pár bodů rozšířené a lehce rozmazané, aby si obrys při pohybu
    // vzal s sebou kousek pozadí a netřepil se; k tomu voda a pořadí světel
    const wide = api.createLayer(w, h), soft = api.createLayer(w, h);
    wide.ctx.drawImage(depth.canvas, 0, 0);
    wide.ctx.globalCompositeOperation = 'lighten';
    const reach = Math.max(2, Math.round(unit * 0.006));
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]]) {
        wide.ctx.drawImage(depth.canvas, dx * reach, dy * reach);
    }
    soft.ctx.filter = 'blur(1px)';
    soft.ctx.drawImage(wide.canvas, 0, 0);
    const map = api.createLayer(w, h);
    const out = map.ctx.createImageData(w, h);
    const z = soft.ctx.getImageData(0, 0, w, h).data;
    const wet = water.ctx.getImageData(0, 0, w, h).data;
    const lamp = light.ctx.getImageData(0, 0, w, h).data;
    for (let i = 0; i < out.data.length; i += 4) {
        out.data[i] = z[i];
        out.data[i + 1] = wet[i];
        out.data[i + 2] = lamp[i];
        out.data[i + 3] = 255;
    }
    map.ctx.putImageData(out, 0, 0);
    for (const layer of [depth, water, light, wide, soft]) layer.dispose();

    const dispose = () => {
        color.dispose();
        map.dispose();
    };
    return { color: color.canvas, map: map.canvas, lights, mists, dispose };
}

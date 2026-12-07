/**
 * Kreslení vesmíru knihovny: pozadí, mlhoviny a souhvězdí. Sdílí ho scéna Souhvězdí knih
 * a obrazovka Vesmír v knihovně. Výpočty jsou v `js/universe.js`.
 */
import { TAU, clamp, lerp, rng, rgb, mix } from './scene-kit.js';
import { RADIUS, litStars, glowOf, toScreen } from '../js/universe.js';

const HUES = [
    [150, 190, 255], [196, 160, 255], [120, 220, 215],
    [255, 170, 190], [170, 215, 150], [255, 188, 130]
];
const GOLD = [255, 208, 120];
const WHITE = [255, 255, 255];
const FIELD = 240;

export const hueOf = item => item.book.status === 'finished' ? GOLD : HUES[item.hue];

/** Předkreslené záře a hvězdné pozadí; `createLayer(w, h)` vrací `{ canvas, ctx }`. */
export function createUniverseArt(createLayer) {
    const glows = new Map();
    function glow(color) {
        const key = color.join();
        let sprite = glows.get(key);
        if (!sprite) {
            const size = 96;
            const layer = createLayer(size, size);
            const g = layer.ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
            g.addColorStop(0, rgb(color, 1));
            g.addColorStop(0.25, rgb(color, 0.42));
            g.addColorStop(0.6, rgb(color, 0.1));
            g.addColorStop(1, rgb(color, 0));
            layer.ctx.fillStyle = g;
            layer.ctx.fillRect(0, 0, size, size);
            sprite = layer.canvas;
            glows.set(key, sprite);
        }
        return sprite;
    }
    const random = rng(4021);
    const field = Array.from({ length: FIELD }, () => ({
        x: random(), y: random(), depth: 0.04 + random() ** 2 * 0.2,
        size: 0.5 + random() ** 3 * 1.6, phase: random() * TAU, rate: 0.4 + random() * 1.4
    }));
    const dust = Array.from({ length: 9 }, () => ({
        x: random(), y: random(), r: 0.25 + random() * 0.4, depth: 0.03 + random() * 0.06,
        color: [[52, 66, 150], [96, 52, 130], [30, 92, 120]][Math.floor(random() * 3)]
    }));
    return { glow, field, dust };
}

const wrap = v => ((v % 1) + 1) % 1;

export function drawBackdrop(ctx, art, camera, width, height, time, base = 1) {
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = base;
    const sky = ctx.createLinearGradient(0, 0, width * 0.4, height);
    sky.addColorStop(0, '#04061a');
    sky.addColorStop(0.55, '#090a24');
    sky.addColorStop(1, '#03040f');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    ctx.globalCompositeOperation = 'lighter';
    const span = Math.max(width, height);
    for (const cloud of art.dust) {
        const x = (wrap(cloud.x - camera.x * cloud.depth / 1600) * 1.4 - 0.2) * width;
        const y = (wrap(cloud.y - camera.y * cloud.depth / 1600) * 1.4 - 0.2) * height;
        const r = cloud.r * span;
        ctx.globalAlpha = base * 0.16;
        ctx.drawImage(art.glow(cloud.color), x - r, y - r, r * 2, r * 2);
    }
    ctx.fillStyle = '#cdd8ff';
    for (const star of art.field) {
        const x = wrap(star.x - camera.x * star.depth / width * 0.9) * width;
        const y = wrap(star.y - camera.y * star.depth / height * 0.9) * height;
        ctx.globalAlpha = base * (0.22 + 0.3 * (0.5 + 0.5 * Math.sin(time * star.rate + star.phase)));
        ctx.fillRect(x, y, star.size, star.size);
    }
}

/**
 * Jedno souhvězdí. `focus` 0–1 zvýrazní právě poslouchanou nebo vybranou knihu,
 * `voice` rozechvívá hvězdu, která se právě rozsvěcí.
 */
export function drawConstellation(ctx, art, item, camera, width, height, { time, base = 1, focus = 0, voice = 0, pulse = 0 }) {
    const [cx, cy] = toScreen(camera, item.x, item.y, width, height);
    const radius = RADIUS * camera.zoom;
    if (cx < -radius * 2.2 || cx > width + radius * 2.2 || cy < -radius * 2.2 || cy > height + radius * 2.2) return;

    const { book, shape } = item;
    const color = hueOf(item);
    const heard = glowOf(book.listenedSec);
    const count = shape.stars.length;
    const lit = litStars(book.fraction, count);
    const whole = Math.floor(lit + 1e-6);
    const at = i => [cx + shape.stars[i].x * radius, cy + shape.stars[i].y * radius];
    // hvězdy rostou pomaleji než vzdálenosti, aby zblízka nebyly z teček koule
    const unit = Math.max(1.6, 3.8 * camera.zoom ** 0.66);

    ctx.globalCompositeOperation = 'lighter';
    const nebula = radius * (1.15 + heard * 0.75 + focus * voice * 0.25);
    const strength = heard * 0.46 + (book.fraction > 0 ? 0.1 : 0.05) + focus * (0.08 + voice * 0.14);
    ctx.globalAlpha = base * clamp(strength);
    ctx.drawImage(art.glow(color), cx - nebula, cy - nebula * 0.8, nebula * 2, nebula * 1.6);
    if (book.weekSec > 0) {
        // knihy z posledního týdne mají teplé jádro
        ctx.globalAlpha = base * clamp(0.1 + book.weekSec / 36000 * 0.25);
        ctx.drawImage(art.glow(GOLD), cx - radius * 0.55, cy - radius * 0.55, radius * 1.1, radius * 1.1);
    }

    ctx.lineWidth = Math.max(0.6, 0.9 * camera.zoom ** 0.5);
    ctx.setLineDash([]);
    for (const [from, to] of shape.edges) {
        const done = to < whole;
        ctx.globalAlpha = base * (done ? 0.5 + focus * 0.18 : 0.17 + focus * 0.08);
        ctx.strokeStyle = done ? rgb(color) : '#8d99c8';
        ctx.beginPath();
        ctx.moveTo(...at(from));
        ctx.lineTo(...at(to));
        ctx.stroke();
    }

    for (let i = 0; i < count; i++) {
        const star = shape.stars[i];
        const [x, y] = at(i);
        const twinkle = 0.86 + 0.14 * Math.sin(time * (0.7 + star.size) + i * 2.3 + item.x);
        if (i < whole) {
            const halo = unit * star.size * (3.2 + heard * 2.6 + focus * voice * 3);
            ctx.globalAlpha = base * clamp((0.5 + heard * 0.35 + focus * 0.15) * twinkle);
            ctx.drawImage(art.glow(color), x - halo, y - halo, halo * 2, halo * 2);
            ctx.globalAlpha = base * twinkle;
            ctx.fillStyle = rgb(mix(color, WHITE, 0.7));
            ctx.beginPath();
            ctx.arc(x, y, unit * star.size * 0.62, 0, TAU);
            ctx.fill();
        } else {
            ctx.globalAlpha = base * (0.45 + focus * 0.2) * twinkle;
            ctx.fillStyle = '#9aa6d6';
            ctx.beginPath();
            ctx.arc(x, y, unit * star.size * 0.38, 0, TAU);
            ctx.fill();
        }
    }

    if (focus <= 0 || whole >= count) return;
    // hvězda, která se právě rodí: sílí s postupem v kapitole a odpovídá hlasu
    const born = clamp(lit - whole);
    const [x, y] = at(whole);
    if (whole > 0) {
        const [fx, fy] = at(shape.edges[whole - 1][0]);
        ctx.globalAlpha = base * focus * 0.55;
        ctx.strokeStyle = rgb(color);
        ctx.beginPath();
        ctx.moveTo(fx, fy);
        ctx.lineTo(lerp(fx, x, born), lerp(fy, y, born));
        ctx.stroke();
        for (let k = 0; k < 3; k++) {
            const t = wrap(time * 0.34 + k / 3);
            const spark = unit * (1.2 + voice * 2.6);
            ctx.globalAlpha = base * focus * Math.sin(t * Math.PI) * (0.25 + voice * 0.75);
            ctx.drawImage(art.glow(WHITE), lerp(fx, x, t) - spark, lerp(fy, y, t) - spark, spark * 2, spark * 2);
        }
    }
    const halo = unit * (4 + born * 4 + voice * 11);
    ctx.globalAlpha = base * focus * clamp(0.35 + born * 0.3 + voice * 0.6);
    ctx.drawImage(art.glow(mix(color, WHITE, 0.4)), x - halo, y - halo, halo * 2, halo * 2);
    ctx.globalAlpha = base * focus;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x, y, unit * (0.4 + born * 0.35 + voice * 0.3), 0, TAU);
    ctx.fill();
    if (pulse > 0) {
        ctx.globalAlpha = base * focus * pulse * 0.45;
        ctx.strokeStyle = rgb(color);
        ctx.beginPath();
        ctx.arc(x, y, unit * (5 + (1 - pulse) * 20), 0, TAU);
        ctx.stroke();
    }
}

/** Název knihy pod souhvězdím. */
export function drawLabel(ctx, item, camera, width, height, alpha, subtitle = '') {
    if (alpha <= 0.02) return;
    const [x, y] = toScreen(camera, item.x, item.y, width, height);
    const below = y + RADIUS * camera.zoom * 0.9 + 8;
    const size = clamp(12 * Math.sqrt(camera.zoom) + 5, 12, 18);
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'center';
    ctx.shadowColor = 'rgba(0,0,0,0.9)';
    ctx.shadowBlur = 8;
    ctx.font = `italic ${size}px Georgia, serif`;
    ctx.fillStyle = '#f2eeff';
    // vedle sebe stojící popisky se nesmějí slít, dlouhý název se proto krátí podle přiblížení
    const room = subtitle ? 40 : Math.round(clamp(RADIUS * camera.zoom * 2.4 / (size * 0.46), 14, 34));
    const title = item.book.title.length > room ? `${item.book.title.slice(0, room - 1).trimEnd()}…` : item.book.title;
    ctx.fillText(title, x, below);
    if (subtitle) {
        ctx.font = `${size * 0.76}px Georgia, serif`;
        ctx.fillStyle = 'rgba(225,222,255,0.75)';
        ctx.fillText(subtitle, x, below + size * 1.2);
    }
    ctx.restore();
}

/**
 * Maják — moře ze dvou video smyček a nad ním živé světlo (Aetheris Scene Plugin API v2).
 * Klidný a vzrušený přednes prolíná tichou noc s bouří; loďka vypravěče s postupem v knize
 * pluje k majáku. Video přehrává přímo WebView (`video`), scéna kreslí jen to, co na ně přidává.
 * Smyčky vyrábí `aetheris-studio/video/render_loops.py`.
 */
import { TAU, clamp, lerp, smooth, rng, glowSprite, titleCard } from './scene-kit.js';

const LAMP = [0.753, 0.364];        // poloha v obraze videa
const MOON = [0.56, 0.2];
const HORIZON = 0.58;
const DROPS = 170;

/** Výřez videa: na výšku se vejde jen třetina šířky, tak se drží mezi měsícem a majákem. */
const focusFor = (w, h) => w >= h ? 0.5 : 0.7;

function drawPoster(ctx, api, box) {
    const poster = api.assets.poster;
    if (poster) ctx.drawImage(poster, box.x, box.y, box.w, box.h);
}

function drawBeam(ctx, s, base, at, unit, voice, storm) {
    const turn = s.beam;
    const side = Math.cos(turn), facing = Math.sin(turn);
    const [x, y] = at(...LAMP);
    ctx.globalCompositeOperation = 'lighter';
    const length = unit * (0.35 + Math.abs(side) * 1.15);
    const spread = unit * (0.05 + Math.abs(side) * 0.07);
    for (const [widen, strength] of [[1, 0.16], [0.45, 0.2]]) {
        const end = x + Math.sign(side || 1) * length;
        const fade = ctx.createLinearGradient(x, y, end, y);
        fade.addColorStop(0, `rgba(255,226,170,${strength * (1 + voice) * (1 + storm * 0.5)})`);
        fade.addColorStop(1, 'rgba(255,226,170,0)');
        ctx.fillStyle = fade;
        ctx.globalAlpha = base * (0.35 + 0.65 * Math.abs(side));
        ctx.beginPath();
        ctx.moveTo(x, y - unit * 0.006);
        ctx.lineTo(end, y - spread * widen);
        ctx.lineTo(end, y + spread * widen);
        ctx.lineTo(x, y + unit * 0.006);
        ctx.fill();
    }
    // když se paprsek otočí k divákovi, lampa na chvíli oslní
    const flare = Math.max(0, facing) ** 6;
    const size = unit * (0.05 + flare * 0.2 + voice * 0.04);
    ctx.globalAlpha = base * clamp(0.45 + flare * 0.55 + voice * 0.3);
    ctx.drawImage(s.warm, x - size, y - size, size * 2, size * 2);
}

/** Loďka vypravěče: lucerna na hladině, která se s knihou blíží ke skále. */
function drawBoat(ctx, s, base, at, unit, start, progress, voice, storm) {
    const bob = Math.sin(s.clock * (1.1 + storm * 1.6)) * (0.003 + storm * 0.012);
    const [x, y] = at(lerp(start, 0.69, progress), lerp(0.84, 0.715, progress) + bob);
    const k = unit * lerp(1.25, 0.55, progress);
    const tilt = Math.sin(s.clock * (0.9 + storm * 1.7) + 1) * (0.05 + storm * 0.2);

    ctx.globalCompositeOperation = 'lighter';
    const halo = k * (0.045 + voice * 0.06);
    ctx.globalAlpha = base * (0.65 + voice * 0.35);
    ctx.drawImage(s.warm, x - halo, y - k * 0.036 - halo, halo * 2, halo * 2);
    for (let i = 0; i < 7; i++) {
        const wide = k * (0.012 + i * 0.004) * (1 + voice);
        ctx.globalAlpha = base * (0.4 - i * 0.05) * (0.6 + voice * 0.6);
        ctx.fillStyle = '#ffc878';
        ctx.fillRect(x - wide / 2 + Math.sin(s.clock * 3 + i * 1.9) * k * 0.006, y + k * (0.016 + i * 0.012), wide, Math.max(1, k * 0.003));
    }

    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = base;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);
    ctx.fillStyle = '#03050c';
    ctx.beginPath();
    ctx.moveTo(-k * 0.045, -k * 0.006);
    ctx.quadraticCurveTo(0, k * 0.03, k * 0.05, -k * 0.01);
    ctx.fill();
    ctx.fillRect(0, -k * 0.045, Math.max(1.5, k * 0.003), k * 0.045);
    ctx.beginPath();
    ctx.ellipse(-k * 0.016, -k * 0.014, k * 0.008, k * 0.015, 0.2, 0, TAU);
    ctx.arc(-k * 0.014, -k * 0.033, k * 0.006, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#ffe2a8';
    ctx.beginPath();
    ctx.arc(k * 0.0015, -k * 0.043, k * 0.0055, 0, TAU);
    ctx.fill();
    ctx.restore();
}

function drawRain(ctx, api, s, base, storm) {
    const { width: w, height: h, dt } = api;
    const count = Math.round(DROPS * smooth(0.25, 0.9, storm));
    if (!count) return;
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = '#b9cbe4';
    for (const [layer, alpha, long] of [[0, 0.22, 0.035], [1, 0.36, 0.062]]) {
        ctx.globalAlpha = base * alpha;
        ctx.lineWidth = 0.8 + layer * 0.6;
        ctx.beginPath();
        for (let i = layer; i < count; i += 2) {
            const drop = s.drops[i];
            drop.y += dt * drop.speed * (1 + layer * 0.5);
            drop.x -= dt * drop.speed * 0.22;
            if (drop.y > 1) {
                drop.y -= 1.08;
                drop.x = s.random() * 1.25;
            }
            ctx.moveTo(drop.x * w, drop.y * h);
            ctx.lineTo((drop.x - long * 0.22) * w, (drop.y + long) * h);
        }
        ctx.stroke();
    }
}

/** Blesk: nanejvýš jeden mírný záblesk za několik vteřin. */
function drawLightning(ctx, api, s, base, at, storm) {
    const { width: w, height: h, dt } = api;
    s.flashWait -= dt;
    s.flash = Math.max(0, s.flash - dt * 2.4);
    if (storm > 0.7 && s.flashWait <= 0 && api.isBeat) {
        s.flash = 1;
        s.flashWait = 9 + s.random() * 9;
        let x = 0.12 + s.random() * 0.45, y = 0.04;
        s.bolt = [[x, y]];
        while (y < HORIZON - 0.02) {
            x += (s.random() - 0.5) * 0.045;
            y += 0.025 + s.random() * 0.035;
            s.bolt.push([x, Math.min(y, HORIZON - 0.01)]);
        }
    }
    if (!s.flash) return;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = base * s.flash ** 2 * 0.2;
    ctx.fillStyle = '#8fa8e0';
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = base * s.flash;
    ctx.strokeStyle = '#e6eeff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    s.bolt.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](...at(x, y)));
    ctx.stroke();
}

export default {
    id: 'lighthouse',
    name: 'Maják',
    icon: '🗼',
    category: 'animated',
    apiVersion: 2,
    renderer: '2d',
    opaque: true,
    video: { calm: 'loops/lighthouse-calm.mp4', tense: 'loops/lighthouse-storm.mp4', width: 1280, height: 768 },
    assets: { poster: 'loops/lighthouse-poster.jpg' },

    init(api) {
        const s = api.state;
        s.clock = 4;
        s.voice = 0;
        s.energy = 0.25;
        s.storm = 0;
        s.beam = 0.7;
        s.flash = 0;
        s.flashWait = 3;
        s.bolt = [];
        s.random = rng(97);
        s.drops = Array.from({ length: DROPS }, () => ({ x: s.random() * 1.25, y: s.random(), speed: 0.9 + s.random() * 0.7 }));
        s.warm = glowSprite(api, [255, 196, 110], 96);
        s.cool = glowSprite(api, [170, 200, 255], 96);
    },

    render(ctx, api) {
        const s = api.state;
        const { width: w, height: h, bands, dt, book, journey, video } = api;
        const base = ctx.globalAlpha;
        const target = clamp(bands.voiceNorm || 0);
        s.voice = lerp(s.voice, target, Math.min(1, dt * (target > s.voice ? 12 : 4)));
        // napětí se mění pomalu: rozhoduje, jak se čte posledních pár vteřin, ne jedna slabika
        s.energy = lerp(s.energy, api.isPlaying === false ? 0 : target, Math.min(1, dt / 4.5));
        const late = journey === null ? 0 : smooth(0.65, 1, journey) * 0.25;
        const goal = clamp(smooth(0.3, 0.62, s.energy) + late);
        s.storm = lerp(s.storm, goal, Math.min(1, dt / 2.5));
        s.clock += dt;
        s.beam += dt * (0.75 + s.storm * 0.35);

        // bez videa (náhled) stojí na místě plakát
        const focus = focusFor(w, h);
        let box;
        if (video) {
            video.focusX = focus;
            video.mix = s.storm;
            video.rate = api.isPlaying === false ? 0.6 : 0.9 + s.storm * 0.3;
            box = video.box(w, h);
        } else {
            const scale = Math.max(w / 1280, h / 768);
            box = { x: (w - 1280 * scale) * focus, y: (h - 768 * scale) / 2, w: 1280 * scale, h: 768 * scale };
        }
        ctx.save();
        if (!video?.ready) {
            ctx.globalAlpha = base;
            drawPoster(ctx, api, box);
        }
        const at = (x, y) => [box.x + x * box.w, box.y + y * box.h];
        const unit = box.h;

        const [mx, my] = at(...MOON);
        const moon = unit * (0.12 + s.voice * 0.1);
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = base * (0.1 + s.voice * 0.3) * (1 - s.storm);
        ctx.drawImage(s.cool, mx - moon, my - moon, moon * 2, moon * 2);

        drawLightning(ctx, api, s, base, at, s.storm);
        drawBeam(ctx, s, base, at, unit, s.voice, s.storm);
        const progress = book ? book.progress : 0.35;
        // na výšku je vidět jen výřez obrazu, loďka proto vyplouvá od jeho levého okraje
        const start = Math.max(0.4, (w * 0.16 - box.x) / box.w);
        drawBoat(ctx, s, base, at, unit, start, progress, s.voice, s.storm);
        drawRain(ctx, api, s, base, s.storm);
        ctx.restore();

        if (book) {
            const title = book.external ? book.title : `Kapitola ${book.chapterIndex + 1} z ${book.chapterCount}`;
            titleCard(ctx, api, s, base, title, `loďce zbývá ${Math.max(0, Math.round((1 - book.progress) * 100))} % cesty k majáku`,
                `${book.id}|${book.chapterIndex}`, { top: 0.12 });
        }
    }
};

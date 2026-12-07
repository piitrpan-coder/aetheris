/**
 * Retro Kingdom Cinema — Aetheris Scene Plugin API v2
 * 4-aktová filmová režie (Úsvit -> Zlatý západ -> Noc u hradu -> Finále)
 * s předkreslenými offscreen vrstvami (api.createLayer), časovou osou (api.timeline)
 * a WebGL2 post-processingem (bloom, světelné paprsky, viněta, filmový color grading).
 */

const ACTS = [
    {
        name: 'Úsvit',
        start: 0.0,
        end: 0.25,
        easing: 'smoothstep',
        blendStart: 0.62,
        values: {
            skyTop: [46, 62, 118],
            skyMid: [148, 108, 152],
            skyBot: [250, 196, 148],
            sunColor: [255, 244, 206],
            sunX: 0.26,
            sunY: 0.42,
            starAlpha: 0.18,
            windowGlow: 0.35,
            finaleBoost: 0.0,
            bloom: 0.36,
            sunRays: 0.26,
            vignette: 0.28,
            grade: [1.02, 0.99, 1.05]
        }
    },
    {
        name: 'Zlatý západ',
        start: 0.25,
        end: 0.5,
        easing: 'easeInOutCubic',
        blendStart: 0.62,
        values: {
            skyTop: [54, 34, 88],
            skyMid: [198, 86, 98],
            skyBot: [255, 178, 92],
            sunColor: [255, 234, 166],
            sunX: 0.72,
            sunY: 0.44,
            starAlpha: 0.12,
            windowGlow: 0.55,
            finaleBoost: 0.1,
            bloom: 0.56,
            sunRays: 0.5,
            vignette: 0.34,
            grade: [1.12, 0.98, 0.87]
        }
    },
    {
        name: 'Noc u hradu',
        start: 0.5,
        end: 0.75,
        easing: 'smoothstep',
        blendStart: 0.62,
        values: {
            skyTop: [10, 16, 44],
            skyMid: [22, 34, 78],
            skyBot: [46, 60, 110],
            sunColor: [226, 240, 255],
            sunX: 0.76,
            sunY: 0.22,
            starAlpha: 0.95,
            windowGlow: 1.0,
            finaleBoost: 0.2,
            bloom: 0.46,
            sunRays: 0.16,
            vignette: 0.42,
            grade: [0.89, 0.96, 1.14]
        }
    },
    {
        name: 'Finále',
        start: 0.75,
        end: 1.0,
        easing: 'easeInOutCubic',
        blendStart: 0.62,
        values: {
            skyTop: [24, 24, 74],
            skyMid: [96, 52, 128],
            skyBot: [246, 168, 108],
            sunColor: [255, 242, 184],
            sunX: 0.5,
            sunY: 0.28,
            starAlpha: 0.82,
            windowGlow: 0.95,
            finaleBoost: 1.0,
            bloom: 0.68,
            sunRays: 0.44,
            vignette: 0.3,
            grade: [1.09, 1.03, 0.95]
        }
    }
];

function buildCastleLayer(api) {
    const layer = api.createLayer(320, 240);
    const c = layer.ctx;

    // Hlavní silueta a kamenné zdivo hradu
    c.fillStyle = '#202642';
    // Střední palác
    c.fillRect(92, 92, 136, 148);
    // Levá a pravá strážní věž
    c.fillRect(46, 66, 54, 174);
    c.fillRect(220, 66, 54, 174);
    // Centrální vysoká věž
    c.fillRect(130, 38, 60, 64);

    // Jemné cihlové spáry (statická textura předkreslená 1×)
    c.fillStyle = 'rgba(255, 255, 255, 0.05)';
    for (let y = 70; y < 236; y += 12) {
        const offset = (y / 12) % 2 === 0 ? 0 : 10;
        for (let x = 48 + offset; x < 270; x += 22) {
            if ((x < 98) || (x > 220) || (y >= 94 && x >= 94 && x <= 224)) {
                c.fillRect(x, y, 16, 4);
            }
        }
    }

    // Stínování pravé strany věží pro 2.5D hloubku
    c.fillStyle = 'rgba(8, 10, 24, 0.38)';
    c.fillRect(84, 66, 16, 174);
    c.fillRect(256, 66, 18, 174);
    c.fillRect(172, 38, 18, 64);
    c.fillRect(206, 92, 22, 148);

    // Cimbuří
    c.fillStyle = '#2c3559';
    for (let x = 46; x <= 90; x += 14) c.fillRect(x, 56, 9, 10);
    for (let x = 220; x <= 264; x += 14) c.fillRect(x, 56, 9, 10);
    for (let x = 96; x <= 216; x += 16) c.fillRect(x, 83, 10, 9);

    // Kuželové střechy věží
    c.fillStyle = '#7c3658';
    const drawRoof = (cx, topY, halfW, baseY) => {
        c.beginPath();
        c.moveTo(cx, topY);
        c.lineTo(cx - halfW, baseY);
        c.lineTo(cx + halfW, baseY);
        c.closePath();
        c.fill();
    };
    drawRoof(73, 24, 34, 58);
    drawRoof(247, 24, 34, 58);
    drawRoof(160, 6, 38, 40);

    // Praporky na špičkách věží
    c.fillStyle = '#f59e0b';
    c.fillRect(159, 0, 2, 10);
    c.beginPath();
    c.moveTo(161, 1);
    c.lineTo(178, 5);
    c.lineTo(161, 9);
    c.closePath();
    c.fill();

    // Klenutá hradní brána
    c.fillStyle = '#101428';
    c.beginPath();
    c.arc(160, 198, 22, Math.PI, 0);
    c.lineTo(182, 240);
    c.lineTo(138, 240);
    c.closePath();
    c.fill();

    // Mříž brány
    c.strokeStyle = 'rgba(255, 220, 150, 0.22)';
    c.lineWidth = 2;
    for (let x = 146; x <= 174; x += 7) {
        c.beginPath();
        c.moveTo(x, 180);
        c.lineTo(x, 240);
        c.stroke();
    }

    return layer;
}

function buildBrickGroundLayer(api) {
    const layer = api.createLayer(256, 96);
    const c = layer.ctx;

    // Základní cihlová zeď popředí
    c.fillStyle = '#252138';
    c.fillRect(0, 12, 256, 84);

    // Cihly ve 4 řadách
    const brickW = 32;
    const brickH = 18;
    for (let row = 0; row < 5; row++) {
        const y = 14 + row * brickH;
        const shift = (row % 2) * (brickW / 2);
        for (let x = -brickW; x < 256 + brickW; x += brickW) {
            c.fillStyle = row % 2 === 0 ? '#362f52' : '#2e2846';
            c.fillRect(x + shift + 2, y + 2, brickW - 4, brickH - 4);
            c.fillStyle = 'rgba(255, 232, 195, 0.09)';
            c.fillRect(x + shift + 2, y + 2, brickW - 4, 3);
        }
    }

    // Horní kamenná římsa s travnatým lemem
    c.fillStyle = '#3b6d5c';
    c.fillRect(0, 4, 256, 10);
    c.fillStyle = '#5da27d';
    c.fillRect(0, 4, 256, 4);

    return layer;
}

function buildCoinSprite(api) {
    const layer = api.createLayer(32, 32);
    const c = layer.ctx;
    const g = c.createRadialGradient(13, 12, 2, 16, 16, 14);
    g.addColorStop(0, '#fff9d2');
    g.addColorStop(0.55, '#fbbf24');
    g.addColorStop(1, '#b45309');
    c.fillStyle = g;
    c.beginPath();
    c.arc(16, 16, 12, 0, Math.PI * 2);
    c.fill();

    c.strokeStyle = '#fef3c7';
    c.lineWidth = 1.6;
    c.beginPath();
    c.arc(16, 16, 8.2, 0, Math.PI * 2);
    c.stroke();

    c.fillStyle = '#fffbeb';
    c.fillRect(14.5, 10, 3, 12);
    return layer;
}

function buildStarSprite(api) {
    const layer = api.createLayer(28, 28);
    const c = layer.ctx;
    const g = c.createRadialGradient(14, 14, 1, 14, 14, 13);
    g.addColorStop(0, 'rgba(255, 252, 230, 1)');
    g.addColorStop(0.45, 'rgba(255, 224, 140, 0.55)');
    g.addColorStop(1, 'rgba(255, 224, 140, 0)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(14, 14, 13, 0, Math.PI * 2);
    c.fill();

    c.fillStyle = '#ffffff';
    c.beginPath();
    c.moveTo(14, 3);
    c.lineTo(16.2, 11.8);
    c.lineTo(25, 14);
    c.lineTo(16.2, 16.2);
    c.lineTo(14, 25);
    c.lineTo(11.8, 16.2);
    c.lineTo(3, 14);
    c.lineTo(11.8, 11.8);
    c.closePath();
    c.fill();
    return layer;
}

export default {
    id: 'retro-kingdom-cinema',
    name: 'Království v kině',
    icon: '🏰',
    category: 'animated',
    apiVersion: 2,
    renderer: '2d',
    opaque: true,
    postProcess: {
        bloom: 0.45,
        vignette: 0.34,
        grain: 0.035,
        saturation: 1.08,
        contrast: 1.04,
        grade: [1, 1, 1],
        sunRays: 0.3,
        lightPos: [0.5, 0.3]
    },

    init(api) {
        const s = api.state;
        s.cycle = 0.05;
        s.castleLayer = buildCastleLayer(api);
        s.brickLayer = buildBrickGroundLayer(api);
        s.coinSprite = buildCoinSprite(api);
        s.starSprite = buildStarSprite(api);

        s.stars = Array.from({ length: 48 }, () => ({
            x: Math.random(),
            y: 0.05 + Math.random() * 0.48,
            scale: 0.35 + Math.random() * 0.65,
            phase: Math.random() * Math.PI * 2
        }));

        s.clouds = Array.from({ length: 7 }, (_, i) => ({
            x: (i / 7) * 1.3 - 0.15,
            y: 0.12 + (i % 3) * 0.09,
            scale: 0.7 + (i % 3) * 0.28,
            speed: 0.008 + (i % 4) * 0.003
        }));

        s.coins = Array.from({ length: 16 }, (_, i) => ({
            x: 0.08 + (i / 15) * 0.84,
            y: 0.42 + (i % 4) * 0.08,
            phase: i * 0.7,
            speed: 0.035 + (i % 3) * 0.015,
            size: 14 + (i % 3) * 5
        }));

        // Předalokovaný buffer hodnot z timeline bez per-frame GC
        s.actValues = {
            skyTop: [0, 0, 0],
            skyMid: [0, 0, 0],
            skyBot: [0, 0, 0],
            sunColor: [0, 0, 0],
            grade: [1, 1, 1]
        };
    },

    render(ctx, api) {
        const { width: w, height: h, time, dt, bands, rgba, mixRgb, state: s, timeline, postProcess } = api;
        const voice = bands.voiceNorm || 0;
        const presence = bands.speechPresence || 0;
        const energy = Math.max(voice, (bands.bass || 0) * 0.75);

        // 1. Posun 4-aktové časové osy (modulováno mluveným slovem)
        s.cycle = timeline.advance(s.cycle, dt || 1 / 60, {
            baseSpeed: 0.015,
            voiceBoost: 0.018,
            speechGate: 0.45,
            bands
        });
        const actState = timeline.act(s.cycle, ACTS, s.actValues);
        const v = actState.values;

        // 2. Aktualizace WebGL2 post-processingu pro aktuální akt (bez alokací)
        if (postProcess) {
            postProcess.bloom = v.bloom + energy * 0.18 + (api.isBeat ? 0.08 : 0);
            postProcess.vignette = v.vignette;
            postProcess.sunRays = v.sunRays * (0.75 + presence * 0.35);
            postProcess.grade[0] = v.grade[0];
            postProcess.grade[1] = v.grade[1];
            postProcess.grade[2] = v.grade[2];
            postProcess.lightPos[0] = v.sunX;
            postProcess.lightPos[1] = v.sunY;
        }

        // 3. Nebe aktuálního aktu
        const sky = ctx.createLinearGradient(0, 0, 0, h * 0.78);
        sky.addColorStop(0, rgba(v.skyTop, 1));
        sky.addColorStop(0.55, rgba(v.skyMid, 1));
        sky.addColorStop(1, rgba(v.skyBot, 1));
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, w, h);

        // 4. Hvězdy (předkreslený sprite + jemné blikání)
        if (v.starAlpha > 0.04) {
            for (const st of s.stars) {
                const tw = 0.35 + 0.65 * Math.abs(Math.sin(time * 1.9 + st.phase));
                const sz = 18 * st.scale * (0.85 + (bands.highs || 0) * 0.45);
                ctx.globalAlpha = v.starAlpha * tw;
                ctx.drawImage(s.starSprite.canvas, st.x * w - sz * 0.5, st.y * h - sz * 0.5, sz, sz);
            }
            ctx.globalAlpha = 1;
        }

        // 5. Slunce / Měsíc s aurou
        const sunX = v.sunX * w;
        const sunY = v.sunY * h;
        const sunR = Math.min(w, h) * (0.072 + energy * 0.015);
        const halo = ctx.createRadialGradient(sunX, sunY, sunR * 0.2, sunX, sunY, sunR * 4.2);
        halo.addColorStop(0, rgba(v.sunColor, 0.7 + presence * 0.15));
        halo.addColorStop(0.35, rgba(v.skyBot, 0.22));
        halo.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(sunX, sunY, sunR * 4.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = rgba(v.sunColor, 0.98);
        ctx.beginPath();
        ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
        ctx.fill();

        // 6. Malované mraky
        const cloudCol = mixRgb(v.sunColor, v.skyBot, 0.4);
        ctx.fillStyle = rgba(cloudCol, 0.46);
        const cloudScaleBase = w / 900 + 0.52;
        for (const cl of s.clouds) {
            const cx = ((cl.x + time * cl.speed) % 1.35 - 0.15) * w;
            const cy = cl.y * h;
            const sc = cl.scale * cloudScaleBase;
            ctx.save();
            ctx.translate(cx, cy);
            ctx.scale(sc, sc);
            ctx.beginPath();
            for (const [x, y, r] of [[0, 0, 24], [-24, 6, 17], [26, 7, 19]]) {
                ctx.moveTo(x + r, y);
                ctx.arc(x, y, r, 0, Math.PI * 2);
            }
            ctx.fill();
            ctx.restore();
        }

        // 7. Vrstvené paralaxní kopce království
        const drawHills = (baseY, amp, freq, scroll, col) => {
            ctx.fillStyle = col;
            ctx.beginPath();
            ctx.moveTo(0, h);
            for (let i = 0; i <= 32; i++) {
                const nx = i / 32;
                const sx = nx * freq + scroll;
                const y = baseY - Math.sin(sx) * amp - Math.cos(sx * 2.1) * (amp * 0.35);
                ctx.lineTo(nx * w, y);
            }
            ctx.lineTo(w, h);
            ctx.closePath();
            ctx.fill();
        };

        const farHill = mixRgb(v.skyMid, [32, 42, 74], 0.55);
        const midHill = mixRgb(v.skyTop, [28, 56, 58], 0.58);
        drawHills(h * 0.67, h * (0.065 + energy * 0.012), 4.4, time * 0.14, rgba(farHill, 0.94));
        drawHills(h * 0.76, h * (0.05 + (bands.mids || 0) * 0.015), 5.8, time * 0.32, rgba(midHill, 0.98));

        // 8. Předkreslený hrad (1× drawImage) + dynamicky svítící okna v noci a finále
        const castleScale = Math.min(w / 430, h / 540);
        const cw = s.castleLayer.width * castleScale;
        const ch = s.castleLayer.height * castleScale;
        const cx = w * 0.5 - cw * 0.5;
        const cy = h * 0.87 - ch;
        ctx.drawImage(s.castleLayer.canvas, cx, cy, cw, ch);

        if (v.windowGlow > 0.05) {
            const pulse = 0.72 + 0.28 * Math.sin(time * 2.4) + voice * 0.22;
            ctx.fillStyle = rgba([255, 226, 130], Math.min(1, v.windowGlow * pulse));
            const winCoords = [
                [67, 88], [67, 122], [241, 88], [241, 122],
                [154, 56], [122, 126], [154, 126], [186, 126]
            ];
            for (const [wx, wy] of winCoords) {
                ctx.fillRect(cx + wx * castleScale, cy + wy * castleScale, 12 * castleScale, 18 * castleScale);
            }
        }

        // 9. Zlaté mince a slavnostní jiskry (ožívají podle hlasu a ve Finále)
        const coinVisibility = 0.45 + v.finaleBoost * 0.55 + voice * 0.35;
        // Stoupání mincí se přičítá po snímcích, aby při nástupu finále neposkočily
        const elapsed = s.lastTime === undefined ? 0 : time - s.lastTime;
        s.lastTime = time;
        if (v.finaleBoost > 0.35) s.coinRise = (s.coinRise || 0) + elapsed * 1.4;
        for (const cn of s.coins) {
            const px = cn.x * w + Math.sin(time * 1.3 + cn.phase) * 18;
            const rise = (s.coinRise || 0) * cn.speed;
            const py = (((cn.y - rise) % 0.65 + 0.65) % 0.65 + 0.14) * h + Math.cos(time * 2.2 + cn.phase) * (8 + energy * 14);
            const spinW = Math.max(0.25, Math.abs(Math.cos(time * 2.6 + cn.phase)));
            const sz = cn.size * (0.85 + voice * 0.3);
            ctx.globalAlpha = Math.min(1, coinVisibility * (0.6 + 0.4 * Math.sin(time * 2 + cn.phase)));
            ctx.drawImage(s.coinSprite.canvas, px - (sz * spinW) * 0.5, py - sz * 0.5, sz * spinW, sz);
        }
        ctx.globalAlpha = 1;

        // 10. Předkreslená cihlová terasa v popředí (plynulý paralaxní scroll)
        const groundH = Math.max(64, h * 0.13);
        const tileW = (s.brickLayer.width / s.brickLayer.height) * groundH;
        const scrollX = (time * 42) % tileW;
        for (let x = -scrollX; x < w + tileW; x += tileW) {
            ctx.drawImage(s.brickLayer.canvas, x, h - groundH, tileW + 1, groundH);
        }
    },

    dispose(api) {
        const s = api.state;
        s.castleLayer?.dispose?.();
        s.brickLayer?.dispose?.();
        s.coinSprite?.dispose?.();
        s.starSprite?.dispose?.();
        s.castleLayer = null;
        s.brickLayer = null;
        s.coinSprite = null;
        s.starSprite = null;
    }
};

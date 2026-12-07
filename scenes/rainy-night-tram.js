/**
 * Noční tramvaj v dešti (Rainy Night Tram) — Aetheris Scene Plugin API v2
 * Útulný pohled z okna historické noční tramvaje do deštivého evropského města.
 * Předkreslené paralaxní vrstvy střech a domů, rozostřený bokeh pouličních lamp
 * a neonů odrážející se na mokré dlažbě, fyzikálně inspirované kapky stékající
 * po skle a dřevěný rám okna s jemným vnitřním odleskem.
 */

/** Předkreslený měkký bokeh disk (jemná optická záře bez tvrdého bublinového okraje). */
function buildBokehSprite(api, coreRgba, midRgba, edgeRgba) {
    const size = 96;
    const half = size * 0.5;
    const layer = api.createLayer(size, size);
    const c = layer.ctx;

    const g = c.createRadialGradient(half, half, 1, half, half, half - 2);
    g.addColorStop(0, coreRgba);
    g.addColorStop(0.28, midRgba);
    g.addColorStop(0.65, edgeRgba);
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');

    c.fillStyle = g;
    c.beginPath();
    c.arc(half, half, half - 2, 0, Math.PI * 2);
    c.fill();
    return layer;
}

/** Dlaždicovatelná silueta vzdálených historických střech a věží. */
function buildFarSkylineLayer(api) {
    const w = 800;
    const h = 240;
    const layer = api.createLayer(w, h);
    const c = layer.ctx;

    c.fillStyle = '#0c1022';
    c.beginPath();
    c.moveTo(0, h);

    // Historické budovy, štíty, kopule a kostelní věže
    const profiles = [
        [0, 145], [45, 145], [52, 118], [95, 118], [100, 138],
        [140, 138], [162, 102], [184, 138], [220, 132], [238, 132],
        [248, 52], [258, 132], [295, 126], [345, 126], [355, 148],
        [410, 148], [435, 112], [460, 112], [472, 142], [515, 136],
        [545, 92], [575, 136], [620, 130], [648, 76], [662, 76],
        [670, 130], [725, 122], [770, 138], [800, 145]
    ];
    for (const [px, py] of profiles) c.lineTo(px, py);
    c.lineTo(w, h);
    c.closePath();
    c.fill();

    // Kupole na budově kolem x=447
    c.beginPath();
    c.arc(447, 112, 22, Math.PI, 0);
    c.fill();

    // Křížek na kostelní věži
    c.fillRect(247, 40, 2, 14);
    c.fillRect(243, 44, 10, 2);

    return layer;
}

/** Dlaždicovatelná bližší vrstva činžovních domů se svítícími okny. */
function buildNearBuildingsLayer(api) {
    const w = 960;
    const h = 320;
    const layer = api.createLayer(w, h);
    const c = layer.ctx;

    const buildings = [
        { x: 0, w: 120, y: 115, roof: 'mansard' },
        { x: 118, w: 96, y: 145, roof: 'gable' },
        { x: 212, w: 138, y: 92, roof: 'flat' },
        { x: 348, w: 110, y: 132, roof: 'mansard' },
        { x: 456, w: 144, y: 102, roof: 'gable' },
        { x: 598, w: 104, y: 140, roof: 'flat' },
        { x: 700, w: 132, y: 108, roof: 'mansard' },
        { x: 830, w: 132, y: 128, roof: 'flat' }
    ];

    // Deterministický generátor pro rozsvícená okna
    let seed = 1337;
    const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
    };

    for (const b of buildings) {
        c.fillStyle = '#090b18';
        c.fillRect(b.x, b.y, b.w, h - b.y);

        // Střešní silueta
        if (b.roof === 'mansard') {
            c.beginPath();
            c.moveTo(b.x, b.y);
            c.lineTo(b.x + 14, b.y - 24);
            c.lineTo(b.x + b.w - 14, b.y - 24);
            c.lineTo(b.x + b.w, b.y);
            c.closePath();
            c.fill();
        } else if (b.roof === 'gable') {
            c.beginPath();
            c.moveTo(b.x, b.y);
            c.lineTo(b.x + b.w * 0.5, b.y - 34);
            c.lineTo(b.x + b.w, b.y);
            c.closePath();
            c.fill();
        }

        // Jemná horní římsa
        c.fillStyle = 'rgba(255, 220, 170, 0.06)';
        c.fillRect(b.x, b.y, b.w, 3);

        // Osvětlená okna bytů a výlohy v přízemí
        const cols = Math.max(2, Math.floor((b.w - 22) / 26));
        const rows = Math.max(2, Math.floor((h - b.y - 44) / 34));
        const padX = (b.w - cols * 26 + 12) * 0.5;

        for (let r = 0; r < rows; r++) {
            for (let col = 0; col < cols; col++) {
                const roll = rand();
                if (roll > 0.36) continue;
                const wx = b.x + padX + col * 26;
                const wy = b.y + 18 + r * 34;
                const warm = roll < 0.27;
                c.fillStyle = warm
                    ? `rgba(255, 206, 128, ${0.28 + rand() * 0.42})`
                    : `rgba(128, 214, 238, ${0.22 + rand() * 0.32})`;
                c.fillRect(wx, wy, 12, 18);
            }
        }

        // Výloha kavárny / obchodu v přízemí
        if (rand() < 0.65) {
            const shopWarm = rand() < 0.7;
            c.fillStyle = shopWarm ? 'rgba(255, 182, 92, 0.36)' : 'rgba(235, 92, 168, 0.28)';
            c.fillRect(b.x + 14, h - 36, b.w - 28, 26);
        }
    }

    return layer;
}

export default {
    id: 'rainy-night-tram',
    name: 'Noční tramvaj',
    icon: '🚋',
    category: 'animated',
    apiVersion: 2,
    renderer: '2d',
    opaque: true,
    postProcess: {
        bloom: 0.28,
        vignette: 0.40,
        grain: 0.034,
        saturation: 1.12,
        contrast: 1.05,
        grade: [1.01, 0.99, 1.03],
        sunRays: 0.0,
        lightPos: [0.5, 0.45]
    },

    init(api) {
        const s = api.state;
        s.farSkyline = buildFarSkylineLayer(api);
        s.nearBuildings = buildNearBuildingsLayer(api);

        s.bokehWarm = buildBokehSprite(
            api,
            'rgba(255, 246, 214, 0.85)',
            'rgba(255, 192, 98, 0.42)',
            'rgba(255, 146, 56, 0.10)'
        );
        s.bokehCyan = buildBokehSprite(
            api,
            'rgba(218, 252, 255, 0.78)',
            'rgba(62, 206, 235, 0.36)',
            'rgba(40, 152, 205, 0.08)'
        );
        s.bokehMagenta = buildBokehSprite(
            api,
            'rgba(255, 216, 240, 0.78)',
            'rgba(232, 74, 152, 0.36)',
            'rgba(182, 42, 122, 0.08)'
        );

        // Bokeh světla města (pouliční lampy podél chodníku + vzdálené neony a světla aut)
        s.lights = Array.from({ length: 22 }, (_, i) => {
            const isLamp = i % 3 !== 2;
            const depth = isLamp ? (0.55 + (i % 3) * 0.16) : (0.3 + (i % 4) * 0.14);
            return {
                x: (i / 22) * 1.3 - 0.15,
                y: isLamp ? (0.48 + (i % 3) * 0.045) : (0.56 + (i % 3) * 0.03),
                depth,
                size: isLamp ? (18 + (i % 3) * 8) : (12 + (i % 3) * 6),
                kind: isLamp ? 0 : (i % 2 === 0 ? 1 : 2), // 0=warm, 1=cyan, 2=magenta
                hasPole: isLamp && (i % 2 === 0),
                phase: i * 1.17
            };
        });

        // Venkovní padající déšť (šikmé kapky)
        s.rain = Array.from({ length: 78 }, () => ({
            x: Math.random(),
            y: Math.random(),
            len: 12 + Math.random() * 22,
            speed: 0.75 + Math.random() * 0.65,
            alpha: 0.12 + Math.random() * 0.22
        }));

        // Drobné kapky ulpívající na skle
        s.clingDrops = Array.from({ length: 56 }, () => ({
            x: 0.06 + Math.random() * 0.88,
            y: 0.07 + Math.random() * 0.84,
            r: 1.6 + Math.random() * 3.6,
            phase: Math.random() * Math.PI * 2,
            tint: Math.floor(Math.random() * 3)
        }));

        // Aktivní stékající kapky zanechávající vlhkou stopu na skle
        s.runners = Array.from({ length: 14 }, (_, i) => ({
            x: 0.08 + ((i + 0.5) / 14) * 0.84 + (Math.random() - 0.5) * 0.03,
            y: Math.random() * 0.9,
            r: 3.2 + Math.random() * 3.2,
            speed: 0.025 + Math.random() * 0.055,
            pauseTimer: Math.random() * 2.5,
            wobblePhase: Math.random() * Math.PI * 2,
            trailLen: 0.08 + Math.random() * 0.14,
            tint: i % 3
        }));

        s.scroll = 0;
        s.beatPulse = 0;
        s.lastTime = undefined;
    },

    render(ctx, api) {
        const { width: w, height: h, time, dt, bands, colors, rgba, mixRgb, state: s, postProcess } = api;
        const voice = bands.voiceNorm || 0;
        const presence = bands.speechPresence || 0;
        const bass = bands.bass || 0;
        const mids = bands.mids || 0;
        const highs = bands.highs || 0;
        const energy = Math.max(voice, bass * 0.72);

        const elapsed = s.lastTime === undefined ? (dt || 1 / 60) : Math.max(0, Math.min(0.1, time - s.lastTime));
        s.lastTime = time;

        if (api.isBeat) s.beatPulse = Math.min(1, s.beatPulse + 0.55);
        s.beatPulse *= Math.pow(0.88, (dt || 1 / 60) * 60);

        // Plynulý pohyb tramvaje nočním městem (mírně pulzuje s kadencí)
        const tramSpeed = 0.042 + voice * 0.016 + bass * 0.01;
        s.scroll += elapsed * tramSpeed;

        // Paletové barvy přizpůsobené nočnímu deštivému městu
        const nightTop = mixRgb(colors.skyTop, [8, 12, 30], 0.62);
        const nightMid = mixRgb(colors.skyMid, [20, 26, 56], 0.58);
        const horizonGlow = mixRgb(colors.skyBot, colors.accent, 0.45);
        const warmTone = mixRgb(colors.sun, [255, 206, 124], 0.55);
        const coolTone = mixRgb(colors.c2, [74, 214, 240], 0.55);
        const neonTone = mixRgb(colors.c1, [240, 88, 168], 0.55);
        const streetDark = mixRgb(colors.land3, [8, 10, 22], 0.72);

        if (postProcess) {
            postProcess.bloom = 0.25 + energy * 0.14 + s.beatPulse * 0.08;
            postProcess.vignette = 0.42 - energy * 0.03;
            postProcess.grain = 0.034;
        }

        const minDim = Math.min(w, h);
        const horizonY = h * 0.65;

        // =====================================================================
        // 1. NOČNÍ DEŠTIVÉ NEBE + MĚSTSKÝ OPAR NAD HORIZONTEM
        // =====================================================================
        const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
        skyGrad.addColorStop(0, rgba(nightTop, 1));
        skyGrad.addColorStop(0.58, rgba(nightMid, 1));
        skyGrad.addColorStop(1, rgba(mixRgb(horizonGlow, nightMid, 0.62), 1));
        ctx.fillStyle = skyGrad;
        ctx.fillRect(0, 0, w, horizonY + 2);

        // Jemná záře města v mlze nad střechami
        const hazeGrad = ctx.createRadialGradient(w * 0.52, horizonY * 0.94, 10, w * 0.52, horizonY * 0.94, w * 0.68);
        hazeGrad.addColorStop(0, rgba(horizonGlow, 0.18 + voice * 0.08));
        hazeGrad.addColorStop(0.5, rgba(coolTone, 0.07 + presence * 0.04));
        hazeGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = hazeGrad;
        ctx.fillRect(0, 0, w, horizonY);

        // =====================================================================
        // 2. PARALAXNÍ VRSTVY HISTORICKÝCH STŘECH A DOMŮ
        // =====================================================================
        // Vzdálené střechy a věže
        const farH = h * 0.34;
        const farTileW = (s.farSkyline.width / s.farSkyline.height) * farH;
        const farScroll = ((s.scroll * 0.55) % 1) * farTileW;
        ctx.globalAlpha = 0.85;
        for (let x = -farScroll; x < w + farTileW; x += farTileW) {
            ctx.drawImage(s.farSkyline.canvas, x, horizonY - farH + 6, farTileW + 1, farH);
        }
        ctx.globalAlpha = 1;

        // Bližší činžovní domy s teplými okny a výlohami
        const nearH = h * 0.44;
        const nearTileW = (s.nearBuildings.width / s.nearBuildings.height) * nearH;
        const nearScroll = ((s.scroll * 1.15) % 1) * nearTileW;
        for (let x = -nearScroll; x < w + nearTileW; x += nearTileW) {
            ctx.drawImage(s.nearBuildings.canvas, x, horizonY - nearH + 10, nearTileW + 1, nearH);
        }

        // =====================================================================
        // 3. MOKRÁ DLAŽBA, KOLEJE A ROZMAZANÉ ODLESKY SVĚTEL
        // =====================================================================
        const streetGrad = ctx.createLinearGradient(0, horizonY, 0, h);
        streetGrad.addColorStop(0, rgba(mixRgb(streetDark, nightMid, 0.4), 1));
        streetGrad.addColorStop(0.42, rgba(streetDark, 1));
        streetGrad.addColorStop(1, 'rgba(5, 6, 14, 1)');
        ctx.fillStyle = streetGrad;
        ctx.fillRect(0, horizonY, w, h - horizonY);

        // Jemné horizontální linky dlažby a lesklých tramvajových kolejí
        ctx.save();
        ctx.strokeStyle = rgba(warmTone, 0.11 + voice * 0.06);
        ctx.lineWidth = 1.4;
        for (let r = 0; r < 2; r++) {
            const ry = horizonY + (h - horizonY) * (0.28 + r * 0.16);
            ctx.beginPath();
            ctx.moveTo(0, ry);
            ctx.lineTo(w, ry);
            ctx.stroke();
        }
        ctx.restore();

        // =====================================================================
        // 4. POULIČNÍ LAMPY, MĚKKÝ BOKEH A ROZMAZANÉ ODRAZY NA MOKRÉ ULICI
        // =====================================================================
        // Tmavé siluety sloupů pouličního osvětlení podél chodníku
        ctx.save();
        ctx.strokeStyle = 'rgba(7, 9, 18, 0.85)';
        ctx.lineWidth = 2.4;
        for (const l of s.lights) {
            if (!l.hasPole) continue;
            const worldX = ((l.x - s.scroll * (0.75 + l.depth * 1.45)) % 1.3 + 1.3) % 1.3 - 0.15;
            const lx = worldX * w;
            const ly = l.y * h;
            ctx.beginPath();
            ctx.moveTo(lx, ly + 4);
            ctx.lineTo(lx, horizonY + 8);
            ctx.stroke();
        }
        ctx.restore();

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';

        for (const l of s.lights) {
            const worldX = ((l.x - s.scroll * (0.75 + l.depth * 1.45)) % 1.3 + 1.3) % 1.3 - 0.15;
            const lx = worldX * w;
            const ly = l.y * h;
            const pulse = 0.78 + 0.22 * Math.sin(time * 1.4 + l.phase) + voice * 0.24 + (l.kind > 0 ? mids * 0.18 : 0);
            const sz = l.size * (minDim / 740 + 0.52) * (0.94 + voice * 0.12);

            const sprite = l.kind === 0 ? s.bokehWarm : (l.kind === 1 ? s.bokehCyan : s.bokehMagenta);
            const alpha = Math.min(0.88, (0.36 + l.depth * 0.3) * pulse);

            // Měkká světelná aura lampy / neonu
            ctx.globalAlpha = alpha;
            ctx.drawImage(sprite.canvas, lx - sz * 1.35, ly - sz * 1.35, sz * 2.7, sz * 2.7);

            // Měkký zúžený odlesk na mokré dlažbě (bez ostrých hran obdélníku)
            const reflCol = l.kind === 0 ? warmTone : (l.kind === 1 ? coolTone : neonTone);
            const reflTop = horizonY + 6;
            const reflH = (h - horizonY) * (0.38 + l.depth * 0.5);
            const reflW = sz * (0.48 + l.depth * 0.25);
            const shimmer = 0.8 + 0.2 * Math.sin(time * 4.5 + l.phase);

            ctx.save();
            ctx.translate(lx, reflTop + reflH * 0.45);
            ctx.scale(1, (reflH * 0.55) / Math.max(1, reflW));
            const rg = ctx.createRadialGradient(0, 0, 1, 0, 0, reflW);
            rg.addColorStop(0, rgba(reflCol, alpha * 0.34 * shimmer));
            rg.addColorStop(0.45, rgba(reflCol, alpha * 0.14 * shimmer));
            rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.globalAlpha = 1;
            ctx.fillStyle = rg;
            ctx.beginPath();
            ctx.arc(0, 0, reflW, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();

            // Drobné chvějící se vodorovné odlesky na mokrých kočičích hlavách
            ctx.globalAlpha = 1;
            for (let k = 0; k < 4; k++) {
                const ky = reflTop + reflH * (0.12 + k * 0.2) + Math.sin(time * 2.2 + l.phase + k) * 2.5;
                const kw = reflW * (0.95 - k * 0.15);
                const kg = ctx.createLinearGradient(lx - kw, ky, lx + kw, ky);
                kg.addColorStop(0, 'rgba(0,0,0,0)');
                kg.addColorStop(0.5, rgba(reflCol, alpha * (0.28 - k * 0.04) * shimmer));
                kg.addColorStop(1, 'rgba(0,0,0,0)');
                ctx.fillStyle = kg;
                ctx.fillRect(lx - kw, ky, kw * 2, 2.2);
            }
        }
        ctx.globalAlpha = 1;
        ctx.restore();

        // =====================================================================
        // 5. VENKOVNÍ PADAJÍCÍ DÉŠŤ ZA SKLEM
        // =====================================================================
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineWidth = 1.1;
        const rainIntensity = 0.65 + presence * 0.25 + bass * 0.2;
        const windTilt = -0.22 - tramSpeed * 2.2;

        for (const r of s.rain) {
            r.y = (r.y + r.speed * elapsed * rainIntensity) % 1;
            r.x = (r.x + windTilt * r.speed * elapsed * 0.45 + 1) % 1;
            const rx = r.x * w;
            const ry = r.y * h;
            const len = r.len * (0.85 + voice * 0.25);
            ctx.strokeStyle = rgba(mixRgb(coolTone, [210, 225, 245], 0.65), r.alpha * rainIntensity);
            ctx.beginPath();
            ctx.moveTo(rx, ry);
            ctx.lineTo(rx + len * windTilt, ry + len);
            ctx.stroke();
        }
        ctx.restore();

        // =====================================================================
        // 6. VLHKOST A KAPKY DEŠTĚ PŘÍMO NA SKLE OKNA
        // =====================================================================
        // Jemný mlžný nádech u okrajů skla
        const mistGrad = ctx.createRadialGradient(w * 0.5, h * 0.5, minDim * 0.28, w * 0.5, h * 0.5, Math.max(w, h) * 0.7);
        mistGrad.addColorStop(0, 'rgba(12, 18, 36, 0)');
        mistGrad.addColorStop(1, 'rgba(10, 14, 28, 0.26)');
        ctx.fillStyle = mistGrad;
        ctx.fillRect(0, 0, w, h);

        // Pomocná kresba refrakční kapky na skle
        const drawGlassDrop = (dx, dy, rad, tintIdx, alphaScale = 1) => {
            const hlCol = tintIdx === 0 ? warmTone : (tintIdx === 1 ? coolTone : neonTone);
            // Spodní tmavší stín / refrakční okraj
            ctx.fillStyle = `rgba(4, 6, 16, ${0.42 * alphaScale})`;
            ctx.beginPath();
            ctx.arc(dx, dy + rad * 0.14, rad * 1.04, 0, Math.PI * 2);
            ctx.fill();

            // Vnitřní průsvitné tělo kapky s barevným lomem pouličního světla
            const dg = ctx.createRadialGradient(dx - rad * 0.28, dy - rad * 0.28, rad * 0.1, dx, dy, rad);
            dg.addColorStop(0, rgba(hlCol, 0.58 * alphaScale));
            dg.addColorStop(0.6, `rgba(22, 30, 54, ${0.32 * alphaScale})`);
            dg.addColorStop(1, rgba(hlCol, 0.36 * alphaScale));
            ctx.fillStyle = dg;
            ctx.beginPath();
            ctx.arc(dx, dy, rad, 0, Math.PI * 2);
            ctx.fill();

            // Ostrý světelný odlesk na horní křivce kapky
            ctx.fillStyle = `rgba(255, 248, 232, ${0.78 * alphaScale})`;
            ctx.beginPath();
            ctx.arc(dx - rad * 0.3, dy - rad * 0.3, Math.max(0.8, rad * 0.28), 0, Math.PI * 2);
            ctx.fill();
        };

        // Statické drobné kapky ulpívající na okně (jemně se chvějí na basy)
        const tremor = bass * 0.9 + s.beatPulse * 0.7;
        for (const d of s.clingDrops) {
            const jx = tremor > 0.1 ? Math.sin(time * 24 + d.phase) * tremor : 0;
            const jy = tremor > 0.1 ? Math.cos(time * 21 + d.phase) * tremor * 0.5 : 0;
            drawGlassDrop(d.x * w + jx, d.y * h + jy, d.r * (minDim / 820 + 0.52), d.tint, 0.85);
        }

        // Aktivně stékající kapky s vlhkou stopou za sebou
        for (const r of s.runners) {
            if (r.pauseTimer > 0) {
                r.pauseTimer -= elapsed * (1 + bass * 1.6);
            } else {
                const stepY = r.speed * elapsed * (0.75 + presence * 0.35 + bass * 0.55);
                r.y += stepY;
                r.x += Math.sin(r.y * 18 + r.wobblePhase) * 0.00045;
                // Občasné přirozené zadrhnutí kapky na skle
                if (Math.sin(r.y * 23 + r.wobblePhase) > 0.985) {
                    r.pauseTimer = 0.25 + (r.wobblePhase % 0.7);
                }
            }
            if (r.y > 1.06) {
                r.y = -0.04;
                r.x = 0.08 + ((r.wobblePhase * 0.19 + time * 0.07) % 0.84);
                r.pauseTimer = 0.2;
            }

            const rx = r.x * w;
            const ry = r.y * h;
            const rad = r.r * (minDim / 820 + 0.58);
            const trailH = r.trailLen * h;

            // Vlhká stopa stékající kapky
            const tg = ctx.createLinearGradient(rx, ry - trailH, rx, ry);
            tg.addColorStop(0, 'rgba(200, 220, 245, 0)');
            tg.addColorStop(0.7, 'rgba(220, 232, 248, 0.16)');
            tg.addColorStop(1, 'rgba(255, 240, 210, 0.28)');
            ctx.strokeStyle = tg;
            ctx.lineWidth = Math.max(1.2, rad * 0.42);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(rx, ry);
            ctx.quadraticCurveTo(
                rx - Math.sin(r.y * 14 + r.wobblePhase) * 4,
                ry - trailH * 0.5,
                rx,
                ry - trailH
            );
            ctx.stroke();

            // Samotná kapka v čele stopy
            drawGlassDrop(rx, ry, rad, r.tint, 1);
        }

        // =====================================================================
        // 7. ÚTULNÝ DŘEVĚNÝ RÁM OKNA HISTORICKÉ TRAMVAJE
        // =====================================================================
        const frameSide = Math.max(18, Math.min(w * 0.048, 52));
        const frameTop = Math.max(16, Math.min(h * 0.055, 48));
        const frameBot = Math.max(18, Math.min(h * 0.06, 52));
        const cornerR = Math.max(18, minDim * 0.045);

        ctx.save();
        // Vnější tělo dřevěného rámu (tmavý mahagon)
        ctx.fillStyle = '#120d10';
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        // Výřez zaobleného okna (protisměrně pro evenodd)
        const ix = frameSide;
        const iy = frameTop;
        const iw = w - frameSide * 2;
        const ih = h - frameTop - frameBot;
        ctx.moveTo(ix + cornerR, iy);
        ctx.lineTo(ix + iw - cornerR, iy);
        ctx.quadraticCurveTo(ix + iw, iy, ix + iw, iy + cornerR);
        ctx.lineTo(ix + iw, iy + ih - cornerR * 0.4);
        ctx.quadraticCurveTo(ix + iw, iy + ih, ix + iw - cornerR * 0.4, iy + ih);
        ctx.lineTo(ix + cornerR * 0.4, iy + ih);
        ctx.quadraticCurveTo(ix, iy + ih, ix, iy + ih - cornerR * 0.4);
        ctx.lineTo(ix, iy + cornerR);
        ctx.quadraticCurveTo(ix, iy, ix + cornerR, iy);
        ctx.closePath();
        ctx.fill('evenodd');

        // Horní větrací příčka (typický detail starých tramvají)
        const transomY = iy + ih * 0.16;
        const transomH = Math.max(5, minDim * 0.012);
        const woodGrad = ctx.createLinearGradient(0, transomY, 0, transomY + transomH);
        woodGrad.addColorStop(0, '#2a1c17');
        woodGrad.addColorStop(0.5, '#171012');
        woodGrad.addColorStop(1, '#0b080b');
        ctx.fillStyle = woodGrad;
        ctx.fillRect(ix, transomY, iw, transomH);

        // Jemný teplý odlesk vnitřní lampičky tramvaje na hraně dřeva a mosazné lišty
        ctx.strokeStyle = rgba(warmTone, 0.22 + voice * 0.1 + highs * 0.06);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(ix + cornerR, iy + 1);
        ctx.lineTo(ix + iw - cornerR, iy + 1);
        ctx.quadraticCurveTo(ix + iw - 1, iy + 1, ix + iw - 1, iy + cornerR);
        ctx.lineTo(ix + iw - 1, iy + ih - cornerR * 0.4);
        ctx.quadraticCurveTo(ix + iw - 1, iy + ih - 1, ix + iw - cornerR * 0.4, iy + ih - 1);
        ctx.lineTo(ix + cornerR * 0.4, iy + ih - 1);
        ctx.quadraticCurveTo(ix + 1, iy + ih - 1, ix + 1, iy + ih - cornerR * 0.4);
        ctx.lineTo(ix + 1, iy + cornerR);
        ctx.quadraticCurveTo(ix + 1, iy + 1, ix + cornerR, iy + 1);
        ctx.stroke();

        // Jemný teplý lesk na spodní hraně větrací příčky
        ctx.fillStyle = rgba(warmTone, 0.18 + voice * 0.08);
        ctx.fillRect(ix + 4, transomY + transomH - 1.5, iw - 8, 1.5);
        ctx.restore();
    },

    dispose(api) {
        const s = api.state;
        s.farSkyline?.dispose?.();
        s.nearBuildings?.dispose?.();
        s.bokehWarm?.dispose?.();
        s.bokehCyan?.dispose?.();
        s.bokehMagenta?.dispose?.();
        s.farSkyline = null;
        s.nearBuildings = null;
        s.bokehWarm = null;
        s.bokehCyan = null;
        s.bokehMagenta = null;
    }
};

/**
 * Bioluminiscenční hvozd (Bioluminescent Forest) — Aetheris Scene Plugin API v2
 * Kouzelný noční prales se svítícími houbami, prastarými stromy s visícím mechem,
 * zrcadlovým lesním potokem s vlnkami na basy a pomalu stoupajícími sporami v mlze.
 */

/** Předkreslená měkká světelná aura (pro spory a bioluminiscenci hub bez přepalu). */
function buildGlowSprite(api, innerRgba, midRgba) {
    const size = 64;
    const half = size * 0.5;
    const layer = api.createLayer(size, size);
    const c = layer.ctx;
    const g = c.createRadialGradient(half, half, 1, half, half, half - 2);
    g.addColorStop(0, innerRgba);
    g.addColorStop(0.38, midRgba);
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    c.fillStyle = g;
    c.fillRect(0, 0, size, size);
    return layer;
}

export default {
    id: 'bioluminescent-forest',
    name: 'Bioluminiscenční hvozd',
    icon: '🍄',
    category: 'animated',
    apiVersion: 2,
    renderer: '2d',
    opaque: true,
    postProcess: {
        bloom: 0.28,
        vignette: 0.42,
        grain: 0.028,
        saturation: 1.14,
        contrast: 1.06,
        grade: [0.97, 1.02, 1.03],
        sunRays: 0.12,
        lightPos: [0.5, 0.22]
    },

    init(api) {
        const s = api.state;
        s.cyanGlow = buildGlowSprite(api, 'rgba(185, 255, 248, 0.85)', 'rgba(38, 224, 212, 0.34)');
        s.amberGlow = buildGlowSprite(api, 'rgba(255, 244, 198, 0.85)', 'rgba(255, 178, 72, 0.34)');

        // Vzdálené kmeny pralesa v mlze
        s.farTrees = Array.from({ length: 14 }, (_, i) => ({
            x: (i / 13) * 1.06 - 0.03 + (Math.random() - 0.5) * 0.04,
            w: 0.018 + (i % 4) * 0.008,
            lean: (Math.random() - 0.5) * 0.03,
            depth: 0.35 + (i % 3) * 0.25
        }));

        // Visící prameny mechu a lián z horních větví
        s.vines = Array.from({ length: 18 }, (_, i) => ({
            x: i < 9 ? (0.04 + i * 0.038) : (0.64 + (i - 9) * 0.04),
            topY: 0.02 + (i % 3) * 0.04,
            len: 0.14 + (i % 4) * 0.075,
            phase: i * 0.9,
            hasGlowDots: i % 2 === 0
        }));

        // Trsy bioluminiscenčních hub podél obou břehů potoka
        // kind: 0 = cyan/tyrkys, 1 = zlatý jantar
        s.mushrooms = [
            // Levý břeh (střední až popředí)
            { x: 0.14, y: 0.72, capW: 0.072, capH: 0.044, stemH: 0.095, tilt: 0.14, kind: 0, phase: 0.2 },
            { x: 0.20, y: 0.75, capW: 0.046, capH: 0.030, stemH: 0.062, tilt: 0.22, kind: 1, phase: 1.1 },
            { x: 0.10, y: 0.77, capW: 0.038, capH: 0.024, stemH: 0.048, tilt: -0.15, kind: 0, phase: 2.0 },
            { x: 0.26, y: 0.65, capW: 0.042, capH: 0.026, stemH: 0.056, tilt: 0.12, kind: 0, phase: 2.9 },
            { x: 0.31, y: 0.67, capW: 0.028, capH: 0.018, stemH: 0.038, tilt: 0.18, kind: 1, phase: 3.6 },
            { x: 0.23, y: 0.59, capW: 0.026, capH: 0.016, stemH: 0.034, tilt: -0.08, kind: 0, phase: 4.4 },
            // Pravý břeh (střední až popředí)
            { x: 0.85, y: 0.71, capW: 0.076, capH: 0.046, stemH: 0.098, tilt: -0.16, kind: 0, phase: 0.7 },
            { x: 0.79, y: 0.75, capW: 0.048, capH: 0.031, stemH: 0.065, tilt: -0.22, kind: 1, phase: 1.8 },
            { x: 0.90, y: 0.77, capW: 0.040, capH: 0.025, stemH: 0.050, tilt: 0.14, kind: 0, phase: 2.6 },
            { x: 0.73, y: 0.64, capW: 0.044, capH: 0.028, stemH: 0.058, tilt: -0.12, kind: 0, phase: 3.3 },
            { x: 0.68, y: 0.66, capW: 0.030, capH: 0.019, stemH: 0.040, tilt: -0.16, kind: 1, phase: 4.1 },
            { x: 0.75, y: 0.58, capW: 0.025, capH: 0.016, stemH: 0.032, tilt: 0.1, kind: 0, phase: 5.0 }
        ];

        // Stoupající světelné spory a světlušky v mlze
        s.spores = Array.from({ length: 68 }, (_, i) => ({
            x: 0.06 + Math.random() * 0.88,
            y: 0.12 + Math.random() * 0.76,
            vy: -0.008 - Math.random() * 0.016,
            drift: 0.006 + Math.random() * 0.012,
            size: 4 + Math.random() * 8.5,
            phase: Math.random() * Math.PI * 2,
            speed: 0.8 + Math.random() * 1.4,
            kind: i % 3 === 0 ? 1 : 0
        }));

        // Soustředné vlnky na hladině lesního potoka
        s.ripples = Array.from({ length: 5 }, (_, i) => ({
            x: 0.42 + (i % 3) * 0.08,
            y: 0.68 + (i % 4) * 0.05,
            age: i * 0.22,
            maxR: 0.06 + (i % 3) * 0.025
        }));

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
        const energy = Math.max(voice, bass * 0.75);

        const elapsed = s.lastTime === undefined ? (dt || 1 / 60) : Math.max(0, Math.min(0.1, time - s.lastTime));
        s.lastTime = time;

        if (api.isBeat) {
            s.beatPulse = Math.min(1, s.beatPulse + 0.55);
            // Reset nejstarší vlnky na potoce při úderu basů
            const oldest = s.ripples.reduce((a, b) => (a.age > b.age ? a : b));
            if (oldest.age > 0.35) {
                oldest.age = 0;
                oldest.x = 0.38 + Math.random() * 0.24;
                oldest.y = 0.66 + Math.random() * 0.16;
            }
        }
        s.beatPulse *= Math.pow(0.88, (dt || 1 / 60) * 60);

        const minDim = Math.min(w, h);
        const waterY = h * 0.60;

        // Paletové tóny: hluboký smaragd/petrolej, zářící tyrkys, teplý jantar
        const skyTop = mixRgb(colors.skyTop, [6, 18, 28], 0.64);
        const skyMid = mixRgb(colors.skyMid, [14, 42, 54], 0.58);
        const clearingGlow = mixRgb(colors.skyBot, [92, 210, 208], 0.52);
        const bioCyan = mixRgb(colors.c1, [54, 240, 224], 0.55);
        const bioAmber = mixRgb(colors.accent, [255, 198, 96], 0.58);
        const barkDark = mixRgb(colors.land3, [6, 14, 18], 0.76);
        const barkMid = mixRgb(colors.land2, [14, 30, 36], 0.68);

        if (postProcess) {
            postProcess.bloom = 0.26 + energy * 0.13 + s.beatPulse * 0.08;
            postProcess.sunRays = 0.10 + presence * 0.07;
            postProcess.vignette = 0.44 - energy * 0.03;
            postProcess.lightPos[0] = 0.5;
            postProcess.lightPos[1] = 0.22;
        }

        // =====================================================================
        // 1. SOUMRAČNÁ OBLOHA PRALESA + PRŮSVIT MÝTINOU V POZADÍ
        // =====================================================================
        const bgGrad = ctx.createLinearGradient(0, 0, 0, waterY);
        bgGrad.addColorStop(0, rgba(skyTop, 1));
        bgGrad.addColorStop(0.55, rgba(skyMid, 1));
        bgGrad.addColorStop(1, rgba(mixRgb(clearingGlow, skyMid, 0.55), 1));
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, w, waterY + 2);

        // Měkká mlžná záře v dálce mezi kmeny (nad potokem)
        const clearGrad = ctx.createRadialGradient(w * 0.5, h * 0.28, 10, w * 0.5, h * 0.34, minDim * 0.52);
        clearGrad.addColorStop(0, rgba(clearingGlow, 0.26 + presence * 0.08));
        clearGrad.addColorStop(0.5, rgba(bioCyan, 0.10 + voice * 0.05));
        clearGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = clearGrad;
        ctx.fillRect(0, 0, w, waterY + 2);

        // =====================================================================
        // 2. VZDÁLENÉ KMENY STROMŮ V MLZE
        // =====================================================================
        for (const t of s.farTrees) {
            const tx = t.x * w;
            const tw = t.w * w;
            ctx.fillStyle = rgba(mixRgb(barkMid, skyMid, 1 - t.depth), 0.58 + t.depth * 0.25);
            ctx.beginPath();
            ctx.moveTo(tx - tw * 0.55, waterY + 8);
            ctx.lineTo(tx + t.lean * w - tw * 0.38, 0);
            ctx.lineTo(tx + t.lean * w + tw * 0.38, 0);
            ctx.lineTo(tx + tw * 0.55, waterY + 8);
            ctx.closePath();
            ctx.fill();
        }

        // Jemná přízemní mlha nad zadní částí potoka (plynulé měkké přechody bez ořezu)
        for (let m = 0; m < 2; m++) {
            const my = waterY - h * (0.04 + m * 0.05);
            const mx = w * 0.5 + Math.sin(time * (0.22 + m * 0.09) + m * 2) * w * 0.08;
            const mr = Math.max(w, h) * 0.42;
            ctx.save();
            ctx.translate(mx, my);
            ctx.scale(1.3, 0.35);
            const mg = ctx.createRadialGradient(0, 0, 8, 0, 0, mr);
            mg.addColorStop(0, rgba(clearingGlow, 0.14 + voice * 0.05));
            mg.addColorStop(0.55, rgba(clearingGlow, 0.05 + voice * 0.02));
            mg.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = mg;
            ctx.beginPath();
            ctx.arc(0, 0, mr, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        // =====================================================================
        // 3. ZRCADLOVÁ HLADINA LESNÍHO POTOKA + ODRAZY BIOLUMINISCENCE
        // =====================================================================
        const waterGrad = ctx.createLinearGradient(0, waterY, 0, h);
        waterGrad.addColorStop(0, rgba(mixRgb(skyMid, barkDark, 0.5), 1));
        waterGrad.addColorStop(0.42, rgba(barkDark, 1));
        waterGrad.addColorStop(1, 'rgba(3, 8, 12, 1)');
        ctx.fillStyle = waterGrad;
        ctx.fillRect(0, waterY, w, h - waterY);

        // Odraz mýtiny ve středu hladiny
        const reflClear = ctx.createRadialGradient(w * 0.5, waterY + h * 0.08, 8, w * 0.5, waterY + h * 0.16, w * 0.28);
        reflClear.addColorStop(0, rgba(clearingGlow, 0.20 + presence * 0.07));
        reflClear.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = reflClear;
        ctx.fillRect(0, waterY, w, h - waterY);

        // Odrazy zářících hub na hladině potoka (tažené směrem k vodnímu korytu s jemným vlněním)
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (const m of s.mushrooms) {
            const streamPull = m.x < 0.5 ? 0.34 : 0.66;
            const mx = (m.x * 0.42 + streamPull * 0.58) * w;
            const baseDist = Math.max(0.01, m.y - 0.56);
            const reflY = waterY + baseDist * h * 0.92;
            if (reflY > h) continue;
            const col = m.kind === 0 ? bioCyan : bioAmber;
            const pulse = 0.65 + 0.35 * Math.sin(time * 1.4 + m.phase) + voice * 0.22;
            const rx = m.capW * w * 0.95;
            const ry = m.capH * h * 1.7;

            // Měkký podlouhlý odraz na hladině
            ctx.save();
            ctx.translate(mx + Math.sin(time * 2.2 + m.phase) * 3, reflY + ry * 0.35);
            ctx.scale(1, (ry * 0.65) / Math.max(1, rx));
            const rg = ctx.createRadialGradient(0, 0, 1, 0, 0, rx);
            rg.addColorStop(0, rgba(col, 0.26 * pulse));
            rg.addColorStop(0.55, rgba(col, 0.10 * pulse));
            rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = rg;
            ctx.beginPath();
            ctx.arc(0, 0, rx, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
        }

        // Soustředné vlnky na hladině potoka
        for (const rp of s.ripples) {
            rp.age += elapsed * (0.28 + bass * 0.25);
            if (rp.age > 1) {
                rp.age = 0;
                rp.x = 0.38 + Math.random() * 0.24;
                rp.y = 0.65 + Math.random() * 0.17;
            }
            const alpha = Math.sin(rp.age * Math.PI) * (0.22 + bass * 0.14);
            if (alpha < 0.02) continue;
            const rr = rp.maxR * minDim * rp.age;
            ctx.strokeStyle = rgba(bioCyan, alpha);
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.ellipse(rp.x * w, rp.y * h, rr, rr * 0.28, 0, 0, Math.PI * 2);
            ctx.stroke();
        }
        ctx.restore();

        // =====================================================================
        // 4. MECHOVÉ BŘEHY POTOKA (LEVÝ A PRAVÝ)
        // =====================================================================
        const drawBank = (side) => {
            ctx.fillStyle = rgba(barkDark, 0.98);
            ctx.beginPath();
            if (side < 0) {
                ctx.moveTo(0, waterY - h * 0.04);
                ctx.quadraticCurveTo(w * 0.24, waterY - h * 0.02, w * 0.36, waterY + h * 0.03);
                ctx.quadraticCurveTo(w * 0.42, h * 0.72, w * 0.33, h * 0.84);
                ctx.quadraticCurveTo(w * 0.26, h * 0.93, w * 0.28, h);
                ctx.lineTo(0, h);
            } else {
                ctx.moveTo(w, waterY - h * 0.04);
                ctx.quadraticCurveTo(w * 0.76, waterY - h * 0.02, w * 0.64, waterY + h * 0.03);
                ctx.quadraticCurveTo(w * 0.58, h * 0.72, w * 0.67, h * 0.84);
                ctx.quadraticCurveTo(w * 0.74, h * 0.93, w * 0.72, h);
                ctx.lineTo(w, h);
            }
            ctx.closePath();
            ctx.fill();

            // Jemný bioluminiscenční okraj mechu při hraně břehu
            ctx.strokeStyle = rgba(bioCyan, 0.16 + voice * 0.12);
            ctx.lineWidth = 2;
            ctx.stroke();
        };
        drawBank(-1);
        drawBank(1);

        // =====================================================================
        // 5. SVÍTÍCÍ BIOLUMINISCENČNÍ HOUBY NA BŘEZÍCH
        // =====================================================================
        for (const m of s.mushrooms) {
            const mx = m.x * w;
            const my = m.y * h;
            const capW = m.capW * w;
            const capH = m.capH * h;
            const stemH = m.stemH * h;
            const col = m.kind === 0 ? bioCyan : bioAmber;
            const glowSprite = m.kind === 0 ? s.cyanGlow : s.amberGlow;

            // Světelná vlna přecházející přes trsy hub podle hlasu a středů
            const wave = 0.5 + 0.5 * Math.sin(time * 1.45 - m.x * 5 + m.phase);
            const glowLevel = 0.55 + wave * (0.28 + voice * 0.35) + mids * 0.18 + s.beatPulse * 0.14;
            const sway = Math.sin(time * 0.9 + m.phase) * 2.5;

            const capX = mx + Math.sin(m.tilt) * stemH * 0.5 + sway;
            const capY = my - stemH;

            // Měkká světelná aura kolem klobouku
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            const auraR = capW * (1.15 + glowLevel * 0.35);
            ctx.globalAlpha = Math.min(0.45, 0.24 * glowLevel);
            ctx.drawImage(glowSprite.canvas, capX - auraR, capY - auraR * 0.85, auraR * 2, auraR * 2);
            ctx.restore();

            // Prohnutý třen (noha houby) s jemným světlem u klobouku
            const stemGrad = ctx.createLinearGradient(capX, capY, mx, my);
            stemGrad.addColorStop(0, rgba(mixRgb(col, [255, 255, 255], 0.45), 0.92));
            stemGrad.addColorStop(0.55, rgba(col, 0.52));
            stemGrad.addColorStop(1, rgba(barkMid, 0.95));
            ctx.strokeStyle = stemGrad;
            ctx.lineWidth = Math.max(2.6, capW * 0.18);
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(mx, my);
            ctx.quadraticCurveTo(mx + (capX - mx) * 0.3, my - stemH * 0.5, capX, capY + capH * 0.1);
            ctx.stroke();

            // Klobouk houby (průsvitný gradient + spodní zářící lupeny)
            ctx.save();
            ctx.translate(capX, capY);
            ctx.rotate(m.tilt * 0.65);

            // Spodní zářící lupeny
            ctx.fillStyle = rgba(mixRgb(col, [255, 255, 245], 0.55), Math.min(1, 0.72 * glowLevel));
            ctx.beginPath();
            ctx.ellipse(0, capH * 0.15, capW * 0.48, capH * 0.24, 0, 0, Math.PI * 2);
            ctx.fill();

            // Horní kopule klobouku
            const capGrad = ctx.createRadialGradient(0, -capH * 0.3, capW * 0.06, 0, 0, capW * 0.62);
            capGrad.addColorStop(0, rgba(mixRgb(col, [255, 255, 250], 0.5), Math.min(1, 0.88 * glowLevel)));
            capGrad.addColorStop(0.58, rgba(col, 0.88));
            capGrad.addColorStop(1, rgba(mixRgb(col, barkDark, 0.55), 0.96));
            ctx.fillStyle = capGrad;
            ctx.beginPath();
            ctx.moveTo(-capW * 0.52, capH * 0.16);
            ctx.bezierCurveTo(-capW * 0.5, -capH * 0.92, capW * 0.5, -capH * 0.92, capW * 0.52, capH * 0.16);
            ctx.quadraticCurveTo(0, -capH * 0.04, -capW * 0.52, capH * 0.16);
            ctx.closePath();
            ctx.fill();

            // Drobné zářící tečky na klobouku
            ctx.fillStyle = rgba([255, 255, 245], 0.65 * Math.min(1, glowLevel));
            for (const [sx, sy, sr] of [[-0.22, -0.28, 0.055], [0.04, -0.45, 0.065], [0.24, -0.22, 0.048]]) {
                ctx.beginPath();
                ctx.arc(capW * sx, capH * sy, Math.max(1.2, capW * sr), 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.restore();
        }

        // =====================================================================
        // 6. PRASTARÉ RÁMUJÍCÍ STROMY V POPŘEDÍ + ROZLOŽITÉ VĚTVE + VISÍCÍ MECH
        // =====================================================================
        ctx.save();
        ctx.fillStyle = rgba(mixRgb(barkDark, [4, 10, 14], 0.55), 0.98);

        // Levý prastarý sukovitý kmen s kořeny a horní větví
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(w * 0.34, 0);
        ctx.quadraticCurveTo(w * 0.22, h * 0.06, w * 0.14, h * 0.12);
        ctx.quadraticCurveTo(w * 0.09, h * 0.19, w * 0.105, h * 0.34);
        ctx.quadraticCurveTo(w * 0.07, h * 0.52, w * 0.095, h * 0.72);
        ctx.quadraticCurveTo(w * 0.13, h * 0.86, w * 0.20, h);
        ctx.lineTo(0, h);
        ctx.closePath();
        ctx.fill();

        // Pravý prastarý sukovitý kmen
        ctx.beginPath();
        ctx.moveTo(w, 0);
        ctx.lineTo(w * 0.66, 0);
        ctx.quadraticCurveTo(w * 0.78, h * 0.06, w * 0.86, h * 0.12);
        ctx.quadraticCurveTo(w * 0.91, h * 0.19, w * 0.895, h * 0.34);
        ctx.quadraticCurveTo(w * 0.93, h * 0.52, w * 0.905, h * 0.72);
        ctx.quadraticCurveTo(w * 0.87, h * 0.86, w * 0.80, h);
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fill();

        // Organické větve a listoví v horních rozích
        ctx.strokeStyle = rgba(mixRgb(barkDark, [4, 10, 14], 0.55), 0.96);
        ctx.lineCap = 'round';
        ctx.lineWidth = Math.max(8, minDim * 0.022);
        ctx.beginPath();
        ctx.moveTo(w * 0.08, h * 0.14);
        ctx.quadraticCurveTo(w * 0.20, h * 0.10, w * 0.34, h * 0.14);
        ctx.moveTo(w * 0.92, h * 0.14);
        ctx.quadraticCurveTo(w * 0.80, h * 0.10, w * 0.66, h * 0.14);
        ctx.stroke();

        // Jemné bioluminiscenční žilky pulzující po kořenech při mluveném slovu
        ctx.strokeStyle = rgba(bioCyan, 0.18 + voice * 0.24);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(w * 0.095, h * 0.36);
        ctx.quadraticCurveTo(w * 0.075, h * 0.55, w * 0.125, h * 0.84);
        ctx.moveTo(w * 0.905, h * 0.36);
        ctx.quadraticCurveTo(w * 0.925, h * 0.55, w * 0.875, h * 0.84);
        ctx.stroke();

        // Visící prameny mechu jemně se pohupující ve vánku
        for (const v of s.vines) {
            const vx = v.x * w;
            const vy = v.topY * h;
            const vlen = v.len * h;
            const sway = Math.sin(time * 0.85 + v.phase) * (5 + voice * 7);

            ctx.strokeStyle = rgba(mixRgb(barkMid, bioCyan, 0.22), 0.65);
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(vx, vy);
            ctx.quadraticCurveTo(vx + sway * 0.5, vy + vlen * 0.5, vx + sway, vy + vlen);
            ctx.stroke();

            if (v.hasGlowDots) {
                const dotAlpha = 0.35 + 0.45 * Math.abs(Math.sin(time * 1.4 + v.phase)) + highs * 0.2;
                ctx.fillStyle = rgba(bioCyan, Math.min(0.95, dotAlpha));
                ctx.beginPath();
                ctx.arc(vx + sway, vy + vlen, 2.2, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        ctx.restore();

        // =====================================================================
        // 7. STOUPAJÍCÍ SVĚTELNÉ SPORY A SVĚTLUŠKY
        // =====================================================================
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (const sp of s.spores) {
            sp.y += sp.vy * elapsed * (0.75 + presence * 0.35);
            if (sp.y < 0.05) {
                sp.y = 0.82 + Math.random() * 0.1;
                sp.x = 0.08 + Math.random() * 0.84;
            }
            const sx = (sp.x + Math.sin(time * 0.7 + sp.phase) * sp.drift) * w;
            const sy = sp.y * h;
            const tw = 0.35 + 0.65 * Math.abs(Math.sin(time * sp.speed + sp.phase));
            const alpha = Math.min(0.92, (0.35 + voice * 0.3 + highs * 0.28) * tw);
            const sz = sp.size * (0.85 + voice * 0.25) * (minDim / 820 + 0.55);
            const sprite = sp.kind === 0 ? s.cyanGlow : s.amberGlow;

            ctx.globalAlpha = alpha;
            ctx.drawImage(sprite.canvas, sx - sz, sy - sz, sz * 2, sz * 2);
        }
        ctx.globalAlpha = 1;
        ctx.restore();
    },

    dispose(api) {
        const s = api.state;
        s.cyanGlow?.dispose?.();
        s.amberGlow?.dispose?.();
        s.cyanGlow = null;
        s.amberGlow = null;
    }
};

/**
 * Řeka luceren (Lantern River / Tōrō Nagashi) — Aetheris Scene Plugin API v2
 * Poetický japonský večer nad širokou mlhavou řekou mezi tušovými horami (sumi-e)
 * pod srpkem měsíce. Desítky papírových luceren plují v perspektivě po vodě
 * s chvějícími se odlesky, k nebi stoupají lampiony přání a v popředí se
 * ve vánku pohupují větve smuteční vrby.
 */

/** Předkreslená měkká teplá aura pro říční i nebeské lucerny. */
function buildLanternGlowSprite(api) {
    const size = 96;
    const half = size * 0.5;
    const layer = api.createLayer(size, size);
    const c = layer.ctx;
    const g = c.createRadialGradient(half, half, 2, half, half, half - 2);
    g.addColorStop(0, 'rgba(255, 245, 206, 0.85)');
    g.addColorStop(0.32, 'rgba(255, 184, 82, 0.36)');
    g.addColorStop(0.68, 'rgba(225, 112, 42, 0.10)');
    g.addColorStop(1, 'rgba(225, 112, 42, 0)');
    c.fillStyle = g;
    c.fillRect(0, 0, size, size);
    return layer;
}

/** Předkreslený ostrý srpek měsíce bez artefaktů na hvězdném pozadí. */
function buildCrescentMoonLayer(api) {
    const size = 128;
    const half = size * 0.5;
    const R = 36;
    const layer = api.createLayer(size, size);
    const c = layer.ctx;

    c.fillStyle = '#fff6dc';
    c.beginPath();
    c.arc(half, half, R, 0, Math.PI * 2);
    c.fill();

    // Vyříznutí stínu pro čistý tenký srpek
    c.globalCompositeOperation = 'destination-out';
    c.beginPath();
    c.arc(half - R * 0.36, half - R * 0.18, R * 0.92, 0, Math.PI * 2);
    c.fill();
    c.globalCompositeOperation = 'source-over';
    return layer;
}

export default {
    id: 'lantern-river',
    name: 'Řeka luceren',
    icon: '🏮',
    category: 'animated',
    apiVersion: 2,
    renderer: '2d',
    opaque: true,
    postProcess: {
        bloom: 0.26,
        vignette: 0.38,
        grain: 0.030,
        saturation: 1.12,
        contrast: 1.05,
        grade: [1.02, 0.99, 1.02],
        sunRays: 0.08,
        lightPos: [0.76, 0.20]
    },

    init(api) {
        const s = api.state;
        s.lanternGlow = buildLanternGlowSprite(api);
        s.moonSprite = buildCrescentMoonLayer(api);

        // Hvězdy na soumračné obloze
        s.stars = Array.from({ length: 48 }, () => ({
            x: Math.random(),
            y: 0.03 + Math.random() * 0.42,
            size: 0.8 + Math.random() * 1.5,
            phase: Math.random() * Math.PI * 2,
            speed: 0.8 + Math.random() * 1.6
        }));

        // 26 říčních papírových luceren plujících v perspektivě z údolí k divákovi
        s.riverLanterns = Array.from({ length: 26 }, (_, i) => ({
            z: 0.06 + (i / 26) * 0.92,       // hloubka 0 (horizont) -> 1 (popředí)
            lane: (Math.random() - 0.5) * 1.15,
            speed: 0.022 + Math.random() * 0.014,
            phase: Math.random() * Math.PI * 2,
            warmth: Math.random()            // drobný odstín tepla svíčky
        }));

        // 6 nebeských lampionů přání stoupajících pomalu vzhůru
        s.skyLanterns = Array.from({ length: 6 }, (_, i) => ({
            x: 0.18 + (i / 6) * 0.66 + (Math.random() - 0.5) * 0.06,
            y: 0.14 + Math.random() * 0.38,
            vy: -0.010 - Math.random() * 0.010,
            scale: 0.55 + (i % 3) * 0.22,
            phase: i * 1.4
        }));

        // 14 větví smuteční vrby splývajících z horního levého rohu
        s.willows = Array.from({ length: 14 }, (_, i) => ({
            x: 0.02 + i * 0.026 + (i % 2) * 0.006,
            topY: -0.02 + (i % 3) * 0.025,
            len: 0.22 + (1 - i / 14) * 0.28 + (i % 3) * 0.05,
            phase: i * 0.65,
            leaves: 9 + (i % 5)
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
        const energy = Math.max(voice, bass * 0.72);

        const elapsed = s.lastTime === undefined ? (dt || 1 / 60) : Math.max(0, Math.min(0.1, time - s.lastTime));
        s.lastTime = time;

        if (api.isBeat) s.beatPulse = Math.min(1, s.beatPulse + 0.45);
        s.beatPulse *= Math.pow(0.88, (dt || 1 / 60) * 60);

        const minDim = Math.min(w, h);
        const horizonY = h * 0.54;
        const moonX = w * 0.76;
        const moonY = h * 0.20;

        // Paletové tóny: hluboké indigo, jemná mlžná fialová, teplý svit svíčky
        const skyTop = mixRgb(colors.skyTop, [10, 14, 38], 0.60);
        const skyMid = mixRgb(colors.skyMid, [42, 40, 82], 0.54);
        const skyBot = mixRgb(colors.skyBot, [122, 92, 132], 0.56);
        const mistCol = mixRgb(colors.skyBot, [175, 165, 205], 0.58);
        const mtnFar = mixRgb(colors.land1, [34, 38, 68], 0.62);
        const mtnMid = mixRgb(colors.land2, [20, 24, 48], 0.66);
        const mtnNear = mixRgb(colors.land3, [11, 14, 30], 0.72);
        const candleCore = mixRgb(colors.sun, [255, 244, 204], 0.60);
        const candleAmber = mixRgb(colors.accent, [255, 178, 76], 0.62);

        if (postProcess) {
            postProcess.bloom = 0.24 + energy * 0.12 + s.beatPulse * 0.06;
            postProcess.sunRays = 0.07 + presence * 0.04;
            postProcess.vignette = 0.38 - energy * 0.02;
            postProcess.lightPos[0] = moonX / Math.max(1, w);
            postProcess.lightPos[1] = moonY / Math.max(1, h);
        }

        // =====================================================================
        // 1. SOUMRAČNÁ OBLOHA, HVĚZDY A SRPEK MĚSÍCE
        // =====================================================================
        const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
        skyGrad.addColorStop(0, rgba(skyTop, 1));
        skyGrad.addColorStop(0.55, rgba(skyMid, 1));
        skyGrad.addColorStop(1, rgba(skyBot, 1));
        ctx.fillStyle = skyGrad;
        ctx.fillRect(0, 0, w, horizonY + 2);

        // Drobné hvězdy na nočním nebi
        for (const st of s.stars) {
            const tw = 0.35 + 0.65 * Math.abs(Math.sin(time * st.speed + st.phase));
            ctx.fillStyle = `rgba(255, 248, 232, ${(0.28 + highs * 0.35) * tw})`;
            ctx.beginPath();
            ctx.arc(st.x * w, st.y * h, st.size, 0, Math.PI * 2);
            ctx.fill();
        }

        // Měkká měsíční záře + předkreslený ostrý srpek měsíce
        const moonSize = minDim * 0.145;
        const moonHalo = ctx.createRadialGradient(moonX, moonY, moonSize * 0.1, moonX, moonY, moonSize * 2.4);
        moonHalo.addColorStop(0, rgba(candleCore, 0.26 + presence * 0.08));
        moonHalo.addColorStop(0.45, rgba(mistCol, 0.09));
        moonHalo.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = moonHalo;
        ctx.beginPath();
        ctx.arc(moonX, moonY, moonSize * 2.4, 0, Math.PI * 2);
        ctx.fill();

        ctx.drawImage(s.moonSprite.canvas, moonX - moonSize * 0.5, moonY - moonSize * 0.5, moonSize, moonSize);

        // =====================================================================
        // 2. VRSTVENÉ TUŠOVÉ HORY (SUMI-E) S ÚDOLNÍ MLHOU
        // =====================================================================
        const drawMountainLayer = (baseY, peaks, col, alpha) => {
            ctx.fillStyle = rgba(col, alpha);
            ctx.beginPath();
            ctx.moveTo(0, horizonY + 8);
            for (let i = 0; i < peaks.length; i++) {
                const [px, py] = peaks[i];
                if (i === 0) {
                    ctx.lineTo(px * w, baseY - py * h);
                } else {
                    const [prevX, prevY] = peaks[i - 1];
                    const midX = ((prevX + px) * 0.5) * w;
                    const midY = baseY - ((prevY + py) * 0.5) * h;
                    ctx.quadraticCurveTo(prevX * w, baseY - prevY * h, midX, midY);
                }
            }
            const last = peaks[peaks.length - 1];
            ctx.lineTo(last[0] * w, baseY - last[1] * h);
            ctx.lineTo(w, horizonY + 8);
            ctx.closePath();
            ctx.fill();
        };

        // Vzdálené horské hřebeny (otvírají údolí uprostřed)
        drawMountainLayer(horizonY, [
            [0, 0.18], [0.16, 0.24], [0.34, 0.12], [0.50, 0.04],
            [0.68, 0.14], [0.84, 0.25], [1.0, 0.16]
        ], mtnFar, 0.82);

        // První vrstva údolní mlhy mezi horami
        const mist1 = ctx.createLinearGradient(0, horizonY - h * 0.14, 0, horizonY + h * 0.02);
        mist1.addColorStop(0, 'rgba(180, 172, 210, 0)');
        mist1.addColorStop(0.6, rgba(mistCol, 0.20 + presence * 0.05));
        mist1.addColorStop(1, rgba(mistCol, 0.04));
        ctx.fillStyle = mist1;
        ctx.fillRect(0, horizonY - h * 0.14, w, h * 0.16);

        // Střední tušové hory + vzdálená silueta malé pagody na levém hřebenu
        drawMountainLayer(horizonY + 2, [
            [0, 0.14], [0.18, 0.16], [0.32, 0.07], [0.48, 0.015],
            [0.64, 0.08], [0.82, 0.17], [1.0, 0.11]
        ], mtnMid, 0.92);

        // Drobná silueta pagody / svatyně na pravém svahu
        const pagX = w * 0.815;
        const pagY = horizonY - h * 0.148;
        const pagS = minDim * 0.026;
        ctx.fillStyle = rgba(mtnMid, 0.95);
        for (let tier = 0; tier < 3; tier++) {
            const tw = pagS * (1.1 - tier * 0.24);
            const ty = pagY - tier * pagS * 0.42;
            ctx.beginPath();
            ctx.moveTo(pagX - tw, ty);
            ctx.quadraticCurveTo(pagX, ty - pagS * 0.32, pagX + tw, ty);
            ctx.lineTo(pagX + tw * 0.65, ty + pagS * 0.18);
            ctx.lineTo(pagX - tw * 0.65, ty + pagS * 0.18);
            ctx.closePath();
            ctx.fill();
        }
        ctx.fillRect(pagX - 1, pagY - pagS * 1.45, 2, pagS * 0.4);

        // Blízké nízké břehy v levém a pravém okraji údolí
        drawMountainLayer(horizonY + 4, [
            [0, 0.09], [0.14, 0.06], [0.28, 0.005], [0.72, 0.005], [0.88, 0.07], [1.0, 0.10]
        ], mtnNear, 0.96);

        // =====================================================================
        // 3. NEBESKÉ LAMPIONY PŘÁNÍ STOUPAJÍCÍ DO NOCI
        // =====================================================================
        for (const sl of s.skyLanterns) {
            sl.y += sl.vy * elapsed * (0.85 + voice * 0.45);
            if (sl.y < -0.06) {
                sl.y = 0.50;
                sl.x = 0.18 + Math.random() * 0.64;
            }
            const sx = (sl.x + Math.sin(time * 0.55 + sl.phase) * 0.018) * w;
            const sy = sl.y * h;
            const lw = (7 + sl.scale * 7) * (minDim / 780 + 0.5);
            const lh = lw * 1.32;
            const glow = 0.72 + 0.28 * Math.sin(time * 2.2 + sl.phase) + voice * 0.25;

            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            ctx.globalAlpha = Math.min(0.45, 0.28 * glow);
            ctx.drawImage(s.lanternGlow.canvas, sx - lw * 2.4, sy - lw * 2.4, lw * 4.8, lw * 4.8);
            ctx.restore();

            const lg = ctx.createLinearGradient(sx, sy - lh * 0.5, sx, sy + lh * 0.5);
            lg.addColorStop(0, rgba(candleAmber, 0.85));
            lg.addColorStop(0.55, rgba(candleCore, 0.95));
            lg.addColorStop(1, '#fffef2');
            ctx.fillStyle = lg;
            ctx.beginPath();
            ctx.roundRect(sx - lw * 0.5, sy - lh * 0.5, lw, lh, lw * 0.28);
            ctx.fill();
        }

        // =====================================================================
        // 4. ŠIROKÁ INDIGOVÁ ŘEKA + ODRAZ MĚSÍCE
        // =====================================================================
        const riverGrad = ctx.createLinearGradient(0, horizonY, 0, h);
        riverGrad.addColorStop(0, rgba(mixRgb(skyBot, mtnMid, 0.45), 1));
        riverGrad.addColorStop(0.28, rgba(mixRgb(skyMid, mtnNear, 0.5), 1));
        riverGrad.addColorStop(0.75, rgba(mtnNear, 1));
        riverGrad.addColorStop(1, 'rgba(5, 7, 18, 1)');
        ctx.fillStyle = riverGrad;
        ctx.fillRect(0, horizonY, w, h - horizonY);

        // Chvějící se měsíční dráha na vodě pod srpkem
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 14; i++) {
            const t = i / 13;
            const ry = horizonY + 8 + t * (h - horizonY) * 0.78;
            const rw = (14 + t * 52) * (0.85 + 0.15 * Math.sin(time * 2.4 + i * 1.1));
            const rx = moonX + Math.sin(time * 1.5 + i * 0.9) * (3 + bass * 5);
            const alpha = (1 - t * 0.7) * 0.12;
            const mg = ctx.createLinearGradient(rx - rw, ry, rx + rw, ry);
            mg.addColorStop(0, 'rgba(255, 246, 214, 0)');
            mg.addColorStop(0.5, rgba(candleCore, alpha));
            mg.addColorStop(1, 'rgba(255, 246, 214, 0)');
            ctx.fillStyle = mg;
            ctx.fillRect(rx - rw, ry, rw * 2, 2.0 + t * 1.4);
        }
        ctx.restore();

        // =====================================================================
        // 5. PLOUVAJÍCÍ PAPÍROVÉ LUCERNY (TŌRŌ NAGASHI) + ODLESKY NA VODĚ
        // =====================================================================
        // Posun luceren po řece od obzoru k popředí
        for (const l of s.riverLanterns) {
            l.z += l.speed * elapsed * (0.85 + presence * 0.25);
            if (l.z > 1.04) {
                l.z = 0.04;
                l.lane = (Math.random() - 0.5) * 1.15;
            }
        }
        // Seřazení zezadu dopředu pro správné překrývání
        s.riverLanterns.sort((a, b) => a.z - b.z);

        for (const l of s.riverLanterns) {
            const p = l.z * l.z; // perspektivní zrychlení směrem k divákovi
            const riverCurveX = 0.5 + Math.sin(l.z * 3.1 - 0.6) * 0.08;
            const spread = 0.10 + p * 0.52;
            const lx = (riverCurveX + l.lane * spread + Math.sin(time * 0.7 + l.phase) * 0.008 * l.z) * w;
            const ly = horizonY + 8 + p * (h - horizonY - 22);

            const scale = (0.24 + p * 1.15) * (minDim / 780 + 0.45);
            const lw = 20 * scale;
            const lh = 22 * scale;
            const flicker = 0.84 + 0.16 * Math.sin(time * 3.6 + l.phase) + voice * 0.22 + mids * 0.12;
            const tint = mixRgb(candleAmber, candleCore, l.warmth * 0.55);

            // Chvějící se svislý odlesk lucerny na vodě pod dřevěným podstavcem
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            const reflH = lh * (2.2 + p * 1.6);
            const reflSteps = 5;
            for (let r = 0; r < reflSteps; r++) {
                const rt = r / reflSteps;
                const ry = ly + lh * 0.25 + rt * reflH;
                const rw = lw * (0.95 - rt * 0.35) * (0.9 + 0.1 * Math.sin(time * 4 + l.phase + r));
                const rx = lx + Math.sin(time * 2.8 + l.phase + r * 1.3) * (1.5 + bass * 3.5) * scale;
                const ra = (1 - rt) * 0.26 * flicker * (0.55 + l.z * 0.45);
                const rg = ctx.createLinearGradient(rx - rw, ry, rx + rw, ry);
                rg.addColorStop(0, 'rgba(255, 190, 90, 0)');
                rg.addColorStop(0.5, rgba(tint, ra));
                rg.addColorStop(1, 'rgba(255, 190, 90, 0)');
                ctx.fillStyle = rg;
                ctx.fillRect(rx - rw, ry, rw * 2, Math.max(1.5, 2.6 * scale));
            }

            // Měkká světelná aura kolem lucerny (předkreslený sprite)
            const glowR = lw * (2.1 + voice * 0.35);
            ctx.globalAlpha = Math.min(0.42, (0.18 + l.z * 0.16) * flicker);
            ctx.drawImage(s.lanternGlow.canvas, lx - glowR, ly - lh * 0.5 - glowR, glowR * 2, glowR * 2);
            ctx.restore();

            // Dřevěný plovoucí podstavec
            ctx.fillStyle = '#181018';
            ctx.fillRect(lx - lw * 0.62, ly - lh * 0.08, lw * 1.24, Math.max(2, lh * 0.18));

            // Zářící tělo z rýžového papíru
            const boxGrad = ctx.createLinearGradient(lx, ly - lh, lx, ly);
            boxGrad.addColorStop(0, rgba(candleAmber, 0.90));
            boxGrad.addColorStop(0.45, rgba(candleCore, 0.96));
            boxGrad.addColorStop(1, '#fffef0');
            ctx.fillStyle = boxGrad;
            ctx.fillRect(lx - lw * 0.48, ly - lh, lw * 0.96, lh * 0.94);

            // Jemné dřevěné hrany lucerny (horní rám a středové žebro)
            ctx.strokeStyle = 'rgba(32, 18, 16, 0.65)';
            ctx.lineWidth = Math.max(0.8, scale * 1.1);
            ctx.strokeRect(lx - lw * 0.48, ly - lh, lw * 0.96, lh * 0.94);
            ctx.beginPath();
            ctx.moveTo(lx, ly - lh);
            ctx.lineTo(lx, ly - lh * 0.06);
            ctx.stroke();
        }

        // =====================================================================
        // 6. VĚTVE SMUTEČNÍ VRBY V POPŘEDÍ (HORNÍ LEVÝ ROH)
        // =====================================================================
        ctx.save();
        ctx.strokeStyle = 'rgba(8, 10, 24, 0.90)';
        ctx.fillStyle = 'rgba(8, 10, 24, 0.90)';
        ctx.lineCap = 'round';

        // Hlavní klenutá větev v horním levém rohu
        ctx.lineWidth = Math.max(4, minDim * 0.011);
        ctx.beginPath();
        ctx.moveTo(-10, h * 0.08);
        ctx.quadraticCurveTo(w * 0.16, h * 0.02, w * 0.38, h * 0.05);
        ctx.stroke();

        // Splývající pruty smuteční vrby s jemnými lístky
        for (const wl of s.willows) {
            const wx = wl.x * w;
            const wy = wl.topY * h + Math.max(0, (wl.x * 0.14) * h);
            const wlen = wl.len * h;
            const sway = Math.sin(time * 0.72 + wl.phase) * (8 + voice * 10);

            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(wx, wy);
            ctx.quadraticCurveTo(wx + sway * 0.45, wy + wlen * 0.52, wx + sway, wy + wlen);
            ctx.stroke();

            // Drobné vrbové lístky podél prutu
            for (let k = 1; k <= wl.leaves; k++) {
                const t = k / wl.leaves;
                const inv = 1 - t;
                const lx = inv * inv * wx + 2 * inv * t * (wx + sway * 0.45) + t * t * (wx + sway);
                const ly = inv * inv * wy + 2 * inv * t * (wy + wlen * 0.52) + t * t * (wy + wlen);
                const dir = k % 2 === 0 ? 1 : -1;
                ctx.beginPath();
                ctx.ellipse(lx + dir * 3.5, ly + 2, 5.2, 1.5, dir * 0.65, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        ctx.restore();
    },

    dispose(api) {
        const s = api.state;
        s.lanternGlow?.dispose?.();
        s.moonSprite?.dispose?.();
        s.lanternGlow = null;
        s.moonSprite = null;
    }
};

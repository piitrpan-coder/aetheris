/**
 * Katedrála světla (Cathedral of Light) — Aetheris Scene Plugin API v2
 * Monumentální gotický interiér s procedurální vitrážovou rozetou,
 * volumetrickými paprsky světla, vířícím zlatým prachem, stoupajícím kadidlem
 * a mihotavými svícemi. Plně reaguje na aktivní paletu, hlas, hudbu i postup kapitolou.
 */

const PETALS = 12;
const OUTER_CUSPS = 24;

/**
 * Předkreslená kamenná kružba (tracery) a olověné linky gotické rozety.
 * Kreslí se přes dynamicky prosvícené barevné sklo, takže vytváří ostrý,
 * plastický kontrast gotického kamene proti zářící vitráži.
 */
function buildRoseTraceryLayer(api) {
    const size = 640;
    const half = size * 0.5;
    const R = size * 0.445;
    const layer = api.createLayer(size, size);
    const c = layer.ctx;

    c.save();
    c.translate(half, half);

    // 1. Vnější kamenný prstenec (hluboká špaleta)
    const rimGrad = c.createRadialGradient(0, 0, R * 0.94, 0, 0, R * 1.12);
    rimGrad.addColorStop(0, '#070810');
    rimGrad.addColorStop(0.35, '#1b1d2e');
    rimGrad.addColorStop(0.68, '#101220');
    rimGrad.addColorStop(1, '#06070d');
    c.strokeStyle = rimGrad;
    c.lineWidth = R * 0.16;
    c.beginPath();
    c.arc(0, 0, R * 1.03, 0, Math.PI * 2);
    c.stroke();

    // Jemný vnitřní okraj špalety chytající teplý odlesk
    c.strokeStyle = 'rgba(255, 228, 175, 0.22)';
    c.lineWidth = 2.2;
    c.beginPath();
    c.arc(0, 0, R * 0.955, 0, Math.PI * 2);
    c.stroke();

    // 2. Vnější věnec 24 gotických jeptišek (cusps / obloučků)
    c.strokeStyle = '#090a14';
    c.lineWidth = 4.2;
    for (let i = 0; i < OUTER_CUSPS; i++) {
        const a0 = (i / OUTER_CUSPS) * Math.PI * 2;
        const a1 = ((i + 1) / OUTER_CUSPS) * Math.PI * 2;
        const am = (a0 + a1) * 0.5;
        const rIn = R * 0.82;
        const rOut = R * 0.95;

        c.beginPath();
        c.moveTo(Math.cos(a0) * rIn, Math.sin(a0) * rIn);
        c.quadraticCurveTo(
            Math.cos(am) * (rOut + R * 0.03),
            Math.sin(am) * (rOut + R * 0.03),
            Math.cos(a1) * rIn,
            Math.sin(a1) * rIn
        );
        c.stroke();

        // Drobný trojlístek v horní části každého obloučku
        const cx = Math.cos(am) * (R * 0.875);
        const cy = Math.sin(am) * (R * 0.875);
        c.lineWidth = 2.6;
        c.beginPath();
        c.arc(cx, cy, R * 0.028, 0, Math.PI * 2);
        c.stroke();
        c.lineWidth = 4.2;
    }

    // 3. Soustředné kamenné kruhy dělící vitráž na 3 prstence
    const rings = [
        { r: R * 0.82, w: 6.5 },
        { r: R * 0.56, w: 6.0 },
        { r: R * 0.27, w: 5.5 }
    ];
    for (const ring of rings) {
        c.strokeStyle = '#090a14';
        c.lineWidth = ring.w;
        c.beginPath();
        c.arc(0, 0, ring.r, 0, Math.PI * 2);
        c.stroke();

        c.strokeStyle = 'rgba(255, 232, 185, 0.14)';
        c.lineWidth = 1.3;
        c.beginPath();
        c.arc(0, 0, ring.r - ring.w * 0.35, 0, Math.PI * 2);
        c.stroke();
    }

    // 4. 12 hlavních radiálních kamenných sloupků (mullions) + lomené oblouky
    for (let i = 0; i < PETALS; i++) {
        const a = (i / PETALS) * Math.PI * 2;
        const nextA = ((i + 1) / PETALS) * Math.PI * 2;
        const midA = (a + nextA) * 0.5;
        const cosA = Math.cos(a);
        const sinA = Math.sin(a);

        // Hlavní paprsek od středu k okraji
        c.strokeStyle = '#090a14';
        c.lineWidth = 6.2;
        c.beginPath();
        c.moveTo(cosA * R * 0.27, sinA * R * 0.27);
        c.lineTo(cosA * R * 0.955, sinA * R * 0.955);
        c.stroke();

        // Jemná plastická linka na sloupku
        c.strokeStyle = 'rgba(255, 224, 170, 0.12)';
        c.lineWidth = 1.2;
        c.beginPath();
        c.moveTo(cosA * R * 0.28, sinA * R * 0.28);
        c.lineTo(cosA * R * 0.94, sinA * R * 0.94);
        c.stroke();

        // Olověná dělicí linka uprostřed vnějšího pole
        c.strokeStyle = 'rgba(8, 9, 18, 0.85)';
        c.lineWidth = 2.6;
        c.beginPath();
        c.moveTo(Math.cos(midA) * R * 0.56, Math.sin(midA) * R * 0.56);
        c.lineTo(Math.cos(midA) * R * 0.82, Math.sin(midA) * R * 0.82);
        c.stroke();

        // Střední prstenec: gotický medailon (kruhová rozetka)
        const mx = Math.cos(midA) * R * 0.69;
        const my = Math.sin(midA) * R * 0.69;
        c.strokeStyle = '#090a14';
        c.lineWidth = 4.0;
        c.beginPath();
        c.arc(mx, my, R * 0.088, 0, Math.PI * 2);
        c.stroke();

        // Vnitřní prstenec: gotický lomený oblouk (lancet)
        const rBase = R * 0.27;
        const rTip = R * 0.555;
        const p1x = Math.cos(a + 0.05) * rBase;
        const p1y = Math.sin(a + 0.05) * rBase;
        const p2x = Math.cos(nextA - 0.05) * rBase;
        const p2y = Math.sin(nextA - 0.05) * rBase;
        const tipX = Math.cos(midA) * rTip;
        const tipY = Math.sin(midA) * rTip;
        const ctrlR = R * 0.46;

        c.strokeStyle = '#090a14';
        c.lineWidth = 3.8;
        c.beginPath();
        c.moveTo(p1x, p1y);
        c.quadraticCurveTo(Math.cos(a + 0.12) * ctrlR, Math.sin(a + 0.12) * ctrlR, tipX, tipY);
        c.quadraticCurveTo(Math.cos(nextA - 0.12) * ctrlR, Math.sin(nextA - 0.12) * ctrlR, p2x, p2y);
        c.stroke();
    }

    // 5. Centrální medailon s 6-listou gotickou růžicí
    c.strokeStyle = '#090a14';
    c.lineWidth = 3.6;
    for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const cx = Math.cos(a) * R * 0.135;
        const cy = Math.sin(a) * R * 0.135;
        c.beginPath();
        c.arc(cx, cy, R * 0.105, 0, Math.PI * 2);
        c.stroke();
    }
    c.beginPath();
    c.arc(0, 0, R * 0.085, 0, Math.PI * 2);
    c.stroke();

    c.restore();
    return layer;
}

/** Předkreslený měkký světelný sprite pro zlatý prach v paprscích. */
function buildDustSprite(api) {
    const layer = api.createLayer(32, 32);
    const c = layer.ctx;
    const g = c.createRadialGradient(16, 16, 0.5, 16, 16, 15);
    g.addColorStop(0, 'rgba(255, 250, 232, 1)');
    g.addColorStop(0.32, 'rgba(255, 222, 152, 0.65)');
    g.addColorStop(0.7, 'rgba(255, 195, 110, 0.18)');
    g.addColorStop(1, 'rgba(255, 195, 110, 0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 32, 32);
    return layer;
}

/** Předkreslená teplá aura svíčky pro rychlé vrstvení bez alokací gradientů. */
function buildCandleGlowSprite(api) {
    const layer = api.createLayer(96, 96);
    const c = layer.ctx;
    const g = c.createRadialGradient(48, 48, 2, 48, 48, 46);
    g.addColorStop(0, 'rgba(255, 246, 206, 0.92)');
    g.addColorStop(0.24, 'rgba(255, 186, 88, 0.45)');
    g.addColorStop(0.58, 'rgba(220, 112, 36, 0.14)');
    g.addColorStop(1, 'rgba(220, 112, 36, 0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 96, 96);
    return layer;
}

/** Pomocná funkce: nakreslí gotický lomený oblouk (pointed arch) od (x - hw, baseY) k (x + hw, baseY). */
function tracePointedArch(ctx, cx, baseY, hw, archTopY, springY) {
    ctx.moveTo(cx - hw, baseY);
    ctx.lineTo(cx - hw, springY);
    ctx.quadraticCurveTo(cx - hw * 0.95, archTopY + (springY - archTopY) * 0.34, cx, archTopY);
    ctx.quadraticCurveTo(cx + hw * 0.95, archTopY + (springY - archTopY) * 0.34, cx + hw, springY);
    ctx.lineTo(cx + hw, baseY);
}

export default {
    id: 'cathedral-of-light',
    name: 'Katedrála světla',
    icon: '⛪',
    category: 'animated',
    apiVersion: 2,
    renderer: '2d',
    opaque: true,
    postProcess: {
        bloom: 0.28,
        vignette: 0.44,
        grain: 0.03,
        saturation: 1.15,
        contrast: 1.07,
        grade: [1.02, 0.99, 0.98],
        sunRays: 0.18,
        lightPos: [0.5, 0.35]
    },

    init(api) {
        const s = api.state;
        s.roseTracery = buildRoseTraceryLayer(api);
        s.dustSprite = buildDustSprite(api);
        s.candleGlow = buildCandleGlowSprite(api);

        // Zlatý prach pomalu vířící v chrámové lodi
        s.dust = Array.from({ length: 92 }, () => ({
            x: Math.random(),
            y: Math.random(),
            vx: 0.002 + Math.random() * 0.006,
            vy: -0.0025 - Math.random() * 0.0065,
            size: 3.5 + Math.random() * 7.5,
            phase: Math.random() * Math.PI * 2,
            twinkle: 0.7 + Math.random() * 1.4
        }));

        // Kadidlové prameny stoupající z oltářního prostoru
        s.incense = Array.from({ length: 5 }, (_, i) => ({
            baseX: 0.42 + i * 0.04,
            amp: 0.022 + (i % 3) * 0.011,
            freq: 2.2 + i * 0.45,
            speed: 0.55 + i * 0.14,
            phase: i * 1.35,
            width: 14 + (i % 3) * 8
        }));

        // Dva symetrické svícny v popředí u paty gotických sloupů (čitelné nad spodní lištou)
        s.candles = [
            // Levý svícen
            { side: -1, ox: 0.145, oy: 0.785, h: 0.085, w: 7.0, phase: 0.3 },
            { side: -1, ox: 0.178, oy: 0.808, h: 0.068, w: 6.0, phase: 1.7 },
            { side: -1, ox: 0.208, oy: 0.826, h: 0.054, w: 5.4, phase: 3.1 },
            { side: -1, ox: 0.116, oy: 0.814, h: 0.060, w: 5.6, phase: 4.5 },
            // Pravý svícen
            { side: 1, ox: 0.855, oy: 0.785, h: 0.085, w: 7.0, phase: 0.9 },
            { side: 1, ox: 0.822, oy: 0.808, h: 0.068, w: 6.0, phase: 2.4 },
            { side: 1, ox: 0.792, oy: 0.826, h: 0.054, w: 5.4, phase: 3.8 },
            { side: 1, ox: 0.884, oy: 0.814, h: 0.060, w: 5.6, phase: 5.2 }
        ];

        // 7 jemných volumetrických paprsků procházejících vitráží (bez přepalů)
        s.shafts = [
            { petal: 0, spread: 0.11, alpha: 0.075, tone: 0 },
            { petal: 1, spread: 0.16, alpha: 0.095, tone: 1 },
            { petal: 2, spread: 0.13, alpha: 0.070, tone: 2 },
            { petal: 3, spread: 0.18, alpha: 0.105, tone: 0 },
            { petal: 4, spread: 0.12, alpha: 0.065, tone: 1 },
            { petal: 5, spread: 0.15, alpha: 0.080, tone: 2 },
            { petal: 6, spread: 0.10, alpha: 0.055, tone: 0 }
        ];

        s.beamAngle = 0.42;
        s.beatPulse = 0;
        s.lastTime = undefined;
    },

    render(ctx, api) {
        const { width: w, height: h, time, dt, bands, colors, rgba, mixRgb, state: s, postProcess, journey } = api;
        const voice = bands.voiceNorm || 0;
        const presence = bands.speechPresence || 0;
        const bass = bands.bass || 0;
        const mids = bands.mids || 0;
        const highs = bands.highs || 0;
        const energy = Math.max(voice, bass * 0.78);

        const elapsed = s.lastTime === undefined ? (dt || 1 / 60) : Math.max(0, Math.min(0.1, time - s.lastTime));
        s.lastTime = time;

        // Plynulý dozvuk úderu / důrazu v řeči
        if (api.isBeat) s.beatPulse = Math.min(1, s.beatPulse + 0.65);
        s.beatPulse *= Math.pow(0.88, (dt || 1 / 60) * 60);

        // Geometrie rozety (škáluje se čistě na mobil, tablet, desktop i malý náhled)
        const minDim = Math.min(w, h);
        const roseX = w * 0.5;
        const roseY = h * 0.36;
        const roseR = minDim * 0.275;

        // Úhel dopadajících paprsků (pomalu putuje jako slunce; s postupem kapitoly se naklání)
        const journeyShift = journey !== null ? (journey - 0.5) * 0.32 : Math.sin(time * 0.11) * 0.18;
        const beamAngle = 0.36 + journeyShift;
        s.beamAngle = beamAngle;

        // Barevná triáda vitráže odvozená z aktivní palety (zlatá, safírová/primární, akcent)
        const glassGold = mixRgb(colors.sun, colors.accent, 0.35);
        const glassDeep = mixRgb(colors.skyMid, colors.c2, 0.48);
        const glassJewel = mixRgb(colors.c1, colors.skyBot, 0.42);
        const glassHighlight = mixRgb(colors.sun, [255, 248, 228], 0.45);
        const stoneDark = mixRgb(colors.land3, [10, 11, 20], 0.72);
        const stoneMid = mixRgb(colors.land2, [24, 24, 38], 0.68);
        const stoneWarm = mixRgb(colors.accent, [255, 198, 122], 0.5);

        // Aktualizace WebGL2 post-processingu (vyvážený bloom bez přepalu)
        if (postProcess) {
            postProcess.bloom = 0.25 + energy * 0.14 + s.beatPulse * 0.09;
            postProcess.sunRays = 0.16 + presence * 0.10 + voice * 0.08;
            postProcess.vignette = 0.46 - energy * 0.04;
            postProcess.lightPos[0] = roseX / Math.max(1, w);
            postProcess.lightPos[1] = roseY / Math.max(1, h);
        }

        // =====================================================================
        // 1. HLUBOKÉ POZADÍ CHRÁMOVÉ LODI + KLENUTÁ ŽEBRA
        // =====================================================================
        const bgGrad = ctx.createRadialGradient(roseX, roseY, roseR * 0.15, roseX, h * 0.52, Math.max(w, h) * 0.85);
        bgGrad.addColorStop(0, rgba(mixRgb(glassDeep, stoneMid, 0.55), 1));
        bgGrad.addColorStop(0.38, rgba(stoneMid, 1));
        bgGrad.addColorStop(0.75, rgba(stoneDark, 1));
        bgGrad.addColorStop(1, 'rgba(4, 5, 10, 1)');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, w, h);

        // Žebra gotické klenby sbíhající se nad rozetou
        ctx.save();
        ctx.strokeStyle = rgba(mixRgb(stoneWarm, stoneMid, 0.72), 0.22 + voice * 0.08);
        ctx.lineWidth = Math.max(1.5, minDim * 0.005);
        const ribAnchors = [-0.55, -0.32, -0.14, 0.14, 0.32, 0.55];
        for (const rx of ribAnchors) {
            ctx.beginPath();
            ctx.moveTo(w * (0.5 + rx), 0);
            ctx.quadraticCurveTo(w * (0.5 + rx * 0.52), h * 0.18, roseX + rx * roseR * 0.4, roseY - roseR * 1.15);
            ctx.stroke();
        }
        ctx.restore();

        // =====================================================================
        // 2. SPODNÍ GOTICKÁ LOMENÁ OKNA (3 LANCETY POD ROZETOU)
        // =====================================================================
        const lancetTopY = roseY + roseR * 1.08;
        const lancetBaseY = h * 0.86;
        const lancetH = Math.max(20, lancetBaseY - lancetTopY);
        const lancetW = roseR * 0.38;
        const lancetOffsets = [-roseR * 0.62, 0, roseR * 0.62];

        for (let i = 0; i < lancetOffsets.length; i++) {
            const lx = roseX + lancetOffsets[i];
            const isCenter = i === 1;
            const lw = isCenter ? lancetW * 1.12 : lancetW * 0.92;
            const topY = isCenter ? lancetTopY - lancetH * 0.07 : lancetTopY;
            const springY = topY + (lancetBaseY - topY) * 0.28;
            const lPulse = 0.58 + 0.25 * Math.sin(time * 0.9 + i * 1.7) + voice * 0.35;

            ctx.save();
            ctx.beginPath();
            tracePointedArch(ctx, lx, lancetBaseY, lw * 0.5, topY, springY);
            ctx.closePath();
            ctx.clip();

            const lg = ctx.createLinearGradient(lx, topY, lx, lancetBaseY);
            lg.addColorStop(0, rgba(glassGold, 0.62 * lPulse));
            lg.addColorStop(0.45, rgba(isCenter ? glassJewel : glassDeep, 0.55 * lPulse));
            lg.addColorStop(1, rgba(stoneDark, 0.9));
            ctx.fillStyle = lg;
            ctx.fillRect(lx - lw * 0.6, topY, lw * 1.2, lancetBaseY - topY);

            // Olověná mřížka v lancetových oknech
            ctx.strokeStyle = 'rgba(8, 9, 18, 0.72)';
            ctx.lineWidth = Math.max(1, minDim * 0.003);
            const rows = 6;
            for (let r = 1; r < rows; r++) {
                const ry = topY + ((lancetBaseY - topY) * r) / rows;
                ctx.beginPath();
                ctx.moveTo(lx - lw * 0.5, ry);
                ctx.lineTo(lx + lw * 0.5, ry);
                ctx.stroke();
            }
            ctx.beginPath();
            ctx.moveTo(lx, topY);
            ctx.lineTo(lx, lancetBaseY);
            ctx.stroke();
            ctx.restore();

            // Kamenný rám lancetového okna
            ctx.strokeStyle = rgba(stoneDark, 0.95);
            ctx.lineWidth = Math.max(2.5, minDim * 0.008);
            ctx.beginPath();
            tracePointedArch(ctx, lx, lancetBaseY, lw * 0.5, topY, springY);
            ctx.stroke();
        }

        // =====================================================================
        // 3. ZÁŘÍCÍ VITRÁŽOVÁ ROZETA (DYNAMICKÉ SKLO + PŘEDKRESLENÁ KRUŽBA)
        // =====================================================================
        // Vnější světelná korona kolem rozety
        const outerAura = ctx.createRadialGradient(roseX, roseY, roseR * 0.55, roseX, roseY, roseR * 1.75);
        outerAura.addColorStop(0, rgba(glassGold, 0.22 + energy * 0.14 + s.beatPulse * 0.08));
        outerAura.addColorStop(0.45, rgba(glassDeep, 0.12 + presence * 0.06));
        outerAura.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = outerAura;
        ctx.beginPath();
        ctx.arc(roseX, roseY, roseR * 1.75, 0, Math.PI * 2);
        ctx.fill();

        // Barevné sklo rozety (oříznuté do kruhu — syté drahokamové tóny bez přepalu)
        ctx.save();
        ctx.beginPath();
        ctx.arc(roseX, roseY, roseR * 0.97, 0, Math.PI * 2);
        ctx.clip();

        // Základní prosvícení skla
        const glassBase = ctx.createRadialGradient(roseX, roseY, roseR * 0.06, roseX, roseY, roseR);
        glassBase.addColorStop(0, rgba(glassGold, 0.88));
        glassBase.addColorStop(0.32, rgba(glassJewel, 0.84));
        glassBase.addColorStop(0.7, rgba(glassDeep, 0.88));
        glassBase.addColorStop(1, rgba(mixRgb(glassDeep, stoneDark, 0.45), 0.95));
        ctx.fillStyle = glassBase;
        ctx.fillRect(roseX - roseR, roseY - roseR, roseR * 2, roseR * 2);

        // 12 individuálně reagujících vitrážových segmentů (okvětních lístků)
        const step = (Math.PI * 2) / PETALS;
        for (let i = 0; i < PETALS; i++) {
            const a0 = i * step;
            const a1 = a0 + step;
            const am = a0 + step * 0.5;

            // Harmonická vlna obíhající kolem rozety podle hlasu a středů
            const wave = 0.5 + 0.5 * Math.sin(i * 1.05 - time * 1.35);
            const shimmer = 0.5 + 0.5 * Math.cos(i * 2.1 + time * 2.1);
            const petalGlow = 0.32 + wave * (0.24 + voice * 0.38) + mids * 0.18 + s.beatPulse * 0.14;

            const segColor = i % 3 === 0 ? glassGold : (i % 3 === 1 ? glassJewel : glassDeep);

            // Vnější segment (mezi R*0.56 a R*0.95)
            ctx.fillStyle = rgba(mixRgb(segColor, glassHighlight, Math.min(0.38, petalGlow * 0.3)), Math.min(0.92, 0.48 + petalGlow * 0.4));
            ctx.beginPath();
            ctx.arc(roseX, roseY, roseR * 0.96, a0, a1);
            ctx.arc(roseX, roseY, roseR * 0.56, a1, a0, true);
            ctx.closePath();
            ctx.fill();

            // Střední kruhový medailon — zářící drahokam
            const mx = roseX + Math.cos(am) * roseR * 0.69;
            const my = roseY + Math.sin(am) * roseR * 0.69;
            const medColor = i % 2 === 0 ? glassGold : glassJewel;
            ctx.fillStyle = rgba(mixRgb(medColor, glassHighlight, 0.35), Math.min(0.95, 0.44 + shimmer * 0.28 + highs * 0.3 + voice * 0.2));
            ctx.beginPath();
            ctx.arc(mx, my, roseR * 0.088, 0, Math.PI * 2);
            ctx.fill();

            // Vnitřní lomený lístek (mezi R*0.27 a R*0.56)
            const innerColor = i % 2 === 0 ? glassJewel : glassGold;
            ctx.fillStyle = rgba(mixRgb(innerColor, glassHighlight, 0.18 + voice * 0.25), Math.min(0.92, 0.55 + wave * 0.32));
            ctx.beginPath();
            ctx.arc(roseX, roseY, roseR * 0.56, a0, a1);
            ctx.arc(roseX, roseY, roseR * 0.27, a1, a0, true);
            ctx.closePath();
            ctx.fill();
        }

        // Centrální zářící sluneční jádro rozety
        const coreR = roseR * (0.27 + bass * 0.025 + s.beatPulse * 0.025);
        const coreGrad = ctx.createRadialGradient(roseX, roseY, 0, roseX, roseY, coreR);
        coreGrad.addColorStop(0, rgba(glassHighlight, 0.92));
        coreGrad.addColorStop(0.55, rgba(glassGold, 0.78));
        coreGrad.addColorStop(1, rgba(glassJewel, 0.15));
        ctx.fillStyle = coreGrad;
        ctx.beginPath();
        ctx.arc(roseX, roseY, coreR, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();

        // Překrytí předkreslenou kamennou kružbou rozety (1× drawImage)
        const tracerySize = roseR * (640 / (640 * 0.445));
        ctx.drawImage(
            s.roseTracery.canvas,
            roseX - tracerySize * 0.5,
            roseY - tracerySize * 0.5,
            tracerySize,
            tracerySize
        );

        // =====================================================================
        // 4. VOLUMETRICKÉ ŠIKMÉ PAPRSKY SVĚTLA PROCHÁZEJÍCÍ LODÍ
        // =====================================================================
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';

        const rayLen = Math.hypot(w, h) * 0.92;
        const dx = Math.sin(beamAngle);
        const dy = Math.cos(beamAngle);
        const px = dy;
        const py = -dx;

        for (let i = 0; i < s.shafts.length; i++) {
            const sh = s.shafts[i];
            const offsetNorm = (i / (s.shafts.length - 1) - 0.5) * 1.45;
            const sx = roseX + px * offsetNorm * roseR * 0.72;
            const sy = roseY + py * offsetNorm * roseR * 0.35;

            const sway = Math.sin(time * 0.45 + i * 1.1) * 0.03;
            const bdx = Math.sin(beamAngle + sway);
            const bdy = Math.cos(beamAngle + sway);
            const bpx = bdy;
            const bpy = -bdx;

            const startW = roseR * (0.14 + sh.spread * 0.35);
            const endW = roseR * (0.48 + sh.spread * 2.1);
            const ex = sx + bdx * rayLen;
            const ey = sy + bdy * rayLen;

            const toneCol = sh.tone === 0 ? glassGold : (sh.tone === 1 ? glassHighlight : glassJewel);
            const intensity = sh.alpha * (0.58 + presence * 0.36 + voice * 0.42 + s.beatPulse * 0.16)
                * (0.82 + 0.18 * Math.sin(time * 0.9 + i * 1.4));

            const rg = ctx.createLinearGradient(sx, sy, ex, ey);
            rg.addColorStop(0, rgba(toneCol, Math.min(0.45, intensity * 0.95)));
            rg.addColorStop(0.32, rgba(toneCol, Math.min(0.34, intensity * 0.62)));
            rg.addColorStop(0.75, rgba(toneCol, Math.min(0.14, intensity * 0.2)));
            rg.addColorStop(1, 'rgba(0, 0, 0, 0)');

            ctx.fillStyle = rg;
            ctx.beginPath();
            ctx.moveTo(sx - bpx * startW, sy - bpy * startW);
            ctx.lineTo(sx + bpx * startW, sy + bpy * startW);
            ctx.lineTo(ex + bpx * endW, ey + bpy * endW);
            ctx.lineTo(ex - bpx * endW, ey - bpy * endW);
            ctx.closePath();
            ctx.fill();
        }

        // Světelná kaluž barevné vitráže dopadající na podlahu chrámu
        const poolX = roseX + dx * (h * 0.64);
        const poolY = h * 0.93;
        const poolRX = roseR * 1.35;
        const poolRY = h * 0.085;
        const poolGrad = ctx.createRadialGradient(poolX, poolY, 4, poolX, poolY, poolRX);
        poolGrad.addColorStop(0, rgba(glassGold, 0.24 + voice * 0.16));
        poolGrad.addColorStop(0.5, rgba(glassJewel, 0.11 + presence * 0.06));
        poolGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.save();
        ctx.translate(poolX, poolY);
        ctx.scale(1, poolRY / Math.max(1, poolRX));
        ctx.fillStyle = poolGrad;
        ctx.beginPath();
        ctx.arc(0, 0, poolRX, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        ctx.restore();

        // =====================================================================
        // 5. STOUPAJÍCÍ PRAMENY KADIDLA (JEMNÝ PRŮSVITNÝ KOUŘ)
        // =====================================================================
        ctx.save();
        ctx.lineCap = 'round';
        for (const inc of s.incense) {
            const baseX = inc.baseX * w;
            const baseY = h * 0.94;
            const topY = h * 0.34;
            const segments = 14;
            const swayBoost = 1 + voice * 0.55 + mids * 0.35;

            ctx.beginPath();
            for (let j = 0; j <= segments; j++) {
                const t = j / segments;
                const y = baseY - (baseY - topY) * t;
                const drift = Math.sin(t * inc.freq * Math.PI - time * inc.speed + inc.phase)
                    * w * inc.amp * (0.25 + t * 1.15) * swayBoost;
                const x = baseX + drift + t * dx * w * 0.07;
                if (j === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            }

            const incGrad = ctx.createLinearGradient(baseX, baseY, baseX, topY);
            incGrad.addColorStop(0, 'rgba(220, 215, 235, 0)');
            incGrad.addColorStop(0.25, rgba(mixRgb(glassHighlight, [225, 220, 240], 0.6), 0.055 + presence * 0.03));
            incGrad.addColorStop(0.65, rgba(mixRgb(glassGold, [220, 225, 240], 0.55), 0.04 + voice * 0.025));
            incGrad.addColorStop(1, 'rgba(220, 215, 235, 0)');

            ctx.strokeStyle = incGrad;
            ctx.lineWidth = inc.width * (minDim / 720 + 0.45);
            ctx.stroke();
        }
        ctx.restore();

        // =====================================================================
        // 6. VÍŘÍCÍ ZLATÝ PRACH (ROZSVĚCUJE SE PŘI PRŮLETU PAPRSKEM)
        // =====================================================================
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (const d of s.dust) {
            d.x = (d.x + d.vx * elapsed * (0.65 + voice * 0.6) + 1) % 1;
            d.y = (d.y + d.vy * elapsed * (0.7 + presence * 0.4) + 1) % 1;

            const mx = d.x * w + Math.sin(time * 0.8 + d.phase) * 10;
            const my = d.y * h + Math.cos(time * 0.6 + d.phase) * 6;

            // Vzdálenost prachové částice od hlavního světelného kužele z rozety
            const relX = mx - roseX;
            const relY = my - roseY;
            const along = relX * dx + relY * dy;
            const perp = Math.abs(relX * px + relY * py);
            const coneHalfW = roseR * 0.82 + Math.max(0, along) * 0.28;
            const inBeam = along > -roseR * 0.5 ? Math.max(0, 1 - perp / Math.max(1, coneHalfW)) : 0;

            const tw = 0.4 + 0.6 * Math.abs(Math.sin(time * d.twinkle + d.phase));
            const alpha = (0.08 + inBeam * inBeam * (0.68 + voice * 0.32 + highs * 0.25)) * tw;
            if (alpha < 0.03) continue;

            const sz = d.size * (0.75 + inBeam * 0.65 + voice * 0.2) * (minDim / 900 + 0.55);
            ctx.globalAlpha = Math.min(1, alpha);
            ctx.drawImage(s.dustSprite.canvas, mx - sz * 0.5, my - sz * 0.5, sz, sz);
        }
        ctx.globalAlpha = 1;
        ctx.restore();

        // =====================================================================
        // 7. RÁMUJÍCÍ GOTICKÉ KAMENNÉ OBLOUKY A SLOUPY V POPŘEDÍ
        // =====================================================================
        const archHalfW = Math.min(w * 0.44, roseR * 2.05);
        const archTopY = Math.max(h * 0.02, roseY - roseR * 1.48);
        const archSpringY = roseY - roseR * 0.25;

        // Vnější tmavý kamenný rám (maska kolem lomeného oblouku)
        ctx.save();
        ctx.fillStyle = rgba(mixRgb(stoneDark, [6, 7, 13], 0.55), 0.96);
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        tracePointedArch(ctx, roseX, h + 10, archHalfW, archTopY, archSpringY);
        ctx.closePath();
        ctx.fill('evenodd');

        // Druhý stupňovaný vnitřní profil gotického oblouku (hloubka ostění)
        ctx.strokeStyle = rgba(stoneMid, 0.92);
        ctx.lineWidth = Math.max(8, minDim * 0.024);
        ctx.beginPath();
        tracePointedArch(ctx, roseX, h + 10, archHalfW, archTopY, archSpringY);
        ctx.stroke();

        // Teplý světelný lem na vnitřní hraně kamenného oblouku od vitráže a svící
        ctx.strokeStyle = rgba(stoneWarm, 0.22 + energy * 0.16 + s.beatPulse * 0.08);
        ctx.lineWidth = Math.max(1.8, minDim * 0.0045);
        ctx.beginPath();
        tracePointedArch(ctx, roseX, h + 10, archHalfW - minDim * 0.011, archTopY + minDim * 0.01, archSpringY);
        ctx.stroke();

        // Tmavá kamenná dlažba u spodního okraje
        const floorGrad = ctx.createLinearGradient(0, h * 0.86, 0, h);
        floorGrad.addColorStop(0, 'rgba(6, 7, 13, 0)');
        floorGrad.addColorStop(0.55, rgba(stoneDark, 0.82));
        floorGrad.addColorStop(1, 'rgba(4, 5, 10, 0.98)');
        ctx.fillStyle = floorGrad;
        ctx.fillRect(0, h * 0.86, w, h * 0.14);
        ctx.restore();

        // =====================================================================
        // 8. MIHOTAVÉ SVÍCE U PATY KAMENNÝCH SLOUPŮ
        // =====================================================================
        for (const cd of s.candles) {
            const cx = cd.ox * w;
            const baseY = cd.oy * h + cd.h * h;
            const ch = cd.h * h;
            const cw = Math.max(3, cd.w * (minDim / 760 + 0.35));
            const topY = baseY - ch;

            // Tělo voskové svíce s teplým prosvícením shora
            const waxGrad = ctx.createLinearGradient(cx, topY, cx, baseY);
            waxGrad.addColorStop(0, '#f3e3c2');
            waxGrad.addColorStop(0.3, '#c8a982');
            waxGrad.addColorStop(1, '#3a2d28');
            ctx.fillStyle = waxGrad;
            ctx.fillRect(cx - cw * 0.5, topY, cw, ch);

            // Organické mihotání plamene (zesiluje na basy a hlas)
            const flicker = Math.sin(time * 7.5 + cd.phase) * 0.5 + Math.cos(time * 13.2 + cd.phase * 1.7) * 0.5;
            const swayX = flicker * (1.2 + bass * 2.2);
            const flameH = Math.max(7, cw * (2.1 + flicker * 0.25 + bass * 0.45));
            const flameW = Math.max(2.5, cw * 0.62);
            const fx = cx + swayX * 0.45;
            const fy = topY - 2;

            // Měkká světelná aura (předkreslený sprite — jemná, aby nepřepálila svíce)
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            const glowR = flameH * (2.25 + bass * 0.55 + voice * 0.35 + flicker * 0.15);
            ctx.globalAlpha = 0.19 + bass * 0.1 + flicker * 0.03;
            ctx.drawImage(s.candleGlow.canvas, fx - glowR, fy - flameH * 0.5 - glowR, glowR * 2, glowR * 2);

            // Vnější zlatý plamen (kapka)
            ctx.globalAlpha = 0.95;
            ctx.fillStyle = '#ffb347';
            ctx.beginPath();
            ctx.moveTo(fx, fy - flameH);
            ctx.quadraticCurveTo(fx + flameW, fy - flameH * 0.35, fx, fy);
            ctx.quadraticCurveTo(fx - flameW, fy - flameH * 0.35, fx, fy - flameH);
            ctx.fill();

            // Bělostné jádro plamene
            ctx.fillStyle = '#fff9e6';
            ctx.beginPath();
            ctx.moveTo(fx, fy - flameH * 0.68);
            ctx.quadraticCurveTo(fx + flameW * 0.48, fy - flameH * 0.25, fx, fy - 1);
            ctx.quadraticCurveTo(fx - flameW * 0.48, fy - flameH * 0.25, fx, fy - flameH * 0.68);
            ctx.fill();
            ctx.restore();
        }
    },

    dispose(api) {
        const s = api.state;
        s.roseTracery?.dispose?.();
        s.dustSprite?.dispose?.();
        s.candleGlow?.dispose?.();
        s.roseTracery = null;
        s.dustSprite = null;
        s.candleGlow = null;
    }
};

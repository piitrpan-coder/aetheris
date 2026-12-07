/**
 * Alchymistická observatoř (Celestial Orrery) — Aetheris Scene Plugin API v2
 * Renesanční mosazné planetárium a soustředné kruhy astrolábu zavěšené pod
 * prosklenou kupolí observatoře. Obsahuje předkreslené ryté mosazné prstence
 * a ozubená kola, 3D nakloněné orbity s křišťálovými planetami, souhvězdí,
 * padající hvězdy a vyvážený zlatý WebGL2 post-processing.
 */

/** Předkreslený vnější rytý mosazný prstenec astrolábu (stupnice + 12 dělení). */
function buildOuterAstrolabeLayer(api) {
    const size = 640;
    const half = size * 0.5;
    const R = size * 0.44;
    const layer = api.createLayer(size, size);
    const c = layer.ctx;

    c.save();
    c.translate(half, half);

    // Tělo mosazného prstence (kovový gradient)
    const brassGrad = c.createLinearGradient(-R, -R, R, R);
    brassGrad.addColorStop(0, '#f3d285');
    brassGrad.addColorStop(0.28, '#b58438');
    brassGrad.addColorStop(0.55, '#e8c26d');
    brassGrad.addColorStop(0.82, '#7d5520');
    brassGrad.addColorStop(1, '#d9ad58');

    c.strokeStyle = brassGrad;
    c.lineWidth = R * 0.11;
    c.beginPath();
    c.arc(0, 0, R, 0, Math.PI * 2);
    c.stroke();

    // Tmavší ryté drážky po obou okrajích prstence
    c.strokeStyle = 'rgba(26, 16, 6, 0.72)';
    c.lineWidth = 2.2;
    c.beginPath();
    c.arc(0, 0, R + R * 0.052, 0, Math.PI * 2);
    c.stroke();
    c.beginPath();
    c.arc(0, 0, R - R * 0.052, 0, Math.PI * 2);
    c.stroke();

    // Jemný vnitřní lesk mosazi
    c.strokeStyle = 'rgba(255, 244, 204, 0.45)';
    c.lineWidth = 1.2;
    c.beginPath();
    c.arc(0, 0, R - R * 0.042, 0, Math.PI * 2);
    c.stroke();

    // 72 jemných dílků stupnice + 12 hlavních znaků zvěrokruhu
    for (let i = 0; i < 72; i++) {
        const a = (i / 72) * Math.PI * 2;
        const isMajor = i % 6 === 0;
        const isMid = i % 3 === 0;
        const rIn = R - R * (isMajor ? 0.05 : (isMid ? 0.036 : 0.022));
        const rOut = R + R * (isMajor ? 0.05 : (isMid ? 0.036 : 0.022));

        c.strokeStyle = isMajor ? 'rgba(24, 14, 4, 0.85)' : 'rgba(36, 22, 8, 0.52)';
        c.lineWidth = isMajor ? 2.4 : 1.1;
        c.beginPath();
        c.moveTo(Math.cos(a) * rIn, Math.sin(a) * rIn);
        c.lineTo(Math.cos(a) * rOut, Math.sin(a) * rOut);
        c.stroke();

        // Drobný rytý kroužek a hrot v každém z 12 hlavních bodů
        if (isMajor) {
            const mx = Math.cos(a + Math.PI / 12) * R;
            const my = Math.sin(a + Math.PI / 12) * R;
            c.strokeStyle = 'rgba(255, 240, 192, 0.65)';
            c.lineWidth = 1.4;
            c.beginPath();
            c.arc(mx, my, R * 0.018, 0, Math.PI * 2);
            c.stroke();
        }
    }

    // 4 orientační mosazné šipky směřující dovnitř (světové strany)
    c.fillStyle = '#e4bc68';
    for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        c.save();
        c.rotate(a);
        c.beginPath();
        c.moveTo(R - R * 0.052, -6);
        c.lineTo(R - R * 0.115, 0);
        c.lineTo(R - R * 0.052, 6);
        c.closePath();
        c.fill();
        c.restore();
    }

    c.restore();
    return layer;
}

/** Předkreslený vnitřní ozubený hodinový prstenec. */
function buildClockworkGearLayer(api) {
    const size = 440;
    const half = size * 0.5;
    const R = size * 0.39;
    const layer = api.createLayer(size, size);
    const c = layer.ctx;

    c.save();
    c.translate(half, half);

    const teeth = 48;
    const outerR = R + 9;
    const innerR = R - 11;

    // Ozubený obvod
    const metal = c.createLinearGradient(-R, -R, R, R);
    metal.addColorStop(0, '#d8ae5c');
    metal.addColorStop(0.5, '#8a6024');
    metal.addColorStop(1, '#ecc878');

    c.fillStyle = metal;
    c.beginPath();
    for (let i = 0; i < teeth; i++) {
        const a0 = (i / teeth) * Math.PI * 2;
        const a1 = ((i + 0.35) / teeth) * Math.PI * 2;
        const a2 = ((i + 0.5) / teeth) * Math.PI * 2;
        const a3 = ((i + 0.85) / teeth) * Math.PI * 2;
        if (i === 0) c.moveTo(Math.cos(a0) * R, Math.sin(a0) * R);
        else c.lineTo(Math.cos(a0) * R, Math.sin(a0) * R);
        c.lineTo(Math.cos(a1) * outerR, Math.sin(a1) * outerR);
        c.lineTo(Math.cos(a2) * outerR, Math.sin(a2) * outerR);
        c.lineTo(Math.cos(a3) * R, Math.sin(a3) * R);
    }
    c.closePath();
    // Vyříznutí vnitřku ozubeného věnce
    c.moveTo(innerR, 0);
    c.arc(0, 0, innerR, 0, Math.PI * 2, true);
    c.fill('evenodd');

    // Jemné prolamované paprsky (6 ramen)
    c.strokeStyle = 'rgba(214, 170, 88, 0.42)';
    c.lineWidth = 3.2;
    for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        c.beginPath();
        c.moveTo(Math.cos(a) * R * 0.28, Math.sin(a) * R * 0.28);
        c.lineTo(Math.cos(a) * innerR, Math.sin(a) * innerR);
        c.stroke();
    }

    // Vnitřní jemný kroužek
    c.strokeStyle = 'rgba(245, 214, 138, 0.55)';
    c.lineWidth = 2.0;
    c.beginPath();
    c.arc(0, 0, R * 0.62, 0, Math.PI * 2);
    c.stroke();

    c.restore();
    return layer;
}

/** Předkreslený hvězdný záblesk. */
function buildStarSprite(api) {
    const layer = api.createLayer(32, 32);
    const c = layer.ctx;
    const g = c.createRadialGradient(16, 16, 0.5, 16, 16, 14);
    g.addColorStop(0, 'rgba(255, 252, 240, 1)');
    g.addColorStop(0.3, 'rgba(186, 234, 255, 0.55)');
    g.addColorStop(1, 'rgba(120, 190, 255, 0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 32, 32);

    // Křížový paprsek hvězdy
    c.fillStyle = 'rgba(255, 255, 255, 0.85)';
    c.beginPath();
    c.moveTo(16, 5);
    c.lineTo(17.3, 14.7);
    c.lineTo(27, 16);
    c.lineTo(17.3, 17.3);
    c.lineTo(16, 27);
    c.lineTo(14.7, 17.3);
    c.lineTo(5, 16);
    c.lineTo(14.7, 14.7);
    c.closePath();
    c.fill();
    return layer;
}

export default {
    id: 'celestial-orrery',
    name: 'Alchymistická observatoř',
    icon: '🔭',
    category: 'animated',
    apiVersion: 2,
    renderer: '2d',
    opaque: true,
    postProcess: {
        bloom: 0.28,
        vignette: 0.42,
        grain: 0.028,
        saturation: 1.12,
        contrast: 1.06,
        grade: [1.03, 1.0, 0.98],
        sunRays: 0.16,
        lightPos: [0.5, 0.47]
    },

    init(api) {
        const s = api.state;
        s.outerRing = buildOuterAstrolabeLayer(api);
        s.gearRing = buildClockworkGearLayer(api);
        s.starSprite = buildStarSprite(api);

        // Hvězdy na noční obloze za kupolí
        s.stars = Array.from({ length: 78 }, () => ({
            x: Math.random(),
            y: Math.random() * 0.88,
            size: 5 + Math.random() * 12,
            phase: Math.random() * Math.PI * 2,
            speed: 0.9 + Math.random() * 1.8
        }));

        // 3 stylizovaná souhvězdí (normalizované souřadnice v rozích kupole)
        s.constellations = [
            {
                phase: 0.4,
                pts: [[0.10, 0.22], [0.16, 0.16], [0.23, 0.19], [0.27, 0.12], [0.19, 0.28]]
            },
            {
                phase: 2.3,
                pts: [[0.73, 0.14], [0.80, 0.19], [0.88, 0.15], [0.84, 0.26], [0.76, 0.29]]
            },
            {
                phase: 4.1,
                pts: [[0.14, 0.62], [0.21, 0.68], [0.17, 0.76], [0.26, 0.74]]
            }
        ];

        // 5 obíhajících křišťálových planet na 3D nakloněných drahách
        s.planets = [
            { rx: 0.34, ry: 0.14, tilt: -0.22, speed: 0.52, angle: 0.6, r: 0.028, kind: 0, hasRing: false, hasMoon: false },
            { rx: 0.50, ry: 0.21, tilt: 0.18, speed: 0.34, angle: 2.4, r: 0.042, kind: 1, hasRing: false, hasMoon: true },
            { rx: 0.67, ry: 0.27, tilt: -0.14, speed: 0.22, angle: 4.2, r: 0.052, kind: 2, hasRing: true, hasMoon: false },
            { rx: 0.84, ry: 0.33, tilt: 0.24, speed: 0.15, angle: 1.3, r: 0.036, kind: 0, hasRing: false, hasMoon: false },
            { rx: 1.00, ry: 0.39, tilt: -0.09, speed: 0.10, angle: 5.1, r: 0.044, kind: 1, hasRing: false, hasMoon: false }
        ];

        // Padající hvězdy za sklem kupole
        s.meteors = [
            { x: 0.2, y: 0.15, vx: 0.22, vy: 0.12, life: 0, cooldown: 2.5 },
            { x: 0.7, y: 0.12, vx: -0.24, vy: 0.14, life: 0, cooldown: 6.2 }
        ];

        s.outerAngle = 0;
        s.gearAngle = 0;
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

        if (api.isBeat) s.beatPulse = Math.min(1, s.beatPulse + 0.55);
        s.beatPulse *= Math.pow(0.88, (dt || 1 / 60) * 60);

        // Plynulé otáčení hodinových prstenců poháněné hlasem a časem
        const clockBoost = 1 + voice * 1.15 + mids * 0.45;
        s.outerAngle += elapsed * 0.055 * clockBoost;
        s.gearAngle -= elapsed * 0.11 * clockBoost;

        const minDim = Math.min(w, h);
        const cx = w * 0.5;
        const cy = h * 0.47;
        const orreryR = minDim * 0.36;

        // Paletové tóny: půlnoční mlhovina, starožitná mosaz, nebeský cyan
        const spaceTop = mixRgb(colors.skyTop, [6, 10, 26], 0.68);
        const spaceMid = mixRgb(colors.skyMid, [16, 26, 58], 0.62);
        const nebulaA = mixRgb(colors.c2, [48, 128, 210], 0.5);
        const nebulaB = mixRgb(colors.c1, [165, 92, 195], 0.55);
        const goldBright = mixRgb(colors.sun, [255, 232, 168], 0.55);
        const goldWarm = mixRgb(colors.accent, [238, 184, 92], 0.5);
        const cyanStar = mixRgb(colors.c2, [120, 232, 255], 0.55);

        if (postProcess) {
            postProcess.bloom = 0.24 + energy * 0.13 + s.beatPulse * 0.08;
            postProcess.sunRays = 0.14 + presence * 0.08 + voice * 0.06;
            postProcess.vignette = 0.44 - energy * 0.03;
            postProcess.lightPos[0] = cx / Math.max(1, w);
            postProcess.lightPos[1] = cy / Math.max(1, h);
        }

        // =====================================================================
        // 1. PŮLNOČNÍ OBLOHA A MLHOVINA ZA PROSKLENOU KUPOLÍ
        // =====================================================================
        const skyGrad = ctx.createRadialGradient(cx, cy * 0.9, orreryR * 0.1, cx, cy, Math.max(w, h) * 0.82);
        skyGrad.addColorStop(0, rgba(spaceMid, 1));
        skyGrad.addColorStop(0.52, rgba(spaceTop, 1));
        skyGrad.addColorStop(1, 'rgba(3, 5, 14, 1)');
        ctx.fillStyle = skyGrad;
        ctx.fillRect(0, 0, w, h);

        // Dva měkké oblaky vesmírné mlhoviny
        const drawNebula = (nx, ny, nr, col, a) => {
            const g = ctx.createRadialGradient(nx, ny, 4, nx, ny, nr);
            g.addColorStop(0, rgba(col, a));
            g.addColorStop(0.5, rgba(col, a * 0.35));
            g.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(nx, ny, nr, 0, Math.PI * 2);
            ctx.fill();
        };
        drawNebula(w * 0.26 + Math.sin(time * 0.12) * 20, h * 0.28, minDim * 0.45, nebulaA, 0.16 + presence * 0.06);
        drawNebula(w * 0.76 + Math.cos(time * 0.1) * 20, h * 0.34, minDim * 0.42, nebulaB, 0.13 + voice * 0.06);

        // =====================================================================
        // 2. HVĚZDY, SOUHVĚZDÍ A PADAJÍCÍ HVĚZDY
        // =====================================================================
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (const st of s.stars) {
            const tw = 0.35 + 0.65 * Math.abs(Math.sin(time * st.speed + st.phase));
            const sz = st.size * (0.85 + highs * 0.45);
            ctx.globalAlpha = (0.3 + highs * 0.25) * tw;
            ctx.drawImage(s.starSprite.canvas, st.x * w - sz * 0.5, st.y * h - sz * 0.5, sz, sz);
        }

        // Linky souhvězdí (ožívají na výšky a hlas)
        const constAlpha = 0.2 + highs * 0.32 + voice * 0.22;
        ctx.lineWidth = 1.1;
        for (const cs of s.constellations) {
            const pulse = 0.65 + 0.35 * Math.sin(time * 1.1 + cs.phase);
            ctx.strokeStyle = rgba(cyanStar, constAlpha * pulse);
            ctx.beginPath();
            cs.pts.forEach(([px, py], idx) => {
                if (idx === 0) ctx.moveTo(px * w, py * h);
                else ctx.lineTo(px * w, py * h);
            });
            ctx.stroke();

            for (const [px, py] of cs.pts) {
                const sz = 11 * (0.85 + highs * 0.4);
                ctx.globalAlpha = Math.min(1, (0.55 + highs * 0.35) * pulse);
                ctx.drawImage(s.starSprite.canvas, px * w - sz * 0.5, py * h - sz * 0.5, sz, sz);
            }
        }

        // Padající hvězdy
        for (const m of s.meteors) {
            if (m.life > 0) {
                m.life -= elapsed * 1.3;
                m.x += m.vx * elapsed;
                m.y += m.vy * elapsed;
                const a = Math.max(0, Math.sin(m.life * Math.PI));
                const mx = m.x * w;
                const my = m.y * h;
                const mg = ctx.createLinearGradient(mx, my, mx - m.vx * w * 0.22, my - m.vy * h * 0.22);
                mg.addColorStop(0, rgba([255, 252, 240], a * 0.85));
                mg.addColorStop(1, 'rgba(120, 220, 255, 0)');
                ctx.strokeStyle = mg;
                ctx.lineWidth = 1.8;
                ctx.beginPath();
                ctx.moveTo(mx, my);
                ctx.lineTo(mx - m.vx * w * 0.22, my - m.vy * h * 0.22);
                ctx.stroke();
            } else {
                m.cooldown -= elapsed * (1 + highs * 1.4);
                if (m.cooldown <= 0) {
                    m.life = 1;
                    m.cooldown = 5.5 + Math.random() * 6;
                    m.x = 0.15 + Math.random() * 0.7;
                    m.y = 0.06 + Math.random() * 0.22;
                    m.vx = (m.x < 0.5 ? 1 : -1) * (0.18 + Math.random() * 0.14);
                    m.vy = 0.09 + Math.random() * 0.08;
                }
            }
        }
        ctx.globalAlpha = 1;
        ctx.restore();

        // =====================================================================
        // 3. ŽEBRA PROSKLENÉ KUPOLÉ OBSERVATOŘE
        // =====================================================================
        ctx.save();
        ctx.strokeStyle = 'rgba(20, 24, 42, 0.78)';
        ctx.lineWidth = Math.max(2.5, minDim * 0.008);
        const ribOffsets = [-0.46, -0.26, 0.26, 0.46];
        for (const ro of ribOffsets) {
            ctx.beginPath();
            ctx.moveTo(cx, -10);
            ctx.quadraticCurveTo(cx + w * ro * 0.92, h * 0.36, cx + w * ro * 1.15, h + 10);
            ctx.stroke();
        }
        // Vodorovné prstence kupole
        ctx.strokeStyle = 'rgba(220, 185, 118, 0.10)';
        ctx.lineWidth = 1.4;
        for (const ry of [0.16, 0.42, 0.72]) {
            ctx.beginPath();
            ctx.moveTo(0, h * ry);
            ctx.quadraticCurveTo(cx, h * (ry - 0.055), w, h * ry);
            ctx.stroke();
        }
        // Svislá mosazná závěsná osa shora z kupole
        const axisGrad = ctx.createLinearGradient(cx - 4, 0, cx + 4, 0);
        axisGrad.addColorStop(0, '#5a3d16');
        axisGrad.addColorStop(0.5, '#e8c472');
        axisGrad.addColorStop(1, '#4a3010');
        ctx.fillStyle = axisGrad;
        ctx.fillRect(cx - 2.5, 0, 5, cy - orreryR * 0.96);
        ctx.restore();

        // =====================================================================
        // 4. OTÁČEJÍCÍ SE MOSAZNÉ PRSTENCE ASTROLÁBU A OZUBENÉ KOLO
        // =====================================================================
        // Vnější rytý prstenec (1× drawImage s rotací)
        const outerDrawSize = orreryR * 2.25;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(s.outerAngle);
        ctx.drawImage(s.outerRing.canvas, -outerDrawSize * 0.5, -outerDrawSize * 0.5, outerDrawSize, outerDrawSize);
        ctx.restore();

        // Vnitřní ozubený hodinový prstenec (protisměrná rotace)
        const gearDrawSize = orreryR * 1.42;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(s.gearAngle);
        ctx.globalAlpha = 0.88;
        ctx.drawImage(s.gearRing.canvas, -gearDrawSize * 0.5, -gearDrawSize * 0.5, gearDrawSize, gearDrawSize);
        ctx.restore();

        // Dva nakloněné 3D poledníkové prstence z mosazi
        ctx.save();
        ctx.translate(cx, cy);
        for (let i = 0; i < 2; i++) {
            const rot = (i === 0 ? 0.52 : -0.62) + Math.sin(time * 0.25 + i * 2) * 0.14;
            const squish = 0.34 + 0.12 * Math.cos(time * 0.3 + i * 1.8);
            ctx.save();
            ctx.rotate(rot);
            ctx.scale(1, squish);
            ctx.strokeStyle = rgba(goldWarm, 0.42 + voice * 0.16);
            ctx.lineWidth = Math.max(1.8, minDim * 0.0045);
            ctx.beginPath();
            ctx.arc(0, 0, orreryR * (0.92 - i * 0.14), 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
        }
        ctx.restore();

        // =====================================================================
        // 5. ORBITÁLNÍ DRÁHY A PLANETY (Z-ŘAZENÍ ZA A PŘED SLUNCEM)
        // =====================================================================
        // Aktualizace úhlů planet a výpočet 2D projekce
        const projected = [];
        for (const p of s.planets) {
            p.angle += elapsed * p.speed * clockBoost;
            const rx = orreryR * p.rx;
            const ry = orreryR * p.ry;
            const lx = Math.cos(p.angle) * rx;
            const ly = Math.sin(p.angle) * ry;
            const cosT = Math.cos(p.tilt);
            const sinT = Math.sin(p.tilt);
            const px = cx + lx * cosT - ly * sinT;
            const py = cy + lx * sinT + ly * cosT;
            const depth = Math.sin(p.angle); // <0 = za sluncem, >0 = před sluncem
            projected.push({ p, px, py, depth, rx, ry });
        }

        // Kresba jemných eliptických drah
        ctx.save();
        ctx.translate(cx, cy);
        for (const item of projected) {
            ctx.save();
            ctx.rotate(item.p.tilt);
            ctx.strokeStyle = rgba(goldBright, 0.18 + presence * 0.08);
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.ellipse(0, 0, item.rx, item.ry, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
        }
        ctx.restore();

        // Pomocná kresba křišťálové/smaltové planety
        const drawPlanet = (item) => {
            const { p, px, py, depth } = item;
            const scale = 0.84 + (depth + 1) * 0.16;
            const rad = orreryR * p.r * scale * (1 + bass * 0.06);
            const baseCol = p.kind === 0 ? cyanStar : (p.kind === 1 ? goldWarm : mixRgb(colors.c1, [224, 140, 178], 0.5));

            // Jemná světelná aura kolem planety
            ctx.save();
            ctx.globalCompositeOperation = 'lighter';
            const aura = ctx.createRadialGradient(px, py, rad * 0.2, px, py, rad * 2.4);
            aura.addColorStop(0, rgba(baseCol, 0.32 + voice * 0.15));
            aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = aura;
            ctx.beginPath();
            ctx.arc(px, py, rad * 2.4, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();

            // Tělo planety se směrovým osvětlením od centrálního slunce
            const toSunX = cx - px;
            const toSunY = cy - py;
            const dist = Math.hypot(toSunX, toSunY) || 1;
            const hlX = px + (toSunX / dist) * rad * 0.35;
            const hlY = py + (toSunY / dist) * rad * 0.35;

            const pg = ctx.createRadialGradient(hlX, hlY, rad * 0.1, px, py, rad);
            pg.addColorStop(0, rgba(mixRgb(baseCol, [255, 252, 238], 0.65), 1));
            pg.addColorStop(0.55, rgba(baseCol, 0.96));
            pg.addColorStop(1, rgba(mixRgb(baseCol, [12, 16, 36], 0.78), 1));
            ctx.fillStyle = pg;
            ctx.beginPath();
            ctx.arc(px, py, rad, 0, Math.PI * 2);
            ctx.fill();

            // Mosazný prstenec u vybrané planety
            if (p.hasRing) {
                ctx.save();
                ctx.translate(px, py);
                ctx.rotate(p.tilt - 0.35);
                ctx.strokeStyle = rgba(goldBright, 0.72);
                ctx.lineWidth = Math.max(1.5, rad * 0.16);
                ctx.beginPath();
                ctx.ellipse(0, 0, rad * 1.95, rad * 0.55, 0, 0, Math.PI * 2);
                ctx.stroke();
                ctx.restore();
            }

            // Drobný obíhající měsíc
            if (p.hasMoon) {
                const ma = time * 2.1 + p.angle;
                const mx = px + Math.cos(ma) * rad * 1.8;
                const my = py + Math.sin(ma) * rad * 0.85;
                ctx.fillStyle = rgba(goldBright, 0.9);
                ctx.beginPath();
                ctx.arc(mx, my, Math.max(2, rad * 0.24), 0, Math.PI * 2);
                ctx.fill();
            }
        };

        // Planety ZA sluncem
        for (const item of projected) {
            if (item.depth < 0) drawPlanet(item);
        }

        // =====================================================================
        // 6. CENTRÁLNÍ ZÁŘÍCÍ SLUNEČNÍ JÁDRO PLANETÁRIA
        // =====================================================================
        const sunR = orreryR * (0.145 + bass * 0.018 + s.beatPulse * 0.016);

        // Vnější měkká sluneční korona (vyvážená bez přepalu)
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const corona = ctx.createRadialGradient(cx, cy, sunR * 0.3, cx, cy, sunR * 3.4);
        corona.addColorStop(0, rgba(goldBright, 0.42 + energy * 0.16));
        corona.addColorStop(0.35, rgba(goldWarm, 0.18 + presence * 0.08));
        corona.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = corona;
        ctx.beginPath();
        ctx.arc(cx, cy, sunR * 3.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Samotná sluneční koule
        const sunGrad = ctx.createRadialGradient(cx - sunR * 0.22, cy - sunR * 0.22, sunR * 0.08, cx, cy, sunR);
        sunGrad.addColorStop(0, '#fffdf2');
        sunGrad.addColorStop(0.42, rgba(goldBright, 0.98));
        sunGrad.addColorStop(0.82, rgba(goldWarm, 0.96));
        sunGrad.addColorStop(1, '#a86518');
        ctx.fillStyle = sunGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, sunR, 0, Math.PI * 2);
        ctx.fill();

        // Jemný mosazný ekvatoriální kroužek přímo kolem slunce
        ctx.strokeStyle = 'rgba(255, 240, 190, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(cx, cy, sunR * 1.24, sunR * 0.38, -0.2, 0, Math.PI * 2);
        ctx.stroke();

        // Planety PŘED sluncem
        for (const item of projected) {
            if (item.depth >= 0) drawPlanet(item);
        }

        // =====================================================================
        // 7. TMAVÁ SILUETA ZÁBRADLÍ GALERIE OBSERVATOŘE V DOLNÍCH ROZÍCH
        // =====================================================================
        ctx.save();
        const railGrad = ctx.createLinearGradient(0, h * 0.85, 0, h);
        railGrad.addColorStop(0, 'rgba(6, 8, 18, 0)');
        railGrad.addColorStop(0.55, 'rgba(8, 10, 20, 0.72)');
        railGrad.addColorStop(1, 'rgba(4, 6, 12, 0.96)');
        ctx.fillStyle = railGrad;
        ctx.fillRect(0, h * 0.85, w, h * 0.15);

        // Jemná mosazná linka spodního oblouku galerie
        ctx.strokeStyle = rgba(goldWarm, 0.18 + voice * 0.08);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, h * 0.91);
        ctx.quadraticCurveTo(cx, h * 0.84, w, h * 0.91);
        ctx.stroke();
        ctx.restore();
    },

    dispose(api) {
        const s = api.state;
        s.outerRing?.dispose?.();
        s.gearRing?.dispose?.();
        s.starSprite?.dispose?.();
        s.outerRing = null;
        s.gearRing = null;
        s.starSprite = null;
    }
};

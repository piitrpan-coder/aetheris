export default {
    id: 'firefly-forest',
    name: 'Soumrak v lese',
    icon: '🌲',
    category: 'custom',
    opaque: true,

    init(api) {
        api.state.trees = Array.from({ length: 18 }, (_, i) => ({
            x: (i / 17) + (Math.random() - 0.5) * 0.04,
            h: 0.24 + Math.random() * 0.22,
            w: 0.03 + Math.random() * 0.025,
            layer: i % 2
        }));
        api.state.fireflies = Array.from({ length: 34 }, () => ({
            x: Math.random(),
            y: 0.35 + Math.random() * 0.55,
            phase: Math.random() * Math.PI * 2,
            speed: 0.6 + Math.random() * 1.1,
            size: 1.8 + Math.random() * 2.8
        }));
    },

    render(ctx, api) {
        const { width: w, height: h, time, colors, bands, rgba, mixRgb, state } = api;
        const energy = Math.max(bands.voiceNorm || 0, (bands.bass || 0) * 0.7);

        // Noční/podvečerní gradient lesa
        const sky = ctx.createLinearGradient(0, 0, 0, h);
        sky.addColorStop(0, rgba(colors.skyTop, 1));
        sky.addColorStop(0.55, rgba(colors.skyMid, 1));
        sky.addColorStop(1, rgba(colors.land3, 1));
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, w, h);

        // Měsíc za stromy
        const moonX = w * 0.76;
        const moonY = h * 0.24;
        const moonR = Math.min(w, h) * (0.065 + energy * 0.014);
        const halo = ctx.createRadialGradient(moonX, moonY, 0, moonX, moonY, moonR * 4.2);
        halo.addColorStop(0, rgba(colors.sun, 0.55));
        halo.addColorStop(0.45, rgba(colors.skyBot, 0.16));
        halo.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(moonX, moonY, moonR * 4.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = rgba(colors.sun, 0.94);
        ctx.beginPath();
        ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
        ctx.fill();

        // Vrstvy jehličnanů
        for (let layer = 0; layer < 2; layer++) {
            const col = layer === 0 ? mixRgb(colors.land1, colors.land2, 0.5) : colors.land3;
            ctx.fillStyle = rgba(col, layer === 0 ? 0.85 : 1);
            for (const t of state.trees) {
                if (t.layer !== layer) continue;
                const tx = t.x * w;
                const th = t.h * h * (layer === 0 ? 0.95 : 1.15);
                const tw = t.w * w;
                const sway = Math.sin(time * 1.1 + t.x * 8) * (2 + energy * 5);
                ctx.beginPath();
                ctx.moveTo(tx + sway, h - th);
                ctx.lineTo(tx - tw, h);
                ctx.lineTo(tx + tw, h);
                ctx.closePath();
                ctx.fill();
            }
        }

        // Světlušky tančící v rytmu hlasu
        for (const f of state.fireflies) {
            const fx = ((f.x + Math.sin(time * 0.45 + f.phase) * 0.04) % 1 + 1) % 1 * w;
            const fy = (f.y + Math.cos(time * 0.7 + f.phase) * 0.03) * h;
            const pulse = 0.25 + 0.75 * Math.abs(Math.sin(time * f.speed + f.phase));
            const alpha = Math.min(1, pulse * (0.45 + (bands.speechPresence || 0) * 0.7 + energy * 0.35));
            const r = f.size * (0.9 + energy * 0.5);

            ctx.fillStyle = rgba(colors.accent, alpha * 0.28);
            ctx.beginPath();
            ctx.arc(fx, fy, r * 2.8, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = rgba(colors.sun, alpha);
            ctx.beginPath();
            ctx.arc(fx, fy, r, 0, Math.PI * 2);
            ctx.fill();
        }
    }
};

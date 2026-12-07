/** Drobné pomůcky sdílené scénami Poutník a Světostrom. */
export const TAU = Math.PI * 2;
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

export function rng(seed) {
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6D2B79F5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function hashText(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return h >>> 0;
}

function hash(x, y) {
    let h = (x * 374761393 + y * 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function noise(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fbm(x, y, octaves = 5) {
    let sum = 0, amp = 0.5;
    for (let i = 0; i < octaves; i++) {
        sum += amp * noise(x, y);
        x = x * 2.03 + 11.3;
        y = y * 2.01 + 5.7;
        amp *= 0.5;
    }
    return sum;
}

/** Měkká záře jako předkreslený sprite. */
export function glowSprite(api, color, size = 128) {
    const layer = api.createLayer(size, size);
    const g = layer.ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, rgb(color, 1));
    g.addColorStop(0.35, rgb(color, 0.35));
    g.addColorStop(1, rgb(color, 0));
    layer.ctx.fillStyle = g;
    layer.ctx.fillRect(0, 0, size, size);
    return layer.canvas;
}

/** Bílá maska mraků, která navazuje vodorovně sama na sebe. */
export function cloudMask(api, seed, threshold, stretch, w = 360, h = 130) {
    const layer = api.createLayer(w, h);
    const image = layer.ctx.createImageData(w, h);
    const at = (x, y) => {
        const nx = x / 62, ny = y / 62 * stretch;
        const q = fbm(nx + seed, ny, 3);
        return fbm(nx + q * 1.8 + seed * 2, ny + q, 5);
    };
    for (let y = 0; y < h; y++) {
        const fy = y / h;
        const edge = smooth(0, 0.3, fy) * smooth(1, 0.65, fy);
        for (let x = 0; x < w; x++) {
            const t = x / w;
            const v = at(x, y) * (1 - t) + at(x - w, y) * t;
            const i = (y * w + x) * 4;
            image.data[i] = image.data[i + 1] = image.data[i + 2] = 255;
            image.data[i + 3] = 255 * edge * smooth(threshold, threshold + 0.28, v);
        }
    }
    layer.ctx.putImageData(image, 0, 0);
    return layer;
}

/** Přebarví masku do cílové vrstvy stejné velikosti. */
export function tint(target, mask, color) {
    const c = target.ctx;
    c.globalCompositeOperation = 'source-over';
    c.clearRect(0, 0, target.width, target.height);
    c.drawImage(mask.canvas, 0, 0);
    c.globalCompositeOperation = 'source-in';
    c.fillStyle = rgb(color, 1);
    c.fillRect(0, 0, target.width, target.height);
    c.globalCompositeOperation = 'source-over';
}

/** Vrstva přes celou obrazovku v rozlišení displeje; kreslí se do ní v CSS bodech. */
export function screenLayer(api) {
    const scale = Math.min(globalThis.devicePixelRatio || 1, 1.25);
    const layer = api.createLayer(api.width * scale, api.height * scale);
    layer.ctx.setTransform(scale, 0, 0, scale, 0, 0);
    return layer;
}

/** Dočasný titulek nahoře: objeví se při změně textu a po chvíli zmizí. */
export function titleCard(ctx, api, state, base, title, subtitle, key, { left = false, top = 0.14 } = {}) {
    if (state.cardKey !== key) {
        state.cardKey = key;
        state.cardAge = 0;
    }
    state.cardAge += api.dt;
    const alpha = smooth(0.2, 1.4, state.cardAge) * smooth(9, 7, state.cardAge);
    if (alpha <= 0) return;
    const { width: w, height: h } = api;
    const size = clamp(Math.min(w, h) * 0.032, 17, 26);
    ctx.save();
    ctx.globalAlpha = base * alpha;
    const x = left ? w * 0.035 : w / 2;
    ctx.textAlign = left ? 'left' : 'center';
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 10;
    ctx.fillStyle = '#fff1d8';
    ctx.font = `italic ${size}px Georgia, serif`;
    ctx.fillText(title, x, h * top);
    ctx.fillStyle = 'rgba(255,241,216,0.72)';
    ctx.font = `${size * 0.66}px Georgia, serif`;
    ctx.fillText(subtitle, x, h * top + size * 1.15);
    ctx.restore();
}

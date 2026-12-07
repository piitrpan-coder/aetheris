/**
 * Barevná paleta odvozená z obalu knihy: najde v obrázku převládající a doplňkový odstín
 * a postaví z nich paletu se stejnou skladbou jasů, jakou mají vestavěné.
 */
const HUE_BINS = 24;
const MIN_DISTANCE = 3;          // druhý odstín aspoň o 45° jinde
const SAMPLE_SIZE = 40;

function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h;
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    return [h * 60, s, l];
}

export function hslToRgb(h, s, l) {
    const a = s * Math.min(l, 1 - l);
    const f = n => {
        const k = (n + h / 30) % 12;
        return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
    };
    return [f(0), f(8), f(4)];
}

/** Hlavní a doplňkový odstín obrázku a jeho celková barevnost (0–1). `data` jsou RGBA bajty. */
export function dominantHues(data) {
    const bins = Array.from({ length: HUE_BINS }, () => ({ weight: 0, x: 0, y: 0 }));
    let total = 0;
    let colorful = 0;
    for (let i = 0; i + 3 < data.length; i += 4) {
        if (data[i + 3] < 128) continue;
        total++;
        const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);
        const weight = s * (1 - Math.abs(l - 0.5) * 1.8);
        if (weight < 0.08) continue;
        colorful += weight;
        const bin = bins[Math.floor(h / 360 * HUE_BINS) % HUE_BINS];
        bin.weight += weight;
        bin.x += Math.cos(h * Math.PI / 180) * weight;
        bin.y += Math.sin(h * Math.PI / 180) * weight;
    }
    const hueOf = bin => (Math.atan2(bin.y, bin.x) * 180 / Math.PI + 360) % 360;
    const strength = Math.min(1, colorful / Math.max(1, total) * 3);
    const ranked = bins.map((bin, index) => ({ ...bin, index })).sort((a, b) => b.weight - a.weight);
    const first = ranked[0];
    if (!first.weight) return { primary: 220, secondary: 35, strength: 0 };
    const second = ranked.find(bin => {
        const gap = Math.abs(bin.index - first.index);
        return Math.min(gap, HUE_BINS - gap) >= MIN_DISTANCE && bin.weight > first.weight * 0.12;
    });
    const primary = hueOf(first);
    return { primary, secondary: second ? hueOf(second) : (primary + 150) % 360, strength };
}

export function paletteFromPixels(data) {
    const { primary: p, secondary: s, strength } = dominantHues(data);
    const k = 0.3 + strength * 0.7;      // černobílý obal dá tlumené barvy
    const c = (h, sat, light) => hslToRgb(h, sat * k, light);
    return {
        name: 'Z obalu',
        skyTop: c(p, 0.55, 0.15), skyMid: c(p, 0.5, 0.32), skyBot: c(s, 0.75, 0.66),
        sun: c(s, 0.85, 0.89), land1: c(p, 0.34, 0.34), land2: c(p, 0.36, 0.23), land3: c(p, 0.42, 0.12),
        accent: c(s, 0.95, 0.7),
        bg: c(p, 0.5, 0.045), c1: c(p, 0.9, 0.63), c2: c(s, 0.9, 0.58), c3: c(s, 0.95, 0.82)
    };
}

export function paletteFromImage(url) {
    return new Promise(resolve => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
            try {
                const canvas = document.createElement('canvas');
                canvas.width = canvas.height = SAMPLE_SIZE;
                const ctx = canvas.getContext('2d', { willReadFrequently: true });
                ctx.drawImage(img, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
                resolve(paletteFromPixels(ctx.getImageData(0, 0, SAMPLE_SIZE, SAMPLE_SIZE).data));
            } catch (_) {
                resolve(null);
            }
        };
        img.onerror = () => resolve(null);
        img.src = url;
    });
}

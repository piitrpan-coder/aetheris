/**
 * Kurátorské palety aplikace i studia (ve studiu je tenhle soubor jen jako odkaz sem).
 * Každá má ilustrační barvy pro animované světy i neonové barvy pro klasiku.
 */
export const AETHERIS_PALETTES = [
    {
        name: 'Zlatá hodinka',
        swatch: 'linear-gradient(135deg, #22305c, #fcb976)',
        skyTop: [34, 48, 92], skyMid: [158, 92, 128], skyBot: [252, 185, 118],
        sun: [255, 240, 198], land1: [76, 86, 128], land2: [49, 57, 92], land3: [25, 30, 56],
        accent: [255, 214, 138],
        bg: [10, 8, 16], c1: [252, 185, 118], c2: [158, 92, 128], c3: [255, 240, 198]
    },
    {
        name: 'Ghibli louka',
        swatch: 'linear-gradient(135deg, #2d7dcd, #62b886)',
        skyTop: [45, 125, 205], skyMid: [118, 186, 232], skyBot: [212, 238, 245],
        sun: [255, 250, 224], land1: [98, 158, 148], land2: [62, 124, 96], land3: [34, 80, 62],
        accent: [250, 224, 130],
        bg: [4, 14, 16], c1: [118, 224, 178], c2: [56, 168, 220], c3: [250, 224, 130]
    },
    {
        name: 'Pastelový soumrak',
        swatch: 'linear-gradient(135deg, #60448a, #e488a2)',
        skyTop: [24, 24, 66], skyMid: [96, 68, 138], skyBot: [228, 136, 162],
        sun: [255, 218, 200], land1: [78, 62, 114], land2: [48, 40, 82], land3: [24, 22, 52],
        accent: [255, 194, 214],
        bg: [9, 6, 20], c1: [228, 136, 162], c2: [120, 96, 210], c3: [255, 218, 200]
    },
    {
        name: 'Korálový oceán',
        swatch: 'linear-gradient(135deg, #0c5c80, #ff8e76)',
        skyTop: [12, 92, 128], skyMid: [14, 62, 102], skyBot: [6, 26, 54],
        sun: [176, 246, 242], land1: [24, 96, 128], land2: [16, 62, 94], land3: [10, 34, 62],
        accent: [255, 142, 118],
        bg: [3, 10, 22], c1: [56, 220, 218], c2: [24, 112, 196], c3: [255, 142, 118]
    },
    {
        name: 'Aurora Borealis',
        swatch: 'linear-gradient(135deg, #00f5d4, #7b2cbf)',
        skyTop: [8, 18, 40], skyMid: [16, 66, 92], skyBot: [24, 136, 128],
        sun: [176, 255, 232], land1: [20, 56, 76], land2: [14, 38, 56], land3: [8, 22, 36],
        accent: [120, 245, 212],
        bg: [3, 6, 14], c1: [0, 245, 212], c2: [123, 44, 191], c3: [56, 189, 248]
    },
    {
        name: 'Kyberpunk Neon',
        swatch: 'linear-gradient(135deg, #ff007f, #00e5ff)',
        skyTop: [18, 8, 42], skyMid: [88, 20, 96], skyBot: [224, 52, 136],
        sun: [255, 210, 140], land1: [58, 22, 82], land2: [36, 14, 58], land3: [16, 8, 32],
        accent: [0, 229, 255],
        bg: [8, 3, 18], c1: [255, 0, 127], c2: [0, 229, 255], c3: [168, 85, 247]
    },
    {
        name: 'Tekuté zlato',
        swatch: 'linear-gradient(135deg, #ffd166, #d97706)',
        skyTop: [28, 20, 16], skyMid: [96, 58, 28], skyBot: [228, 158, 72],
        sun: [255, 242, 196], land1: [76, 48, 32], land2: [48, 30, 22], land3: [24, 16, 12],
        accent: [255, 209, 102],
        bg: [10, 7, 4], c1: [255, 209, 102], c2: [217, 119, 6], c3: [254, 243, 199]
    }
];

export function rgba(rgbArr, alpha = 1) {
    return `rgba(${Math.round(rgbArr[0])}, ${Math.round(rgbArr[1])}, ${Math.round(rgbArr[2])}, ${alpha})`;
}

export function mixRgb(a, b, t) {
    return [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t
    ];
}

export function lerpPalette(active, target, factor = 0.08) {
    const keys = ['skyTop', 'skyMid', 'skyBot', 'sun', 'land1', 'land2', 'land3', 'accent', 'bg', 'c1', 'c2', 'c3'];
    for (const k of keys) {
        for (let i = 0; i < 3; i++) {
            active[k][i] += (target[k][i] - active[k][i]) * factor;
        }
    }
}

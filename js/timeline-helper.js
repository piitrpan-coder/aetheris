/**
 * Aetheris Scene Plugin API v2 — Sdílený časový a sekvenční helper (api.timeline)
 * Navrženo bez per-frame alokací pro plynulých 60 fps na mobilních zařízeních.
 */

export function clamp(x, min = 0, max = 1) {
    return x < min ? min : (x > max ? max : x);
}

export function lerp(a, b, t) {
    return a + (b - a) * t;
}

export function smoothstep(edge0, edge1, x) {
    if (edge1 === edge0) return x < edge0 ? 0 : 1;
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
}

export function easeInOutCubic(t) {
    const x = clamp(t, 0, 1);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function easeOutBack(t) {
    const x = clamp(t, 0, 1);
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

const EASINGS = {
    linear: t => clamp(t, 0, 1),
    smoothstep: t => smoothstep(0, 1, t),
    easeInOutCubic,
    easeOutBack
};

export function createTimelineHelper() {
    // Znovupoužitelné scratch objekty pro nulové alokace při volání v render()
    const scratchValues = {};
    const scratchResult = {
        actIndex: 0,
        nextActIndex: 0,
        actName: '',
        localT: 0,
        blendT: 0,
        values: scratchValues
    };

    return {
        clamp,
        lerp,
        smoothstep,
        easeInOutCubic,
        easeOutBack,

        /**
         * Posune cyklický postup (0..1) s modulací podle mluveného slova (voiceNorm / speechPresence).
         */
        advance(currentProgress, dtSec = 1 / 60, options = {}) {
            const baseSpeed = options.baseSpeed ?? 0.022;
            const voiceBoost = options.voiceBoost ?? 0.028;
            const speechGate = options.speechGate ?? 0.35;
            const bands = options.bands;

            let speed = baseSpeed;
            if (bands) {
                const presence = clamp(bands.speechPresence ?? 0.5, 0, 1);
                const voice = clamp(bands.voiceNorm ?? 0, 0, 1.2);
                const gateMul = speechGate + (1 - speechGate) * presence;
                speed = baseSpeed * gateMul + voice * voiceBoost;
            }
            const next = (currentProgress + speed * dtSec) % 1;
            return next < 0 ? next + 1 : next;
        },

        /**
         * Vyhodnotí aktuální dějství a plynule interpoluje číselné i RGB [r,g,b] klíče
         * mezi aktuálním a následujícím dějstvím bez per-frame alokací.
         */
        act(cycleProgress, acts, outValues = null) {
            const count = Array.isArray(acts) ? acts.length : 0;
            const targetValues = outValues || scratchValues;

            if (count === 0) {
                scratchResult.actIndex = 0;
                scratchResult.nextActIndex = 0;
                scratchResult.actName = '';
                scratchResult.localT = 0;
                scratchResult.blendT = 0;
                scratchResult.values = targetValues;
                return scratchResult;
            }

            const p = ((cycleProgress % 1) + 1) % 1;
            let idx = 0;
            let localT = 0;

            if (typeof acts[0].start === 'number' && typeof acts[0].end === 'number') {
                for (let i = 0; i < count; i++) {
                    const a = acts[i];
                    if (p >= a.start && (p < a.end || i === count - 1)) {
                        idx = i;
                        const span = Math.max(1e-5, a.end - a.start);
                        localT = clamp((p - a.start) / span, 0, 1);
                        break;
                    }
                }
            } else {
                const scaled = p * count;
                idx = Math.min(count - 1, Math.floor(scaled));
                localT = scaled - idx;
            }

            const nextIdx = (idx + 1) % count;
            const currAct = acts[idx];
            const nextAct = acts[nextIdx];

            const easeName = currAct.easing || 'smoothstep';
            const easeFn = typeof easeName === 'function' ? easeName : (EASINGS[easeName] || EASINGS.smoothstep);
            const blendStart = typeof currAct.blendStart === 'number' ? currAct.blendStart : 0.65;
            const rawBlend = blendStart >= 1 ? 0 : clamp((localT - blendStart) / Math.max(1e-5, 1 - blendStart), 0, 1);
            const blendT = easeFn(rawBlend);

            const currVals = currAct.values || {};
            const nextVals = nextAct.values || {};

            for (const key in currVals) {
                const a = currVals[key];
                const b = key in nextVals ? nextVals[key] : a;

                if (typeof a === 'number' && typeof b === 'number') {
                    targetValues[key] = a + (b - a) * blendT;
                } else if (Array.isArray(a) && Array.isArray(b)) {
                    let dst = targetValues[key];
                    if (!Array.isArray(dst) || dst.length !== a.length) {
                        dst = new Array(a.length);
                        targetValues[key] = dst;
                    }
                    for (let k = 0; k < a.length; k++) {
                        dst[k] = a[k] + (b[k] - a[k]) * blendT;
                    }
                } else {
                    targetValues[key] = blendT < 0.5 ? a : b;
                }
            }

            scratchResult.actIndex = idx;
            scratchResult.nextActIndex = nextIdx;
            scratchResult.actName = currAct.name || '';
            scratchResult.localT = localT;
            scratchResult.blendT = blendT;
            scratchResult.values = targetValues;
            return scratchResult;
        }
    };
}

/**
 * Správce pluginových vizualizačních scén (vestavěných i uživatelsky importovaných).
 * Každá scéna je ES modul exportující `default` objekt s kontraktem:
 *   { id, name, icon, category, opaque, trailAlpha?, init?(api), render(ctx, api) }
 * Kód importovaných scén se v hlavní stránce nespouští; registr o nich drží jen kód a popis
 * a běh obstarává foreign-host.js v odděleném workeru.
 */
import { describeScene } from './foreign-host.js';

const CUSTOM_SCENES_KEY = 'aetheris_custom_scenes_v1';

export const EXAMPLE_SCENE_TEMPLATE = `export default {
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
`;

function slugifyId(text) {
    return String(text || 'custom-scene')
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48) || `scene-${Date.now()}`;
}

export class SceneRegistry {
    constructor({ onDisposeScene, describe = describeScene } = {}) {
        this.describe = describe;
        this.scenes = [];
        this.listeners = new Set();
        this.onDisposeScene = onDisposeScene || (() => {});
    }

    setDisposeHandler(fn) {
        this.onDisposeScene = fn || (() => {});
    }

    subscribe(fn) {
        this.listeners.add(fn);
        return () => this.listeners.delete(fn);
    }

    notify() {
        for (const fn of this.listeners) {
            try {
                fn(this.scenes);
            } catch (_) {}
        }
    }

    registerBuiltIn(sceneDef) {
        const normalized = this.normalizeScene(sceneDef, { isBuiltIn: true });
        const existingIdx = this.scenes.findIndex(s => s.id === normalized.id);
        if (existingIdx !== -1) {
            this.scenes[existingIdx] = normalized;
        } else {
            this.scenes.push(normalized);
        }
        this.notify();
        return normalized;
    }

    normalizeScene(sceneDef, { isBuiltIn = false } = {}) {
        if (!sceneDef || typeof sceneDef !== 'object' || typeof sceneDef.render !== 'function') {
            throw new Error('Scéna musí exportovat objekt s metodou render(ctx, api).');
        }
        const rawName = typeof sceneDef.name === 'string' && sceneDef.name.trim()
            ? sceneDef.name.trim()
            : 'Vlastní scéna';
        const rawId = typeof sceneDef.id === 'string' && sceneDef.id.trim()
            ? slugifyId(sceneDef.id)
            : slugifyId(rawName);

        const category = isBuiltIn
            ? (sceneDef.category === 'classic' ? 'classic' : 'animated')
            : 'custom';

        const renderer = sceneDef.renderer === 'webgl2' ? 'webgl2' : '2d';
        const postProcess = sceneDef.postProcess === true
            ? { bloom: 0.35, vignette: 0.28, grain: 0.03, saturation: 1.05, contrast: 1.03, grade: [1, 1, 1], sunRays: 0, lightPos: [0.5, 0.25] }
            : (sceneDef.postProcess && typeof sceneDef.postProcess === 'object'
                ? {
                    bloom: 0.35,
                    vignette: 0.28,
                    grain: 0.03,
                    saturation: 1.05,
                    contrast: 1.03,
                    grade: [1, 1, 1],
                    sunRays: 0,
                    lightPos: [0.5, 0.25],
                    ...structuredClone(sceneDef.postProcess)
                }
                : null);

        return {
            id: rawId,
            name: rawName,
            icon: typeof sceneDef.icon === 'string' && sceneDef.icon.trim() ? sceneDef.icon.trim() : '✨',
            category,
            apiVersion: sceneDef.apiVersion === 2 || renderer === 'webgl2' || Boolean(postProcess) || Boolean(sceneDef.assets) ? 2 : 1,
            renderer,
            assets: sceneDef.assets && typeof sceneDef.assets === 'object' ? { ...sceneDef.assets } : null,
            postProcess,
            opaque: sceneDef.opaque !== false,
            touch: sceneDef.touch === true,
            video: isBuiltIn && sceneDef.video ? sceneDef.video : null,     // jen vestavěné smyčky
            library: isBuiltIn && sceneDef.library === true,                // názvy knih jen vestavěným
            trailAlpha: Number.isFinite(sceneDef.trailAlpha) ? sceneDef.trailAlpha : 0.35,
            init: typeof sceneDef.init === 'function' ? sceneDef.init : null,
            render: sceneDef.render,
            renderFallback2D: typeof sceneDef.renderFallback2D === 'function' ? sceneDef.renderFallback2D : null,
            dispose: typeof sceneDef.dispose === 'function' ? sceneDef.dispose : null,
            isBuiltIn,
            code: '',
            state: {},
            _loadedAssets: {},
            _assetsState: sceneDef.assets && Object.keys(sceneDef.assets).length > 0 ? 'idle' : 'ready',
            _ownedLayers: [],
            _initialized: false,
            _failed: false
        };
    }

    /** Záznam o cizí scéně: žádné funkce, jen kód a ověřené údaje o ní. */
    foreignScene({ id, name, icon, opaque = true, trailAlpha = 0.35, renderer = '2d', touch = false }, code, error = '') {
        return {
            id,
            name,
            icon: icon || (error ? '⚠️' : '✨'),
            category: 'custom',
            foreign: true,
            isBuiltIn: false,
            renderer,
            opaque,
            trailAlpha,
            touch,
            video: null,
            library: false,
            code,
            error,
            _failed: Boolean(error)
        };
    }

    async compileSceneCode(code, filenameHint = '') {
        if (!code || !String(code).trim()) {
            throw new Error('Kód scény je prázdný.');
        }
        const meta = await this.describe(code);
        const fallbackName = filenameHint ? filenameHint.replace(/\.[^/.]+$/, '') : 'Vlastní scéna';
        const name = meta.name || fallbackName;
        return this.foreignScene({ ...meta, name, id: slugifyId(meta.id || name) }, code);
    }

    readSavedRecords() {
        try {
            const raw = localStorage.getItem(CUSTOM_SCENES_KEY);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
        } catch (_) {
            return [];
        }
    }

    writeSavedRecords(records) {
        try {
            localStorage.setItem(CUSTOM_SCENES_KEY, JSON.stringify(records));
        } catch (_) {}
    }

    async importFromCode(code, filenameHint = '') {
        const scene = await this.compileSceneCode(code, filenameHint);

        // Nesmí přepsat vestavěnou scénu stejným ID
        if (this.scenes.some(s => s.isBuiltIn && s.id === scene.id)) {
            scene.id = `${scene.id}-custom`;
        }

        const existingIdx = this.scenes.findIndex(s => !s.isBuiltIn && s.id === scene.id);
        let index;
        if (existingIdx !== -1) {
            this.onDisposeScene(this.scenes[existingIdx]);
            this.scenes[existingIdx] = scene;
            index = existingIdx;
        } else {
            this.scenes.push(scene);
            index = this.scenes.length - 1;
        }

        const saved = this.readSavedRecords().filter(r => r.id !== scene.id);
        saved.push({
            id: scene.id,
            name: scene.name,
            icon: scene.icon,
            category: 'custom',
            code,
            importedAt: Date.now()
        });
        this.writeSavedRecords(saved);

        this.notify();
        return { scene, index };
    }

    async loadSavedCustomScenes() {
        const saved = this.readSavedRecords().filter(rec => rec && rec.code);
        const loaded = await Promise.all(saved.map(async rec => {
            const name = String(rec.name || rec.id || 'Vlastní scéna');
            try {
                const scene = await this.compileSceneCode(rec.code, name);
                scene.id = slugifyId(rec.id || scene.id);
                return scene;
            } catch (err) {
                console.warn(`Vlastní scéna "${name}" se nepodařila načíst:`, err);
                // Zůstane v seznamu, aby bylo vidět proč neběží a šla smazat
                return this.foreignScene({ id: slugifyId(rec.id || name), name }, rec.code, err?.message || 'neznámá chyba');
            }
        }));
        for (const scene of loaded) {
            const existingIdx = this.scenes.findIndex(s => !s.isBuiltIn && s.id === scene.id);
            if (existingIdx !== -1) {
                this.scenes[existingIdx] = scene;
            } else {
                this.scenes.push(scene);
            }
        }
        this.notify();
    }

    removeCustomScene(id) {
        const before = this.scenes.length;
        for (const s of this.scenes) {
            if (!s.isBuiltIn && s.id === id) {
                this.onDisposeScene(s);
            }
        }
        this.scenes = this.scenes.filter(s => s.isBuiltIn || s.id !== id);
        const saved = this.readSavedRecords().filter(r => r.id !== id);
        this.writeSavedRecords(saved);
        if (this.scenes.length !== before) {
            this.notify();
        }
    }

    getAll() {
        return this.scenes;
    }

    getCustomScenes() {
        return this.scenes
            .map((scene, index) => ({ scene, index }))
            .filter(item => !item.scene.isBuiltIn);
    }

    getByIndex(index) {
        return this.scenes[index] || null;
    }

    getIndicesByGroup(group) {
        if (!group || group === 'all') {
            return this.scenes.map((_, idx) => idx);
        }
        const matched = this.scenes
            .map((s, idx) => (s.category === group ? idx : -1))
            .filter(idx => idx !== -1);
        return matched.length > 0 ? matched : this.scenes.map((_, idx) => idx);
    }
}

import { AETHERIS_PALETTES, rgba, mixRgb } from './palettes.js';
import { createTimelineHelper } from './timeline-helper.js';
import { WebGL2Runtime } from './webgl-helper.js';
import retroKingdomCinema from '../scenes/retro-kingdom-cinema.js';
import cathedralOfLight from '../scenes/cathedral-of-light.js';
import rainyNightTram from '../scenes/rainy-night-tram.js';
import celestialOrrery from '../scenes/celestial-orrery.js';
import bioluminescentForest from '../scenes/bioluminescent-forest.js';
import lanternRiver from '../scenes/lantern-river.js';
import wanderer from '../scenes/wanderer.js';
import worldTree from '../scenes/world-tree.js';
import eventHorizon from '../scenes/event-horizon.js';
import inkSmoke from '../scenes/ink-smoke.js';
import livingPainting from '../scenes/living-painting.js';
import lighthouse from '../scenes/lighthouse.js';
import bookUniverse from '../scenes/book-universe.js';
import { VideoLayer } from './video-layer.js';
import { ForeignScenes, foreignBook, sceneThumbnail } from './foreign-host.js';

// Referenční snímková frekvence: rychlost animací odpovídá zhruba tomu, co tablet běžně zvládal,
// ale už nezávisí na skutečném počtu snímků za sekundu.
const CALM_PACE = 0.45; // noční režim zpomalí veškerý pohyb
const REF_FPS = 45;
// Hladiny zvuku pro náhledy scén: jako uprostřed věty
const THUMB_BANDS = { subBass: 0.3, bass: 0.4, mids: 0.38, highs: 0.22, voice: 0.45, voiceNorm: 0.6, speechPresence: 0.7, overall: 0.35 };

/**
 * Generativní vizuální engine — Aetheris Scene Plugin API v2 (100% zpětně kompatibilní s v1)
 * Podporuje 2D Canvas, WebGL2 GLSL shadery, hybridní WebGL2 post-processing,
 * offscreen vrstvy (api.createLayer), přednačtené assety (api.assets) a časovou osu (api.timeline).
 */
export class VisualEngine {
    constructor(canvas, audioEngine, sceneRegistry, { glCanvas = null, onSceneError } = {}) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d', { alpha: false });
        this.audio = audioEngine;
        this.registry = sceneRegistry;
        this.onSceneError = onSceneError || (() => {});
        this.rgba = rgba;
        this.mixRgb = mixRgb;

        this.timeline = createTimelineHelper();
        this.videoLayer = null;     // vzniká, až když ji nějaká scéna potřebuje
        this.videoGlCanvas = glCanvas || canvas;
        this.videoState = null;
        this.foreign = null;        // běh cizích scén, vzniká s první z nich
        this.webgl = new WebGL2Runtime(glCanvas);
        this.glApi = this.webgl.available
            ? this.webgl.createSceneGlApi(() => this.getStandardGlUniforms())
            : null;

        this.width = 0;
        this.height = 0;
        this.dpr = 1;
        this.dprLimit = 1.5;

        this.currentScene = 0; // Výchozí: Krajina z okna vlaku
        this.previousScene = null;
        this.transitionProgress = 1.0;

        this.time = 0;
        this.dt = 1 / 60;
        this.frames = 1;     // délka posledního snímku v referenčních snímcích
        this.calm = false;
        this.dTime = 0;      // přírůstek this.time v posledním snímku
        this.frameId = 0;
        this.flows = new Map();
        this.lastFrameTime = performance.now();
        this.shockwaves = [];
        this.sparks = [];

        this.palettes = structuredClone(AETHERIS_PALETTES);
        this.targetPaletteIdx = 0;
        this.coverPalette = null;
        this.journeyTarget = null;  // postup v kapitole (0–1), když se scény mají proměňovat
        this.journey = null;
        this.dusk = 0;
        this.book = null;           // údaje o rozposlouchané knize pro scény
        this.pointer = null;        // prst předaný scéně s dotykem ({ x, y })
        this.library = null;        // knihy knihovny pro scénu Souhvězdí knih
        this.activeColors = structuredClone(this.palettes[0]);

        // Předpřipravené entity pro jednotlivé scény (bez alokací v render smyčce)
        this.particles = Array.from({ length: 210 }, () => this.createParticle());

        this.clouds = Array.from({ length: 9 }, (_, i) => ({
            x: (i / 9) * 1.3 - 0.15,
            y: 0.12 + (i % 4) * 0.08 + Math.random() * 0.03,
            scale: 0.7 + (i % 3) * 0.32,
            speed: 0.008 + (i % 4) * 0.004,
            opacity: 0.45 + (i % 3) * 0.18
        }));

        this.birds = Array.from({ length: 8 }, (_, i) => ({
            x: Math.random(),
            y: 0.18 + (i % 4) * 0.06,
            speed: 0.02 + Math.random() * 0.018,
            phase: Math.random() * Math.PI * 2,
            size: 5 + (i % 3) * 2.5
        }));

        this.fireflies = Array.from({ length: 28 }, () => ({
            x: Math.random(),
            y: 0.45 + Math.random() * 0.5,
            phase: Math.random() * Math.PI * 2,
            speed: 0.4 + Math.random() * 0.9,
            size: 1.5 + Math.random() * 2.2
        }));

        this.fishes = Array.from({ length: 16 }, (_, i) => ({
            x: Math.random(),
            y: 0.22 + Math.random() * 0.62,
            speed: (0.018 + Math.random() * 0.028) * (i % 3 === 0 ? -1 : 1),
            size: 8 + (i % 4) * 4.5,
            phase: Math.random() * Math.PI * 2,
            tint: i % 3
        }));

        this.bubbles = Array.from({ length: 36 }, () => ({
            x: Math.random(),
            y: Math.random(),
            speed: 0.04 + Math.random() * 0.08,
            size: 2 + Math.random() * 5,
            phase: Math.random() * Math.PI * 2
        }));

        this.jellyfish = [
            { x: 0.25, y: 0.36, size: 28, phase: 0.4 },
            { x: 0.72, y: 0.46, size: 22, phase: 2.3 },
            { x: 0.52, y: 0.27, size: 17, phase: 4.1 }
        ];

        this.stars = Array.from({ length: 85 }, () => ({
            x: Math.random(),
            y: Math.random() * 0.85,
            size: 0.8 + Math.random() * 2.0,
            phase: Math.random() * Math.PI * 2
        }));

        this.islands = [
            { x: 0.22, y: 0.48, w: 125, h: 48, phase: 0.2, hasWaterfall: true, trees: 3 },
            { x: 0.54, y: 0.37, w: 175, h: 66, phase: 1.9, hasWaterfall: true, trees: 5 },
            { x: 0.81, y: 0.55, w: 105, h: 40, phase: 3.7, hasWaterfall: false, trees: 2 }
        ];

        if (this.registry && typeof this.registry.setDisposeHandler === 'function') {
            this.registry.setDisposeHandler(scene => this.disposeScene(scene));
        }

        this.registerBuiltInScenes();
        this.resize();
        window.addEventListener('resize', () => this.resize());
    }

    registerBuiltInScenes() {
        if (!this.registry) return;
        const builtIns = [
            { id: 'train-landscape', name: 'Krajina z vlaku', icon: '🌅', category: 'animated', opaque: true, render: () => this.drawTrainLandscape() },
            { id: 'underwater-world', name: 'Podmořský svět', icon: '🐠', category: 'animated', opaque: true, render: () => this.drawUnderwaterWorld() },
            { id: 'paper-cosmos', name: 'Papírový vesmír', icon: '🪐', category: 'animated', opaque: true, render: () => this.drawPaperCosmos() },
            { id: 'floating-islands', name: 'Létající ostrovy', icon: '☁️', category: 'animated', opaque: true, render: () => this.drawFloatingIslands() },
            retroKingdomCinema,
            cathedralOfLight,
            rainyNightTram,
            celestialOrrery,
            bioluminescentForest,
            lanternRiver,
            wanderer,
            worldTree,
            eventHorizon,
            inkSmoke,
            livingPainting,
            lighthouse,
            bookUniverse,
            { id: 'nebula', name: 'Kosmická mlhovina', icon: '🌌', category: 'classic', opaque: false, trailAlpha: 0.22, render: () => this.drawNebula() },
            { id: 'harmonic-ribbons', name: 'Kapalné vlny', icon: '〰️', category: 'classic', opaque: false, trailAlpha: 0.35, render: () => this.drawHarmonicRibbons() },
            { id: 'kaleidoscope', name: 'Kaleidoskop', icon: '💠', category: 'classic', opaque: false, trailAlpha: 0.35, render: () => this.drawKaleidoscope() },
            { id: 'cyber-grid', name: 'Kyber krajina', icon: '🌐', category: 'classic', opaque: false, trailAlpha: 0.35, render: () => this.drawCyberGrid() },
            { id: 'organic-cell', name: 'Organická buňka', icon: '🫧', category: 'classic', opaque: false, trailAlpha: 0.35, render: () => this.drawOrganicCell() }
        ];
        builtIns.forEach(def => this.registry.registerBuiltIn(def));
    }

    getStandardGlUniforms() {
        const b = this.audio.bands;
        return {
            u_time: this.time,
            u_resolution: [this.canvas.width, this.canvas.height],
            u_voiceNorm: b.voiceNorm || 0,
            u_speechPresence: b.speechPresence || 0,
            u_bass: b.bass || 0,
            u_mids: b.mids || 0,
            u_highs: b.highs || 0,
            u_beat: this.audio.isBeat ? 1.0 : 0.0
        };
    }

    createOffscreenLayer(scene, w, h) {
        const width = Math.max(1, Math.floor(w));
        const height = Math.max(1, Math.floor(h));
        const offCanvas = typeof OffscreenCanvas !== 'undefined'
            ? new OffscreenCanvas(width, height)
            : Object.assign(document.createElement('canvas'), { width, height });
        const offCtx = offCanvas.getContext('2d');
        const layer = {
            canvas: offCanvas,
            ctx: offCtx,
            width,
            height,
            clear() {
                offCtx.clearRect(0, 0, width, height);
            },
            dispose() {
                offCanvas.width = 0;
                offCanvas.height = 0;
            }
        };
        if (scene && Array.isArray(scene._ownedLayers)) {
            scene._ownedLayers.push(layer);
        }
        return layer;
    }

    async loadSceneAssets(scene) {
        if (!scene || !scene.assets || scene._assetsState === 'loading' || scene._assetsState === 'ready') {
            return;
        }
        scene._assetsState = 'loading';
        const entries = Object.entries(scene.assets);

        try {
            await Promise.all(entries.map(async ([key, src]) => {
                const bitmap = await this.decodeImageAsset(src);
                if (scene.renderer === 'webgl2' && this.webgl.available) {
                    const tex = this.webgl.createTextureFromSource(bitmap);
                    if (typeof bitmap.close === 'function') bitmap.close();
                    scene._loadedAssets[key] = tex;
                } else {
                    scene._loadedAssets[key] = bitmap;
                }
            }));
            scene._assetsState = 'ready';
        } catch (err) {
            scene._assetsState = 'error';
            scene._failed = true;
            this.onSceneError(scene, new Error(`Chyba načítání assetu: ${err?.message || err}`));
        }
    }

    async decodeImageAsset(src) {
        if (typeof src === 'string' && src.startsWith('data:image/svg+xml')) {
            return new Promise((resolve, reject) => {
                const img = new Image();
                img.onload = () => resolve(img);
                img.onerror = () => reject(new Error('SVG obrázek nelze načíst'));
                img.src = src;
            });
        }
        const res = await fetch(src);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        if (typeof createImageBitmap === 'function') {
            return await createImageBitmap(blob);
        }
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(blob);
            const img = new Image();
            img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
            img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Obrázek nelze dekódovat')); };
            img.src = url;
        });
    }

    disposeScene(scene) {
        if (!scene) return;
        if (scene.foreign) {
            this.foreign?.dispose(scene);
            return;
        }
        try {
            if (typeof scene.dispose === 'function' && scene._initialized) {
                scene.dispose(this.getSceneApi(scene));
            }
        } catch (_) {}

        if (Array.isArray(scene._ownedLayers)) {
            for (const layer of scene._ownedLayers) {
                try { layer.dispose?.(); } catch (_) {}
            }
            scene._ownedLayers = [];
        }

        if (scene._loadedAssets) {
            for (const key in scene._loadedAssets) {
                const asset = scene._loadedAssets[key];
                if (asset && typeof asset.close === 'function') {
                    try { asset.close(); } catch (_) {}
                } else if (typeof WebGLTexture !== 'undefined' && asset instanceof WebGLTexture && this.webgl.gl) {
                    try { this.webgl.gl.deleteTexture(asset); } catch (_) {}
                }
            }
            scene._loadedAssets = {};
        }
        scene._initialized = false;
    }

    getSceneApi(scene) {
        return {
            apiVersion: 2,
            width: this.width,
            height: this.height,
            time: this.time,
            dt: this.dt,
            bands: this.audio.bands,
            dataArray: this.audio.dataArray,
            waveArray: this.audio.waveArray,
            sensitivity: this.audio.sensitivity,
            isPlaying: this.audio.isPlaying,
            isBeat: this.audio.isBeat,
            colors: this.activeColors,
            rgba: this.rgba,
            mixRgb: this.mixRgb,
            timeline: this.timeline,
            journey: this.journey,      // postup v kapitole 0–1, nebo null
            book: this.book,            // rozposlouchaná kniha, nebo null
            pointer: this.pointer,      // prst na obrazovce ({ x, y }), nebo null
            video: scene.video ? this.videoState : null,    // ovládání video smyček, v náhledu null
            library: scene.library ? this.library : null,   // knihy a statistiky pro Souhvězdí knih
            assets: scene._loadedAssets || {},
            postProcess: scene.postProcess || null,
            gl: this.glApi,
            createLayer: (w, h) => this.createOffscreenLayer(scene, w, h),
            state: scene.state
        };
    }

    setDprLimit(limit) {
        const parsed = Number(limit);
        if (!Number.isFinite(parsed) || parsed <= 0) return;
        this.dprLimit = parsed;
        this.resize();
    }

    resize() {
        // Limit DPR chrání GPU mobilních tabletů při zachování ostrosti
        this.dpr = Math.min(window.devicePixelRatio || 1, this.dprLimit);
        this.width = window.innerWidth;
        this.height = window.innerHeight;
        this.canvas.width = Math.floor(this.width * this.dpr);
        this.canvas.height = Math.floor(this.height * this.dpr);
        this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        this.webgl.resize(this.canvas.width, this.canvas.height);
    }

    createParticle() {
        const angle = Math.random() * Math.PI * 2;
        const radius = 20 + Math.random() * 450;
        return {
            angle,
            radius,
            z: Math.random() * 2 + 0.3,
            speed: (0.002 + Math.random() * 0.006) * (Math.random() > 0.5 ? 1 : -1),
            size: 1.2 + Math.random() * 2.8,
            colorKey: ['c1', 'c2', 'c3'][Math.floor(Math.random() * 3)]
        };
    }

    setScene(index) {
        const total = this.registry ? this.registry.getAll().length : 9;
        if (index < 0 || index >= total || index === this.currentScene) return;
        this.previousScene = this.currentScene;
        this.currentScene = index;
        this.transitionProgress = 0.0;
    }

    /** Reaguje zobrazená scéna na dotyk? */
    acceptsTouch() {
        return Boolean(this.registry?.getByIndex(this.currentScene)?.touch);
    }

    setPointer(point) {
        this.pointer = point;
    }

    /** Potřebuje zobrazená scéna seznam knih? */
    wantsLibrary() {
        return Boolean(this.registry?.getByIndex(this.currentScene)?.library);
    }

    setLibrary(books) {
        this.library = books;
    }

    setPalette(index) {
        this.targetPaletteIdx = index;
    }

    /** Paleta odvozená z obalu otevřené knihy; volí se jako `setPalette('cover')`. */
    setCoverPalette(palette) {
        this.coverPalette = palette;
        if (!palette && this.targetPaletteIdx === 'cover') this.targetPaletteIdx = 0;
    }

    /** Kde v kapitole posluchač je; null vypne proměny. */
    setJourney(progress) {
        this.journeyTarget = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : null;
    }

    /** Rozposlouchaná kniha (viz book-info.js), nebo null. */
    setBook(book) {
        this.book = book;
    }

    updateJourney() {
        if (this.journeyTarget === null) {
            this.journey = null;
        } else if (this.journey === null) {
            this.journey = this.journeyTarget;
        } else {
            // Přeskočení nebo nová kapitola se dožene plynule, ne skokem
            this.journey += (this.journeyTarget - this.journey) * (1 - Math.pow(0.98, this.frames));
        }
        const t = this.journey === null ? 0 : Math.min(1, Math.max(0, (this.journey - 0.5) / 0.45));
        this.dusk = t * t * (3 - 2 * t);
    }

    /** Ke konci kapitoly se krajina stmívá do večera. */
    eveningPalette(palette) {
        if (!this.dusk) return palette;
        const night = [8, 10, 34];
        const out = { ...palette };
        for (const [key, amount] of [['skyTop', 0.6], ['skyMid', 0.55], ['skyBot', 0.4],
            ['land1', 0.4], ['land2', 0.35], ['land3', 0.3]]) {
            out[key] = this.mixRgb(palette[key], night, amount * this.dusk);
        }
        return out;
    }

    targetPalette() {
        return (this.targetPaletteIdx === 'cover' ? this.coverPalette : this.palettes[this.targetPaletteIdx])
            || this.palettes[0];
    }

    /**
     * Nakreslí náhled scény do malého plátna. Na chvíli přesměruje engine jinam a scénu pustí
     * v kopii, takže živá vizualizace o náhledu neví.
     */
    renderThumbnail(index, canvas) {
        const scene = this.registry?.getByIndex(index);
        if (!scene || scene._failed) return false;
        if (scene.foreign) return this.renderForeignThumbnail(scene, canvas);
        if (scene._assetsState === 'idle') this.loadSceneAssets(scene);
        if (scene._assetsState !== 'ready') return false;
        if (scene.renderer === 'webgl2' && !scene.renderFallback2D) return false;

        const keys = ['ctx', 'width', 'height', 'time', 'frames', 'dTime', 'frameId', 'flows',
            'shockwaves', 'sparks', 'particles', 'activeColors', 'journey', 'dusk', 'book', 'pointer', 'videoState', 'library'];
        const saved = Object.fromEntries(keys.map(key => [key, this[key]]));
        const liveBands = this.audio.bands;
        const copy = { ...scene, state: {}, _initialized: false, _ownedLayers: [] };
        try {
            this.ctx = canvas.getContext('2d');
            this.width = 640;
            this.height = 400;
            this.ctx.setTransform(canvas.width / this.width, 0, 0, canvas.height / this.height, 0, 0);
            this.time = 14;
            this.journey = null;
            this.book = null;
            this.pointer = null;
            this.videoState = null;
            this.library = null;
            this.dusk = 0;
            this.frames = 1;
            this.dTime = 0.03;
            this.flows = new Map();
            this.shockwaves = [{ radius: 90, alpha: 0.6, speed: 4 }];
            this.sparks = [];
            this.particles = this.particles.map(p => ({ ...p }));
            this.activeColors = structuredClone(this.targetPalette());
            this.audio.bands = { ...liveBands, ...THUMB_BANDS };

            this.ctx.fillStyle = this.rgba(scene.opaque ? this.activeColors.skyTop : this.activeColors.bg, 1);
            this.ctx.fillRect(0, 0, this.width, this.height);
            const api = this.getSceneApi(copy);
            copy.init?.(api);
            // Scény s doznívající stopou potřebují pár snímků, aby bylo co vidět
            const passes = scene.opaque ? 1 : 12;
            for (let i = 0; i < passes; i++) {
                this.frameId = -2 - i;
                this.time += this.dTime;
                if (!scene.opaque && i) {
                    this.ctx.fillStyle = this.rgba(this.activeColors.bg, scene.trailAlpha ?? 0.35);
                    this.ctx.fillRect(0, 0, this.width, this.height);
                }
                const frameApi = this.getSceneApi(copy);
                if (scene.renderer === 'webgl2') copy.renderFallback2D(this.ctx, frameApi);
                else copy.render(this.ctx, frameApi);
            }
            return true;
        } catch (_) {
            return false;
        } finally {
            for (const layer of copy._ownedLayers) layer.dispose?.();
            Object.assign(this, saved);
            this.audio.bands = liveBands;
        }
    }

    /** Co z běžícího snímku dostane cizí scéna. Knihovna a video jí nepatří. */
    foreignFrame(scene) {
        const { bands, dataArray, waveArray, sensitivity, isPlaying, isBeat } = this.audio;
        return {
            width: this.width,
            height: this.height,
            dpr: this.dpr,
            time: this.time,
            dt: this.dt,
            frames: this.frames,
            sensitivity,
            isPlaying,
            isBeat,
            bands: { ...bands },
            dataArray,
            waveArray,
            colors: this.activeColors,
            journey: this.journey,
            book: foreignBook(this.book),
            pointer: scene.touch ? this.pointer : null
        };
    }

    /** Náhled cizí scény vzniká v jejím workeru, takže přijde až za chvíli. */
    async renderForeignThumbnail(scene, canvas) {
        const frame = {
            ...this.foreignFrame(scene),
            width: 640,
            height: 400,
            dpr: canvas.width / 640,
            time: 14,
            dt: 0.03,
            frames: 1,
            bands: { ...this.audio.bands, ...THUMB_BANDS },
            colors: structuredClone(this.targetPalette()),
            journey: null,
            book: null,
            pointer: null
        };
        try {
            const bitmap = await sceneThumbnail(scene.code, frame, 12);
            canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            bitmap.close();
            return true;
        } catch (_) {
            return false;
        }
    }

    isSceneVisible(sceneIndex) {
        return (
            this.currentScene === sceneIndex ||
            (this.transitionProgress < 1.0 && this.previousScene === sceneIndex)
        );
    }

    lerpColor(curr, target, factor) {
        for (let i = 0; i < 3; i++) {
            curr[i] += (target[i] - curr[i]) * factor;
        }
    }

    updateColors() {
        const target = this.eveningPalette(this.targetPalette());
        const factor = 1 - Math.pow(1 - 0.045, this.frames);
        this.lerpColor(this.activeColors.skyTop, target.skyTop, factor);
        this.lerpColor(this.activeColors.skyMid, target.skyMid, factor);
        this.lerpColor(this.activeColors.skyBot, target.skyBot, factor);
        this.lerpColor(this.activeColors.sun, target.sun, factor);
        this.lerpColor(this.activeColors.land1, target.land1, factor);
        this.lerpColor(this.activeColors.land2, target.land2, factor);
        this.lerpColor(this.activeColors.land3, target.land3, factor);
        this.lerpColor(this.activeColors.accent, target.accent, factor);
        this.lerpColor(this.activeColors.bg, target.bg, factor);
        this.lerpColor(this.activeColors.c1, target.c1, factor);
        this.lerpColor(this.activeColors.c2, target.c2, factor);
        this.lerpColor(this.activeColors.c3, target.c3, factor);
    }

    isSceneIdVisible(id) {
        const curr = this.registry?.getByIndex(this.currentScene);
        if (curr && curr.id === id) return true;
        if (this.transitionProgress < 1.0 && this.previousScene !== null) {
            const prev = this.registry?.getByIndex(this.previousScene);
            if (prev && prev.id === id) return true;
        }
        return false;
    }

    render() {
        const now = performance.now();
        this.dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
        this.lastFrameTime = now;
        if (this.calm) this.dt *= CALM_PACE;
        this.frames = this.dt * REF_FPS;
        this.frameId++;

        this.audio.update();
        this.updateJourney();
        this.updateColors();

        const { subBass, highs, overall, voiceNorm } = this.audio.bands;
        this.dTime = (0.012 + overall * 0.018 + voiceNorm * 0.008) * this.frames;
        this.time += this.dTime;

        if (this.transitionProgress < 1.0) {
            this.transitionProgress = Math.min(1.0, this.transitionProgress + 0.025 * this.frames);
        }

        // Generovat tlakové vlny a jiskry jen pro aktivní klasické scény (prevence memory leaku)
        if (this.audio.isBeat && !this.calm) {
            if (this.isSceneIdVisible('nebula') && this.shockwaves.length < 18) {
                this.shockwaves.push({ radius: 10, alpha: 0.75, speed: 7 + subBass * 10 });
            }
            if (this.isSceneIdVisible('organic-cell') && this.sparks.length < 120) {
                for (let i = 0; i < 10; i++) {
                    const a = Math.random() * Math.PI * 2;
                    const spd = 2 + Math.random() * 6 * (1 + highs);
                    this.sparks.push({
                        x: this.width / 2,
                        y: this.height / 2,
                        vx: Math.cos(a) * spd,
                        vy: Math.sin(a) * spd,
                        life: 1.0
                    });
                }
            }
        }

        // Pokud byla aktivní vlastní scéna smazána, bezpečný návrat na výchozí scénu
        let activeScene = this.registry?.getByIndex(this.currentScene);
        if (!activeScene) {
            this.currentScene = 0;
            this.previousScene = null;
            this.transitionProgress = 1.0;
            activeScene = this.registry?.getByIndex(0);
        }

        const leaving = this.transitionProgress < 1.0 && this.previousScene !== null
            ? this.registry?.getByIndex(this.previousScene) : null;

        // Režim F: cizí scéna ve vlastní vrstvě
        if (activeScene?.foreign || leaving?.foreign) {
            this.drawForeignFrame(activeScene, leaving);
            return;
        }
        this.foreign?.hideExcept();

        // Režim V: scéna nad video smyčkami
        if (activeScene?.video || leaving?.video) {
            this.drawVideoFrame(activeScene, leaving);
            return;
        }
        this.videoLayer?.hide();

        // Režim A: Čistá WebGL2 shader scéna (`renderer: 'webgl2'`)
        if (activeScene && activeScene.renderer === 'webgl2' && this.webgl.available) {
            this.webgl.setVisible(true);
            this.drawWebGLScene(activeScene);
            return;
        }

        // Režim B / C: 2D Canvas scéna (volitelně s hybridním WebGL2 post-processingem)
        if (activeScene && !activeScene.opaque) {
            const trailAlpha = 1 - Math.pow(1 - Math.min(0.99, activeScene.trailAlpha ?? 0.35), this.frames);
            this.ctx.fillStyle = this.rgba(this.activeColors.bg, trailAlpha);
            this.ctx.fillRect(0, 0, this.width, this.height);
        } else {
            this.ctx.fillStyle = this.rgba(this.activeColors.skyTop, 1);
            this.ctx.fillRect(0, 0, this.width, this.height);
        }

        if (this.transitionProgress < 1.0 && this.previousScene !== null) {
            const prev = this.registry?.getByIndex(this.previousScene);
            if (prev && prev.renderer !== 'webgl2') {
                this.ctx.save();
                this.ctx.globalAlpha = 1.0 - this.transitionProgress;
                this.drawSceneByIndex(this.previousScene);
                this.ctx.restore();
            }
        }

        this.ctx.save();
        this.ctx.globalAlpha = this.transitionProgress;
        this.drawSceneByIndex(this.currentScene);
        this.ctx.restore();

        const usePost = Boolean(activeScene && activeScene.postProcess && this.webgl.available);
        if (usePost) {
            this.webgl.setVisible(true);
            this.webgl.renderPostProcess(this.canvas, this.time, activeScene.postProcess);
        } else {
            this.webgl.setVisible(false);
        }
    }

    /**
     * Scéna s videem se kreslí do vlastní vrstvy nad plátny, takže prolnutí s jinou scénou
     * obstará průhlednost celé vrstvy a druhá scéna se pod ní kreslí obvyklým způsobem.
     */
    drawVideoFrame(activeScene, leaving) {
        const entering = Boolean(activeScene?.video);
        const scene = entering ? activeScene : leaving;
        const other = entering ? leaving : activeScene;
        if (other && !other.video && other.renderer !== 'webgl2') {
            this.ctx.fillStyle = this.rgba(this.activeColors.skyTop, 1);
            this.ctx.fillRect(0, 0, this.width, this.height);
            this.drawSceneByIndex(entering ? this.previousScene : this.currentScene);
        }
        if (other?.postProcess && !other.video && this.webgl.available) {
            this.webgl.setVisible(true);
            this.webgl.renderPostProcess(this.canvas, this.time, other.postProcess);
        } else {
            this.webgl.setVisible(false);
        }

        this.videoLayer ||= new VideoLayer(this.videoGlCanvas);
        const opacity = entering ? this.transitionProgress : 1 - this.transitionProgress;
        const { ctx, state } = this.videoLayer.show(scene.video, opacity, this);
        const main = this.ctx;
        this.ctx = ctx;
        this.videoState = state;
        try {
            this.drawSceneByIndex(entering ? this.currentScene : this.previousScene);
        } finally {
            this.ctx = main;
        }
        this.videoLayer.apply();
    }

    /**
     * Vrstva cizí scény leží nad plátny aplikace. Druhá scéna prolnutí se pod ní kreslí naplno
     * a samotné prolnutí obstará průhlednost vrstvy.
     */
    drawForeignFrame(activeScene, leaving) {
        this.foreign ||= new ForeignScenes(this.videoGlCanvas, {
            onError: (scene, err) => this.onSceneError(scene, err)
        });
        const entering = Boolean(activeScene?.foreign);
        const other = entering ? leaving : activeScene;
        const under = other && !other.foreign ? other : null;
        const underIndex = entering ? this.previousScene : this.currentScene;

        if (under?.video) {
            this.videoLayer ||= new VideoLayer(this.videoGlCanvas);
            const { ctx, state } = this.videoLayer.show(under.video, 1, this);
            const main = this.ctx;
            this.ctx = ctx;
            this.videoState = state;
            try {
                this.drawSceneByIndex(underIndex);
            } finally {
                this.ctx = main;
            }
            this.videoLayer.apply();
            this.webgl.setVisible(false);
        } else {
            this.videoLayer?.hide();
            if (under?.renderer === 'webgl2' && this.webgl.available) {
                this.webgl.setVisible(true);
                this.drawWebGLScene(under);
            } else {
                this.ctx.fillStyle = this.rgba(this.activeColors.skyTop, 1);
                this.ctx.fillRect(0, 0, this.width, this.height);
                if (under) this.drawSceneByIndex(underIndex);
                if (under?.postProcess && this.webgl.available) {
                    this.webgl.setVisible(true);
                    this.webgl.renderPostProcess(this.canvas, this.time, under.postProcess);
                } else {
                    this.webgl.setVisible(false);
                }
            }
        }

        const shown = [];
        // Odcházející zespodu, přicházející navrch
        if (leaving?.foreign && !leaving._failed) {
            this.foreign.draw(leaving, this.foreignFrame(leaving), activeScene?.foreign ? 1 : 1 - this.transitionProgress);
            shown.push(leaving);
        }
        if (activeScene?.foreign && !activeScene._failed) {
            this.foreign.draw(activeScene, this.foreignFrame(activeScene), this.transitionProgress, true);
            shown.push(activeScene);
        }
        this.foreign.hideExcept(...shown);
    }

    drawWebGLScene(scene) {
        if (!scene || scene._failed) return;
        if (scene._assetsState === 'idle') {
            this.loadSceneAssets(scene);
            return;
        }
        if (scene._assetsState === 'loading') return;

        const api = this.getSceneApi(scene);
        try {
            if (scene.init && !scene._initialized) {
                scene._initialized = true;
                scene.init(api);
            }
            scene.render(this.webgl.gl, api);
        } catch (err) {
            scene._failed = true;
            this.onSceneError(scene, err);
        }
    }

    drawSceneByIndex(index) {
        const scene = this.registry?.getByIndex(index);
        if (!scene || scene._failed) return;

        if (scene._assetsState === 'idle') {
            this.loadSceneAssets(scene);
            return;
        }
        if (scene._assetsState === 'loading') return;

        const api = this.getSceneApi(scene);
        try {
            if (scene.init && !scene._initialized) {
                scene._initialized = true;
                scene.init(api);
            }
            if (scene.renderer === 'webgl2' && !this.webgl.available) {
                if (scene.renderFallback2D) {
                    scene.renderFallback2D(this.ctx, api);
                }
            } else {
                scene.render(this.ctx, api);
            }
        } catch (err) {
            scene._failed = true;
            this.ctx.globalCompositeOperation = 'source-over';
            this.onSceneError(scene, err);
        }
    }

    /**
     * Čas, který plyne rychleji podle zvuku. Zrychlení se přičítá po snímcích, takže změna
     * hlasitosti nikdy neposune už uraženou dráhu (na rozdíl od `time * (1 + energie)`).
     */
    flow(key, boost) {
        let f = this.flows.get(key);
        if (!f) {
            f = { value: this.time, frameId: -1 };
            this.flows.set(key, f);
        }
        if (f.frameId !== this.frameId) {
            f.value += this.dTime * (1 + boost);
            f.frameId = this.frameId;
        }
        return f.value;
    }

    // Pomocná funkce pro malovaný mrak (styl anime / ilustrace)
    drawPaintedCloud(cx, cy, scale, color, alpha) {
        const ctx = this.ctx;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(scale, scale);
        ctx.fillStyle = this.rgba(color, alpha);
        ctx.beginPath();
        for (const [x, y, r] of [[0, 0, 26], [-26, 6, 19], [28, 7, 21], [48, 12, 14], [-44, 12, 13]]) {
            ctx.moveTo(x + r, y);
            ctx.arc(x, y, r, 0, Math.PI * 2);
        }
        ctx.fill();
        ctx.restore();
    }

    // Pomocná funkce pro stylizovaný vrstvený hřeben hor
    drawMountainRidge(baseY, amp, freq, phase, scroll, color, points = 34) {
        const ctx = this.ctx;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(0, this.height);
        for (let i = 0; i <= points; i++) {
            const nx = i / points;
            const x = nx * this.width;
            const sx = nx * freq + scroll + phase;
            const y = baseY
                - Math.sin(sx) * amp
                - Math.cos(sx * 2.1 + phase) * (amp * 0.42)
                - Math.sin(sx * 4.3) * (amp * 0.14);
            ctx.lineTo(x, y);
        }
        ctx.lineTo(this.width, this.height);
        ctx.closePath();
        ctx.fill();
    }

    // ==========================================
    // SCÉNA 0: KRAJINA Z OKNA VLAKU (GHIBLI / LOFI ANIME)
    // ==========================================
    drawTrainLandscape() {
        const ctx = this.ctx;
        const w = this.width;
        const h = this.height;
        const { voiceNorm, speechPresence, bass, mids, highs } = this.audio.bands;
        const energy = Math.max(voiceNorm, bass * 0.8 + mids * 0.4);

        // 1. Vrstvené nebe
        const skyGrad = ctx.createLinearGradient(0, 0, 0, h * 0.68);
        skyGrad.addColorStop(0, this.rgba(this.activeColors.skyTop, 1));
        skyGrad.addColorStop(0.55, this.rgba(this.activeColors.skyMid, 1));
        skyGrad.addColorStop(1, this.rgba(this.activeColors.skyBot, 1));
        ctx.fillStyle = skyGrad;
        ctx.fillRect(0, 0, w, h);

        // 2. Jemné hvězdičky v horní části nebe
        for (let i = 0; i < 40; i++) {
            const s = this.stars[i];
            const twinkle = 0.25 + 0.35 * Math.sin(this.time * 1.5 + s.phase);
            ctx.fillStyle = this.rgba(this.activeColors.sun, twinkle * (0.45 + this.dusk * 0.9));
            ctx.beginPath();
            ctx.arc(s.x * w, s.y * h * 0.45, s.size * 0.85, 0, Math.PI * 2);
            ctx.fill();
        }

        // 3. Slunce / Měsíc s teplou aurou reagující na hlas a intonaci
        const day = this.journey;
        const sunX = day === null ? w * 0.72 : w * (0.1 + day * 0.8);
        const sunY = day === null
            ? h * 0.28 - Math.sin(this.time * 0.12) * h * 0.02
            : h * (0.5 - Math.sin(Math.PI * (0.1 + day * 0.82)) * 0.3);
        const sunR = Math.min(w, h) * (0.075 + energy * 0.018);

        const aura = ctx.createRadialGradient(sunX, sunY, sunR * 0.2, sunX, sunY, sunR * 4.4);
        aura.addColorStop(0, this.rgba(this.activeColors.sun, 0.52 + speechPresence * 0.16));
        aura.addColorStop(0.35, this.rgba(this.activeColors.skyBot, 0.22));
        aura.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(sunX, sunY, sunR * 4.4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = this.rgba(this.activeColors.sun, 0.96);
        ctx.beginPath();
        ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
        ctx.fill();

        // 4. Plující mraky
        const cloudCol = this.mixRgb(this.activeColors.sun, this.activeColors.skyBot, 0.35);
        for (const c of this.clouds) {
            const cx = ((c.x + this.time * c.speed) % 1.35 - 0.15) * w;
            const cy = c.y * h;
            this.drawPaintedCloud(cx, cy, c.scale * (w / 900 + 0.55), cloudCol, c.opacity);
        }

        // 5. Hejno stylizovaných ptáků
        ctx.strokeStyle = this.rgba(this.activeColors.land2, 0.65);
        ctx.lineWidth = 1.8;
        for (const b of this.birds) {
            const bx = ((b.x + this.time * b.speed) % 1.15 - 0.07) * w;
            const by = b.y * h + Math.sin(this.time * 1.4 + b.phase) * 8;
            const flap = Math.sin(this.flow('flapTrain', energy * 2.5 / 5.5) * 5.5 + b.phase) * b.size * 0.55;
            ctx.beginPath();
            ctx.moveTo(bx - b.size, by + flap);
            ctx.quadraticCurveTo(bx - b.size * 0.4, by - b.size * 0.35, bx, by);
            ctx.quadraticCurveTo(bx + b.size * 0.4, by - b.size * 0.35, bx + b.size, by + flap);
            ctx.stroke();
        }

        // 6. Vzdálené hory (pomalá paralaxa)
        this.drawMountainRidge(h * 0.56, h * (0.065 + energy * 0.015), 4.2, 0.4, this.time * 0.18, this.rgba(this.activeColors.land1, 0.92));

        // 7. Střední vrstva kopců
        this.drawMountainRidge(h * 0.65, h * (0.055 + mids * 0.018), 5.6, 2.1, this.time * 0.42, this.rgba(this.activeColors.land2, 0.96));

        // 8. Jezero / třpytivá hladina pod horami
        const lakeY = h * 0.66;
        const lakeH = h * 0.14;
        const lakeGrad = ctx.createLinearGradient(0, lakeY, 0, lakeY + lakeH);
        lakeGrad.addColorStop(0, this.rgba(this.activeColors.skyBot, 0.65));
        lakeGrad.addColorStop(1, this.rgba(this.activeColors.land1, 0.85));
        ctx.fillStyle = lakeGrad;
        ctx.fillRect(0, lakeY, w, lakeH);

        // Odraz slunce na hladině (vlnky poháněné hlasem)
        for (let r = 0; r < 10; r++) {
            const ry = lakeY + 6 + r * (lakeH / 10);
            const rw = sunR * (1.5 - r * 0.08) + Math.sin(this.time * 3 + r) * (6 + energy * 18);
            const rx = sunX - rw * 0.5 + Math.sin(this.time * 2 + r * 1.4) * 8;
            ctx.fillStyle = this.rgba(this.activeColors.sun, 0.42 - r * 0.032);
            ctx.fillRect(rx, ry, Math.max(8, rw), 2.5);
        }

        // 9. Blízký terén a míjející siluety stromů z okna vlaku
        this.drawMountainRidge(h * 0.81, h * 0.04, 7.0, 4.0, this.time * 1.05, this.rgba(this.activeColors.land3, 1));

        // Rychlejší siluety stromů a sloupů v popředí
        ctx.fillStyle = this.rgba(this.activeColors.land3, 1);
        ctx.fillRect(0, h * 0.86, w, h * 0.14);

        const treeSpacing = 140;
        const treeOffset = (this.time * 135) % treeSpacing;
        for (let x = -treeSpacing; x < w + treeSpacing; x += treeSpacing) {
            const tx = w - (x + treeOffset);
            const treeH = 54 + Math.sin(x * 0.1) * 18;
            const baseY = h * 0.87;
            ctx.beginPath();
            ctx.moveTo(tx, baseY - treeH);
            ctx.lineTo(tx - 24, baseY);
            ctx.lineTo(tx + 24, baseY);
            ctx.closePath();
            ctx.fill();
        }

        // Jemné světlušky / pyl v podvečerním vzduchu (ožívají při řeči)
        for (const f of this.fireflies) {
            const fx = ((f.x + Math.sin(this.time * 0.4 + f.phase) * 0.03 + this.time * 0.01) % 1) * w;
            const fy = (f.y + Math.cos(this.time * 0.6 + f.phase) * 0.02) * h;
            const glow = 0.25 + 0.55 * Math.abs(Math.sin(this.time * f.speed + f.phase)) * (0.4 + speechPresence * 0.8);
            ctx.fillStyle = this.rgba(this.activeColors.accent, glow);
            ctx.beginPath();
            ctx.arc(fx, fy, f.size * (0.85 + highs * 0.6), 0, Math.PI * 2);
            ctx.fill();
        }
    }

    /** Uprostřed kapitoly pomalu propluje v dálce velryba. */
    drawPassingWhale() {
        if (this.journey === null) return;
        const t = (this.journey - 0.28) / 0.44;
        if (t <= 0 || t >= 1) return;
        const ctx = this.ctx;
        const size = Math.min(this.width, this.height) * 0.2;
        const x = -size * 2 + t * (this.width + size * 4);
        const y = this.height * 0.34 + Math.sin(this.time * 0.5) * 12;
        const tail = Math.sin(this.time * 1.3) * size * 0.14;
        ctx.save();
        ctx.translate(x, y);
        ctx.fillStyle = this.rgba(this.activeColors.land3, 0.55);
        ctx.beginPath();
        ctx.moveTo(size * 1.2, 0);
        ctx.bezierCurveTo(size, -size * 0.55, -size * 0.2, -size * 0.45, -size * 1.1, -size * 0.06);
        ctx.lineTo(-size * 1.6, -size * 0.32 + tail);
        ctx.lineTo(-size * 1.45, tail * 0.5);
        ctx.lineTo(-size * 1.6, size * 0.28 + tail);
        ctx.lineTo(-size * 1.1, size * 0.08);
        ctx.bezierCurveTo(-size * 0.3, size * 0.42, size * 0.8, size * 0.45, size * 1.2, 0);
        ctx.fill();
        ctx.fillStyle = this.rgba(this.activeColors.sun, 0.7);
        ctx.beginPath();
        ctx.arc(size * 0.85, -size * 0.05, size * 0.035, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }

    // ==========================================
    // SCÉNA 1: STYLIZOVANÝ PODMOŘSKÝ SVĚT
    // ==========================================
    drawUnderwaterWorld() {
        const ctx = this.ctx;
        const w = this.width;
        const h = this.height;
        const { voiceNorm, speechPresence, bass, mids, highs } = this.audio.bands;
        const energy = Math.max(voiceNorm, bass * 0.7 + mids * 0.5);

        // 1. Hloubkový oceánský gradient (směs palety s akcentem hloubky)
        const topWater = this.mixRgb(this.activeColors.skyMid, [20, 155, 185], 0.45);
        const midWater = this.mixRgb(this.activeColors.land1, [12, 78, 128], 0.45);
        const deepWater = this.mixRgb(this.activeColors.land3, [5, 22, 48], 0.55);

        const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
        bgGrad.addColorStop(0, this.rgba(topWater, 1));
        bgGrad.addColorStop(0.5, this.rgba(midWater, 1));
        bgGrad.addColorStop(1, this.rgba(deepWater, 1));
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, w, h);

        // 2. Světelné sluneční paprsky shora (caustics)
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 6; i++) {
            const sway = Math.sin(this.time * 0.6 + i * 1.1) * 40;
            const rayX = w * (0.12 + i * 0.16) + sway;
            const rayW = 45 + (i % 3) * 26 + energy * 24;
            const rayGrad = ctx.createLinearGradient(rayX, 0, rayX + 120, h * 0.85);
            rayGrad.addColorStop(0, this.rgba(this.activeColors.sun, 0.14 + speechPresence * 0.08));
            rayGrad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = rayGrad;
            ctx.beginPath();
            ctx.moveTo(rayX - rayW * 0.4, 0);
            ctx.lineTo(rayX + rayW * 0.4, 0);
            ctx.lineTo(rayX + rayW * 1.5 + 90, h * 0.9);
            ctx.lineTo(rayX - rayW * 0.2 + 70, h * 0.9);
            ctx.closePath();
            ctx.fill();
        }
        ctx.restore();

        this.drawPassingWhale();

        // 3. Vzdálený korálový útes
        this.drawMountainRidge(h * 0.78, h * 0.07, 6.2, 1.3, this.time * 0.08, this.rgba(this.activeColors.land2, 0.78));

        // 4. Medúzy pulzující podle intonace hlasu
        for (const j of this.jellyfish) {
            const pulse = Math.sin(this.time * 2.2 + j.phase);
            const jx = j.x * w + Math.sin(this.time * 0.5 + j.phase) * 28;
            const jy = j.y * h + Math.cos(this.time * 0.7 + j.phase) * 22 - energy * 12;
            const r = j.size * (0.9 + pulse * 0.12 + energy * 0.18);

            // Chapadla
            ctx.strokeStyle = this.rgba(this.activeColors.accent, 0.45);
            ctx.lineWidth = 1.6;
            for (let t = -2; t <= 2; t++) {
                ctx.beginPath();
                ctx.moveTo(jx + t * (r * 0.28), jy + r * 0.15);
                const waveX = Math.sin(this.time * 3 + t + j.phase) * 10;
                ctx.quadraticCurveTo(jx + t * (r * 0.35) + waveX, jy + r * 1.1, jx + t * (r * 0.25) - waveX * 0.6, jy + r * 2.1);
                ctx.stroke();
            }

            // Zvon medúzy
            const jGrad = ctx.createRadialGradient(jx, jy - r * 0.2, 2, jx, jy, r);
            jGrad.addColorStop(0, this.rgba(this.activeColors.sun, 0.85));
            jGrad.addColorStop(1, this.rgba(this.activeColors.accent, 0.35));
            ctx.fillStyle = jGrad;
            ctx.beginPath();
            ctx.arc(jx, jy, r, Math.PI, 0);
            ctx.quadraticCurveTo(jx, jy + r * 0.25, jx - r, jy);
            ctx.fill();
        }

        // 5. Hejno stylizovaných rybek
        for (const f of this.fishes) {
            const dir = f.speed >= 0 ? 1 : -1;
            const fx = (((f.x + this.time * f.speed) % 1.2 + 1.2) % 1.2 - 0.1) * w;
            const fy = f.y * h + Math.sin(this.time * 2.4 + f.phase) * (10 + energy * 10);
            const fishCol = f.tint === 0 ? this.activeColors.accent : (f.tint === 1 ? this.activeColors.sun : this.activeColors.skyBot);

            ctx.save();
            ctx.translate(fx, fy);
            ctx.scale(dir, 1);
            ctx.fillStyle = this.rgba(fishCol, 0.85);

            // Tělo rybky
            ctx.beginPath();
            ctx.ellipse(0, 0, f.size, f.size * 0.48, 0, 0, Math.PI * 2);
            ctx.fill();

            // Ocasní ploutev
            const wag = Math.sin(this.flow('fishWag', energy * 4 / 7) * 7 + f.phase) * 3;
            ctx.beginPath();
            ctx.moveTo(-f.size * 0.8, 0);
            ctx.lineTo(-f.size * 1.45, -f.size * 0.45 + wag);
            ctx.lineTo(-f.size * 1.45, f.size * 0.45 + wag);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
        }

        // 6. Vlnící se mořské řasy v popředí
        const kelpCount = Math.max(8, Math.floor(w / 85));
        for (let k = 0; k < kelpCount; k++) {
            const kx = ((k + 0.5) / kelpCount) * w;
            const kelpH = h * (0.14 + (k % 3) * 0.06);
            const sway = Math.sin(this.time * 1.8 + k * 0.9) * (18 + energy * 24);
            ctx.strokeStyle = this.rgba(this.activeColors.land3, 0.92);
            ctx.lineWidth = 8 + (k % 2) * 4;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(kx, h);
            ctx.quadraticCurveTo(kx + sway * 0.6, h - kelpH * 0.55, kx + sway, h - kelpH);
            ctx.stroke();
        }

        // 7. Stoupající bublinky
        for (const b of this.bubbles) {
            const by = ((b.y - this.flow('bubbles', energy * 0.8) * b.speed) % 1 + 1) % 1 * h;
            const bx = b.x * w + Math.sin(this.time * 2.5 + b.phase) * 10;
            ctx.strokeStyle = this.rgba(this.activeColors.sun, 0.55 + highs * 0.3);
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(bx, by, b.size * (0.9 + energy * 0.25), 0, Math.PI * 2);
            ctx.stroke();
        }
    }

    // ==========================================
    // SCÉNA 2: PAPÍROVÝ VESMÍR (KURZGESAGT ILUSTRACE)
    // ==========================================
    drawPaperCosmos() {
        const ctx = this.ctx;
        const w = this.width;
        const h = this.height;
        const cx = w * 0.5;
        const cy = h * 0.48;
        const { voiceNorm, speechPresence, bass, mids, highs } = this.audio.bands;
        const energy = Math.max(voiceNorm, bass * 0.8 + mids * 0.4);

        // 1. Plnobarevné vrstvené kosmické pozadí
        const bgGrad = ctx.createLinearGradient(0, 0, w * 0.3, h);
        bgGrad.addColorStop(0, this.rgba(this.activeColors.skyTop, 1));
        bgGrad.addColorStop(0.6, this.rgba(this.activeColors.skyMid, 1));
        bgGrad.addColorStop(1, this.rgba(this.activeColors.land2, 1));
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, w, h);

        // 2. Papírové vystřižené atmosférické kruhy kolem středu
        const maxR = Math.min(w, h) * 0.48;
        const haloLayers = [1.45, 1.15, 0.86];
        haloLayers.forEach((mult, idx) => {
            const r = maxR * mult * (0.95 + energy * 0.06);
            ctx.fillStyle = this.rgba(idx === 0 ? this.activeColors.land1 : this.activeColors.skyBot, 0.14 + idx * 0.06);
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.fill();
        });

        // 3. Stylizované hvězdičky a jiskřičky
        for (const s of this.stars) {
            const pulse = 0.4 + 0.6 * Math.abs(Math.sin(this.time * 1.4 + s.phase));
            ctx.fillStyle = this.rgba(this.activeColors.sun, pulse * 0.8);
            ctx.beginPath();
            ctx.arc(s.x * w, s.y * h * 1.1, s.size * (0.8 + highs * 0.5), 0, Math.PI * 2);
            ctx.fill();
        }

        // 4. Malá vzdálená planeta vlevo nahoře
        const smallX = w * 0.22;
        const smallY = h * 0.25 + Math.sin(this.time * 0.8) * 10;
        const smallR = Math.min(w, h) * 0.055;
        ctx.fillStyle = this.rgba(this.activeColors.accent, 0.95);
        ctx.beginPath();
        ctx.arc(smallX, smallY, smallR, 0, Math.PI * 2);
        ctx.fill();

        // 5. Hlavní ilustrovaná planeta se stínem a prstencem
        const planetR = Math.min(w, h) * (0.165 + energy * 0.02);

        // Zadní polovina prstence
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(-0.32);
        ctx.strokeStyle = this.rgba(this.activeColors.sun, 0.72);
        ctx.lineWidth = planetR * 0.16;
        ctx.beginPath();
        ctx.ellipse(0, 0, planetR * 1.85, planetR * 0.48, 0, Math.PI, Math.PI * 2);
        ctx.stroke();
        ctx.restore();

        // Tělo planety s výraznými ilustračními pásy (clip)
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, planetR, 0, Math.PI * 2);
        ctx.clip();

        const planetGrad = ctx.createLinearGradient(cx - planetR, cy - planetR, cx + planetR, cy + planetR);
        planetGrad.addColorStop(0, this.rgba(this.activeColors.skyBot, 1));
        planetGrad.addColorStop(0.55, this.rgba(this.activeColors.accent, 1));
        planetGrad.addColorStop(1, this.rgba(this.activeColors.land2, 1));
        ctx.fillStyle = planetGrad;
        ctx.fillRect(cx - planetR, cy - planetR, planetR * 2, planetR * 2);

        // Ilustrační mrakové pásy na planetě
        ctx.fillStyle = this.rgba(this.activeColors.sun, 0.35 + speechPresence * 0.15);
        for (let b = -2; b <= 2; b++) {
            const by = cy + b * planetR * 0.32;
            const shift = Math.sin(this.time * 0.9 + b) * planetR * 0.25;
            ctx.beginPath();
            ctx.roundRect(cx - planetR * 0.7 + shift, by, planetR * 1.15, planetR * 0.14, planetR * 0.07);
            ctx.fill();
        }

        // Plochý ilustrační stín na pravé dolní straně planety
        ctx.fillStyle = this.rgba(this.activeColors.land3, 0.36);
        ctx.beginPath();
        ctx.arc(cx + planetR * 0.38, cy + planetR * 0.32, planetR * 1.02, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Přední polovina prstence
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(-0.32);
        ctx.strokeStyle = this.rgba(this.activeColors.sun, 0.92);
        ctx.lineWidth = planetR * 0.16;
        ctx.beginPath();
        ctx.ellipse(0, 0, planetR * 1.85, planetR * 0.48, 0, 0, Math.PI);
        ctx.stroke();

        ctx.strokeStyle = this.rgba(this.activeColors.skyBot, 0.75);
        ctx.lineWidth = planetR * 0.05;
        ctx.beginPath();
        ctx.ellipse(0, 0, planetR * 2.1, planetR * 0.55, 0, 0, Math.PI);
        ctx.stroke();
        ctx.restore();

        // 6. Obíhající měsíc
        const moonOrbit = this.time * 0.65;
        const moonX = cx + Math.cos(moonOrbit) * planetR * 2.25;
        const moonY = cy + Math.sin(moonOrbit) * planetR * 0.85;
        ctx.fillStyle = this.rgba(this.activeColors.sun, 0.95);
        ctx.beginPath();
        ctx.arc(moonX, moonY, planetR * 0.18, 0, Math.PI * 2);
        ctx.fill();

        this.drawTravellingRocket();

        // 7. Vrstvené papírové mraky / mlhovina u spodního okraje
        this.drawMountainRidge(h * 0.89, h * 0.05, 4.5, 0.7, this.time * 0.2, this.rgba(this.activeColors.land1, 0.9));
        this.drawMountainRidge(h * 0.94, h * 0.04, 6.0, 2.5, this.time * 0.35, this.rgba(this.activeColors.land3, 0.98));
    }

    /** Raketa letí obloukem přes oblohu: kde je, tak daleko je kapitola. */
    drawTravellingRocket() {
        if (this.journey === null) return;
        const ctx = this.ctx;
        const at = t => [this.width * (0.06 + t * 0.88), this.height * (0.4 - Math.sin(Math.PI * t) * 0.26)];
        const [x, y] = at(this.journey);
        const [nx, ny] = at(this.journey + 0.01);
        const size = Math.min(this.width, this.height) * 0.025;

        ctx.fillStyle = this.rgba(this.activeColors.sun, 0.35);
        for (let t = 0; t < this.journey; t += 0.025) {
            const [px, py] = at(t);
            ctx.beginPath();
            ctx.arc(px, py, 1.8, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.atan2(ny - y, nx - x));
        ctx.fillStyle = this.rgba(this.activeColors.accent, 0.9);
        ctx.beginPath();
        ctx.moveTo(-size, 0);
        ctx.lineTo(-size * (2 + 0.5 * Math.sin(this.time * 14)), 0);
        ctx.lineTo(-size, size * 0.45);
        ctx.lineTo(-size, -size * 0.45);
        ctx.fill();
        ctx.fillStyle = this.rgba(this.activeColors.sun, 1);
        ctx.beginPath();
        ctx.ellipse(0, 0, size * 1.3, size * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
    }

    /** Horkovzdušný balon, který během kapitoly přeletí od ostrova k ostrovu. */
    drawBalloon(scaleFactor) {
        if (this.journey === null) return;
        const ctx = this.ctx;
        const x = this.width * (-0.04 + this.journey * 1.08);
        const y = this.height * (0.2 + Math.sin(this.journey * Math.PI * 3) * 0.05) + Math.sin(this.time * 0.9) * 6;
        const r = 30 * scaleFactor + 8;
        ctx.fillStyle = this.rgba(this.activeColors.accent, 0.96);
        ctx.beginPath();
        ctx.arc(x, y, r, Math.PI * 0.8, Math.PI * 0.2);
        ctx.lineTo(x + r * 0.22, y + r * 1.25);
        ctx.lineTo(x - r * 0.22, y + r * 1.25);
        ctx.fill();
        ctx.fillStyle = this.rgba(this.activeColors.sun, 0.75);
        ctx.beginPath();
        ctx.ellipse(x, y, r * 0.34, r, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = this.rgba(this.activeColors.land3, 1);
        ctx.fillRect(x - r * 0.22, y + r * 1.45, r * 0.44, r * 0.3);
    }

    // ==========================================
    // SCÉNA 3: LÉTAJÍCÍ OSTROVY V OBLACÍCH
    // ==========================================
    drawFloatingIslands() {
        const ctx = this.ctx;
        const w = this.width;
        const h = this.height;
        const { voiceNorm, speechPresence, bass, mids } = this.audio.bands;
        const energy = Math.max(voiceNorm, bass * 0.7 + mids * 0.5);

        // 1. Teplé nebe
        const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
        skyGrad.addColorStop(0, this.rgba(this.activeColors.skyTop, 1));
        skyGrad.addColorStop(0.55, this.rgba(this.activeColors.skyMid, 1));
        skyGrad.addColorStop(1, this.rgba(this.activeColors.skyBot, 1));
        ctx.fillStyle = skyGrad;
        ctx.fillRect(0, 0, w, h);

        // 2. Zářící slunce za mraky
        const sunX = w * 0.25;
        const sunY = h * 0.24;
        const sunR = Math.min(w, h) * (0.08 + energy * 0.015);
        const aura = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, sunR * 3.8);
        aura.addColorStop(0, this.rgba(this.activeColors.sun, 0.75));
        aura.addColorStop(0.4, this.rgba(this.activeColors.skyBot, 0.25));
        aura.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(sunX, sunY, sunR * 3.8, 0, Math.PI * 2);
        ctx.fill();

        // 3. Zadní moře mraků
        const cloudCol = this.mixRgb(this.activeColors.sun, this.activeColors.skyBot, 0.3);
        for (let i = 0; i < 6; i++) {
            const c = this.clouds[i];
            const cx = ((c.x + this.time * c.speed * 0.75) % 1.35 - 0.15) * w;
            const cy = (0.2 + (i % 3) * 0.18) * h;
            this.drawPaintedCloud(cx, cy, c.scale * 0.9, cloudCol, 0.42);
        }

        // 4. Vznášející se ostrovy s vodopády a stromy
        const scaleFactor = Math.min(w, h) / 760;
        for (const isl of this.islands) {
            const bob = Math.sin(this.time * 1.1 + isl.phase) * (8 + energy * 10);
            const ix = isl.x * w;
            const iy = isl.y * h + bob;
            const iw = isl.w * scaleFactor;
            const ih = isl.h * scaleFactor;

            // Skála pod ostrovem (klínovitý stylizovaný tvar)
            ctx.fillStyle = this.rgba(this.activeColors.land2, 1);
            ctx.beginPath();
            ctx.moveTo(ix - iw * 0.5, iy);
            ctx.lineTo(ix + iw * 0.5, iy);
            ctx.lineTo(ix + iw * 0.24, iy + ih * 1.35);
            ctx.lineTo(ix - iw * 0.05, iy + ih * 1.9);
            ctx.lineTo(ix - iw * 0.34, iy + ih * 1.05);
            ctx.closePath();
            ctx.fill();

            // Stínovaná pravá část skály
            ctx.fillStyle = this.rgba(this.activeColors.land3, 0.55);
            ctx.beginPath();
            ctx.moveTo(ix, iy);
            ctx.lineTo(ix + iw * 0.5, iy);
            ctx.lineTo(ix + iw * 0.24, iy + ih * 1.35);
            ctx.lineTo(ix - iw * 0.05, iy + ih * 1.9);
            ctx.closePath();
            ctx.fill();

            // Zelený / travnatý povrch ostrova
            ctx.fillStyle = this.rgba(this.activeColors.land1, 1);
            ctx.beginPath();
            ctx.ellipse(ix, iy, iw * 0.53, ih * 0.32, 0, 0, Math.PI * 2);
            ctx.fill();

            // Stylizované stromy na ostrově
            for (let t = 0; t < isl.trees; t++) {
                const tx = ix + ((t / Math.max(1, isl.trees - 1)) - 0.5) * iw * 0.65;
                const ty = iy - ih * 0.14;
                const tr = (11 + (t % 2) * 5) * scaleFactor;
                ctx.fillStyle = this.rgba(this.activeColors.accent, 0.92);
                ctx.beginPath();
                ctx.arc(tx, ty - tr * 0.8, tr, 0, Math.PI * 2);
                ctx.fill();
                ctx.fillStyle = this.rgba(this.activeColors.land3, 0.85);
                ctx.fillRect(tx - 2, ty - tr * 0.3, 4, tr * 0.7);
            }

            // Animovaný vodopád mizící v mracích
            if (isl.hasWaterfall) {
                const wx = ix + iw * 0.14;
                const wy = iy + ih * 0.12;
                const wfLen = ih * (2.6 + speechPresence * 0.45);
                const wfGrad = ctx.createLinearGradient(wx, wy, wx, wy + wfLen);
                wfGrad.addColorStop(0, this.rgba(this.activeColors.sun, 0.85));
                wfGrad.addColorStop(0.65, this.rgba(this.activeColors.skyBot, 0.5));
                wfGrad.addColorStop(1, 'rgba(255,255,255,0)');
                ctx.fillStyle = wfGrad;
                ctx.fillRect(wx - 4 * scaleFactor, wy, 9 * scaleFactor, wfLen);
            }
        }

        this.drawBalloon(scaleFactor);

        // 5. Spodní moře mraků (bohatá oblačná peřina)
        for (let i = 0; i < 8; i++) {
            const cx = ((i / 7) * 1.15 + Math.sin(this.time * 0.25 + i) * 0.04) * w;
            const cy = h * 0.9 + Math.cos(this.time * 0.4 + i) * 10;
            this.drawPaintedCloud(cx, cy, 1.45 * scaleFactor + 0.5, cloudCol, 0.75);
        }

        // 6. Ptáci letící kolem ostrovů
        ctx.strokeStyle = this.rgba(this.activeColors.land3, 0.72);
        ctx.lineWidth = 1.7;
        for (const b of this.birds) {
            const bx = ((b.x + this.time * b.speed) % 1.15 - 0.07) * w;
            const by = (b.y + 0.15) * h + Math.sin(this.time * 1.6 + b.phase) * 10;
            const flap = Math.sin(this.flow('flapIslands', energy * 2 / 5) * 5 + b.phase) * b.size * 0.5;
            ctx.beginPath();
            ctx.moveTo(bx - b.size, by + flap);
            ctx.quadraticCurveTo(bx - b.size * 0.4, by - b.size * 0.3, bx, by);
            ctx.quadraticCurveTo(bx + b.size * 0.4, by - b.size * 0.3, bx + b.size, by + flap);
            ctx.stroke();
        }
    }

    // ==========================================
    // SCÉNA 4: KOSMICKÁ MLHOVINA (KLASIKA)
    // ==========================================
    drawNebula() {
        const cx = this.width / 2;
        const cy = this.height / 2;
        const { subBass, bass, mids, highs } = this.audio.bands;

        const coreRadius = Math.min(this.width, this.height) * (0.18 + subBass * 0.22);
        const grad = this.ctx.createRadialGradient(cx, cy, 0, cx, cy, coreRadius * 2.2);
        grad.addColorStop(0, this.rgba(this.activeColors.c1, 0.32 + bass * 0.25));
        grad.addColorStop(0.5, this.rgba(this.activeColors.c2, 0.14 + mids * 0.15));
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        this.ctx.fillStyle = grad;
        this.ctx.beginPath();
        this.ctx.arc(cx, cy, coreRadius * 2.2, 0, Math.PI * 2);
        this.ctx.fill();

        this.ctx.lineWidth = 2;
        for (let i = this.shockwaves.length - 1; i >= 0; i--) {
            const sw = this.shockwaves[i];
            sw.radius += sw.speed * this.frames;
            sw.alpha *= Math.pow(0.95, this.frames);
            if (sw.alpha < 0.02) {
                this.shockwaves.splice(i, 1);
                continue;
            }
            this.ctx.strokeStyle = this.rgba(this.activeColors.c3, sw.alpha);
            this.ctx.beginPath();
            this.ctx.arc(cx, cy, sw.radius, 0, Math.PI * 2);
            this.ctx.stroke();
        }

        const maxDim = Math.max(this.width, this.height) * 0.65;
        this.ctx.globalCompositeOperation = 'lighter';
        for (const p of this.particles) {
            p.angle += p.speed * (1 + bass * 3.2) * this.frames;
            const pulseRadius = p.radius * (0.85 + subBass * 0.45) + Math.sin(this.time * 2 + p.z * 4) * 18 * mids;
            const x = cx + Math.cos(p.angle) * pulseRadius;
            const y = cy + Math.sin(p.angle) * (pulseRadius * 0.72);

            if (x < -50 || x > this.width + 50 || y < -50 || y > this.height + 50) {
                p.radius = 20 + Math.random() * maxDim * 0.7;
            }

            const size = p.size * p.z * (0.8 + highs * 1.4);
            const col = this.activeColors[p.colorKey];
            this.ctx.fillStyle = this.rgba(col, Math.min(0.95, 0.35 + highs * 0.6));
            this.ctx.beginPath();
            this.ctx.arc(x, y, size, 0, Math.PI * 2);
            this.ctx.fill();
        }
        this.ctx.globalCompositeOperation = 'source-over';
    }

    // ==========================================
    // SCÉNA 5: KAPALNÉ VLNY (KLASIKA)
    // ==========================================
    drawHarmonicRibbons() {
        const { subBass, bass, mids, highs } = this.audio.bands;
        const wave = this.audio.waveArray;
        const layers = 6;
        const steps = 84;

        this.ctx.globalCompositeOperation = 'lighter';

        for (let l = 0; l < layers; l++) {
            const progress = l / (layers - 1);
            const col = l % 3 === 0 ? this.activeColors.c1 : (l % 3 === 1 ? this.activeColors.c2 : this.activeColors.c3);
            const baseY = this.height * (0.35 + progress * 0.3);
            const amplitude = this.height * (0.12 + bass * 0.28) * (1 - Math.abs(progress - 0.5) * 0.6);

            this.ctx.beginPath();
            for (let i = 0; i <= steps; i++) {
                const nx = i / steps;
                const x = nx * this.width;
                const waveIdx = Math.floor(nx * (wave ? wave.length - 1 : 0));
                const audioSample = wave && this.audio.isPlaying
                    ? ((wave[waveIdx] - 128) / 128) * this.audio.sensitivity
                    : 0;

                const envelope = Math.sin(nx * Math.PI);
                const harmonic1 = Math.sin(nx * 6 + this.time * 1.8 + l * 0.7) * amplitude;
                const harmonic2 = Math.cos(nx * 12 - this.time * 2.4 + l) * (amplitude * 0.45 * (0.4 + mids));
                const detail = audioSample * 95 * (0.3 + highs);

                const y = baseY + (harmonic1 + harmonic2 + detail) * envelope;
                if (i === 0) this.ctx.moveTo(x, y);
                else this.ctx.lineTo(x, y);
            }

            this.ctx.lineWidth = 9 + subBass * 8;
            this.ctx.strokeStyle = this.rgba(col, 0.14 + (1 - progress) * 0.14);
            this.ctx.stroke();

            this.ctx.lineWidth = 2.2 + subBass * 2.8;
            this.ctx.strokeStyle = this.rgba(col, 0.48 + (1 - progress) * 0.42);
            this.ctx.stroke();
        }

        this.ctx.globalCompositeOperation = 'source-over';
    }

    // ==========================================
    // SCÉNA 6: KALEIDOSKOP (KLASIKA)
    // ==========================================
    drawKaleidoscope() {
        const cx = this.width / 2;
        const cy = this.height / 2;
        const { subBass, bass, mids, highs } = this.audio.bands;
        const maxR = Math.min(this.width, this.height) * 0.44;
        const symmetry = 12;

        this.ctx.save();
        this.ctx.translate(cx, cy);
        this.ctx.globalCompositeOperation = 'lighter';

        const rings = 5;
        for (let r = 0; r < rings; r++) {
            const ringRatio = (r + 1) / rings;
            const radius = maxR * ringRatio * (0.75 + subBass * 0.35);
            const rotDir = r % 2 === 0 ? 1 : -1;
            const rotation = this.flow('kaleidoscope', mids * 0.8) * 0.45 * rotDir;
            const col = r % 3 === 0 ? this.activeColors.c1 : (r % 3 === 1 ? this.activeColors.c2 : this.activeColors.c3);

            this.ctx.save();
            this.ctx.rotate(rotation);
            this.ctx.strokeStyle = this.rgba(col, 0.55 + highs * 0.35);
            this.ctx.lineWidth = 1.8 + bass * 2.5;

            for (let s = 0; s < symmetry; s++) {
                this.ctx.rotate((Math.PI * 2) / symmetry);
                const petalLength = radius * (0.45 + mids * 0.4);
                const petalWidth = radius * (0.16 + highs * 0.25);

                this.ctx.beginPath();
                this.ctx.moveTo(0, 0);
                this.ctx.quadraticCurveTo(petalWidth, petalLength * 0.5, 0, radius);
                this.ctx.quadraticCurveTo(-petalWidth, petalLength * 0.5, 0, 0);
                this.ctx.stroke();

                this.ctx.fillStyle = this.rgba(this.activeColors.c3, 0.75);
                this.ctx.beginPath();
                this.ctx.arc(0, radius, 2.2 + highs * 4, 0, Math.PI * 2);
                this.ctx.fill();
            }
            this.ctx.restore();
        }

        this.ctx.restore();
    }

    // ==========================================
    // SCÉNA 7: KYBER KRAJINA (KLASIKA)
    // ==========================================
    drawCyberGrid() {
        const cx = this.width / 2;
        const horizonY = this.height * 0.44;
        const { subBass, bass, mids } = this.audio.bands;
        const data = this.audio.dataArray;

        const sunRadius = Math.min(this.width, this.height) * (0.14 + subBass * 0.06);
        const sunGrad = this.ctx.createLinearGradient(cx, horizonY - sunRadius * 1.8, cx, horizonY);
        sunGrad.addColorStop(0, this.rgba(this.activeColors.c1, 0.95));
        sunGrad.addColorStop(1, this.rgba(this.activeColors.c2, 0.25));

        this.ctx.fillStyle = sunGrad;
        this.ctx.beginPath();
        this.ctx.arc(cx, horizonY - sunRadius * 0.55, sunRadius, 0, Math.PI * 2);
        this.ctx.fill();

        this.ctx.fillStyle = this.rgba(this.activeColors.bg, 0.85);
        for (let k = 0; k < 5; k++) {
            const sliceY = horizonY - sunRadius * 0.15 - k * (sunRadius * 0.18);
            const sliceH = 2 + k * 1.4;
            this.ctx.fillRect(cx - sunRadius, sliceY, sunRadius * 2, sliceH);
        }

        const cols = 28;
        const rows = 20;
        const speedOffset = (this.time * 1.6) % 1;

        this.ctx.lineWidth = 1.5;

        for (let r = 0; r < rows; r++) {
            const depth = (r + speedOffset) / rows;
            const persp = Math.pow(depth, 2.1);
            const yBase = horizonY + persp * (this.height - horizonY);
            const spread = 0.25 + persp * 1.35;

            this.ctx.beginPath();
            this.ctx.strokeStyle = this.rgba(
                r % 2 === 0 ? this.activeColors.c1 : this.activeColors.c3,
                Math.min(0.9, 0.15 + depth * 0.8)
            );

            for (let c = 0; c <= cols; c++) {
                const nx = (c / cols) * 2 - 1;
                const x = cx + nx * (this.width * 0.5) * spread;

                const canyon = Math.pow(Math.abs(nx), 1.8) * 110 * persp;
                const fftIdx = Math.min(180, Math.floor(Math.abs(nx) * 140 + r * 2));
                const fftVal = data && this.audio.isPlaying ? (data[fftIdx] / 255) * this.audio.sensitivity : 0;
                const elevation = canyon * (0.5 + bass * 0.9) + fftVal * 65 * persp;

                const y = yBase - elevation;
                if (c === 0) this.ctx.moveTo(x, y);
                else this.ctx.lineTo(x, y);
            }
            this.ctx.stroke();
        }

        for (let c = 0; c <= cols; c += 2) {
            const nx = (c / cols) * 2 - 1;
            this.ctx.beginPath();
            this.ctx.strokeStyle = this.rgba(this.activeColors.c2, 0.35 + mids * 0.3);
            for (let r = 0; r <= rows; r++) {
                const depth = r / rows;
                const persp = Math.pow(depth, 2.1);
                const yBase = horizonY + persp * (this.height - horizonY);
                const spread = 0.25 + persp * 1.35;
                const x = cx + nx * (this.width * 0.5) * spread;
                const canyon = Math.pow(Math.abs(nx), 1.8) * 110 * persp * (0.5 + bass * 0.9);
                const y = yBase - canyon;
                if (r === 0) this.ctx.moveTo(x, y);
                else this.ctx.lineTo(x, y);
            }
            this.ctx.stroke();
        }
    }

    // ==========================================
    // SCÉNA 8: ORGANICKÁ BUŇKA (KLASIKA)
    // ==========================================
    drawOrganicCell() {
        const cx = this.width / 2;
        const cy = this.height / 2;
        const { subBass, bass, mids, highs } = this.audio.bands;
        const baseRadius = Math.min(this.width, this.height) * (0.2 + subBass * 0.14);

        this.ctx.globalCompositeOperation = 'lighter';

        for (let layer = 0; layer < 3; layer++) {
            const col = layer === 0 ? this.activeColors.c1 : (layer === 1 ? this.activeColors.c2 : this.activeColors.c3);
            const points = 110;

            this.ctx.beginPath();
            for (let i = 0; i <= points; i++) {
                const angle = (i / points) * Math.PI * 2;
                const n1 = Math.sin(angle * 3 + this.time * 2.1 + layer) * (18 + bass * 42);
                const n2 = Math.cos(angle * 5 - this.time * 1.7 - layer * 1.5) * (12 + mids * 34);
                const n3 = Math.sin(angle * 9 + this.time * 3.4) * (5 + highs * 24);

                const r = baseRadius * (1 + layer * 0.14) + n1 + n2 + n3;
                const x = cx + Math.cos(angle) * r;
                const y = cy + Math.sin(angle) * r;

                if (i === 0) this.ctx.moveTo(x, y);
                else this.ctx.lineTo(x, y);
            }
            this.ctx.closePath();

            const grad = this.ctx.createRadialGradient(cx, cy, baseRadius * 0.2, cx, cy, baseRadius * 1.7);
            grad.addColorStop(0, this.rgba(col, 0.22));
            grad.addColorStop(1, this.rgba(col, 0.03));
            this.ctx.fillStyle = grad;
            this.ctx.fill();

            this.ctx.lineWidth = 2.5 - layer * 0.5;
            this.ctx.strokeStyle = this.rgba(col, 0.75 - layer * 0.15);
            this.ctx.stroke();
        }

        for (let i = this.sparks.length - 1; i >= 0; i--) {
            const sp = this.sparks[i];
            sp.x += sp.vx * this.frames;
            sp.y += sp.vy * this.frames;
            sp.life -= 0.022 * this.frames;
            if (sp.life <= 0) {
                this.sparks.splice(i, 1);
                continue;
            }
            this.ctx.fillStyle = this.rgba(this.activeColors.c3, sp.life);
            this.ctx.beginPath();
            this.ctx.arc(sp.x, sp.y, 2.4 * sp.life, 0, Math.PI * 2);
            this.ctx.fill();
        }

        this.ctx.globalCompositeOperation = 'source-over';
    }
}

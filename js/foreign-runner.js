/**
 * Běh cizí (importované) scény. Tenhle soubor běží jako modulový Web Worker z `data:` adresy,
 * takže má neprůhledný původ: nevidí nativní most, úložiště ani stránku aplikace a ven se
 * nedostane. S aplikací mluví jen zprávami (viz foreign-host.js).
 *
 * Statické importy tu být nesmí (z `data:` adresy se relativní cesty nedají najít);
 * pomocné moduly se načtou podle `base` z první zprávy.
 */
const POST_DEFAULTS = { bloom: 0.35, vignette: 0.28, grain: 0.03, saturation: 1.05, contrast: 1.03, grade: [1, 1, 1], sunRays: 0, lightPos: [0.5, 0.25] };

// Scéna sdílí tenhle globální objekt; vlastní kanál si schováme dřív, než se spustí
const send = self.postMessage.bind(self);

let lib = null;          // pomocné moduly aplikace
let canvas = null;
let ctx = null;
let glCanvas = null;
let webgl = null;        // vzniká jen pro scény, které WebGL potřebují
let glApi = null;
let timeline = null;
let def = null;
let frame = null;
let state = {};
let assets = {};
let postProcess = null;
let initialized = false;
let glShown = false;
const layers = [];
const rasterWaits = new Map();
let rasterId = 0;

/** Drobná náhrada za okno stránky, aby starší scény nespadly na maličkostech. */
function installShims() {
    self.window = self;
    self.devicePixelRatio = 1;
    self.innerWidth = 0;
    self.innerHeight = 0;
    self.document = {
        createElement(tag) {
            if (String(tag).toLowerCase() === 'canvas') return new OffscreenCanvas(300, 150);
            throw new Error(`Prvek <${tag}> v odděleném běhu scény není.`);
        }
    };
}

const describe = err => String(err?.message || err).slice(0, 300);

function createLayer(w, h) {
    const width = Math.max(1, Math.floor(w));
    const height = Math.max(1, Math.floor(h));
    const off = new OffscreenCanvas(width, height);
    const offCtx = off.getContext('2d');
    const layer = {
        canvas: off,
        ctx: offCtx,
        width,
        height,
        clear() { offCtx.clearRect(0, 0, width, height); },
        dispose() { off.width = 0; off.height = 0; }
    };
    layers.push(layer);
    return layer;
}

function ensureWebGL() {
    if (webgl) return webgl;
    glCanvas ||= new OffscreenCanvas(1, 1);
    webgl = new lib.WebGL2Runtime(glCanvas);
    if (webgl.available) {
        glApi = webgl.createSceneGlApi(() => {
            const b = frame.bands;
            return {
                u_time: frame.time,
                u_resolution: [canvas.width, canvas.height],
                u_voiceNorm: b.voiceNorm || 0,
                u_speechPresence: b.speechPresence || 0,
                u_bass: b.bass || 0,
                u_mids: b.mids || 0,
                u_highs: b.highs || 0,
                u_beat: frame.isBeat ? 1.0 : 0.0
            };
        });
    }
    return webgl;
}

function sceneApi() {
    return {
        apiVersion: 2,
        width: frame.width,
        height: frame.height,
        time: frame.time,
        dt: frame.dt,
        bands: frame.bands,
        dataArray: frame.dataArray,
        waveArray: frame.waveArray,
        sensitivity: frame.sensitivity,
        isPlaying: frame.isPlaying,
        isBeat: frame.isBeat,
        colors: frame.colors,
        rgba: lib.rgba,
        mixRgb: lib.mixRgb,
        timeline,
        journey: frame.journey,
        book: frame.book,
        pointer: frame.pointer,
        video: null,
        library: null,
        assets,
        postProcess,
        gl: glApi,
        createLayer,
        state
    };
}

/** SVG worker dekódovat neumí; obrázek z něj udělá aplikace a pošle zpátky. */
function rasterize(src) {
    const id = ++rasterId;
    return new Promise((resolve, reject) => {
        rasterWaits.set(id, { resolve, reject });
        send({ type: 'rasterize', id, src });
    });
}

async function loadAsset(key, src) {
    if (typeof src === 'string' && src.startsWith('data:image/svg+xml')) return rasterize(src);
    let res;
    try {
        res = await fetch(src);
    } catch (_) {
        throw new Error(`Obrázek „${key}“ nejde načíst. Cizí scéna nesmí na síť ani k souborům aplikace, použij data: URI.`);
    }
    return createImageBitmap(await res.blob());
}

async function loadAssets() {
    if (!def.assets || typeof def.assets !== 'object') return;
    await Promise.all(Object.entries(def.assets).map(async ([key, src]) => {
        const bitmap = await loadAsset(key, src);
        if (def.renderer === 'webgl2' && ensureWebGL().available) {
            assets[key] = webgl.createTextureFromSource(bitmap);
            bitmap.close();
        } else {
            assets[key] = bitmap;
        }
    }));
}

async function load({ base, code, withAssets, surface, glSurface }) {
    const [palettes, timelineModule, webglModule] = await Promise.all(
        ['palettes.js', 'timeline-helper.js', 'webgl-helper.js'].map(name => import(base + name))
    );
    lib = { ...palettes, ...timelineModule, ...webglModule };
    timeline = lib.createTimelineHelper();
    canvas = surface || new OffscreenCanvas(1, 1);
    glCanvas = glSurface || null;
    ctx = canvas.getContext('2d', { alpha: false });
    installShims();

    // Import z blobu WebView ve workeru s neprůhledným původem nedovolí, z data: adresy ano
    const module = await import('data:text/javascript;charset=utf-8,' + encodeURIComponent(code));
    def = module?.default;
    if (!def || typeof def.render !== 'function') {
        throw new Error('Soubor musí obsahovat `export default { name, render(ctx, api) }`.');
    }
    postProcess = def.postProcess === true
        ? structuredClone(POST_DEFAULTS)
        : (def.postProcess && typeof def.postProcess === 'object'
            ? { ...structuredClone(POST_DEFAULTS), ...structuredClone(def.postProcess) }
            : null);
    if (withAssets) await loadAssets();

    const text = value => typeof value === 'string' ? value : '';
    return {
        id: text(def.id),
        name: text(def.name),
        icon: text(def.icon),
        renderer: text(def.renderer),
        opaque: def.opaque !== false,
        trailAlpha: Number(def.trailAlpha),
        touch: def.touch === true
    };
}

function resize() {
    const w = Math.max(1, Math.floor(frame.width * frame.dpr));
    const h = Math.max(1, Math.floor(frame.height * frame.dpr));
    if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
    }
    ctx.setTransform(w / frame.width, 0, 0, h / frame.height, 0, 0);
    webgl?.resize(w, h);
    self.devicePixelRatio = frame.dpr;
    self.innerWidth = frame.width;
    self.innerHeight = frame.height;
}

/** Jeden snímek; stejné pořadí jako u vestavěných scén ve visual-engine.js. */
function draw(next, clear) {
    frame = next;
    const wantsGl = def.renderer === 'webgl2';
    if (wantsGl || postProcess) ensureWebGL();
    resize();
    glShown = false;

    const asGl = wantsGl && webgl.available;
    if (!asGl) {
        const trail = 1 - Math.pow(1 - Math.min(0.99, Number.isFinite(def.trailAlpha) ? def.trailAlpha : 0.35), frame.frames);
        ctx.fillStyle = def.opaque === false && !clear
            ? lib.rgba(frame.colors.bg, trail)
            : lib.rgba(def.opaque === false ? frame.colors.bg : frame.colors.skyTop, 1);
        ctx.fillRect(0, 0, frame.width, frame.height);
    }

    const api = sceneApi();
    ctx.save();
    try {
        if (!initialized) {
            initialized = true;
            def.init?.(api);
        }
        if (asGl) def.render(webgl.gl, api);
        else if (wantsGl) def.renderFallback2D?.(ctx, api);
        else def.render(ctx, api);
    } finally {
        ctx.restore();
    }

    if (asGl) {
        glShown = true;
    } else if (postProcess && webgl.available) {
        glShown = webgl.renderPostProcess(canvas, frame.time, postProcess);
    }
}

function thumbnail({ frame: first, passes }) {
    const count = def.opaque === false ? passes : 1;
    for (let i = 0; i < count; i++) {
        draw({ ...first, time: first.time + i * first.dt }, i === 0);
    }
    return (glShown ? glCanvas : canvas).transferToImageBitmap();
}

let first = true;

self.addEventListener('message', async ({ data }) => {
    try {
        if (data.type === 'load') {
            send({ type: 'loaded', meta: await load(data) });
        } else if (data.type === 'frame') {
            draw(data.frame, first);
            first = false;
            send({ type: 'frame', gl: glShown });
        } else if (data.type === 'thumbnail') {
            const bitmap = thumbnail(data);
            send({ type: 'thumbnail', bitmap }, [bitmap]);
        } else if (data.type === 'raster') {
            const wait = rasterWaits.get(data.id);
            rasterWaits.delete(data.id);
            if (data.bitmap) wait?.resolve(data.bitmap);
            else wait?.reject(new Error('SVG obrázek nelze načíst'));
        }
    } catch (err) {
        send({ type: 'failed', error: describe(err) });
    }
});

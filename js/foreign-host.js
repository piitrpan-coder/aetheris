/**
 * Strana aplikace pro cizí scény. Kód importované scény se v hlavní stránce nikdy nespouští:
 * běží v odděleném workeru (foreign-runner.js) a kreslí do vlastních pláten.
 * Všechno, co z workeru přijde, mohla napsat scéna, takže se s tím zachází jako s cizími daty.
 */
const LOAD_TIMEOUT_MS = 8000;  // s rezervou pro vytížené zařízení
const STUCK_MS = 3000;
const STUCK_TICKS = 60;      // pauza celé aplikace se za zaseknutí nepovažuje
const MAX_STRAY = 200;
const MAX_RASTERS = 32;
const MAX_SVG_CHARS = 2_000_000;
const MAX_RUNNERS = 3;

export const STUCK_MESSAGE = 'Scéna přestala odpovídat a byla zastavena.';

const text = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const finite = value => Number.isFinite(value) ? value : null;

/** Údaje o scéně, jak je smí vidět aplikace: jen krátké řetězce a čísla. */
export function sanitizeMeta(raw) {
    const meta = raw && typeof raw === 'object' ? raw : {};
    return {
        id: text(meta.id, 100),
        name: text(meta.name, 80),
        icon: Array.from(text(meta.icon, 32)).slice(0, 8).join(''),
        renderer: meta.renderer === 'webgl2' ? 'webgl2' : '2d',
        opaque: meta.opaque !== false,
        trailAlpha: Number.isFinite(meta.trailAlpha) ? Math.min(1, Math.max(0, meta.trailAlpha)) : 0.35,
        touch: meta.touch === true
    };
}

function anonymousId(value) {
    let hash = 2166136261;
    for (const char of String(value)) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
    return `kniha-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

/** `api.book` pro cizí scénu: postup ano, název, skutečné id a záložky ne. */
export function foreignBook(book) {
    if (!book) return null;
    const out = {
        id: anonymousId(book.id),
        progress: finite(book.progress),
        chapterIndex: finite(book.chapterIndex),
        chapterCount: finite(book.chapterCount),
        elapsedSec: finite(book.elapsedSec),
        chapterRemainingSec: finite(book.chapterRemainingSec),
        bookmarks: []
    };
    if (book.external) {
        out.external = true;
        out.title = 'Jiný přehrávač';
    }
    return out;
}

let workerAddress = null;

/** Worker z `data:` adresy dostane neprůhledný původ; z adresy aplikace by viděl její úložiště. */
function runnerAddress() {
    workerAddress ||= fetch(new URL('./foreign-runner.js', import.meta.url))
        .then(res => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.text();
        })
        .then(source => 'data:text/javascript;charset=utf-8,' + encodeURIComponent(source))
        .catch(err => {
            workerAddress = null;
            throw err;
        });
    return workerAddress;
}

async function rasterizeSvg(src) {
    const image = new Image();
    await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = () => reject(new Error('SVG obrázek nelze načíst'));
        image.src = src;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.min(4096, image.naturalWidth || 300);
    canvas.height = Math.min(4096, image.naturalHeight || 150);
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return createImageBitmap(canvas);
}

/** Jeden worker se scénou. `onMessage` dostává jen zprávy známých druhů. */
async function openRunner(onMessage) {
    const worker = new Worker(await runnerAddress(), { type: 'module' });
    let stray = 0;
    let rasters = 0;
    let closed = false;
    const runner = {
        send(message, transfer = []) {
            if (!closed) worker.postMessage(message, transfer);
        },
        close() {
            closed = true;
            worker.terminate();
        },
        stray() {
            if (++stray > MAX_STRAY) {
                runner.close();
                onMessage({ type: 'failed', error: 'Scéna zahlcuje aplikaci zprávami.' });
            }
        }
    };
    worker.onmessage = async ({ data }) => {
        if (closed) return;
        const type = data?.type;
        if (type === 'rasterize') {
            if (++rasters > MAX_RASTERS || typeof data.src !== 'string' || data.src.length > MAX_SVG_CHARS
                || !data.src.startsWith('data:image/svg+xml')) {
                runner.send({ type: 'raster', id: data.id });
                return;
            }
            try {
                const bitmap = await rasterizeSvg(data.src);
                runner.send({ type: 'raster', id: data.id, bitmap }, [bitmap]);
            } catch (_) {
                runner.send({ type: 'raster', id: data.id });
            }
        } else if (type === 'loaded' || type === 'frame' || type === 'thumbnail' || type === 'failed') {
            onMessage(data);
        } else {
            runner.stray();
        }
    };
    worker.onerror = event => {
        // Chyby mimo obsluhu zpráv (časovače scény) aplikaci nezajímají, nenačtený worker ano
        event.preventDefault?.();
        console.warn('Cizí scéna:', event.message);
    };
    return runner;
}

function failure(data) {
    return new Error(text(data?.error, 300) || 'neznámá chyba');
}

const helperBase = () => new URL('./', import.meta.url).href;

/** Jednorázový běh: načte scénu, případně udělá další krok, a worker zruší. */
async function once(code, withAssets, then) {
    let waiting = null;
    const runner = await openRunner(data => waiting?.(data));
    const ask = (message, expected) => new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Scéna se nenačetla včas.')), LOAD_TIMEOUT_MS);
        waiting = data => {
            if (data.type !== expected && data.type !== 'failed') return;
            clearTimeout(timer);
            if (data.type === 'failed') reject(failure(data));
            else resolve(data);
        };
        runner.send(message);
    });
    try {
        const loaded = await ask({ type: 'load', base: helperBase(), code, withAssets }, 'loaded');
        return then ? await then(ask) : sanitizeMeta(loaded.meta);
    } finally {
        runner.close();
    }
}

export function describeScene(code) {
    return once(code, false);
}

/** @returns ImageBitmap s náhledem scény */
export function sceneThumbnail(code, frame, passes) {
    return once(code, true, async ask => {
        const { bitmap } = await ask({ type: 'thumbnail', frame, passes }, 'thumbnail');
        if (!(bitmap instanceof ImageBitmap)) throw new Error('Náhled nepřišel.');
        return bitmap;
    });
}

/**
 * Běžící cizí scény na obrazovce. Každá má svůj worker a svou vrstvu nad plátny aplikace;
 * dotyky vrstva propouští a prolnutí obstará její průhlednost.
 */
export class ForeignScenes {
    constructor(anchor, { onError } = {}) {
        this.anchor = anchor;
        this.onError = onError || (() => {});
        this.runners = new Map();     // scéna → běh; pořadí = od nejdéle nekresleného
    }

    start(scene) {
        const layer = document.createElement('div');
        layer.className = 'foreign-layer';
        layer.style.opacity = '0';
        const base = document.createElement('canvas');
        const gl = document.createElement('canvas');
        gl.hidden = true;
        layer.append(base, gl);
        this.anchor.parentNode.insertBefore(layer, this.anchor.nextSibling);

        const run = { scene, layer, gl, runner: null, ready: false, busy: false, drawn: false,
            sentAt: 0, ticks: 0, dt: 0, frames: 0, beat: false, closed: false, timer: null };
        const surface = base.transferControlToOffscreen();
        const glSurface = gl.transferControlToOffscreen();
        run.timer = setTimeout(() => this.fail(run, 'Scéna se nenačetla včas.'), LOAD_TIMEOUT_MS);
        openRunner(data => this.receive(run, data)).then(runner => {
            if (run.closed) {
                runner.close();
                return;
            }
            run.runner = runner;
            runner.send({ type: 'load', base: helperBase(), code: scene.code, withAssets: true, surface, glSurface },
                [surface, glSurface]);
        }).catch(err => this.fail(run, err.message));
        return run;
    }

    receive(run, data) {
        if (run.closed) return;
        if (data.type === 'failed') {
            this.fail(run, failure(data).message);
        } else if (data.type === 'loaded' && !run.ready) {
            clearTimeout(run.timer);
            run.ready = true;
        } else if (data.type === 'frame' && run.busy) {
            run.busy = false;
            run.drawn = true;
            run.gl.hidden = data.gl !== true;
        } else {
            run.runner?.stray();
        }
    }

    fail(run, message) {
        if (run.closed) return;
        this.dispose(run.scene);
        run.scene._failed = true;
        this.onError(run.scene, new Error(message));
    }

    /** Zavolá se každý snímek aplikace; další snímek dostane scéna, až dokreslí předchozí. */
    draw(scene, frame, opacity, onTop = false) {
        let run = this.runners.get(scene);
        if (run) this.runners.delete(scene);
        else run = this.start(scene);
        this.runners.set(scene, run);
        while (this.runners.size > MAX_RUNNERS) this.dispose(this.runners.keys().next().value);

        run.layer.hidden = false;
        run.layer.style.zIndex = onTop ? '5' : '4';     // při prolnutí dvou cizích scén
        run.layer.style.opacity = String(run.drawn ? opacity : 0);
        run.dt += frame.dt;
        run.frames += frame.frames;
        run.beat ||= frame.isBeat;
        if (!run.ready) return;
        if (run.busy) {
            if (++run.ticks >= STUCK_TICKS && performance.now() - run.sentAt > STUCK_MS) this.fail(run, STUCK_MESSAGE);
            return;
        }
        run.runner.send({
            type: 'frame',
            frame: { ...frame, dt: Math.min(0.1, run.dt), frames: Math.min(4.5, run.frames), isBeat: run.beat }
        });
        run.busy = true;
        run.sentAt = performance.now();
        run.ticks = 0;
        run.dt = 0;
        run.frames = 0;
        run.beat = false;
    }

    /** Skryje vrstvy všech scén, které se teď nekreslí. */
    hideExcept(...visible) {
        for (const [scene, run] of this.runners) {
            if (!visible.includes(scene)) run.layer.hidden = true;
        }
    }

    dispose(scene) {
        const run = this.runners.get(scene);
        if (!run) return;
        this.runners.delete(scene);
        run.closed = true;
        clearTimeout(run.timer);
        run.runner?.close();
        run.layer.remove();
    }
}

/**
 * Video vrstva pro scény s `video: { calm, tense, width, height }`: dvě němé smyčky, které
 * dekóduje přímo přehrávač WebView, a nad nimi průhledné plátno, do kterého kreslí scéna.
 * Video se do plátna nekopíruje. Scéna ovládá `api.video` (prolnutí, rychlost, výřez).
 */
const WATCH_MS = 700;           // jak často se hlídá, že se vrstva ještě kreslí

/** Jak „cover“ s daným vodorovným výřezem umístí video na plochu (stejně jako object-position). */
export function coverBox(width, height, videoWidth, videoHeight, focusX = 0.5) {
    const scale = Math.max(width / videoWidth, height / videoHeight);
    const w = videoWidth * scale, h = videoHeight * scale;
    return { x: (width - w) * focusX, y: (height - h) / 2, w, h };
}

export class VideoLayer {
    constructor(after) {
        this.root = document.createElement('div');
        this.root.id = 'videoLayer';
        this.root.hidden = true;
        this.videos = [this.createVideo(), this.createVideo()];
        this.canvas = document.createElement('canvas');
        this.ctx = this.canvas.getContext('2d');
        this.root.append(...this.videos, this.canvas);
        after.after(this.root);
        this.urls = new Map();      // adresa smyčky → blob (jednou načtená zůstává)
        this.config = null;
        this.state = null;
        this.lastShown = 0;
        this.watch = null;
    }

    createVideo() {
        const video = document.createElement('video');
        video.muted = true;
        video.loop = true;
        video.playsInline = true;
        video.preload = 'auto';
        video.disablePictureInPicture = true;
        return video;
    }

    /** Smyčka se načte celá do paměti: WebView ji pak umí opakovat bez dotazů na části souboru. */
    blobUrl(source) {
        let url = this.urls.get(source);
        if (!url) {
            url = fetch(source).then(response => {
                if (!response.ok) throw new Error(`${source}: ${response.status}`);
                return response.arrayBuffer();
            }).then(data => URL.createObjectURL(new Blob([data], { type: 'video/mp4' })));
            url.catch(error => {
                console.warn('Video smyčka:', error.message);
                this.urls.delete(source);
            });
            this.urls.set(source, url);
        }
        return url;
    }

    use(config) {
        if (this.config === config) return;
        this.config = config;
        const state = {
            mix: 0, rate: 1, focusX: 0.5,
            ready: false,
            box: (width, height) => coverBox(width, height, config.width, config.height, state.focusX)
        };
        this.state = state;
        [config.calm, config.tense].forEach((source, i) => {
            const video = this.videos[i];
            video.removeAttribute('src');
            if (!source) return;
            this.blobUrl(source).then(url => {
                if (this.config !== config) return;
                video.src = url;
            }, () => {});
        });
    }

    /** Ukáže vrstvu a vrátí plátno a stav pro scénu. */
    show(config, opacity, { width, height, dpr }) {
        this.use(config);
        this.lastShown = performance.now();
        this.root.hidden = false;
        this.root.style.opacity = String(opacity);
        const w = Math.floor(width * dpr), h = Math.floor(height * dpr);
        if (this.canvas.width !== w || this.canvas.height !== h) {
            this.canvas.width = w;
            this.canvas.height = h;
        }
        this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.ctx.clearRect(0, 0, width, height);
        this.state.ready = this.videos[0].readyState >= 2;
        // zhasnutý displej a schovaná aplikace přestanou kreslit; pak nemá běžet ani dekodér
        this.watch ||= setInterval(() => {
            if (performance.now() - this.lastShown > WATCH_MS) this.rest();
        }, WATCH_MS);
        return { ctx: this.ctx, state: this.state };
    }

    /** Promítne do videí to, co si scéna během snímku nastavila. */
    apply() {
        const { mix, rate, focusX } = this.state;
        const [calm, tense] = this.videos;
        tense.style.opacity = String(Math.min(1, Math.max(0, mix)));
        const speed = Math.round(Math.min(2, Math.max(0.25, rate)) * 20) / 20;
        this.videos.forEach((video, i) => {
            video.style.objectPosition = `${focusX * 100}% 50%`;
            if (!video.src) return;
            if (video.playbackRate !== speed) video.playbackRate = speed;
            const needed = i === 0 ? mix < 0.995 : mix > 0.01;
            if (needed && video.paused) video.play().catch(() => {});
            else if (!needed && !video.paused) video.pause();
        });
        calm.style.opacity = '1';
    }

    rest() {
        for (const video of this.videos) if (!video.paused) video.pause();
        clearInterval(this.watch);
        this.watch = null;
    }

    hide() {
        if (this.root.hidden) return;
        this.root.hidden = true;
        this.rest();
    }
}

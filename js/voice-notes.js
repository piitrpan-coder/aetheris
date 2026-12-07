/**
 * Hlasové poznámky k záložkám. Nahrávka leží jen v IndexedDB tohoto zařízení (do zálohy nejde),
 * záložka si pamatuje její délku v `voice`. Nic se nepřepisuje ani neposílá ven.
 */
export const VOICE_MAX_SEC = 60;
const BOOKMARKS_PREFIX = 'aetheris_bookmarks_v1_';
const DB_NAME = 'aetheris_voice';
const STORE = 'notes';

/** Nahrávky, na které už neodkazuje žádná záložka žádné knihy. */
export function orphanedNotes(ids, storage = localStorage) {
    const used = new Set();
    for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (!key?.startsWith(BOOKMARKS_PREFIX)) continue;
        try {
            for (const bookmark of JSON.parse(storage.getItem(key))) {
                if (bookmark?.voice) used.add(bookmark.id);
            }
        } catch (_) {
            return []; // poškozený seznam: radši nemazat nic
        }
    }
    return ids.filter(id => !used.has(id));
}

export function createVoiceStore() {
    let opening = null;
    const open = () => opening ||= new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(STORE);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => {
            opening = null;
            reject(request.error);
        };
    });
    const run = async (mode, action) => {
        const db = await open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, mode);
            const request = action(tx.objectStore(STORE));
            tx.oncomplete = () => resolve(request.result);
            tx.onerror = tx.onabort = () => reject(tx.error);
        });
    };
    return {
        put: (id, blob) => run('readwrite', s => s.put(blob, id)),
        get: id => run('readonly', s => s.get(id)),
        remove: id => run('readwrite', s => s.delete(id)),
        ids: () => run('readonly', s => s.getAllKeys())
    };
}

/** Nahrává z mikrofonu; po VOICE_MAX_SEC zavolá `onLimit`. */
export async function recordFromMic(onLimit) {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const release = () => stream.getTracks().forEach(track => track.stop());
    let recorder;
    try {
        recorder = new MediaRecorder(stream, { audioBitsPerSecond: 32000 });
        recorder.start();
    } catch (error) {
        release();
        throw error;
    }
    const chunks = [];
    recorder.ondataavailable = e => chunks.push(e.data);
    const started = performance.now();
    const timer = setTimeout(onLimit, VOICE_MAX_SEC * 1000);
    const finish = () => new Promise(resolve => {
        clearTimeout(timer);
        const done = () => {
            release();
            resolve({
                blob: new Blob(chunks, { type: recorder.mimeType }),
                seconds: Math.min(VOICE_MAX_SEC, (performance.now() - started) / 1000)
            });
        };
        if (recorder.state === 'inactive') return done();
        recorder.onstop = done;
        recorder.stop();
    });
    return { stop: finish, cancel: () => { finish(); } };
}

export async function playBlob(blob, onEnd) {
    const url = URL.createObjectURL(blob);
    const player = new Audio(url);
    const stop = () => {
        player.onended = player.onerror = null;
        player.pause();
        URL.revokeObjectURL(url);
    };
    player.onended = player.onerror = onEnd;
    try {
        await player.play();
    } catch (error) {
        stop();
        throw error;
    }
    return { stop, cancel: stop };
}

/**
 * Hlídá, že běží nejvýš jedno nahrávání nebo přehrávání. `pauseBook` knihu zastaví a vrátí funkci,
 * která ji zase pustí (nebo null, když nehrála). `save(id, sekundy)` vrací false, když záložka zmizela.
 */
export function createVoiceNotes({ store, record = recordFromMic, play = playBlob, pauseBook, save, onChange, onError }) {
    let current = null;

    /** Ukončí běžící práci a předá dál povinnost pustit knihu. */
    async function end() {
        const job = current;
        if (!job) return null;
        current = null;
        job.ended = true;
        const resume = job.resume;
        job.resume = null;
        onChange();
        try {
            if (job.session && job.kind === 'record') {
                const { blob, seconds } = await job.session.stop();
                if (seconds < 1 || !blob.size) {
                    onError(new Error('short'), job.kind);
                } else {
                    await store.put(job.id, blob);
                    if (!save(job.id, Math.round(seconds))) await store.remove(job.id);
                }
            } else {
                job.session?.stop();
            }
        } catch (error) {
            onError(error, job.kind);
        }
        return resume;
    }

    const stop = async () => {
        const resume = await end();
        await resume?.();
    };

    async function toggle(id, kind) {
        if (current?.id === id && current.kind === kind) return stop();
        const inherited = await end();
        const job = { id, kind, session: null, resume: null, ended: false };
        current = job;
        onChange();
        try {
            job.resume = inherited || await pauseBook();
            if (job.ended) return await job.resume?.();
            const finished = () => { if (current === job) stop(); };
            let session;
            if (kind === 'record') {
                session = await record(finished);
            } else {
                const blob = await store.get(id);
                if (!blob) throw new Error('missing');
                session = await play(blob, finished);
            }
            if (job.ended) {
                session.cancel();
                return await job.resume?.();
            }
            job.session = session;
            onChange();
        } catch (error) {
            if (current === job) {
                current = null;
                onChange();
            }
            await job.resume?.();
            onError(error, kind, id);
        }
    }

    return {
        /** { id, kind: 'record' | 'play', ready } nebo null */
        active: () => current && { id: current.id, kind: current.kind, ready: Boolean(current.session) },
        record: id => toggle(id, 'record'),
        play: id => toggle(id, 'play'),
        stop
    };
}

/**
 * Synchronizace míst přes Google Drive: kdy se spouští, co se přebírá a panel v Nastavení.
 * Stránka sama na internet nesmí (kvůli cizím scénám), požadavky za ni posílá
 * v tabletu aplikace a na webu service worker, obojí jen na servery Googlu.
 */
import { createDriveClient } from './drive-client.js';
import { collectPlaces, parsePlaces, serializePlaces, mergePlaces, storePlace } from './drive-places.js';

const REQUEST_TIMEOUT_MS = 20_000;
const WHILE_PLAYING_MS = 60_000;
const WATCH_MS = 3000;

function nativeTransport(bridge) {
    const waiting = new Map();
    let lastId = 0;
    window.addEventListener('aetheris-http', e => {
        const { id, status, text } = e.detail;
        waiting.get(id)?.({ status, text });
        waiting.delete(id);
    });
    return ({ method, url, headers, body }) => new Promise((resolve, reject) => {
        const id = ++lastId;
        waiting.set(id, res => (res.status ? resolve(res) : reject(new Error('Bez připojení k internetu.'))));
        setTimeout(() => {
            if (waiting.delete(id)) reject(new Error('Google neodpovídá.'));
        }, REQUEST_TIMEOUT_MS);
        bridge.httpRequest(id, method, url, JSON.stringify(headers || {}), body || '');
    });
}

function workerTransport() {
    return async message => { // binary: odpověď přijde jako Blob
        const registration = await navigator.serviceWorker.ready;
        return new Promise((resolve, reject) => {
            const channel = new MessageChannel();
            const timer = setTimeout(() => reject(new Error('Google neodpovídá.')), REQUEST_TIMEOUT_MS);
            channel.port1.onmessage = e => {
                clearTimeout(timer);
                if (e.data.status) resolve(e.data);
                else reject(new Error('Bez připojení k internetu.'));
            };
            registration.active.postMessage({ type: 'google', ...message }, [channel.port2]);
        });
    };
}

export function createDriveSync({ audiobook, showToast, onApplied, onAuthChange }) {
    const bridge = window.AetherisNative?.httpRequest ? window.AetherisNative : null;
    // Web bez https nemá service worker, tam synchronizace není
    const supported = Boolean(bridge) || (!window.AetherisNative && 'serviceWorker' in navigator && window.isSecureContext);
    const row = document.getElementById('driveRow');
    if (!supported) return { sync: async () => {} };
    row.classList.remove('is-hidden');

    const client = createDriveClient({ request: bridge ? nativeTransport(bridge) : workerTransport(), storage: localStorage });
    const status = document.getElementById('driveStatus');
    const setup = document.getElementById('driveSetup');
    const connected = document.getElementById('driveConnected');
    const codeBox = document.getElementById('driveCodeBox');
    const idInput = document.getElementById('driveClientId');
    const secretInput = document.getElementById('driveClientSecret');

    let running = null;
    let again = false;
    let loginAttempt = 0;
    let lastResult = '';

    function render(message = lastResult) {
        const on = client.isConnected();
        setup.classList.toggle('is-hidden', on || !codeBox.classList.contains('is-hidden'));
        connected.classList.toggle('is-hidden', !on);
        status.textContent = message || (on ? 'Připojeno.' : 'Místa v knihách se přenesou na tvoje další zařízení se stejnými soubory.');
    }

    const nativePlace = bridge
        ? bookId => {
            try {
                return JSON.parse(bridge.getNativeProgress(bookId) || 'null');
            } catch (_) {
                return null;
            }
        }
        : null;

    async function apply(incoming) {
        let changed = 0;
        for (const [bookId, place] of Object.entries(incoming)) {
            if (audiobook.hasChapters() && audiobook.bookId === bookId) {
                if (!audiobook.isPaused()) continue; // právě se poslouchá tady, to je novější
                await audiobook.adoptPlace(place);
                showToast('Místo převzato z jiného zařízení', 'info');
            } else {
                storePlace(localStorage, bookId, place);
                bridge?.restoreNativeProgress?.(JSON.stringify({
                    [bookId]: {
                        chapterIndex: place.chapterIndex,
                        currentTime: place.currentTime,
                        playbackRate: place.playbackRate,
                        updatedAt: place.updatedAt,
                        done: Object.keys(place.marks.done).map(Number)
                    }
                }));
            }
            changed++;
        }
        if (changed) onApplied?.();
    }

    async function cycle() {
        const remote = parsePlaces(await client.download());
        const { merged, incoming, upload } = mergePlaces(collectPlaces(localStorage, nativePlace), remote);
        await apply(incoming);
        if (upload) await client.upload(serializePlaces(merged));
    }

    /** Sloučí místa s Drive. Souběžná volání se spojí; chyby se jen vypíšou do Nastavení. */
    function sync() {
        if (!client.isConnected()) return Promise.resolve();
        if (running) {
            again = true;
            return running;
        }
        running = (async () => {
            try {
                do {
                    again = false;
                    audiobook.persistProgress();
                    await cycle();
                } while (again);
                lastResult = `Synchronizováno v ${new Date().toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' })}.`;
            } catch (err) {
                lastResult = err.message || 'Synchronizace se nezdařila.';
                if (err.code === 'signed_out') showToast(lastResult, 'error');
            } finally {
                running = null;
                render();
            }
        })();
        return running;
    }

    function endLogin() {
        loginAttempt++;
        codeBox.classList.add('is-hidden');
    }

    document.getElementById('btnDriveConnect').addEventListener('click', async () => {
        const clientId = idInput.value.trim();
        const secret = secretInput.value.trim();
        if (!clientId || !secret) {
            render('Vyplň ID klienta i tajný klíč.');
            return;
        }
        const attempt = ++loginAttempt;
        try {
            render('Spojuji se s Googlem…');
            const login = await client.startLogin(clientId, secret);
            if (attempt !== loginAttempt) return;
            document.getElementById('driveCode').textContent = login.userCode;
            document.getElementById('driveUrl').textContent = login.url;
            codeBox.classList.remove('is-hidden');
            render('Čekám, až kód potvrdíš…');
            if (!await client.finishLogin(login, () => attempt !== loginAttempt)) return;
            endLogin();
            lastResult = '';
            onAuthChange?.();
            render('Připojeno, synchronizuji…');
            await sync();
        } catch (err) {
            if (attempt !== loginAttempt) return;
            endLogin();
            render(err.message);
        }
    });
    document.getElementById('btnDriveCancel').addEventListener('click', () => {
        endLogin();
        render('');
    });
    document.getElementById('btnDriveCopy').addEventListener('click', () => {
        navigator.clipboard?.writeText(document.getElementById('driveCode').textContent).catch(() => {});
    });
    document.getElementById('btnDriveSync').addEventListener('click', () => {
        render('Synchronizuji…');
        sync();
    });
    document.getElementById('btnDriveSignOut').addEventListener('click', () => {
        client.signOut();
        lastResult = '';
        render();
        onAuthChange?.();
    });

    document.getElementById('localAudioPlayer').addEventListener('pause', () => {
        if (!audiobook.switching) sync();
    });
    document.addEventListener('visibilitychange', () => sync());
    window.addEventListener('online', () => sync());
    // Nativní přehrávač v tabletu pauzu neohlašuje, proto se stav hlídá
    let wasPlaying = false;
    let playingSince = 0;
    setInterval(() => {
        const playing = !audiobook.isPaused();
        const due = playing && Date.now() - playingSince >= WHILE_PLAYING_MS;
        if (due || (wasPlaying && !playing)) sync();
        if (due || (playing && !wasPlaying)) playingSince = Date.now();
        wasPlaying = playing;
    }, WATCH_MS);

    const saved = client.credentials();
    idInput.value = saved.clientId;
    secretInput.value = saved.clientSecret;
    render();
    // Knihy z Disku se zatím přehrávají jen na webu, tablet má vlastní přehrávač
    return { sync, client: bridge ? null : client };
}

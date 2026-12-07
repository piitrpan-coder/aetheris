/**
 * Běh bez internetu pro web a ikonu na ploše (aplikace v tabletu ho nepoužívá).
 * Přednost má síť, aby se úpravy projevily hned; bez ní poslouží uložená kopie.
 * Nový soubor aplikace patří do seznamu, jinak bez internetu chybí.
 */
const CACHE = 'aetheris-v3';
const NETWORK_WAIT_MS = 4000;
const AUTH_CACHE = 'aetheris-drive-auth'; // přihlášení k Disku pro přehrávání

const FILES = [
    './',
    'index.html',
    'disk.html',
    'styles.css',
    'manifest.webmanifest',
    'icons/icon-180.png',
    'icons/icon-512.png',
    ...[
        'app', 'audio-engine', 'audio-metadata', 'audiobook-player', 'backup', 'book-info', 'book-meta',
        'cover-palette', 'drive-books', 'drive-client', 'drive-places', 'drive-sync', 'external-ui', 'foreign-host', 'foreign-runner', 'gestures', 'labels', 'library-home',
        'library-store', 'listen-stats', 'listen-ui', 'look-ui', 'palettes', 'platform', 'scene-registry',
        'settings', 'sleep-ui', 'stats-ui', 'timeline-helper', 'touch-lock', 'universe-ui', 'universe',
        'upload-ui', 'video-layer', 'visual-engine', 'voice-notes', 'wake-lock', 'webgl-helper'
    ].map(name => `js/${name}.js`),
    ...[
        'bioluminescent-forest', 'book-universe', 'cathedral-of-light', 'celestial-orrery', 'event-horizon',
        'example-firefly-forest', 'ink-smoke', 'lantern-river', 'lighthouse', 'living-painting',
        'rainy-night-tram', 'retro-kingdom-cinema', 'scene-kit', 'universe-draw', 'valley-painting',
        'wanderer', 'world-tree'
    ].map(name => `scenes/${name}.js`),
    'loops/lighthouse-calm.mp4',
    'loops/lighthouse-storm.mp4',
    'loops/lighthouse-poster.jpg'
];

self.addEventListener('install', event => {
    event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys()
            .then(names => Promise.all(names.filter(n => n !== CACHE && n !== AUTH_CACHE).map(n => caches.delete(n))))
            .then(() => self.clients.claim())
    );
});

/** Video si prohlížeč žádá po částech; z uložené celé kopie je potřeba část vyříznout. */
async function slice(response, range) {
    const match = /^bytes=(\d+)-(\d*)$/.exec(range || '');
    if (!response || !match) return response;
    const data = await response.arrayBuffer();
    const start = Number(match[1]);
    const end = Math.min(match[2] ? Number(match[2]) : data.byteLength - 1, data.byteLength - 1);
    return new Response(data.slice(start, end + 1), {
        status: 206,
        headers: {
            'Content-Type': response.headers.get('Content-Type') || 'application/octet-stream',
            'Content-Range': `bytes ${start}-${end}/${data.byteLength}`,
            'Content-Length': String(end - start + 1),
            'Accept-Ranges': 'bytes'
        }
    });
}

async function respond(request) {
    const range = request.headers.get('Range');
    const cache = await caches.open(CACHE);
    const stored = () => cache.match(request.url, { ignoreSearch: true });
    const network = fetch(request).then(async response => {
        if (response.status === 200 && !range) await cache.put(request.url.split('?')[0], response.clone());
        return response;
    });
    // Slabý signál nesmí nechat aplikaci viset, když kopii máme
    const timeout = new Promise(resolve => setTimeout(resolve, NETWORK_WAIT_MS)).then(stored);
    try {
        return (await Promise.race([network, timeout])) || await network;
    } catch (error) {
        const copy = await slice(await stored(), range);
        if (copy) return copy;
        throw error;
    }
}

// Stránka sama ven nesmí (kvůli cizím scénám), požadavky na Google za ni posílá worker
const GOOGLE_HOSTS = ['oauth2.googleapis.com', 'www.googleapis.com'];

self.addEventListener('message', event => {
    const { type, method, url, headers, body, binary } = event.data || {};
    const port = event.ports[0];
    if (type !== 'google' || !port) return;
    const target = new URL(url);
    if (target.protocol !== 'https:' || !GOOGLE_HOSTS.includes(target.host)) {
        port.postMessage({ status: 403, text: '' });
        return;
    }
    event.waitUntil(
        fetch(target, { method, headers, body, cache: 'no-store' })
            .then(async res => port.postMessage(binary && res.ok
                ? { status: res.status, blob: await res.blob() }
                : { status: res.status, text: await res.text() }))
            .catch(() => port.postMessage({ status: 0, text: '' }))
    );
});

/** Přihlášení se obnovuje tady, protože stránka se zamčeným telefonem spí. */
async function driveToken(force) {
    const cache = await caches.open(AUTH_CACHE);
    const stored = await cache.match('auth');
    if (!stored) return '';
    const auth = await stored.json();
    if (!force && auth.accessToken && Date.now() < auth.accessUntil - 60000) return auth.accessToken;
    const res = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            client_id: auth.clientId, client_secret: auth.clientSecret,
            refresh_token: auth.refreshToken, grant_type: 'refresh_token'
        }).toString()
    });
    const data = await res.json();
    if (!data.access_token) return '';
    await cache.put('auth', new Response(JSON.stringify({
        ...auth, accessToken: data.access_token, accessUntil: Date.now() + (data.expires_in || 0) * 1000
    })));
    return data.access_token;
}

/** Přehrávač neumí poslat přihlášení, proto mu soubor z Disku podává worker. */
async function driveStream(request, url) {
    const id = url.pathname.split('/').pop();
    const size = Number(url.searchParams.get('size'));
    const match = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('Range') || '');
    const start = match ? Number(match[1]) : 0;
    const end = match && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    const load = async force => {
        const headers = { Authorization: `Bearer ${await driveToken(force)}` };
        if (match) headers.Range = `bytes=${start}-${end}`;
        return fetch(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`, { headers });
    };
    let answer = await load(false);
    if (answer.status === 401) answer = await load(true);
    if (!answer.ok) return new Response('', { status: answer.status });
    const out = {
        'Content-Type': url.searchParams.get('type') || 'audio/mpeg',
        'Content-Length': String(end - start + 1),
        'Accept-Ranges': 'bytes'
    };
    if (match) out['Content-Range'] = `bytes ${start}-${end}/${size}`;
    return new Response(answer.body, { status: match ? 206 : 200, headers: out });
}

self.addEventListener('fetch', event => {
    const { request } = event;
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.origin !== self.location.origin) return;
    if (url.pathname.includes('/drive-stream/')) event.respondWith(driveStream(request, url));
    else event.respondWith(respond(request));
});

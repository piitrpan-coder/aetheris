// Zkouška: podává přehrávači soubor z Disku, protože <audio> neumí poslat přihlášení.
const API = 'https://www.googleapis.com/drive/v3/files/';
const STORE = 'zkouska-disk-token';
const CHUNK = 1024 * 1024;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

// Worker se zamčeným telefonem může skončit a znovu naběhnout, proto token leží v úložišti
async function token() {
    const stored = await (await caches.open(STORE)).match('token');
    return stored ? stored.text() : '';
}

async function stream(request, url) {
    const id = url.pathname.split('/').pop();
    const size = Number(url.searchParams.get('size'));
    const match = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('Range') || '');
    const start = match ? Number(match[1]) : 0;
    let end = match && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
    if (url.searchParams.has('parts')) end = Math.min(end, start + CHUNK - 1);
    const headers = { Authorization: `Bearer ${await token()}` };
    if (match) headers.Range = `bytes=${start}-${end}`;
    const answer = await fetch(`${API}${encodeURIComponent(id)}?alt=media`, { headers });
    if (!answer.ok) return new Response('', { status: answer.status });
    const out = {
        'Content-Type': url.searchParams.get('type') || 'audio/mpeg',
        'Content-Length': String((match ? end : size - 1) - (match ? start : 0) + 1),
        'Accept-Ranges': 'bytes'
    };
    if (match) out['Content-Range'] = `bytes ${start}-${end}/${size}`;
    return new Response(answer.body, { status: match ? 206 : 200, headers: out });
}

self.addEventListener('fetch', event => {
    const url = new URL(event.request.url);
    if (url.origin === self.location.origin && url.pathname.includes('/zkouska-disk/stream/')) {
        event.respondWith(stream(event.request, url));
    }
});

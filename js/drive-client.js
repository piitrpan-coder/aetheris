/**
 * Google Drive: přihlášení opsáním kódu a jeden soubor aplikace.
 * Oprávnění drive.file dovoluje vidět jen soubory, které aplikace sama vytvořila.
 * (Skrytou složku drive.appdata Google u přihlášení kódem odmítá, ač ji dokumentace uvádí.)
 * Údaje přihlášení se ukládají mimo předponu `aetheris_`, aby se nedostaly do záloh.
 */
const KEY = 'aetherisdrive_v1';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const DEVICE_URL = 'https://oauth2.googleapis.com/device/code';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';
const FILE_NAME = 'aetheris-sync.json';

const form = fields => new URLSearchParams(fields).toString();
const FORM_HEADERS = { 'Content-Type': 'application/x-www-form-urlencoded' };

function parseJson(text) {
    try {
        return JSON.parse(text) || {};
    } catch (_) {
        return {};
    }
}

export class DriveError extends Error {
    constructor(message, code = '') {
        super(message);
        this.code = code;
    }
}

/**
 * @param request ({method, url, headers, body}) → {status, text}
 * @param storage localStorage
 */
export function createDriveClient({ request, storage, wait = ms => new Promise(r => setTimeout(r, ms)), now = Date.now }) {
    const read = () => parseJson(storage.getItem(KEY));
    const write = data => storage.setItem(KEY, JSON.stringify(data));
    let fileId = null;

    async function startLogin(clientId, clientSecret) {
        const res = await request({ method: 'POST', url: DEVICE_URL, headers: FORM_HEADERS, body: form({ client_id: clientId, scope: SCOPE }) });
        const data = parseJson(res.text);
        if (res.status !== 200 || !data.device_code) {
            // Důvod od Googlu se ukazuje celý, bez něj se chyba nastavení nedá dohledat
            const detail = data.error_description || data.error || data.error_code || '';
            const message = /client type/i.test(detail) ? 'Klient má špatný typ, v Console musí být „TVs and Limited Input devices“.'
                : data.error === 'invalid_client' ? 'Google tohle ID klienta nezná.'
                    : `Přihlášení se nepodařilo zahájit (${res.status}${detail ? `: ${detail}` : ''}).`;
            throw new DriveError(message, data.error);
        }
        return {
            clientId,
            clientSecret,
            deviceCode: data.device_code,
            userCode: data.user_code,
            url: data.verification_url,
            interval: (data.interval || 5) * 1000,
            expiresAt: now() + (data.expires_in || 1800) * 1000
        };
    }

    /** Čeká, až uživatel kód potvrdí; `cancelled` ukončí čekání. */
    async function finishLogin(login, cancelled = () => false) {
        let interval = login.interval;
        while (now() < login.expiresAt) {
            await wait(interval);
            if (cancelled()) return false;
            let res;
            try {
                res = await request({
                    method: 'POST', url: TOKEN_URL, headers: FORM_HEADERS,
                    body: form({
                        client_id: login.clientId, client_secret: login.clientSecret, device_code: login.deviceCode,
                        grant_type: 'urn:ietf:params:oauth:grant-type:device_code'
                    })
                });
            } catch (_) {
                continue; // během opisování kódu mohla stránka na chvíli ztratit síť
            }
            const data = parseJson(res.text);
            if (res.status === 200 && data.refresh_token) {
                write({
                    clientId: login.clientId, clientSecret: login.clientSecret, refreshToken: data.refresh_token,
                    accessToken: data.access_token, accessUntil: now() + (data.expires_in || 0) * 1000
                });
                return true;
            }
            if (data.error === 'authorization_pending') continue;
            if (data.error === 'slow_down') {
                interval += 5000;
                continue;
            }
            const reason = data.error === 'access_denied' ? 'Přístup byl zamítnut.'
                : data.error === 'invalid_client' ? 'Google nepřijal tajný klíč klienta.'
                    : `Přihlášení se nezdařilo (${res.status}: ${data.error_description || data.error || 'bez důvodu'}).`;
            throw new DriveError(reason, data.error);
        }
        throw new DriveError('Platnost kódu vypršela, zkus to znovu.', 'expired');
    }

    async function accessToken(force = false) {
        const auth = read();
        if (!auth.refreshToken) throw new DriveError('Google Drive není připojený.', 'signed_out');
        if (!force && auth.accessToken && now() < auth.accessUntil - 60_000) return auth.accessToken;
        const res = await request({
            method: 'POST', url: TOKEN_URL, headers: FORM_HEADERS,
            body: form({ client_id: auth.clientId, client_secret: auth.clientSecret, refresh_token: auth.refreshToken, grant_type: 'refresh_token' })
        });
        const data = parseJson(res.text);
        if (res.status !== 200 || !data.access_token) {
            if (data.error === 'invalid_grant') {
                write({ clientId: auth.clientId, clientSecret: auth.clientSecret });
                throw new DriveError('Přihlášení k Drive vypršelo, připoj ho znovu.', 'signed_out');
            }
            throw new DriveError('Google teď přihlášení neobnovil.', data.error);
        }
        write({ ...auth, accessToken: data.access_token, accessUntil: now() + (data.expires_in || 0) * 1000 });
        return data.access_token;
    }

    async function api(method, url, headers = {}, body = undefined, binary = false) {
        let res = await request({ method, url, headers: { ...headers, Authorization: `Bearer ${await accessToken()}` }, body, binary });
        if (res.status === 401) {
            res = await request({ method, url, headers: { ...headers, Authorization: `Bearer ${await accessToken(true)}` }, body, binary });
        }
        if (res.status < 200 || res.status >= 300) {
            const reason = parseJson(res.text).error?.message || '';
            throw new DriveError(`Drive odpověděl chybou ${res.status}. ${reason}`.trim(), String(res.status));
        }
        return binary ? res.blob : res.text;
    }

    /** Všechny zvukové soubory, které aplikace smí vidět. */
    async function listAudio() {
        const files = [];
        let pageToken = '';
        do {
            const query = form({
                q: "mimeType contains 'audio/' and trashed=false", pageSize: '1000',
                fields: 'nextPageToken,files(id,name,size,mimeType,parents)', ...(pageToken && { pageToken })
            });
            const data = parseJson(await api('GET', `${FILES_URL}?${query}`));
            files.push(...(data.files || []));
            pageToken = data.nextPageToken || '';
        } while (pageToken);
        return files;
    }

    /** Začátek souboru, kde jsou údaje o nahrávce a obal. */
    const readHead = (id, bytes) =>
        api('GET', `${FILES_URL}/${encodeURIComponent(id)}?alt=media`, { Range: `bytes=0-${bytes - 1}` }, undefined, true);

    async function findFile() {
        const query = form({ q: `name='${FILE_NAME}' and trashed=false`, orderBy: 'modifiedTime desc', fields: 'files(id)' });
        return parseJson(await api('GET', `${FILES_URL}?${query}`)).files?.[0]?.id || null;
    }

    /** Obsah synchronizačního souboru, nebo prázdný text, když ještě není. */
    async function download() {
        fileId = await findFile();
        return fileId ? api('GET', `${FILES_URL}/${fileId}?alt=media`) : '';
    }

    async function upload(content) {
        if (fileId) {
            await api('PATCH', `${UPLOAD_URL}/${fileId}?uploadType=media`, { 'Content-Type': 'application/json' }, content);
            return;
        }
        const boundary = 'aetheris-sync-boundary';
        const meta = JSON.stringify({ name: FILE_NAME });
        const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n`
            + `--${boundary}\r\nContent-Type: application/json\r\n\r\n${content}\r\n--${boundary}--`;
        const text = await api('POST', `${UPLOAD_URL}?uploadType=multipart`, { 'Content-Type': `multipart/related; boundary=${boundary}` }, body);
        fileId = parseJson(text).id || null;
    }

    return {
        startLogin,
        finishLogin,
        download,
        upload,
        listAudio,
        readHead,
        token: () => accessToken(),
        isConnected: () => Boolean(read().refreshToken),
        credentials: () => ({ clientId: read().clientId || '', clientSecret: read().clientSecret || '' }),
        signOut() {
            const { clientId, clientSecret } = read();
            fileId = null;
            write({ clientId, clientSecret });
        }
    };
}

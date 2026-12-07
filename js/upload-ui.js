/**
 * Panel „Nahrát z počítače“: zapne v aplikaci malý server, ukáže adresu s kódem a průběh.
 * Server běží jen po dobu otevřeného panelu; po zavření se obnoví knihovna.
 */
import { formatBytes } from './library-store.js';

export function createUploadUI({ native, showToast, onClosed }) {
    const $ = id => document.getElementById(id);
    const button = $('btnUpload');
    const modal = $('uploadModal');
    const info = $('uploadInfo');
    const url = $('uploadUrl');
    const code = $('uploadCode');
    const state = $('uploadState');
    let timer = null;
    let done = 0;

    const read = raw => {
        try {
            return JSON.parse(raw);
        } catch (_) {
            return { running: false };
        }
    };

    function render(status) {
        info.classList.toggle('is-hidden', !status.running || status.locked);
        if (!status.running) {
            state.textContent = status.error || 'Nahrávání se vypnulo. Zavři panel a otevři ho znovu.';
            return;
        }
        url.textContent = status.url;
        code.textContent = status.code;
        done = status.filesDone;
        if (status.locked) {
            state.textContent = 'Zablokováno po opakovaně špatném kódu. Zavři panel a otevři ho znovu.';
        } else if (status.current) {
            const percent = status.total > 0 ? Math.floor(status.received * 100 / status.total) : 0;
            state.textContent = `Přijímám ${status.current} · ${percent} % z ${formatBytes(status.total)}`;
        } else {
            state.textContent = done ? `Přijato souborů: ${done}` : 'Čekám na počítač…';
        }
    }

    function open() {
        done = 0;
        const status = read(native.uploadStart());
        render(status);
        modal.classList.remove('is-closed');
        clearInterval(timer);
        if (status.running) timer = setInterval(() => render(read(native.uploadStatus())), 700);
    }

    function close() {
        clearInterval(timer);
        const last = read(native.uploadStatus());
        if (last.running) done = last.filesDone;
        native.uploadStop();
        modal.classList.add('is-closed');
        if (done) showToast(`Nahráno souborů: ${done}`, 'success');
        // MediaStore potřebuje chvíli na zpracování posledního souboru
        onClosed();
        if (done) setTimeout(onClosed, 2500);
    }

    button.classList.remove('is-hidden');
    button.addEventListener('click', open);
    $('btnUploadClose').addEventListener('click', close);

    return { isOpen: () => !modal.classList.contains('is-closed') };
}

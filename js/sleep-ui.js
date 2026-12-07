/**
 * Panel „Spánek“: volba časovače, noční režim, historie „kde jsem usnul“ a tma po vypnutí,
 * ve které jde poslech prodloužit bez rozsvícení.
 */
import { formatTime } from './audiobook-player.js';

const POINT_LABELS = { start: 'Začátek', extend: 'Prodlouženo', end: 'Vypnuto' };

function formatWhen(ms, now = new Date()) {
    const date = new Date(ms);
    const time = date.toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
    const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 86400000);
    if (days === 0) return `Dnes ${time}`;
    if (days === 1) return `Včera ${time}`;
    return `${date.toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric' })} ${time}`;
}

function formatLeft(seconds) {
    return seconds > 60 ? `${Math.ceil(seconds / 60)} min` : `${Math.max(0, Math.ceil(seconds))} s`;
}

export function createSleepUI({ audiobook, settings, visual, showToast, closePanel, onWake }) {
    const overlay = document.getElementById('sleepOverlay');
    const hint = document.getElementById('sleepHint');
    const btnWake = document.getElementById('btnSleepWake');
    const veil = document.getElementById('nightVeil');
    const panel = document.getElementById('sleepPanel');
    const status = document.getElementById('sleepStatus');
    const modeButtons = [...document.querySelectorAll('#sleepModes [data-mode]')];
    const nightButtons = [...document.querySelectorAll('#nightModes [data-night]')];
    const history = document.getElementById('sleepHistory');

    let state = audiobook.getState();
    let wasFading = false;
    let wasAudible = false;
    let night = false;
    let historyKey = '';

    const isDark = () => !overlay.classList.contains('is-hidden');
    const canExtend = () => state.sleepFading || state.sleepGrace;
    const armedLabel = () => (state.sleepArmedMode === 'chapter'
        ? 'do konce další kapitoly'
        : `dalších ${Math.round(state.sleepArmedSec / 60)} min`);

    function updateHint() {
        if (!isDark()) return;
        if (state.sleepFading) hint.textContent = `Zvuk slábne. Klepni nebo zatřes a poslouchej ${armedLabel()}.`;
        else if (state.sleepGrace) hint.textContent = `Časovač vypnul. Klepni nebo zatřes a poslouchej ${armedLabel()}.`;
        else if (state.sleepMode !== 'off') hint.textContent = 'Prodlouženo.';
        else hint.textContent = '';
    }

    function darken() {
        overlay.classList.remove('is-hidden');
        updateHint();
    }

    function wake() {
        if (!isDark()) return;
        overlay.classList.add('is-hidden');
        onWake();
    }

    overlay.addEventListener('click', () => {
        if (canExtend()) {
            audiobook.extendSleep();
            return;
        }
        wake();
    });
    btnWake.addEventListener('click', e => {
        e.stopPropagation();
        wake();
    });

    function applyNight() {
        const mode = settings.get('nightMode');
        night = mode === 'on' || (mode === 'auto' && state.sleepMode !== 'off');
        veil.classList.toggle('is-on', night);
        visual.calm = night;
        nightButtons.forEach(btn => btn.classList.toggle('active', btn.dataset.night === mode));
    }

    function renderHistory(force = false) {
        if (panel.classList.contains('is-closed')) return;
        const log = state.hasChapters ? audiobook.getSleepLog() : [];
        const key = `${state.bookId}|${log.map(e => `${e.startedAt}:${e.points?.length}`).join(',')}`;
        if (key === historyKey && !force) return;
        historyKey = key;
        history.innerHTML = '';
        if (!log.length) {
            const empty = document.createElement('div');
            empty.className = 'setting-hint';
            empty.textContent = 'Až časovač poprvé vypne přehrávání, najdeš tu místa, kam se vrátit.';
            history.appendChild(empty);
            return;
        }
        for (const entry of log) {
            const row = document.createElement('div');
            row.className = 'sleep-entry';
            const title = document.createElement('div');
            title.className = 'setting-hint';
            const length = entry.mode === 'chapter' ? 'do konce kapitoly' : `${entry.mode} min`;
            title.textContent = `${formatWhen(entry.startedAt)} · časovač ${length}`;
            row.appendChild(title);
            const points = document.createElement('div');
            points.className = 'segmented-group';
            for (const point of entry.points || []) {
                const btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'glass-pill mini-pill';
                btn.textContent = `${POINT_LABELS[point.kind] || ''}: kap. ${point.chapter + 1} · ${formatTime(point.time)}`;
                btn.addEventListener('click', () => jumpTo(point));
                points.appendChild(btn);
            }
            row.appendChild(points);
            history.appendChild(row);
        }
    }

    async function jumpTo(point) {
        const previous = { index: state.currentIndex, time: audiobook.getCurrentTime() };
        closePanel();
        await audiobook.selectChapter(point.chapter, true, point.time);
        showToast(`Kapitola ${point.chapter + 1} od ${formatTime(point.time)}`, 'info', {
            label: `Zpět na ${previous.index + 1}. (${formatTime(previous.time)})`,
            run: () => audiobook.selectChapter(previous.index, true, previous.time)
        });
    }

    modeButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            const mode = btn.dataset.mode;
            audiobook.setSleepMode(mode);
            if (mode === 'off') {
                showToast('Časovač vypnut', 'info');
                return;
            }
            closePanel();
            showToast(mode === 'chapter' ? 'Zastaví se na konci kapitoly' : `Zastaví se za ${mode} minut`, 'info');
        });
    });

    nightButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            settings.set('nightMode', btn.dataset.night);
            applyNight();
        });
    });

    return {
        render(next) {
            state = next;
            // Se začátkem slábnutí obrazovka ztmavne a čeká na „ještě nespím“
            if (state.sleepFading && !wasFading) darken();
            wasFading = state.sleepFading;
            applyNight();
            updateHint();

            modeButtons.forEach(btn => {
                btn.classList.toggle('active', btn.dataset.mode === state.sleepMode);
                btn.disabled = !state.hasChapters;
            });
            if (state.sleepMode === 'off') status.textContent = 'Vypnuto';
            else if (state.sleepMode === 'chapter') status.textContent = 'Do konce kapitoly';
            else status.textContent = `Zbývá ${formatLeft(state.sleepSecondsLeft)}`;
            renderHistory();
        },
        opened() {
            renderHistory(true);
        },
        /** Časovač vypnul přehrávání. */
        fired: darken,
        /** Volá se každý snímek: přehrávání obnovené bez časovače (oznámení, sluchátka) ukončí tmu. */
        frame(audible) {
            if (audible && !wasAudible && state.sleepMode === 'off') wake();
            wasAudible = audible;
        },
        isDark,
        isFading: () => Boolean(state.sleepFading),
        isNight: () => night
    };
}

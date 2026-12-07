/**
 * Režim „Jiný přehrávač“: lišta s tím, co hraje ve Storytelu, Spotify, VLC a podobně.
 * Zvuk pro vizualizaci bere nativní část z celkového výstupu tabletu; název a ovládání
 * jsou dostupné jen s „přístupem k oznámením“, který si uživatel zapíná sám.
 */
import { externalBook, externalJourney } from './book-info.js';
import { setIcon, initials } from './labels.js';

const POLL_MS = 500;
const SONG_LIMIT_MS = 12 * 60 * 1000;   // kratší stopy bereme jako hudbu, delší jako mluvené slovo

export function createExternalUI({ native, audio, getSkipSteps, formatTime, onModeStart, onModeEnd, showToast }) {
    const $ = id => document.getElementById(id);
    const bar = $('externalBar');
    const cover = $('extCover');
    const placeholder = $('extCoverPlaceholder');
    const title = $('extTitle');
    const meta = $('extMeta');
    const access = $('btnExtAccess');
    const progress = $('extProgressRow');
    const slider = $('extSeekSlider');
    const current = $('extTimeCurrent');
    const total = $('extTimeDuration');
    const play = $('btnExtPlay');
    const back = $('btnExtBack');
    const fwd = $('btnExtFwd');
    const prev = $('btnExtPrev');
    const next = $('btnExtNext');
    const transport = play.closest('.ab-transport-row');

    let state = {};
    let timer = null;
    let seeking = false;
    let artKey = '';

    const active = () => audio.mode === 'external';

    function read() {
        try {
            return JSON.parse(native.externalState() || '{}');
        } catch (_) {
            return {};
        }
    }

    function showArt() {
        const key = state.found ? `${state.package}|${state.title}|${state.album}` : '';
        if (key !== artKey) {
            artKey = key;
            const url = key ? native.externalArt?.() || '' : '';
            if (url) cover.src = url;
            else cover.removeAttribute('src');
        }
        const hasArt = cover.hasAttribute('src');
        cover.classList.toggle('is-hidden', !hasArt);
        placeholder.classList.toggle('is-hidden', hasArt);
        placeholder.textContent = initials(state.title || state.app || 'Jiný přehrávač');
    }

    function render() {
        bar.classList.toggle('is-hidden', !active());
        if (!active()) return;
        showArt();
        const found = Boolean(state.found);
        title.textContent = found ? state.title || state.app || 'Jiný přehrávač' : 'Jiný přehrávač';
        let note;
        if (found) note = [state.app, state.artist].filter(Boolean).join(' • ');
        else if (!state.access) note = 'Název a ovládání vyžadují přístup k oznámením.';
        else note = 'Pusť něco ve Storytelu, Spotify, VLC nebo jinde.';
        if (state.listening === false) note = 'Bez oprávnění k nahrávání zvuku scéna na zvuk nereaguje.';
        meta.textContent = note;
        access.classList.toggle('is-hidden', state.access !== false);

        const timed = found && state.durationMs > 0;
        progress.classList.toggle('is-hidden', !timed);
        if (timed) {
            const length = state.durationMs / 1000;
            slider.max = String(length);
            slider.disabled = !state.canSeek;
            if (!seeking) {
                slider.value = String(state.positionMs / 1000);
                current.textContent = formatTime(state.positionMs / 1000);
            }
            total.textContent = formatTime(length);
        }
        const steps = getSkipSteps();
        back.textContent = `−${steps.back} s`;
        fwd.textContent = `+${steps.fwd} s`;
        setIcon(play, state.playing ? 'pause' : 'play');
        // Bez nalezeného přehrávače není co ovládat, řádek tlačítek by jen zabíral místo.
        transport.classList.toggle('is-hidden', !found);
        prev.disabled = !state.canPrev;
        next.disabled = !state.canNext;
    }

    function poll() {
        if (!active()) {
            clearInterval(timer);
            timer = null;
            state = {};
            artKey = '';
            render();
            onModeEnd();
            return;
        }
        state = read();
        audio.setPlayingState(state.playing);
        audio.speechLike = !(state.durationMs > 0 && state.durationMs < SONG_LIMIT_MS);
        render();
    }

    function command(name, value = 0) {
        native.externalCommand(name, value);
        setTimeout(poll, 150);
    }

    play.addEventListener('click', () => command('toggle'));
    prev.addEventListener('click', () => command('prev'));
    next.addEventListener('click', () => command('next'));
    back.addEventListener('click', () => command('skip', -getSkipSteps().back * 1000));
    fwd.addEventListener('click', () => command('skip', getSkipSteps().fwd * 1000));
    slider.addEventListener('input', () => {
        seeking = true;
        current.textContent = formatTime(Number(slider.value));
    });
    slider.addEventListener('change', () => {
        seeking = false;
        command('seek', Number(slider.value) * 1000);
    });
    access.addEventListener('click', () => {
        showToast('V seznamu zapni „Aetheris“ a vrať se zpět.', 'info');
        native.openMediaAccessSettings();
    });

    return {
        async start() {
            audio.attachExternal();
            state = read();
            await onModeStart();
            poll();
            clearInterval(timer);
            timer = setInterval(poll, POLL_MS);
        },
        render,
        book: () => externalBook(state),
        journey: () => externalJourney(state),
        toggle: () => command('toggle'),
        skip: seconds => command('skip', seconds * 1000),
        canControl: () => Boolean(state.found),
        isPlaying: () => Boolean(state.playing)
    };
}

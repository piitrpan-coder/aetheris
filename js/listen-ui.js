/**
 * Panel „Poslech“: rychlost, zesílení hlasu a přeskakování ticha pro otevřenou knihu,
 * a funkce tlačítek na sluchátkách (společná všem knihám).
 */
import { RATE_MIN, RATE_MAX, RATE_STEP } from './audiobook-player.js';
import { formatDuration } from './book-meta.js';

export function formatRate(rate) {
    return `${String(rate).replace('.', ',')}×`;
}

export function createListenUI({ audiobook, settings }) {
    const panel = document.getElementById('listenPanel');
    const rateValue = document.getElementById('rateValue');
    const btnSlower = document.getElementById('btnRateDown');
    const btnFaster = document.getElementById('btnRateUp');
    const rateButtons = [...panel.querySelectorAll('[data-rate]')];
    const boostButtons = [...panel.querySelectorAll('[data-boost]')];
    const silenceButtons = [...panel.querySelectorAll('[data-silence]')];
    const silenceHint = document.getElementById('silenceHint');
    const headsetButtons = [...panel.querySelectorAll('[data-headset]')];

    let state = audiobook.getState();

    function render(next = state) {
        state = next;
        if (panel.classList.contains('is-closed')) return;
        const open = state.hasChapters;
        rateValue.textContent = formatRate(state.playbackRate);
        btnSlower.disabled = !open || state.playbackRate <= RATE_MIN;
        btnFaster.disabled = !open || state.playbackRate >= RATE_MAX;
        for (const btn of rateButtons) {
            btn.classList.toggle('active', Number(btn.dataset.rate) === state.playbackRate);
            btn.disabled = !open;
        }
        for (const btn of boostButtons) {
            btn.classList.toggle('active', Number(btn.dataset.boost) === state.voiceBoost);
            btn.disabled = !open;
        }
        const canSkip = open && state.canSkipSilence;
        for (const btn of silenceButtons) {
            btn.classList.toggle('active', (btn.dataset.silence === 'on') === state.skipSilence);
            btn.disabled = !canSkip;
        }
        if (open && !state.canSkipSilence) {
            silenceHint.textContent = 'Funguje jen u knih uložených v tabletu.';
        } else if (state.skipSilence && state.silenceSavedSec >= 60) {
            silenceHint.textContent = `Od otevření knihy ušetřeno ${formatDuration(state.silenceSavedSec)}.`;
        } else if (state.skipSilence && state.silenceSavedSec > 0) {
            silenceHint.textContent = `Od otevření knihy ušetřeno ${state.silenceSavedSec} s.`;
        } else {
            silenceHint.textContent = 'Delší pauzy proběhnou zrychleně.';
        }
        for (const btn of headsetButtons) {
            btn.classList.toggle('active', settings.get(btn.dataset.headset) === btn.dataset.value);
        }
    }

    const setRate = value => audiobook.setPlaybackRate(value);
    btnSlower.addEventListener('click', () => setRate(state.playbackRate - RATE_STEP));
    btnFaster.addEventListener('click', () => setRate(state.playbackRate + RATE_STEP));
    rateButtons.forEach(btn => btn.addEventListener('click', () => setRate(Number(btn.dataset.rate))));
    boostButtons.forEach(btn => btn.addEventListener('click', () => {
        audiobook.setListening({ voiceBoost: Number(btn.dataset.boost) });
    }));
    silenceButtons.forEach(btn => btn.addEventListener('click', () => {
        audiobook.setListening({ skipSilence: btn.dataset.silence === 'on' });
    }));
    headsetButtons.forEach(btn => btn.addEventListener('click', () => {
        settings.set(btn.dataset.headset, btn.dataset.value);
        render();
    }));

    return {
        render,
        opened() {
            render(audiobook.getState());
        }
    };
}

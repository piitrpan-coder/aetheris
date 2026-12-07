import { IS_IOS } from './platform.js';

/** Rozebere data z tabletu: pět pásem, volitelně spektrum a tvar vlny oddělené svislítkem. */
export function parseNativeFrame(text) {
    const [bands = '', spectrum, wave] = String(text).split('|');
    const numbers = part => (part ? part.split(',').map(Number) : null);
    return { bands, spectrum: numbers(spectrum), wave: numbers(wave) };
}

const SPECTRUM_LOW_HZ = 60;
const SPECTRUM_HIGH_HZ = 12000;
const BIN_HZ = 47;               // rozteč košů webového analyzéru, na kterou jsou scény zvyklé

/** Roztáhne logaritmické spektrum z tabletu na lineární koše. */
export function spreadSpectrum(spectrum, target) {
    const span = Math.log(SPECTRUM_HIGH_HZ / SPECTRUM_LOW_HZ);
    const last = spectrum.length - 1;
    for (let i = 0; i < target.length; i++) {
        const hz = Math.max(SPECTRUM_LOW_HZ, i * BIN_HZ);
        const at = Math.log(hz / SPECTRUM_LOW_HZ) / span * spectrum.length - 0.5;
        if (hz > SPECTRUM_HIGH_HZ) {
            target[i] = 0;
            continue;
        }
        const x = Math.min(last, Math.max(0, at));
        const low = Math.floor(x);
        const high = Math.min(last, low + 1);
        target[i] = spectrum[low] + (spectrum[high] - spectrum[low]) * (x - low);
    }
}

export function stretchWave(wave, target) {
    const last = wave.length - 1;
    for (let i = 0; i < target.length; i++) {
        const x = i / Math.max(1, target.length - 1) * last;
        const low = Math.floor(x);
        const high = Math.min(last, low + 1);
        target[i] = wave[low] + (wave[high] - wave[low]) * (x - low);
    }
}

/**
 * Zvukový engine & frekvenční analýza v reálném čase
 * Podporuje: Mikrofon (s 30Hz high-pass filtrem), Ambient Demo syntezátor a Audioknihu / audio soubory.
 * Zahrnuje adaptivní normalizaci hlasového pásma pro přirozenou reakci na mluvené slovo.
 */
export class AudioEngine {
    /** @param directPlayback knihy hraje přímo audio prvek, vizualizace dostává napodobený rytmus */
    constructor({ directPlayback = IS_IOS } = {}) {
        this.directPlayback = directPlayback;
        this.isDirectAudio = false;
        this.ctx = null;
        this.analyser = null;
        this.dataArray = null;
        this.waveArray = null;
        this.currentSource = null;
        this.micStream = null;
        this.micFilter = null;
        this.fileMediaSource = null;
        this.voiceBoost = 0;
        this.boostComp = null;
        this.boostGain = null;
        this.boundAudioEl = null;
        this.synthNodes = null;
        this.synthTimer = null;
        this.mode = 'none'; // 'mic' | 'synth' | 'audiobook' | 'external'
        this.isNativeAudio = false;
        this.isPlaying = false;
        this.sensitivity = 1.35;

        // Vyhlazené energetické hodnoty pro animace
        this.bands = {
            subBass: 0,
            bass: 0,
            mids: 0,
            highs: 0,
            voice: 0,
            voiceNorm: 0,
            speechPresence: 0,
            overall: 0
        };

        this.voicePeak = 0.25;
        this.voiceSlow = 0;
        this.lastOnset = 0;
        this.beatEnergy = 0;
        this.beatThreshold = 0.45;
        this.beatDecay = 0.94;
        this.isBeat = false;
    }

    initContext() {
        if (!this.ctx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            this.ctx = new AudioCtx();
            this.analyser = this.ctx.createAnalyser();
            this.analyser.fftSize = 1024;
            this.analyser.smoothingTimeConstant = 0.82;
            this.dataArray = new Uint8Array(this.analyser.frequencyBinCount);
            this.waveArray = new Uint8Array(this.analyser.fftSize);
        }
        if (this.ctx.state === 'suspended') {
            this.ctx.resume();
        }
    }

    stopCurrentSource({ keepAudioElement = false, keepNativeAudio = false } = {}) {
        if (this.mode === 'external') {
            this.mode = 'none';
            try { window.AetherisNative?.externalStop?.(); } catch (_) {}
        }

        // Zastavení mikrofonu a jeho filtru
        if (this.micStream) {
            this.micStream.getTracks().forEach(track => track.stop());
            this.micStream = null;
        }
        if (this.micFilter) {
            try { this.micFilter.disconnect(); } catch (_) {}
            this.micFilter = null;
        }

        // Zastavení syntezátoru
        if (this.synthTimer) {
            clearInterval(this.synthTimer);
            this.synthTimer = null;
        }
        if (this.synthNodes) {
            try {
                this.synthNodes.masterGain.disconnect();
                this.synthNodes.oscs.forEach(o => o.stop());
            } catch (_) {}
            this.synthNodes = null;
        }

        // Pozastavení audio elementu, pokud přecházíme na jiný zdroj
        if (!keepAudioElement && this.boundAudioEl && !this.boundAudioEl.paused) {
            this.boundAudioEl.pause();
        }

        // Pozastavení nativního Android přehrávače, pokud přecházíme na jiný zdroj
        if (!keepNativeAudio && this.isNativeAudio) {
            this.isNativeAudio = false;
            try {
                window.AetherisNative?.nativePause?.();
            } catch (_) {}
        }

        if (this.currentSource && this.currentSource !== this.fileMediaSource) {
            try { this.currentSource.disconnect(); } catch (_) {}
        }
        this.currentSource = null;
        this.isDirectAudio = false;
    }

    async startMicrophone() {
        this.initContext();
        this.stopCurrentSource();

        const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
                echoCancellation: false,
                noiseSuppression: false,
                autoGainControl: false
            }
        });

        this.micStream = stream;
        this.currentSource = this.ctx.createMediaStreamSource(stream);

        // Jemný high-pass filtr (30 Hz) odstraňuje DC offset a mechanické dunění mikrofonu
        this.micFilter = this.ctx.createBiquadFilter();
        this.micFilter.type = 'highpass';
        this.micFilter.frequency.value = 30;

        this.currentSource.connect(this.micFilter);
        this.micFilter.connect(this.analyser);

        this.mode = 'mic';
        this.isPlaying = true;
    }

    startAmbientSynth() {
        this.initContext();
        this.stopCurrentSource();

        const masterGain = this.ctx.createGain();
        masterGain.gain.value = 0.28;

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 420;
        filter.Q.value = 3.5;

        filter.connect(masterGain);
        masterGain.connect(this.analyser);
        masterGain.connect(this.ctx.destination);

        // 6 harmonických akordových oscilátorů (Dm9 -> Bbmaj7 -> C6/9 -> Am7)
        const chordProgression = [
            [73.42, 110.0, 146.83, 174.61, 220.0, 329.63], // Dm9
            [58.27, 116.54, 146.83, 174.61, 220.0, 293.66], // Bbmaj7
            [65.41, 98.0, 130.81, 164.81, 196.0, 293.66],   // C6/9
            [55.0, 110.0, 130.81, 164.81, 196.0, 261.63]    // Am7
        ];

        const oscs = chordProgression[0].map((freq, idx) => {
            const osc = this.ctx.createOscillator();
            const oscGain = this.ctx.createGain();
            osc.type = idx % 2 === 0 ? 'sawtooth' : 'triangle';
            osc.frequency.value = freq;
            osc.detune.value = (idx - 2.5) * 6;
            oscGain.gain.value = idx === 0 ? 0.35 : 0.14;
            osc.connect(oscGain);
            oscGain.connect(filter);
            osc.start();
            return osc;
        });

        let step = 0;
        const chimeNotes = [587.33, 659.25, 880.0, 1046.5, 1318.5];

        this.synthTimer = setInterval(() => {
            if (!this.isPlaying || this.mode !== 'synth') return;
            const now = this.ctx.currentTime;

            if (step % 8 === 0) {
                const chord = chordProgression[(step / 8) % chordProgression.length];
                oscs.forEach((osc, i) => {
                    osc.frequency.setTargetAtTime(chord[i], now, 0.4);
                });
            }

            if (step % 2 === 0) {
                const kickOsc = this.ctx.createOscillator();
                const kickGain = this.ctx.createGain();
                kickOsc.type = 'sine';
                kickOsc.frequency.setValueAtTime(115, now);
                kickOsc.frequency.exponentialRampToValueAtTime(38, now + 0.28);
                kickGain.gain.setValueAtTime(0.75, now);
                kickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
                kickOsc.connect(kickGain);
                kickGain.connect(masterGain);
                kickOsc.start(now);
                kickOsc.stop(now + 0.56);

                filter.frequency.setTargetAtTime(950, now, 0.04);
                filter.frequency.setTargetAtTime(340, now + 0.12, 0.25);
            }

            if (step % 2 === 1 || step % 4 === 0) {
                const chimeOsc = this.ctx.createOscillator();
                const chimeGain = this.ctx.createGain();
                chimeOsc.type = 'sine';
                chimeOsc.frequency.value = chimeNotes[step % chimeNotes.length];
                chimeGain.gain.setValueAtTime(0.12, now);
                chimeGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.45);
                chimeOsc.connect(chimeGain);
                chimeGain.connect(masterGain);
                chimeOsc.start(now);
                chimeOsc.stop(now + 0.46);
            }

            step++;
        }, 460);

        this.synthNodes = { masterGain, oscs };
        this.mode = 'synth';
        this.isPlaying = true;
    }

    /**
     * Připojí sdílený HTMLAudioElement (používaný přehrávačem audioknih) k Web Audio API.
     */
    attachAudioElement(audioEl) {
        if (this.directPlayback) {
            this.stopCurrentSource({ keepAudioElement: true });
            this.boundAudioEl = audioEl;
            this.dataArray ||= new Uint8Array(512);
            this.waveArray ||= new Uint8Array(1024);
            this.isDirectAudio = true;
            this.isNativeAudio = false;
            this.mode = 'audiobook';
            this.isPlaying = !audioEl.paused;
            return;
        }
        this.initContext();
        this.stopCurrentSource({ keepAudioElement: true });

        this.boundAudioEl = audioEl;
        if (!this.fileMediaSource) {
            this.fileMediaSource = this.ctx.createMediaElementSource(audioEl);
            this.fileMediaSource.connect(this.analyser);
            this.boostComp = this.ctx.createDynamicsCompressor();
            this.boostGain = this.ctx.createGain();
            this.fileMediaSource.connect(this.boostComp);
            this.boostComp.connect(this.boostGain);
            this.boostGain.connect(this.ctx.destination);
            this.setVoiceBoost(this.voiceBoost);
        }

        this.currentSource = this.fileMediaSource;
        this.isNativeAudio = false;
        this.mode = 'audiobook';
        this.isPlaying = !audioEl.paused;
    }

    /** Před spuštěním audio prvku; při přímém přehrávání se zvukový kontext nezakládá. */
    prepareElementPlayback() {
        if (!this.isDirectAudio) this.initContext();
    }

    /** Napodobený rytmus řeči, když skutečný zvuk není k dispozici: [sub, bas, středy, výšky, hlas]. */
    cadenceBands() {
        const t = performance.now() * 0.001;
        const cadence = Math.max(0, Math.sin(t * 2.4) * 0.5 + Math.sin(t * 5.7) * 0.3 + 0.35);
        return [
            0.08 + cadence * 0.14,
            0.12 + cadence * 0.22,
            0.16 + cadence * 0.32,
            0.06 + cadence * 0.16,
            0.18 + cadence * 0.36
        ];
    }

    /**
     * Připojí nativní Android MediaPlayer + Visualizer (mimo WebView audio proud).
     */
    attachNativePlayer() {
        this.stopCurrentSource({ keepNativeAudio: true });
        if (!this.dataArray) this.dataArray = new Uint8Array(512);
        if (!this.waveArray) this.waveArray = new Uint8Array(1024);
        this.isNativeAudio = true;
        this.mode = 'audiobook';
        this.isPlaying = true;
    }

    /** Zvuk jiné aplikace: tablet ho rozebírá nativně, tady se nic nepřehrává. */
    attachExternal() {
        this.stopCurrentSource();
        if (!this.dataArray) this.dataArray = new Uint8Array(512);
        if (!this.waveArray) this.waveArray = new Uint8Array(1024);
        window.AetherisNative.externalStart();
        this.isNativeAudio = true;
        this.mode = 'external';
        this.speechLike = true;
        this.isPlaying = false;
    }

    /** Zesílení hlasu pro zvuk přehrávaný ve stránce; knihy z tabletu zesiluje nativní přehrávač. */
    setVoiceBoost(level) {
        this.voiceBoost = level;
        if (!this.boostComp) return;
        const preset = [
            { threshold: 0, ratio: 1, gain: 1 },
            { threshold: -24, ratio: 3, gain: 1.4 },
            { threshold: -30, ratio: 4, gain: 1.8 },
            { threshold: -36, ratio: 6, gain: 2.2 }
        ][level] || { threshold: 0, ratio: 1, gain: 1 };
        this.boostComp.threshold.value = preset.threshold;
        this.boostComp.ratio.value = preset.ratio;
        this.boostGain.gain.value = preset.gain;
    }

    setPlayingState(playing) {
        this.isPlaying = Boolean(playing);
    }

    toggleSynthPlayPause() {
        if (this.mode !== 'synth' || !this.synthNodes) {
            return this.isPlaying;
        }
        if (this.isPlaying) {
            this.synthNodes.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
            this.isPlaying = false;
        } else {
            this.synthNodes.masterGain.gain.setTargetAtTime(0.28, this.ctx.currentTime, 0.05);
            this.isPlaying = true;
        }
        return this.isPlaying;
    }

    applyBands(rawSub, rawBass, rawMids, rawHighs, rawVoice) {
        const smooth = (curr, target, up = 0.45, down = 0.16) =>
            target > curr ? curr + (target - curr) * up : curr + (target - curr) * down;

        this.bands.subBass = smooth(this.bands.subBass, rawSub);
        this.bands.bass = smooth(this.bands.bass, rawBass);
        this.bands.mids = smooth(this.bands.mids, rawMids);
        this.bands.highs = smooth(this.bands.highs, rawHighs);
        this.bands.voice = smooth(this.bands.voice, rawVoice, 0.38, 0.14);

        // Adaptivní normalizace hlasitosti pro mluvené slovo
        if (rawVoice > this.voicePeak) {
            this.voicePeak = this.voicePeak + (rawVoice - this.voicePeak) * 0.35;
        } else {
            this.voicePeak = Math.max(0.14, this.voicePeak * 0.996);
        }
        const targetVoiceNorm = Math.min(1.2, (rawVoice / Math.max(0.14, this.voicePeak)) * 0.85);
        this.bands.voiceNorm = smooth(this.bands.voiceNorm, targetVoiceNorm, 0.32, 0.12);

        const speechTarget = rawVoice > 0.045 ? Math.min(1, (rawVoice - 0.03) * 4.5) : 0;
        this.bands.speechPresence = smooth(this.bands.speechPresence, speechTarget, 0.25, 0.08);

        this.bands.overall =
            this.bands.subBass * 0.34 +
            this.bands.bass * 0.26 +
            this.bands.mids * 0.22 +
            this.bands.highs * 0.08 +
            this.bands.voiceNorm * 0.1;

        // U mluveného slova není co počítat jako úder bubnu: zvýrazní se jen nástup věty
        if (this.mode === 'audiobook' || (this.mode === 'external' && this.speechLike)) {
            const now = performance.now();
            this.isBeat = rawVoice > 0.2 && rawVoice > this.voiceSlow * 1.6 && now - this.lastOnset > 600;
            if (this.isBeat) this.lastOnset = now;
            this.voiceSlow += (rawVoice - this.voiceSlow) * 0.04;
            return;
        }

        // Adaptivní detekce úderu (Beat detection)
        const kickEnergy = rawSub * 0.65 + rawBass * 0.35;
        if (kickEnergy > this.beatThreshold && kickEnergy > this.beatEnergy * 1.12) {
            this.isBeat = true;
            this.beatEnergy = kickEnergy;
            this.beatThreshold = Math.max(0.35, kickEnergy * 0.92);
        } else {
            this.isBeat = false;
            this.beatEnergy *= 0.9;
            this.beatThreshold = Math.max(0.28, this.beatThreshold * this.beatDecay);
        }
    }

    fillSyntheticArraysFromBands() {
        if (!this.dataArray || !this.waveArray) return;
        const t = performance.now() * 0.004;
        const { subBass, bass, mids, highs, voiceNorm } = this.bands;
        const dLen = this.dataArray.length;
        for (let i = 0; i < dLen; i++) {
            const p = i / dLen;
            let v = p < 0.03 ? subBass : (p < 0.1 ? bass : (p < 0.45 ? mids : highs));
            v *= 0.78 + 0.22 * Math.sin(t * 2.1 + i * 0.18);
            this.dataArray[i] = Math.min(255, Math.max(0, (v * 185) | 0));
        }
        const wLen = this.waveArray.length;
        const amp = Math.min(1, 0.12 + voiceNorm * 0.65 + bass * 0.25) * 76;
        for (let i = 0; i < wLen; i++) {
            const wave = Math.sin(t * 3.5 + i * 0.05) * 0.65 + Math.sin(t * 7.2 + i * 0.11) * 0.35;
            this.waveArray[i] = Math.min(255, Math.max(0, (128 + wave * amp) | 0));
        }
    }

    update() {
        if (!this.isPlaying || (!this.isNativeAudio && !this.isDirectAudio && !this.analyser)) {
            this.bands.subBass *= 0.92;
            this.bands.bass *= 0.92;
            this.bands.mids *= 0.92;
            this.bands.highs *= 0.92;
            this.bands.voice *= 0.9;
            this.bands.voiceNorm *= 0.9;
            this.bands.speechPresence *= 0.92;
            this.bands.overall *= 0.92;
            this.isBeat = false;
            return;
        }

        if (this.isDirectAudio) {
            this.applyBands(...this.cadenceBands());
            this.fillSyntheticArraysFromBands();
            return;
        }

        if (this.isNativeAudio) {
            let rawSub = 0, rawBass = 0, rawMids = 0, rawHighs = 0, rawVoice = 0;
            const frame = parseNativeFrame(window.AetherisNative?.getNativeBands?.() || '');
            const csv = frame.bands;
            if (csv) {
                const parts = csv.split(',');
                if (parts.length >= 5) {
                    const s = this.sensitivity;
                    rawSub = Math.min(1.5, (parseFloat(parts[0]) || 0) * s);
                    rawBass = Math.min(1.5, (parseFloat(parts[1]) || 0) * s);
                    rawMids = Math.min(1.5, (parseFloat(parts[2]) || 0) * s);
                    rawHighs = Math.min(1.5, (parseFloat(parts[3]) || 0) * s);
                    rawVoice = Math.min(1.5, (parseFloat(parts[4]) || 0) * s);
                }
            } else if (this.mode !== 'external') {
                // Jemná záložní kadence, pokud nebylo uděleno oprávnění pro Visualizer
                [rawSub, rawBass, rawMids, rawHighs, rawVoice] = this.cadenceBands();
            }
            this.applyBands(rawSub, rawBass, rawMids, rawHighs, rawVoice);
            if (frame.spectrum && frame.wave && this.dataArray && this.waveArray) {
                spreadSpectrum(frame.spectrum, this.dataArray);
                stretchWave(frame.wave, this.waveArray);
            } else {
                this.fillSyntheticArraysFromBands();
            }
            return;
        }

        this.analyser.getByteFrequencyData(this.dataArray);
        this.analyser.getByteTimeDomainData(this.waveArray);

        const getAvg = (start, end) => {
            let sum = 0;
            const count = Math.max(1, end - start);
            for (let i = start; i < end; i++) {
                sum += this.dataArray[i];
            }
            return Math.min(1.5, (sum / (count * 255)) * this.sensitivity);
        };

        // Bin 0 (DC složka) vynechán pro čistší odezvu z mikrofonu
        const rawSub = getAvg(1, 5);       // ~47 - 230 Hz
        const rawBass = getAvg(5, 15);     // ~230 - 700 Hz
        const rawMids = getAvg(15, 90);    // ~700 Hz - 4.2 kHz
        const rawHighs = getAvg(90, 260);  // ~4.2 kHz - 12 kHz
        const rawVoice = getAvg(3, 75);    // ~140 Hz - 3.5 kHz (pásmo lidského hlasu)

        this.applyBands(rawSub, rawBass, rawMids, rawHighs, rawVoice);
    }
}

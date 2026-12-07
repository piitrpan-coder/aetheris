import { streamUrl } from './drive-books.js';
import { readAudioMetadata } from './audio-metadata.js';
import { chapterLabel } from './labels.js';
import { getBookMeta, setBookMeta } from './book-meta.js';

/**
 * Přehrávač audioknih s frontou kapitol, čtením metadat (ID3/MP4/FLAC/OGG),
 * Media Session API (ovládání na zamykací obrazovce Androidu), přirozeným řazením,
 * přidáváním kapitol do fronty, pamětí pozice, rychlostí a časovačem spánku.
 */
const AUDIO_EXTENSIONS = /\.(mp3|m4b|m4a|ogg|opus|wav|flac|aac|webm)$/i;
export const RATE_MIN = 0.6;
export const RATE_MAX = 2.5;
export const RATE_STEP = 0.05;
const BOOKMARK_PREROLL_SEC = 5; // záložka se přehrává s malým náběhem
const SLEEP_LOG_PREFIX = 'aetheris_sleeplog_v1_';
const SLEEP_LOG_SIZE = 15;
const SLEEP_FADE_SEC = 30;
const SLEEP_GRACE_MS = 3 * 60 * 1000;
const STORAGE_PREFIX = 'aetheris_audiobook_v1_';
const BOOKMARKS_PREFIX = 'aetheris_bookmarks_v1_';
const LAST_BOOK_KEY = 'aetheris_last_book_v1';
const MARKS_PREFIX = 'aetheris_chapters_v1_';
const DONE_TAIL_SEC = 20; // kapitola je doposlechnutá, když do konce zbývá méně

/** Rychlost zaokrouhlená na krok a udržená v mezích; nesmysl znamená normální. */
export function normalizeRate(value) {
    if (!Number.isFinite(value) || value <= 0) return 1;
    const steps = Math.round(value / RATE_STEP);
    return Math.min(RATE_MAX, Math.max(RATE_MIN, Math.round(steps * RATE_STEP * 100) / 100));
}

/**
 * Čas záznamu o místě. Pouhé otevření knihy ho nesmí omladit, jinak by druhé zařízení
 * při synchronizaci přebilo novější poslech svým starým místem.
 */
export function placeStamp(previous, place, now = Date.now()) {
    if (!previous) return place.chapterIndex === 0 && place.currentTime < 3 ? 0 : now;
    const same = previous.chapterIndex === place.chapterIndex
        && Math.abs(previous.currentTime - place.currentTime) < 2
        && previous.playbackRate === place.playbackRate;
    return same ? (previous.updatedAt || 0) : now;
}

export function getLastBookInfo() {
    try {
        const raw = localStorage.getItem(LAST_BOOK_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (_) {
        return null;
    }
}

export class AudiobookPlayer {
    constructor(audioEl, audioEngine, { onStateChange, onToast, getSkipSteps, getSmartRewindSec, getHeadsetActions, onSleep } = {}) {
        this.audioEl = audioEl;
        this.audioEngine = audioEngine;
        this.onStateChange = onStateChange || (() => {});
        this.onToast = onToast || (() => {});
        this.getSkipSteps = getSkipSteps || (() => ({ back: 15, fwd: 30 }));
        this.getSmartRewindSec = getSmartRewindSec || (() => 3);
        this.onSleep = onSleep || (() => {});
        this.getHeadsetActions = getHeadsetActions || (() => ({ next: 'chapter', prev: 'chapter' }));

        // Poslech nastavený pro konkrétní knihu
        this.voiceBoost = 0;        // 0 vypnuto … 3 silné
        this.skipSilence = false;
        this.silenceSavedSec = 0;   // kolik času přeskakování ticha ušetřilo

        // Rozposlouchané a doposlechnuté kapitoly aktuální knihy
        this.marks = { pos: {}, done: {} };
        this.marksRevision = 0;
        this.switching = false;

        this.chapters = [];
        this.currentIndex = 0;
        this.currentUrl = null;
        this.bookId = null;
        this.bookTitle = '';
        this.bookAuthor = '';
        this.coverBlob = null;
        this.coverUrl = null;
        // Údaje ze souborů; zobrazované mohou být přepsané uživatelem
        this.sourceTitle = '';
        this.sourceAuthor = '';
        this.sourceCoverUrl = null;
        this.bookStorageKey = null;
        this.playbackRate = 1.0;
        this.bookmarks = [];
        this.pausedAt = 0;

        // Sleep timer stav
        this.sleepMode = 'off'; // 'off' | '15' | '30' | '60' | 'chapter'
        this.sleepSecondsLeft = 0;
        this.sleepInterval = null;
        this.fadeTimer = null;
        this.sleepFading = false;   // posledních 30 s, zvuk slábne
        this.sleepGrace = false;    // časovač vypnul a dá se ještě pokračovat
        this.sleepGraceTimer = null;
        this.sleepArmedMode = 'off';
        this.sleepArmedSec = 0;
        this.sleepSession = null;

        this.lastPersistAt = 0;
        this.lastPositionSyncAt = 0;
        this.loadToken = 0;
        this.chapterLoadedAt = 0;
        this.pendingSeekCleanup = null;
        this.naturalCollator = new Intl.Collator('cs', { numeric: true, sensitivity: 'base' });

        // Nativní Android MediaPlayer režim (mimo WebView audio stream)
        this.hasNativePlayer = Boolean(window.AetherisNative?.nativePlayMedia);
        this.isNativeMode = false;
        this.nativeCurrentTime = 0;
        this.nativeDuration = 0;
        this.nativeIsPlaying = false;
        this.nativePollTimer = null;

        this.bindAudioEvents();
        this.bindNativeEvents();
        this.bindMediaSessionHandlers();
        window.addEventListener('aetheris-audio-noisy', () => {
            if (this.isNativeMode) {
                this.syncNativeState(true);
                this.persistProgress();
                this.onToast('Sluchátka odpojena — přehrávání pozastaveno', 'info');
                return;
            }
            if (this.hasChapters() && !this.audioEl.paused) {
                this.pausedAt = Date.now();
                this.audioEl.pause();
                this.onToast('Sluchátka odpojena — přehrávání pozastaveno', 'info');
            }
        });
    }

    getCurrentTime() {
        return this.isNativeMode ? this.nativeCurrentTime : (this.audioEl.currentTime || 0);
    }

    getDuration() {
        return this.isNativeMode
            ? this.nativeDuration
            : (Number.isFinite(this.audioEl.duration) ? this.audioEl.duration : 0);
    }

    isPaused() {
        return this.isNativeMode ? !this.nativeIsPlaying : this.audioEl.paused;
    }

    bindNativeEvents() {
        if (!this.hasNativePlayer) return;

        window.addEventListener('aetheris-native-prepared', () => {
            if (!this.isNativeMode) return;
            this.syncNativeState(true);
            this.updateMediaSessionMetadata();
            this.updateMediaSessionPosition();
        });

        window.addEventListener('aetheris-native-state', () => {
            if (!this.isNativeMode) return;
            this.syncNativeState(true);
            this.persistProgress();
        });

        // Řazení kapitol i časovač spánku obstarává nativní přehrávač (běží i se zhasnutým displejem)
        window.addEventListener('aetheris-sleep-fired', () => {
            if (!this.isNativeMode) return;
            this.syncNativeState(true);
            this.onToast('Časovač spánku pozastavil audioknihu', 'info');
            this.onSleep();
        });

        window.addEventListener('aetheris-sleep-extended', () => this.syncNativeState(true));

        window.addEventListener('aetheris-native-bookmark', () => {
            if (this.importNativeBookmarks()) this.onToast('Záložka uložena tlačítkem', 'success');
        });

        window.addEventListener('aetheris-book-ended', () => {
            if (!this.isNativeMode) return;
            this.syncNativeState(true);
            this.onToast('Audiokniha dohrála do konce', 'success');
        });

        window.addEventListener('aetheris-native-error', () => {
            if (!this.isNativeMode) return;
            this.nativeIsPlaying = false;
            this.audioEngine.setPlayingState(false);
            this.onToast('Chyba nativního přehrávače — zkuste stisknout Přehrát', 'error');
            this.emitState();
        });
    }

    startNativePolling() {
        this.stopNativePolling();
        this.nativePollTimer = setInterval(() => {
            if (!this.isNativeMode) return;
            this.syncNativeState(false);
        }, 250);
    }

    stopNativePolling() {
        if (this.nativePollTimer) {
            clearInterval(this.nativePollTimer);
            this.nativePollTimer = null;
        }
    }

    stopNativePlayback() {
        this.stopNativePolling();
        if (this.isNativeMode) {
            this.isNativeMode = false;
            this.nativeIsPlaying = false;
            this.nativeCurrentTime = 0;
            this.nativeDuration = 0;
            try {
                window.AetherisNative?.nativeStop?.();
            } catch (_) {}
        }
    }

    readNativeState() {
        try {
            return JSON.parse(window.AetherisNative.getNativePlaybackState());
        } catch (_) {
            return null;
        }
    }

    applyNativeSnapshot(st) {
        this.nativeCurrentTime = Math.max(0, (st.currentTimeMs || 0) / 1000);
        if (st.durationMs > 0) {
            this.nativeDuration = st.durationMs / 1000;
        }
        this.nativeIsPlaying = Boolean(st.isPlaying);
        this.silenceSavedSec = st.silenceSavedSec || 0;
        this.sleepMode = st.sleepMode || 'off';
        this.sleepSecondsLeft = st.sleepLeftSec || 0;
        this.sleepFading = Boolean(st.sleepFading);
        this.sleepGrace = Boolean(st.sleepGrace);
        if (st.sleepArmedSec !== undefined) this.sleepArmedSec = st.sleepArmedSec;
        if (this.sleepMode !== 'off') this.sleepArmedMode = this.sleepMode;
        else if (this.sleepGrace && !st.sleepArmedSec) this.sleepArmedMode = 'chapter';
    }

    syncNativeState(forceEmit = false) {
        if (!this.isNativeMode || !window.AetherisNative?.getNativePlaybackState) return;
        const st = this.readNativeState();
        if (!st || st.bookKey !== this.bookId) return;

        const prevPlaying = this.nativeIsPlaying;
        const prevIndex = this.currentIndex;
        const prevSleep = this.sleepKey();
        // Kapitolu mohl mezitím přepnout nativní přehrávač (konec kapitoly, oznámení, sluchátka)
        if (st.index >= 0 && st.index < this.chapters.length && st.index !== this.currentIndex) {
            this.currentIndex = st.index;
            this.nativeDuration = this.chapters[st.index].durationSec || 0;
            this.mergeDone(this.readNativeProgress()?.done);
        }
        this.applyNativeSnapshot(st);

        if (this.audioEngine.mode === 'audiobook' && this.audioEngine.isNativeAudio) {
            this.audioEngine.setPlayingState(this.nativeIsPlaying);
        }

        const now = Date.now();
        if (prevIndex !== this.currentIndex || (this.nativeIsPlaying && now - this.lastPersistAt > 3000)) {
            this.persistProgress();
            this.lastPersistAt = now;
        }
        if (
            forceEmit ||
            this.nativeIsPlaying ||
            prevPlaying !== this.nativeIsPlaying ||
            prevIndex !== this.currentIndex ||
            prevSleep !== this.sleepKey()
        ) {
            this.emitState();
        }
    }

    sleepKey() {
        return `${this.sleepMode}:${this.sleepSecondsLeft}:${this.sleepFading}:${this.sleepGrace}`;
    }

    readNativeProgress() {
        try {
            const raw = window.AetherisNative?.getNativeProgress?.(this.bookId);
            return raw ? JSON.parse(raw) : null;
        } catch (_) {
            return null;
        }
    }

    pushNativeQueue() {
        const coverMediaId = this.chapters[0]?.trackId || 0;
        const custom = getBookMeta(this.bookId).cover || '';
        window.AetherisNative.nativeSetQueue(JSON.stringify({
            bookKey: this.bookId,
            title: this.bookTitle,
            author: this.bookAuthor,
            coverMediaId,
            coverData: custom.slice(custom.indexOf(',') + 1),
            voiceBoost: this.voiceBoost,
            skipSilence: this.skipSilence,
            tracks: this.chapters.map((c, i) => ({
                id: c.trackId,
                title: chapterLabel(i, c.title, this.sourceTitle),
                durationMs: Math.round((c.durationSec || 0) * 1000)
            }))
        }));
    }

    loadMarks() {
        this.marks = { pos: {}, done: {} };
        this.marksRevision++;
        try {
            const parsed = JSON.parse(localStorage.getItem(`${MARKS_PREFIX}${this.bookId}`));
            if (parsed && typeof parsed === 'object') {
                this.marks = { pos: parsed.pos || {}, done: parsed.done || {} };
            }
        } catch (_) {}
    }

    saveMarks() {
        if (!this.bookId) return;
        try {
            localStorage.setItem(`${MARKS_PREFIX}${this.bookId}`, JSON.stringify(this.marks));
        } catch (_) {}
    }

    mergeDone(indices) {
        let changed = false;
        for (const i of Array.isArray(indices) ? indices : []) {
            if (!this.marks.done[i]) {
                this.marks.done[i] = true;
                delete this.marks.pos[i];
                changed = true;
            }
        }
        if (changed) {
            this.marksRevision++;
            this.saveMarks();
        }
    }

    updateMark(index, time) {
        const duration = this.getDuration() || this.chapters[index]?.durationSec || 0;
        const before = `${this.marks.done[index] || ''}:${Math.floor((this.marks.pos[index] || 0) / 30)}`;
        if (duration > DONE_TAIL_SEC * 2 && time >= duration - DONE_TAIL_SEC) {
            this.marks.done[index] = true;
            delete this.marks.pos[index];
        } else if (time > 5) {
            this.marks.pos[index] = Math.floor(time);
        } else {
            delete this.marks.pos[index];
        }
        if (before !== `${this.marks.done[index] || ''}:${Math.floor((this.marks.pos[index] || 0) / 30)}`) {
            this.marksRevision++;
        }
        this.saveMarks();
    }

    /**
     * Otevření kapitoly ze seznamu: naváže na uložené místo a vrátí, kam se dá vrátit zpět.
     */
    async openChapter(index) {
        if (index < 0 || index >= this.chapters.length) return null;
        if (index === this.currentIndex) {
            if (this.isPaused()) await this.togglePlay();
            return null;
        }
        const previous = { index: this.currentIndex, time: this.getCurrentTime() };
        const startTime = this.marks.done[index] ? 0 : (this.marks.pos[index] || 0);
        await this.selectChapter(index, true, startTime);
        return { previous, startTime };
    }

    /**
     * Obnoví uloženou pozici knihy; v nativní aplikaci vyhraje novější ze dvou záznamů.
     */
    readSavedProgress(native = false) {
        let saved = null;
        try {
            saved = JSON.parse(localStorage.getItem(this.bookStorageKey));
        } catch (_) {}
        if (native) {
            const fromNative = this.readNativeProgress();
            if (fromNative) {
                this.mergeDone(fromNative.done);
                if (!saved || (fromNative.updatedAt || 0) > (saved.updatedAt || 0)) {
                    saved = fromNative;
                }
            }
        }
        let startIdx = 0;
        let startTime = 0;
        let restored = false;
        this.playbackRate = 1; // rychlost patří ke knize, z předchozí se nepřenáší
        if (saved && Number.isInteger(saved.chapterIndex) && saved.chapterIndex >= 0 && saved.chapterIndex < this.chapters.length) {
            startIdx = saved.chapterIndex;
            startTime = Number.isFinite(saved.currentTime) ? Math.max(0, saved.currentTime) : 0;
            this.playbackRate = normalizeRate(saved.playbackRate);
            restored = startIdx > 0 || startTime > 3;
        }
        return { startIdx, startTime, restored };
    }

    bindAudioEvents() {
        this.audioEl.addEventListener('timeupdate', () => {
            const now = Date.now();
            if (now - this.lastPersistAt > 3000) {
                this.persistProgress();
                this.lastPersistAt = now;
            }
            if (now - this.lastPositionSyncAt > 1000) {
                this.updateMediaSessionPosition();
                this.lastPositionSyncAt = now;
            }
            this.tickSleep();
            this.emitState();
        });

        this.audioEl.addEventListener('loadedmetadata', () => {
            this.audioEl.playbackRate = this.playbackRate;
            this.updateMediaSessionPosition();
            this.emitState();
        });

        this.audioEl.addEventListener('error', () => {
            if (this.audioEngine.mode === 'audiobook' && this.hasChapters()) {
                this.onToast('Chyba čtení audio proudu — zkuste stisknout Přehrát', 'error');
            }
        });

        this.audioEl.addEventListener('play', () => {
            this.pausedAt = 0;
            this.sleepTickAt = Date.now(); // čas v pauze se do časovače nepočítá
            this.audioEngine.setPlayingState(true);
            this.updateMediaSessionMetadata();
            this.updateMediaSessionPlaybackState('playing');
            this.emitState();
        });

        this.audioEl.addEventListener('pause', () => {
            this.pausedAt = Date.now();
            if (this.audioEngine.mode === 'audiobook') {
                this.audioEngine.setPlayingState(false);
            }
            this.updateMediaSessionPlaybackState('paused');
            this.persistProgress();
            this.emitState();
        });

        this.audioEl.addEventListener('ended', async () => {
            if (this.sleepMode === 'chapter') {
                this.logSleep(this.getDuration());
                this.clearSleepTimer();
                // Stejně jako nativní přehrávač zůstane připravená následující kapitola
                if (this.currentIndex + 1 < this.chapters.length) {
                    await this.selectChapter(this.currentIndex + 1, false, 0);
                } else {
                    this.persistProgress(0);
                }
                this.startSleepGrace();
                this.onSleep();
                this.onToast('Konec kapitoly — časovač vypnutí pozastavil přehrávání', 'info');
                this.emitState();
                return;
            }

            if (this.currentIndex + 1 < this.chapters.length) {
                await this.selectChapter(this.currentIndex + 1, true, 0, { keepFade: true });
            } else {
                this.persistProgress(0);
                this.onToast('Audiokniha dohrála do konce', 'success');
                this.emitState();
            }
        });
    }

    bindMediaSessionHandlers() {
        if (!('mediaSession' in navigator)) return;
        const safeSet = (action, handler) => {
            try {
                navigator.mediaSession.setActionHandler(action, handler);
            } catch (_) {}
        };

        safeSet('play', () => {
            if (this.hasChapters() && this.isPaused()) {
                this.togglePlay();
            }
        });
        safeSet('pause', () => {
            if (this.hasChapters() && !this.isPaused()) {
                this.togglePlay();
            }
        });
        safeSet('previoustrack', () => this.headsetButton('prev'));
        safeSet('nexttrack', () => this.headsetButton('next'));
        safeSet('seekbackward', details => {
            const { back } = this.getSkipSteps();
            this.seekBy(-(details?.seekOffset || back));
        });
        safeSet('seekforward', details => {
            const { fwd } = this.getSkipSteps();
            this.seekBy(details?.seekOffset || fwd);
        });
        safeSet('seekto', details => {
            if (!Number.isFinite(details?.seekTime)) return;
            // Ochrana proti falešným MediaSession seekto eventům hned po načtení kapitoly
            if (Date.now() - this.chapterLoadedAt < 1500) return;
            if (Math.abs(details.seekTime - this.getCurrentTime()) < 1.5) return;
            this.seekTo(details.seekTime);
        });
    }

    /** Tlačítka „další“ a „předchozí“ na sluchátkách podle volby uživatele. */
    headsetButton(direction) {
        const action = this.getHeadsetActions()[direction];
        const { back, fwd } = this.getSkipSteps();
        if (action === 'skip') return this.seekBy(direction === 'next' ? fwd : -back);
        if (action === 'bookmark' && direction === 'next') {
            const bm = this.addBookmark('');
            if (bm) this.onToast(`Záložka uložena (${formatTime(bm.time)})`, 'success');
            return undefined;
        }
        return direction === 'next' ? this.nextChapter() : this.prevChapter();
    }

    updateMediaSessionMetadata() {
        if (!('mediaSession' in navigator) || typeof MediaMetadata !== 'function') return;
        const chapter = this.getCurrentChapter();
        if (!chapter) return;

        try {
            const artwork = this.coverUrl
                ? [{ src: this.coverUrl, sizes: '512x512', type: this.coverBlob?.type || 'image/jpeg' }]
                : [];
            navigator.mediaSession.metadata = new MediaMetadata({
                title: chapter.title,
                artist: this.bookAuthor || 'Aetheris Audiokniha',
                album: this.bookTitle || 'Audiokniha',
                artwork
            });
        } catch (_) {}
    }

    updateMediaSessionPlaybackState(state) {
        if (!('mediaSession' in navigator)) return;
        try {
            navigator.mediaSession.playbackState = state;
        } catch (_) {}
    }

    updateMediaSessionPosition() {
        if (!('mediaSession' in navigator) || typeof navigator.mediaSession.setPositionState !== 'function') {
            return;
        }
        const duration = this.getDuration();
        if (!Number.isFinite(duration) || duration <= 0) return;
        try {
            navigator.mediaSession.setPositionState({
                duration,
                playbackRate: this.playbackRate,
                position: Math.min(duration, Math.max(0, this.getCurrentTime()))
            });
        } catch (_) {}
    }

    hasChapters() {
        return this.chapters.length > 0;
    }

    getCurrentChapter() {
        return this.chapters[this.currentIndex] || null;
    }

    computeBookId(chapters) {
        const signature = chapters
            .map(c => `${c.file?.name || c.fileName || c.title}:${c.file?.size || c.size || 0}`)
            .join('|');
        let hash = 2166136261;
        for (let i = 0; i < signature.length; i++) {
            hash ^= signature.charCodeAt(i);
            hash = Math.imul(hash, 16777619);
        }
        return (hash >>> 0).toString(16);
    }

    stripExtension(filename) {
        return filename.replace(/\.[^/.]+$/, '').replace(/[_]+/g, ' ').trim();
    }

    deriveBookTitle(files, explicitTitle = '') {
        if (explicitTitle && explicitTitle.trim()) {
            return explicitTitle.trim();
        }
        const firstRel = files[0]?.webkitRelativePath || '';
        if (firstRel.includes('/')) {
            const folder = firstRel.split('/')[0].trim();
            if (folder) return folder;
        }
        if (files.length === 1) {
            return this.stripExtension(files[0].name);
        }
        const titles = files.map(f => this.stripExtension(f.name));
        let prefix = titles[0] || 'Audiokniha';
        for (let i = 1; i < titles.length; i++) {
            while (prefix.length > 0 && !titles[i].startsWith(prefix)) {
                prefix = prefix.slice(0, -1);
            }
        }
        prefix = prefix.replace(/[\s\-–_.,:(\d]+$/, '').trim();
        return prefix.length >= 3 ? prefix : `${titles[0]} (${files.length} kap.)`;
    }

    filterAndSortAudioFiles(fileList) {
        const validFiles = Array.from(fileList || []).filter(
            f => (f.type && f.type.startsWith('audio/')) || AUDIO_EXTENSIONS.test(f.name)
        );
        validFiles.sort((a, b) => {
            const pathA = a.webkitRelativePath || a.name;
            const pathB = b.webkitRelativePath || b.name;
            return this.naturalCollator.compare(pathA, pathB);
        });
        return validFiles;
    }

    setCoverBlob(blob) {
        if (this.sourceCoverUrl && this.sourceCoverUrl.startsWith('blob:')) {
            URL.revokeObjectURL(this.sourceCoverUrl);
        }
        this.coverUrl = null;
        this.coverBlob = blob || null;
        if (this.coverBlob) {
            this.coverUrl = URL.createObjectURL(this.coverBlob);
        }
        this.sourceCoverUrl = this.coverUrl;
    }

    /** Přepíše údaje ze souborů těmi, které uživatel zadal v knihovně. */
    applyBookMeta() {
        const meta = getBookMeta(this.bookId);
        this.bookTitle = meta.title || this.sourceTitle;
        this.bookAuthor = meta.author || this.sourceAuthor;
        this.coverUrl = meta.cover || this.sourceCoverUrl;
        this.voiceBoost = [1, 2, 3].includes(meta.boost) ? meta.boost : 0;
        this.skipSilence = meta.skipSilence === true;
        this.audioEngine.setVoiceBoost?.(this.voiceBoost);
    }

    /** Zesílení hlasu a přeskakování ticha; ukládá se ke knize. */
    setListening({ voiceBoost, skipSilence }) {
        if (!this.hasChapters() || !this.bookId) return;
        const patch = {};
        if (voiceBoost !== undefined) patch.boost = voiceBoost || undefined;
        if (skipSilence !== undefined) patch.skipSilence = skipSilence || undefined;
        try {
            setBookMeta(this.bookId, patch);
        } catch (_) {
            this.onToast('Nastavení se neuložilo — v úložišti aplikace došlo místo', 'error');
            return;
        }
        this.applyBookMeta();
        if (this.isNativeMode) this.pushNativeQueue();
        this.emitState();
    }

    /** Údaje otevřené knihy se změnily za běhu. */
    refreshBookMeta() {
        if (!this.hasChapters() || !this.bookId) return;
        this.applyBookMeta();
        this.marksRevision++;
        if (this.isNativeMode) this.pushNativeQueue();
        this.updateMediaSessionMetadata();
        this.emitState();
    }

    sortByUniqueTrackNumbersIfValid(items) {
        if (items.length <= 1) return items;
        const tracks = items.map(item => item.trackNumber);
        const allValid = tracks.every(t => Number.isInteger(t) && t > 0);
        if (allValid && new Set(tracks).size === tracks.length) {
            return [...items].sort((a, b) => a.trackNumber - b.trackNumber);
        }
        return items;
    }

    async buildChaptersWithMetadata(files, { includeFirstCover = true } = {}) {
        const metaList = await Promise.all(
            files.map((file, idx) => readAudioMetadata(file, { includeCover: includeFirstCover && idx === 0 }))
        );

        let items = files.map((file, idx) => {
            const meta = metaList[idx] || {};
            return {
                title: meta.title || this.stripExtension(file.name),
                trackNumber: meta.trackNumber || null,
                album: meta.album || '',
                artist: meta.artist || '',
                coverBlob: meta.coverBlob || null,
                file
            };
        });

        items = this.sortByUniqueTrackNumbersIfValid(items);
        return items.map((item, index) => ({ ...item, index }));
    }

    async loadFiles(fileList, { bookTitle = '', bookAuthor = '', coverBlob = null, autoPlay = true, libraryId = null } = {}) {
        const validFiles = this.filterAndSortAudioFiles(fileList);
        if (validFiles.length === 0) {
            throw new Error('Nebyly vybrány žádné podporované audio soubory.');
        }

        this.leaveCurrentBook();
        this.chapters = await this.buildChaptersWithMetadata(validFiles, { includeFirstCover: !coverBlob });
        const firstMeta = this.chapters[0] || {};

        this.sourceTitle =
            (bookTitle && bookTitle.trim()) ||
            firstMeta.album ||
            this.deriveBookTitle(validFiles);
        this.sourceAuthor = (bookAuthor && bookAuthor.trim()) || firstMeta.artist || '';
        this.setCoverBlob(coverBlob || firstMeta.coverBlob || null);

        this.bookId = this.computeBookId(this.chapters);
        this.bookStorageKey = `${STORAGE_PREFIX}${this.bookId}`;
        this.applyBookMeta();
        this.loadBookmarks();
        this.loadMarks();

        if (libraryId) this.rememberLibraryBook(libraryId);

        const { startIdx, startTime, restored } = this.readSavedProgress();

        this.stopNativePlayback();
        if (this.hasNativePlayer) window.AetherisNative.nativeStop();
        this.audioEngine.attachAudioElement(this.audioEl);
        await this.selectChapter(startIdx, autoPlay, startTime);

        return {
            count: this.chapters.length,
            bookTitle: this.bookTitle,
            bookAuthor: this.bookAuthor,
            restored,
            chapterTitle: chapterLabel(startIdx, this.chapters[startIdx].title, this.sourceTitle),
            startTime
        };
    }

    /** Převezme místo z druhého zařízení do otevřené pozastavené knihy. */
    async adoptPlace(record) {
        if (!this.hasChapters() || record.chapterIndex >= this.chapters.length) return;
        if (this.isNativeMode) {
            window.AetherisNative.nativeStop();
            // Nejdřív zastavit, ať starý přehrávač nové místo nepřepíše
            window.AetherisNative.restoreNativeProgress?.(JSON.stringify({
                [this.bookId]: { ...record, done: Object.keys(record.marks.done).map(Number) }
            }));
        }
        const { pausedAt } = this;
        this.currentIndex = -1; // ať se opouštěné místo nezapíše jako novější
        try {
            localStorage.setItem(this.bookStorageKey, JSON.stringify({
                chapterIndex: record.chapterIndex,
                currentTime: record.currentTime,
                playbackRate: record.playbackRate,
                updatedAt: record.updatedAt
            }));
        } catch (_) {}
        this.marks = { pos: { ...record.marks.pos }, done: { ...record.marks.done } };
        this.marksRevision++;
        this.saveMarks();
        this.playbackRate = normalizeRate(record.playbackRate);
        await this.selectChapter(record.chapterIndex, false, record.currentTime);
        this.pausedAt = pausedAt;
        this.emitState();
    }

    /** Po příštím spuštění se naváže na tuhle knihu z knihovny aplikace. */
    rememberLibraryBook(libraryId) {
        try {
            localStorage.setItem(LAST_BOOK_KEY, JSON.stringify({
                type: 'library',
                libraryId,
                title: this.bookTitle,
                updatedAt: Date.now()
            }));
        } catch (_) {}
    }

    /** Uloží místo v dosavadní knize a odpojí ji, aby se její čas nezapsal do nové. */
    leaveCurrentBook() {
        if (this.currentIndex >= 0) this.persistProgress();
        this.currentIndex = -1;
        this.bookStorageKey = null;
    }

    /** Odpojí knihu a zastaví přehrávání tak, aby se už nic nezapsalo (před obnovou ze zálohy). */
    discardCurrentBook() {
        this.currentIndex = -1;
        this.bookStorageKey = null;
        this.bookId = null;
        this.stopNativePlayback();
        if (this.hasNativePlayer) window.AetherisNative.nativeStop();
        this.audioEl.pause();
    }

    /** Úplné odpojení knihy: po smazání uložených pozic ji nic nesmí zapsat zpět. */
    unload() {
        this.discardCurrentBook();
        this.chapters = [];
        this.currentIndex = 0;
        this.emitState();
    }

    /** Začne otevřenou knihu od začátku a vrátí, co je potřeba k návratu. */
    async restartBook() {
        const snapshot = {
            index: this.currentIndex,
            time: this.getCurrentTime(),
            rate: this.playbackRate,
            marks: { pos: { ...this.marks.pos }, done: { ...this.marks.done } }
        };
        await this.restorePlace({ index: 0, time: 0, rate: this.playbackRate, marks: { pos: {}, done: {} } });
        return snapshot;
    }

    async restorePlace({ index, time, marks }) {
        await this.selectChapter(index, false, time);
        this.marks = { pos: { ...marks.pos }, done: { ...marks.done } };
        this.marksRevision++;
        this.saveMarks();
        this.persistProgress(time);
        if (this.isNativeMode) {
            window.AetherisNative.restoreNativeProgress?.(JSON.stringify({
                [this.bookId]: {
                    chapterIndex: index,
                    currentTime: time,
                    playbackRate: this.playbackRate,
                    updatedAt: Date.now(),
                    done: Object.keys(this.marks.done).map(Number)
                }
            }));
        }
        this.emitState();
    }

    /** Stopy knihy z tabletu v pořadí, v jakém se přehrávají (určuje i ID knihy). */
    nativeItems(book) {
        const tracks = Array.isArray(book?.tracks) ? book.tracks : [];
        return this.sortByUniqueTrackNumbersIfValid(tracks.map((t, idx) => ({
            title: t.title || this.stripExtension(t.name || `Kapitola ${idx + 1}`),
            trackNumber: t.track || null,
            album: t.album || book.title || '',
            artist: t.artist || book.author || '',
            fileName: t.name || '',
            size: t.size || 0,
            trackId: Number(t.id),
            durationSec: Number.isFinite(t.durationMs) ? t.durationMs / 1000 : 0,
            remoteUrl: t.url
        })));
    }

    describeNativeBook(book) {
        const items = this.nativeItems(book);
        return {
            bookId: this.computeBookId(items),
            chapterCount: items.length,
            durations: items.map(i => i.durationSec)
        };
    }

    driveItems(book) {
        return book.chapters.map((c, index) => ({
            title: c.title,
            trackNumber: c.trackNumber,
            album: book.title,
            artist: book.author,
            fileName: c.name,
            size: c.size,
            remoteUrl: streamUrl(c),
            index
        }));
    }

    describeDriveBook(book) {
        return { bookId: this.computeBookId(this.driveItems(book)), chapterCount: book.chapters.length, durations: [] };
    }

    /** Kniha přehrávaná přímo z Google Disku. */
    async loadDriveBook(book, { autoPlay = true } = {}) {
        this.leaveCurrentBook();
        this.stopNativePlayback();
        this.isNativeMode = false;
        this.chapters = this.driveItems(book);
        this.sourceTitle = book.title;
        this.sourceAuthor = book.author;
        this.setCoverBlob(null);
        this.sourceCoverUrl = book.cover || null;
        this.bookId = this.computeBookId(this.chapters);
        this.bookStorageKey = `${STORAGE_PREFIX}${this.bookId}`;
        this.applyBookMeta();
        this.loadBookmarks();
        this.loadMarks();
        try {
            localStorage.setItem(LAST_BOOK_KEY, JSON.stringify({
                type: 'drive', driveKey: book.key, title: this.bookTitle, updatedAt: Date.now()
            }));
        } catch (_) {}

        const { startIdx, startTime, restored } = this.readSavedProgress();
        this.audioEngine.attachAudioElement(this.audioEl);
        await this.selectChapter(startIdx, autoPlay, startTime);
        return {
            count: this.chapters.length,
            bookTitle: this.bookTitle,
            bookAuthor: this.bookAuthor,
            restored,
            chapterTitle: chapterLabel(startIdx, this.chapters[startIdx].title, this.sourceTitle),
            startTime
        };
    }

    /**
     * Načte audioknihu přímo z nativního Android MediaStore bez kopírování do Blob/IndexedDB.
     */
    async loadNativeBook(book, { autoPlay = true } = {}) {
        const tracks = Array.isArray(book?.tracks) ? book.tracks : [];
        if (tracks.length === 0) {
            throw new Error('Audiokniha neobsahuje žádné stopy.');
        }

        const items = this.nativeItems(book);
        this.leaveCurrentBook();
        this.chapters = items.map((item, index) => ({ ...item, index }));

        this.sourceTitle = book.title || this.chapters[0]?.album || 'Audiokniha';
        this.sourceAuthor = book.author || this.chapters[0]?.artist || '';
        this.setCoverBlob(null);
        this.sourceCoverUrl = book.coverUrl || null;

        this.bookId = this.computeBookId(this.chapters);
        this.bookStorageKey = `${STORAGE_PREFIX}${this.bookId}`;
        this.applyBookMeta();
        this.loadBookmarks();
        this.silenceSavedSec = 0;

        try {
            localStorage.setItem(LAST_BOOK_KEY, JSON.stringify({
                type: 'native',
                nativeId: book.id || '',
                folder: book.folder || '',
                title: this.bookTitle,
                updatedAt: Date.now()
            }));
        } catch (_) {}


        this.loadMarks();
        let { startIdx, startTime, restored } = this.readSavedProgress(this.hasNativePlayer);

        if (this.hasNativePlayer) {
            this.audioEl.pause();
            this.isNativeMode = true;
            this.audioEngine.attachNativePlayer();
            this.pushNativeQueue();
            this.importNativeBookmarks();

            // Přehrávač mohl na pozadí běžet dál — pak se na něj jen napojíme a nic nerestartujeme
            const st = this.readNativeState();
            if (st && st.hasPlayer && st.bookKey === this.bookId && st.index >= 0 && st.index < this.chapters.length) {
                this.currentIndex = st.index;
                this.nativeDuration = this.chapters[st.index].durationSec || 0;
                this.applyNativeSnapshot(st);
                this.playbackRate = normalizeRate(st.speed);
                this.audioEngine.setPlayingState(this.nativeIsPlaying);
                this.startNativePolling();
                this.persistProgress();
                startIdx = st.index;
                startTime = this.nativeCurrentTime;
                restored = true;
                this.emitState();
                if (autoPlay && !this.nativeIsPlaying) await this.togglePlay();
            } else {
                this.startNativePolling();
                await this.selectChapter(startIdx, autoPlay, startTime);
            }
        } else {
            this.isNativeMode = false;
            this.audioEngine.attachAudioElement(this.audioEl);
            await this.selectChapter(startIdx, autoPlay, startTime);
        }

        return {
            count: this.chapters.length,
            bookTitle: this.bookTitle,
            bookAuthor: this.bookAuthor,
            restored,
            chapterTitle: chapterLabel(startIdx, this.chapters[startIdx].title, this.sourceTitle),
            startTime
        };
    }

    loadBookmarks() {
        this.bookmarks = [];
        if (!this.bookId) return;
        try {
            const raw = localStorage.getItem(`${BOOKMARKS_PREFIX}${this.bookId}`);
            if (!raw) return;
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return;
            this.bookmarks = parsed
                .filter(b => b && Number.isInteger(b.chapterIndex) && Number.isFinite(b.time))
                .sort((a, b) => a.chapterIndex - b.chapterIndex || a.time - b.time);
        } catch (_) {}
    }

    saveBookmarks() {
        if (!this.bookId) return;
        try {
            localStorage.setItem(`${BOOKMARKS_PREFIX}${this.bookId}`, JSON.stringify(this.bookmarks));
        } catch (_) {}
    }

    addBookmark(note = '') {
        if (!this.hasChapters() || !this.bookId) return null;
        const bookmark = {
            id: `bm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            chapterIndex: this.currentIndex,
            chapterTitle: this.getCurrentChapter()?.title || `Kapitola ${this.currentIndex + 1}`,
            time: Math.max(0, Math.floor(this.getCurrentTime())),
            note: String(note || '').trim(),
            createdAt: Date.now()
        };
        this.bookmarks = [...this.bookmarks, bookmark].sort(
            (a, b) => a.chapterIndex - b.chapterIndex || a.time - b.time
        );
        this.saveBookmarks();
        this.emitState();
        return bookmark;
    }

    updateBookmarkNote(id, note) {
        const bm = this.bookmarks.find(b => b.id === id);
        if (!bm) return;
        bm.note = String(note || '').trim();
        this.saveBookmarks();
        this.emitState();
    }

    /** Délka hlasové poznámky v sekundách, 0 ji odebere. Vrací false, když záložka v knize není. */
    setBookmarkVoice(id, seconds) {
        const bm = this.bookmarks.find(b => b.id === id);
        if (!bm) return false;
        if (seconds > 0) bm.voice = seconds;
        else delete bm.voice;
        this.saveBookmarks();
        this.emitState();
        return true;
    }

    deleteBookmark(id) {
        const next = this.bookmarks.filter(b => b.id !== id);
        if (next.length === this.bookmarks.length) return;
        this.bookmarks = next;
        this.saveBookmarks();
        this.emitState();
    }

    /** Vrátí smazanou záložku. */
    restoreBookmark(bookmark) {
        if (!bookmark || this.bookmarks.some(b => b.id === bookmark.id)) return;
        this.bookmarks = [...this.bookmarks, bookmark].sort(
            (a, b) => a.chapterIndex - b.chapterIndex || a.time - b.time
        );
        this.saveBookmarks();
        this.emitState();
    }

    /** Převezme záložky, které nativní přehrávač uložil tlačítkem na sluchátkách. */
    importNativeBookmarks() {
        if (!this.isNativeMode || !this.bookId) return 0;
        let pending = [];
        try {
            pending = JSON.parse(window.AetherisNative.takePendingBookmarks?.(this.bookId) || '[]');
        } catch (_) {}
        let added = 0;
        for (const item of Array.isArray(pending) ? pending : []) {
            const chapter = this.chapters[item?.chapter];
            if (!chapter || !Number.isFinite(item.time)) continue;
            this.restoreBookmark({
                id: `bm_${item.at}_hs`,
                chapterIndex: item.chapter,
                chapterTitle: chapter.title,
                time: Math.max(0, Math.floor(item.time)),
                note: '',
                createdAt: item.at
            });
            added++;
        }
        return added;
    }

    /** Přehraje od záložky s malým náběhem a vrátí místo, odkud se skočilo. */
    async jumpToBookmark(bookmark) {
        if (!bookmark || !Number.isInteger(bookmark.chapterIndex) || bookmark.chapterIndex < 0 || bookmark.chapterIndex >= this.chapters.length) {
            return null;
        }
        const previous = { index: this.currentIndex, time: this.getCurrentTime() };
        const targetTime = Math.max(0, (Number(bookmark.time) || 0) - BOOKMARK_PREROLL_SEC);
        if (bookmark.chapterIndex === this.currentIndex) {
            this.seekTo(targetTime);
            if (this.isPaused()) {
                await this.togglePlay();
            }
        } else {
            await this.selectChapter(bookmark.chapterIndex, true, targetTime);
        }
        return previous;
    }

    /**
     * Přidá další audio soubory do aktuální fronty kapitol bez přerušení přehrávání.
     */
    async appendFiles(fileList) {
        const validFiles = this.filterAndSortAudioFiles(fileList);
        if (validFiles.length === 0) {
            throw new Error('Nebyly vybrány žádné podporované audio soubory.');
        }

        if (!this.hasChapters() || this.chapters.some(c => !c.file)) {
            return this.loadFiles(validFiles);
        }

        const existingSigs = new Set(this.chapters.map(c => `${c.file.name}:${c.file.size}`));
        const newFiles = validFiles.filter(f => !existingSigs.has(`${f.name}:${f.size}`));
        if (newFiles.length === 0) {
            return { added: 0, total: this.chapters.length };
        }

        const newItems = await this.buildChaptersWithMetadata(newFiles, { includeFirstCover: !this.coverBlob });
        const currentChapterFile = this.chapters[this.currentIndex]?.file;
        const oldFiles = this.chapters.map(c => c.file);

        let combined = [...this.chapters, ...newItems];
        const allValidTracks = combined.every(c => Number.isInteger(c.trackNumber) && c.trackNumber > 0);
        if (allValidTracks && new Set(combined.map(c => c.trackNumber)).size === combined.length) {
            combined.sort((a, b) => a.trackNumber - b.trackNumber);
        } else {
            combined.sort((a, b) => {
                const pathA = a.file.webkitRelativePath || a.file.name;
                const pathB = b.file.webkitRelativePath || b.file.name;
                return this.naturalCollator.compare(pathA, pathB);
            });
        }

        this.chapters = combined.map((item, index) => ({ ...item, index }));
        if (!this.bookAuthor) {
            this.bookAuthor = newItems.find(x => x.artist)?.artist || '';
        }
        if (!this.coverBlob && newItems[0]?.coverBlob) {
            this.setCoverBlob(newItems[0].coverBlob);
        }

        if (currentChapterFile) {
            const newIdx = this.chapters.findIndex(c => c.file === currentChapterFile);
            if (newIdx !== -1) {
                this.currentIndex = newIdx;
            }
        }

        // Přidáním kapitol se mění ID knihy i pořadí — záložky a stav kapitol přeneseme
        const newIndexOf = old => this.chapters.findIndex(c => c.file === oldFiles[old]);
        const remap = source => Object.fromEntries(
            Object.entries(source).map(([k, v]) => [newIndexOf(Number(k)), v]).filter(([k]) => k >= 0)
        );
        this.marks = { pos: remap(this.marks.pos), done: remap(this.marks.done) };
        this.bookmarks = this.bookmarks.map(b => ({ ...b, chapterIndex: newIndexOf(b.chapterIndex) }));

        const meta = getBookMeta(this.bookId);
        this.bookId = this.computeBookId(this.chapters);
        this.bookStorageKey = `${STORAGE_PREFIX}${this.bookId}`;
        try {
            setBookMeta(this.bookId, meta);
        } catch (_) {}
        this.applyBookMeta();
        this.saveBookmarks();
        this.saveMarks();
        this.marksRevision++;
        this.updateMediaSessionMetadata();
        this.persistProgress();
        this.emitState();

        return { added: newFiles.length, total: this.chapters.length };
    }

    async selectChapter(index, autoPlay = true, startTime = 0, { keepFade = false } = {}) {
        if (index < 0 || index >= this.chapters.length) return;

        // Uložíme místo v kapitole, ze které odcházíme
        if (this.currentIndex >= 0 && index !== this.currentIndex && !this.switching && this.getCurrentTime() > 0) {
            this.persistProgress();
        }

        const token = ++this.loadToken;
        this.chapterLoadedAt = Date.now();
        if (this.pendingSeekCleanup) {
            this.pendingSeekCleanup();
            this.pendingSeekCleanup = null;
        }

        if (!keepFade) this.clearFadeTimer();
        this.currentIndex = index;
        const chapter = this.chapters[index];

        // Nativní Android MediaPlayer cesta (přímé přehrávání bez WebView audio proudu)
        if (this.isNativeMode && Number.isFinite(chapter.trackId)) {
            this.audioEl.pause();
            this.nativeCurrentTime = Math.max(0, startTime || 0);
            this.nativeDuration = chapter.durationSec || 0;
            this.nativeIsPlaying = Boolean(autoPlay);

            if (this.audioEngine.mode !== 'audiobook' || !this.audioEngine.isNativeAudio) {
                this.audioEngine.attachNativePlayer();
            }
            this.audioEngine.setPlayingState(Boolean(autoPlay));
            this.startNativePolling();

            window.AetherisNative.nativePlayMedia(
                chapter.trackId,
                Math.max(0, Math.round((startTime || 0) * 1000)),
                this.playbackRate,
                Boolean(autoPlay)
            );

            this.updateMediaSessionMetadata();
            this.updateMediaSessionPlaybackState(autoPlay ? 'playing' : 'paused');
            this.persistProgress(startTime || 0);
            this.emitState();
            return;
        }

        this.switching = true;
        this.audioEl.pause();
        this.audioEl.volume = 1.0;

        if (this.currentUrl && this.currentUrl.startsWith('blob:')) {
            URL.revokeObjectURL(this.currentUrl);
        }
        this.currentUrl = chapter.remoteUrl ? chapter.remoteUrl : URL.createObjectURL(chapter.file);
        this.audioEl.src = this.currentUrl;
        this.audioEl.load();
        // Zamčený iPhone by v mezeře mezi kapitolami stránku uspal, proto se hraje hned
        if (this.audioEngine.directPlayback && autoPlay && !startTime) {
            this.audioEl.playbackRate = this.playbackRate;
            this.audioEl.play().catch(() => {}); // chybu ohlásí spuštění po načtení
        }

        // Počkáme na metadata před nastavením startTime a spuštěním (eliminuje skoky ze starých listenerů)
        await new Promise(resolve => {
            const onReady = () => {
                cleanup();
                resolve();
            };
            const onErr = () => {
                cleanup();
                resolve();
            };
            const cleanup = () => {
                this.audioEl.removeEventListener('loadedmetadata', onReady);
                this.audioEl.removeEventListener('error', onErr);
                if (this.pendingSeekCleanup === cleanup) {
                    this.pendingSeekCleanup = null;
                }
            };
            this.pendingSeekCleanup = cleanup;
            this.audioEl.addEventListener('loadedmetadata', onReady, { once: true });
            this.audioEl.addEventListener('error', onErr, { once: true });
        });

        if (token !== this.loadToken) return;
        this.switching = false;

        this.audioEl.playbackRate = this.playbackRate;
        if (startTime > 0 && Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0) {
            this.audioEl.currentTime = Math.min(startTime, Math.max(0, this.audioEl.duration - 1));
        }

        if (this.audioEngine.mode !== 'audiobook') {
            this.audioEngine.attachAudioElement(this.audioEl);
        } else {
            this.audioEngine.prepareElementPlayback();
        }

        this.updateMediaSessionMetadata();
        this.updateMediaSessionPosition();

        if (autoPlay && token === this.loadToken) {
            try {
                await this.audioEl.play();
                this.audioEngine.setPlayingState(true);
                this.updateMediaSessionPlaybackState('playing');
            } catch (err) {
                // Po delším načítání prohlížeč nepustí zvuk bez dalšího klepnutí
                if (err?.name !== 'NotAllowedError') throw err;
                this.onToast('Klepni na Přehrát', 'info');
            }
        }

        this.persistProgress();
        this.emitState();
    }

    async togglePlay() {
        if (!this.hasChapters()) return false;
        this.clearFadeTimer();

        const computeSmartRewindTarget = () => {
            if (this.pausedAt > 0 && Date.now() - this.pausedAt > 10000) {
                const rewind = Number(this.getSmartRewindSec?.() || 0);
                if (rewind > 0) {
                    return Math.max(0, this.getCurrentTime() - rewind);
                }
            }
            return null;
        };

        if (this.isNativeMode) {
            if (this.audioEngine.mode !== 'audiobook' || !this.audioEngine.isNativeAudio) {
                this.audioEngine.attachNativePlayer();
            }
            if (this.nativeIsPlaying) {
                window.AetherisNative.nativePause();
                this.nativeIsPlaying = false;
                this.audioEngine.setPlayingState(false);
                this.updateMediaSessionPlaybackState('paused');
                this.persistProgress();
                this.emitState();
                return false;
            } else {
                // Chytrý návrat po pauze řeší nativní přehrávač (funguje i z oznámení a po restartu)
                const resumed = window.AetherisNative.nativeResume();
                if (!resumed) {
                    // Pokud se hráč ještě nepřipravil nebo byl zastaven, načteme aktuální kapitolu na uloženém čase
                    await this.selectChapter(this.currentIndex, true, this.nativeCurrentTime);
                    return true;
                }
                this.nativeIsPlaying = true;
                this.audioEngine.setPlayingState(true);
                this.updateMediaSessionPlaybackState('playing');
                this.emitState();
                return true;
            }
        }

        this.audioEl.volume = 1.0;

        if (this.audioEngine.mode !== 'audiobook') {
            this.audioEngine.attachAudioElement(this.audioEl);
        } else {
            this.audioEngine.prepareElementPlayback();
        }

        if (this.audioEl.paused) {
            const rewindTarget = computeSmartRewindTarget();
            this.pausedAt = 0;
            if (rewindTarget !== null) {
                this.audioEl.currentTime = rewindTarget;
            }
            await this.audioEl.play();
            this.audioEngine.setPlayingState(true);
            this.updateMediaSessionPlaybackState('playing');
            return true;
        } else {
            this.pausedAt = Date.now();
            this.audioEl.pause();
            this.audioEngine.setPlayingState(false);
            this.updateMediaSessionPlaybackState('paused');
            return false;
        }
    }

    async nextChapter() {
        if (this.currentIndex + 1 < this.chapters.length) {
            await this.selectChapter(this.currentIndex + 1, true, 0);
        }
    }

    async prevChapter() {
        if (!this.hasChapters()) return;
        if (this.getCurrentTime() > 4) {
            this.seekTo(0);
            return;
        }
        if (this.currentIndex > 0) {
            await this.selectChapter(this.currentIndex - 1, true, 0);
        } else {
            this.seekTo(0);
        }
    }

    /** Posun o daný počet sekund, i přes hranici kapitoly. */
    seekBy(deltaSeconds) {
        const dur = this.getDuration();
        if (!this.hasChapters() || !Number.isFinite(dur) || dur <= 0) return;
        if (this.isNativeMode) {
            window.AetherisNative.nativeSkip(Math.round(deltaSeconds * 1000));
            this.syncNativeState(true);
            this.persistProgress();
            return;
        }
        let target = this.getCurrentTime() + deltaSeconds;
        const prevDur = this.chapters[this.currentIndex - 1]?.durationSec || 0;
        if (target < 0 && prevDur > 0) {
            this.selectChapter(this.currentIndex - 1, !this.isPaused(), Math.max(0, prevDur + target));
            return;
        }
        if (target > dur && this.currentIndex + 1 < this.chapters.length) {
            this.selectChapter(this.currentIndex + 1, !this.isPaused(), target - dur);
            return;
        }
        this.seekTo(Math.min(Math.max(0, target), Math.max(0, dur - 0.5)));
    }

    seekTo(seconds) {
        const dur = this.getDuration();
        if (!this.hasChapters() || !Number.isFinite(dur) || dur <= 0) return;
        const target = Math.min(Math.max(0, seconds), dur);
        if (this.isNativeMode) {
            this.nativeCurrentTime = target;
            window.AetherisNative.nativeSeekTo(Math.round(target * 1000));
        } else {
            this.audioEl.currentTime = target;
        }
        this.persistProgress(target);
        this.updateMediaSessionPosition();
        this.emitState();
    }

    setPlaybackRate(value) {
        this.playbackRate = normalizeRate(value);
        if (this.isNativeMode) {
            window.AetherisNative.nativeSetSpeed(this.playbackRate);
        } else {
            this.audioEl.playbackRate = this.playbackRate;
        }
        this.updateMediaSessionPosition();
        this.persistProgress();
        this.emitState();
        return this.playbackRate;
    }

    setSleepMode(mode) {
        this.clearSleepTimer();
        this.sleepMode = mode;
        const seconds = parseInt(mode, 10) * 60 || 0;
        if (mode !== 'off') {
            this.sleepArmedMode = mode;
            this.sleepArmedSec = seconds;
        }

        if (this.isNativeMode) {
            this.sleepSecondsLeft = seconds;
            window.AetherisNative.nativeSetSleep(mode, seconds);
            this.syncNativeState(true);
            return;
        }

        if (mode !== 'off') {
            this.sleepSession = { mode, startedAt: Date.now(), points: [this.sleepPoint('start')] };
            if (seconds) this.runSleepCountdown(seconds);
        }
        this.emitState();
    }

    runSleepCountdown(seconds) {
        this.sleepSecondsLeft = seconds;
        this.sleepTickAt = Date.now();
        this.sleepInterval = setInterval(() => this.tickSleep(), 1000);
    }

    /**
     * Odečte skutečně uplynulé sekundy. Se zamčeným telefonem se časovače zpožďují,
     * proto tik volá i průběh přehrávání.
     */
    tickSleep() {
        if (!this.sleepInterval) return;
        const elapsed = Math.floor((Date.now() - this.sleepTickAt) / 1000);
        if (elapsed < 1) return;
        this.sleepTickAt += elapsed * 1000;
        if (this.isPaused()) return;
        this.sleepSecondsLeft = Math.max(0, this.sleepSecondsLeft - elapsed);
        // Kde nejde měnit hlasitost (iPhone), není co ztlumovat a hraje se až do konce
        if (this.audioEngine.directPlayback) {
            if (this.sleepSecondsLeft === 0) this.finishSleep();
            else this.emitState();
        } else if (this.sleepSecondsLeft <= SLEEP_FADE_SEC) {
            this.fadeOutAndPause();
        } else {
            this.emitState();
        }
    }

    /** Pokračování se stejným časovačem: během slábnutí zvuku nebo krátce po vypnutí. */
    async extendSleep() {
        if (this.isNativeMode) {
            window.AetherisNative.nativeExtendSleep?.();
            this.syncNativeState(true);
            return;
        }
        if (!this.sleepFading && !this.sleepGrace) return;
        const resume = this.sleepGrace;
        const session = this.sleepSession;
        this.clearSleepTimer();
        this.sleepSession = session;
        this.sleepMode = this.sleepArmedMode;
        session?.points.push(this.sleepPoint('extend'));
        if (this.sleepArmedSec) this.runSleepCountdown(this.sleepArmedSec);
        if (resume) await this.togglePlay();
        this.emitState();
    }

    clearSleepTimer() {
        if (this.sleepInterval) {
            clearInterval(this.sleepInterval);
            this.sleepInterval = null;
        }
        this.clearFadeTimer();
        this.endSleepGrace();
        this.sleepMode = 'off';
        this.sleepSecondsLeft = 0;
        this.sleepSession = null;
        if (this.isNativeMode) {
            try { window.AetherisNative?.nativeSetSleep?.('off', 0); } catch (_) {}
        } else {
            this.audioEl.volume = 1.0;
        }
    }

    /** Zruší běžící slábnutí; pokud ho přeruší uživatel, časovač tím končí. */
    clearFadeTimer() {
        if (this.fadeTimer) {
            clearInterval(this.fadeTimer);
            this.fadeTimer = null;
        }
        if (this.sleepFading) {
            this.sleepFading = false;
            this.sleepMode = 'off';
            this.sleepSecondsLeft = 0;
            this.audioEl.volume = 1.0;
        }
    }

    fadeOutAndPause() {
        if (this.sleepInterval) {
            clearInterval(this.sleepInterval);
            this.sleepInterval = null;
        }
        this.clearFadeTimer();
        this.sleepFading = true;

        const steps = Math.max(1, Math.min(SLEEP_FADE_SEC, this.sleepSecondsLeft)) * 5;
        let step = 0;
        this.fadeTimer = setInterval(() => {
            step++;
            this.audioEl.volume = Math.max(0, 1 - step / steps);
            this.sleepSecondsLeft = Math.ceil((steps - step) / 5);
            if (step < steps) {
                this.emitState();
                return;
            }
            this.finishSleep();
        }, 200);
        this.emitState();
    }

    finishSleep() {
        if (this.sleepInterval) {
            clearInterval(this.sleepInterval);
            this.sleepInterval = null;
        }
        this.logSleep(this.getCurrentTime());
        this.sleepFading = false;
        this.clearFadeTimer();
        this.sleepMode = 'off';
        this.audioEl.pause();
        this.audioEl.volume = 1.0;
        this.startSleepGrace();
        this.onToast('Časovač spánku pozastavil audioknihu', 'info');
        this.emitState();
        this.onSleep();
    }

    startSleepGrace() {
        this.endSleepGrace();
        this.sleepGrace = true;
        this.sleepGraceTimer = setTimeout(() => {
            this.sleepGrace = false;
            this.emitState();
        }, SLEEP_GRACE_MS);
    }

    endSleepGrace() {
        clearTimeout(this.sleepGraceTimer);
        this.sleepGrace = false;
    }

    sleepPoint(kind, time = this.getCurrentTime()) {
        return { kind, chapter: this.currentIndex, time: Math.floor(time), at: Date.now() };
    }

    logSleep(time) {
        if (!this.sleepSession || !this.bookId) return;
        const entry = { ...this.sleepSession, points: [...this.sleepSession.points, this.sleepPoint('end', time)] };
        const log = [entry, ...this.getSleepLog().filter(e => e.startedAt !== entry.startedAt)];
        try {
            localStorage.setItem(`${SLEEP_LOG_PREFIX}${this.bookId}`, JSON.stringify(log.slice(0, SLEEP_LOG_SIZE)));
        } catch (_) {}
    }

    /** Záznamy „kde jsem usnul“ pro aktuální knihu, nejnovější první. */
    getSleepLog() {
        if (!this.bookId) return [];
        try {
            const raw = this.isNativeMode
                ? window.AetherisNative.getSleepLog?.(this.bookId)
                : localStorage.getItem(`${SLEEP_LOG_PREFIX}${this.bookId}`);
            const log = JSON.parse(raw || '[]');
            return Array.isArray(log) ? log : [];
        } catch (_) {
            return [];
        }
    }

    persistProgress(overrideTime = null) {
        if (!this.bookStorageKey || !this.hasChapters() || this.currentIndex < 0) return;
        if (this.switching && overrideTime === null) return;
        const time = overrideTime !== null ? overrideTime : this.getCurrentTime();
        this.updateMark(this.currentIndex, time);
        try {
            const place = { chapterIndex: this.currentIndex, currentTime: time, playbackRate: this.playbackRate };
            let previous = null;
            try {
                previous = JSON.parse(localStorage.getItem(this.bookStorageKey));
            } catch (_) {}
            const payload = { ...place, updatedAt: placeStamp(previous, place) };
            localStorage.setItem(this.bookStorageKey, JSON.stringify(payload));
        } catch (_) {}
    }

    computeBookProgressPct(currentTime, duration) {
        if (!this.chapters.length) return 0;
        const allHaveDurations = this.chapters.every(c => Number.isFinite(c.durationSec) && c.durationSec > 0);
        if (allHaveDurations) {
            let total = 0;
            let elapsed = 0;
            for (let i = 0; i < this.chapters.length; i++) {
                const dur = this.chapters[i].durationSec;
                total += dur;
                if (i < this.currentIndex) {
                    elapsed += dur;
                } else if (i === this.currentIndex) {
                    elapsed += Math.min(dur, Math.max(0, currentTime));
                }
            }
            if (total > 0) {
                return Math.min(100, Math.max(0, Math.round((elapsed / total) * 100)));
            }
        }
        if (duration > 0) {
            const pct = ((this.currentIndex + Math.min(1, Math.max(0, currentTime / duration))) / this.chapters.length) * 100;
            return Math.min(100, Math.max(0, Math.round(pct)));
        }
        return 0;
    }

    /** Zbývající čas celé knihy v sekundách (0 = neznámé délky kapitol). */
    computeBookRemaining(currentTime) {
        if (!this.chapters.length || !this.chapters.every(c => c.durationSec > 0)) return 0;
        let left = -Math.min(currentTime, this.chapters[this.currentIndex].durationSec);
        for (let i = this.currentIndex; i < this.chapters.length; i++) {
            left += this.chapters[i].durationSec;
        }
        return Math.max(0, left / (this.playbackRate || 1));
    }

    getState() {
        const chapter = this.getCurrentChapter();
        const totalSize = this.chapters.reduce((acc, c) => acc + (c.file?.size || c.size || 0), 0);
        const currentTime = this.getCurrentTime();
        const duration = this.getDuration();
        return {
            hasChapters: this.hasChapters(),
            isNativeBook: this.chapters.some(c => Boolean(c.remoteUrl)),
            bookId: this.bookId,
            bookTitle: this.bookTitle,
            bookAuthor: this.bookAuthor,
            sourceTitle: this.sourceTitle,
            coverUrl: this.coverUrl,
            coverBlob: this.coverBlob,
            totalSize,
            chapters: this.chapters,
            currentIndex: this.currentIndex,
            totalChapters: this.chapters.length,
            chapterTitle: chapter ? chapter.title : '',
            isPlaying: !this.isPaused() && this.audioEngine.mode === 'audiobook',
            currentTime,
            duration,
            playbackRate: this.playbackRate,
            voiceBoost: this.voiceBoost,
            skipSilence: this.skipSilence,
            silenceSavedSec: this.silenceSavedSec,
            canSkipSilence: Boolean(this.isNativeMode),
            sleepMode: this.sleepMode,
            sleepSecondsLeft: this.sleepSecondsLeft,
            sleepFading: this.sleepFading,
            sleepGrace: this.sleepGrace,
            sleepArmedMode: this.sleepArmedMode,
            sleepArmedSec: this.sleepArmedSec,
            bookmarks: this.bookmarks,
            bookmarkCount: this.bookmarks.length,
            bookProgressPct: this.computeBookProgressPct(currentTime, duration),
            bookRemainingSec: this.computeBookRemaining(currentTime),
            marks: this.marks,
            marksRevision: this.marksRevision
        };
    }

    emitState() {
        this.onStateChange(this.getState());
    }
}

export function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const total = Math.floor(seconds);
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    const pad = n => String(n).padStart(2, '0');
    return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`;
}

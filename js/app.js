import { IS_IOS } from './platform.js';
import { createDriveSync } from './drive-sync.js';
import { createDriveBooks } from './drive-books.js';
import { imageToCover } from './book-meta.js';
import { sceneBook } from './book-info.js';
import { createExternalUI } from './external-ui.js';
import { WakeLockManager } from './wake-lock.js';
import { AudioEngine } from './audio-engine.js';
import { AudiobookPlayer, formatTime, getLastBookInfo } from './audiobook-player.js';
import { VisualEngine } from './visual-engine.js';
import { SettingsManager } from './settings.js';
import { LibraryStore } from './library-store.js';
import { createLibraryHome } from './library-home.js';
import { formatDuration } from './book-meta.js';
import { createUploadUI } from './upload-ui.js';
import { SceneRegistry, EXAMPLE_SCENE_TEMPLATE } from './scene-registry.js';
import { createLookUI } from './look-ui.js';
import { chapterName, chapterLabel, icon, setIcon, initials } from './labels.js';
import { createSleepUI } from './sleep-ui.js';
import { createListenUI, formatRate } from './listen-ui.js';
import { attachGestures } from './gestures.js';
import { createTouchLock } from './touch-lock.js';
import { createVoiceNotes, createVoiceStore, orphanedNotes, VOICE_MAX_SEC } from './voice-notes.js';
import { buildBackup, collectWebData, parseBackup, summarizeBackup, applyBackup, newScenesInBackup } from './backup.js';

document.addEventListener('DOMContentLoaded', async () => {
    const settings = new SettingsManager();
    const library = new LibraryStore();
    const sceneRegistry = new SceneRegistry();
    const wakeLock = new WakeLockManager();
    let uploadUI = null;
    const audio = new AudioEngine();
    const canvas = document.getElementById('visualizerCanvas');
    const glCanvas = document.getElementById('visualizerGlCanvas');
    const localAudioEl = document.getElementById('localAudioPlayer');

    const welcomeOverlay = document.getElementById('welcomeOverlay');
    const topBar = document.getElementById('topBar');
    const bottomBar = document.getElementById('bottomBar');
    const beatGlow = document.getElementById('beatGlow');
    const sourceBar = document.getElementById('sourceBar');
    const lookPanel = document.getElementById('lookPanel');
    const sleepPanel = document.getElementById('sleepPanel');
    const sourceName = document.getElementById('sourceName');
    const btnSynthPlayPause = document.getElementById('btnSynthPlayPause');

    // Prvky přehrávače audioknih
    const audiobookBar = document.getElementById('audiobookBar');
    const abCoverThumb = document.getElementById('abCoverThumb');
    const abChapterTitle = document.getElementById('abChapterTitle');
    const abBookMeta = document.getElementById('abBookMeta');
    const abTimeCurrent = document.getElementById('abTimeCurrent');
    const abTimeDuration = document.getElementById('abTimeDuration');
    const abSeekSlider = document.getElementById('abSeekSlider');
    const btnAbPlayPause = document.getElementById('btnAbPlayPause');
    const btnAbBack = document.getElementById('btnAbBack15');
    const btnAbFwd = document.getElementById('btnAbFwd30');
    const btnAbSpeed = document.getElementById('btnAbSpeed');
    const btnAbSleep = document.getElementById('btnAbSleep');
    const btnAbAddBookmark = document.getElementById('btnAbAddBookmark');
    const btnOpenMenu = document.getElementById('btnOpenMenu');
    const btnCloseWelcome = document.getElementById('btnCloseWelcome');

    // Drawer kapitol, záložek & knihovny
    const chapterDrawer = document.getElementById('chapterDrawer');
    const chapterDrawerCount = document.getElementById('chapterDrawerCount');
    const chapterList = document.getElementById('chapterList');
    const bookmarksList = document.getElementById('bookmarksList');
    const queuePane = document.getElementById('queuePane');
    const bookmarksPane = document.getElementById('bookmarksPane');
    const tabQueue = document.getElementById('tabQueue');
    const tabBookmarks = document.getElementById('tabBookmarks');
    const drawerBookmarksCount = document.getElementById('drawerBookmarksCount');
    const bookmarkNoteInput = document.getElementById('bookmarkNoteInput');
    const btnAddBookmarkDrawer = document.getElementById('btnAddBookmarkDrawer');
    const btnSaveToLibrary = document.getElementById('btnSaveToLibrary');
    const isNative = Boolean(window.AetherisNative?.isNativeApp?.());

    // Nastavení modal & Správce scén modal
    const settingsModal = document.getElementById('settingsModal');
    const btnSettings = document.getElementById('btnSettings');
    const btnCloseSettings = document.getElementById('btnCloseSettings');
    const btnResetSettings = document.getElementById('btnResetSettings');
    const btnOpenSceneManager = document.getElementById('btnOpenSceneManager');

    const sceneManagerModal = document.getElementById('sceneManagerModal');
    const btnCloseSceneManager = document.getElementById('btnCloseSceneManager');
    const sceneFileInput = document.getElementById('sceneFileInput');
    const btnLoadExampleScene = document.getElementById('btnLoadExampleScene');
    const btnImportSceneCode = document.getElementById('btnImportSceneCode');
    const sceneCodeInput = document.getElementById('sceneCodeInput');
    const customScenesList = document.getElementById('customScenesList');
    const sceneImportConfirm = document.getElementById('sceneImportConfirm');
    const sceneImportSource = document.getElementById('sceneImportSource');
    const btnSceneImportApply = document.getElementById('btnSceneImportApply');
    const btnSceneImportCancel = document.getElementById('btnSceneImportCancel');
    let pendingScene = null;

    // Fallback input pro výběr složky
    const folderInputFallback = document.getElementById('folderInputFallback');

    let isStarted = false;
    let uiHidden = false;
    let autoCycle = false;
    let isAudible = false;
    let cycleSecondsLeft = settings.get('cycleIntervalSec');
    let hideUiTimer = null;
    let isSeeking = false;
    let isDrawerOpen = false;
    let isSettingsOpen = false;
    let isSceneManagerOpen = false;
    let isLookOpen = false;
    let isSleepOpen = false;
    let sleepUI = null;
    const listenPanel = document.getElementById('listenPanel');
    let isListenOpen = false;
    let listenUI = null;
    let touchLock = null;
    let lookUI = null;
    let journeyState = null;
    let journeyBook = null;
    let externalUI = null;
    let activeDrawerTab = 'queue'; // 'queue' | 'bookmarks' | 'library'
    let lastRenderedChapterKey = '';
    let lastRenderedBookmarksKey = '';
    let editingBookmarkId = null;
    let voiceNotes = null;
    let libraryHome = null;
    let driveBooks = null;
    let driveRefreshedAt = 0;
    let libraryShownAt = -Infinity;     // kdy scéna naposledy dostala seznam knih
    const failedCovers = new Set();

    // Toast zprávy
    let toastTimer = null;
    function showToast(message, type = 'info', action = null) {
        const toast = document.getElementById('toastMessage');
        const toastText = document.getElementById('toastText');
        const toastDot = document.getElementById('toastDot');

        toastText.textContent = message;
        toastDot.className = `dot ${
            type === 'error' ? 'dot-rose' : (type === 'success' ? 'dot-emerald' : 'dot-amber')
        }`;

        const toastAction = document.getElementById('toastAction');
        toastAction.classList.toggle('is-hidden', !action);
        toast.classList.toggle('has-action', Boolean(action));
        toastAction.textContent = action?.label || '';
        toastAction.onclick = action
            ? () => {
                toast.classList.remove('is-visible');
                action.run();
            }
            : null;

        toast.classList.add('is-visible');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            toast.classList.remove('is-visible');
        }, action ? 9000 : 4000);
    }

    function setUiVisible(visible) {
        uiHidden = !visible;
        topBar.classList.toggle('ui-hidden-top', !visible);
        bottomBar.classList.toggle('ui-hidden-bottom', !visible);
    }

    // Automatické skrývání ovládacích lišt podle Nastavení
    function resetAutoHideTimer() {
        clearTimeout(hideUiTimer);
        if (touchLock?.isLocked()) {
            setUiVisible(false);
            return;
        }
        setUiVisible(true);

        const delayMs = settings.get('autoHideMs');
        if (!isStarted || isDrawerOpen || isLookOpen || isSleepOpen || isListenOpen || isSettingsOpen || isSceneManagerOpen || isSeeking || delayMs === 0) {
            return;
        }

        hideUiTimer = setTimeout(() => {
            if (!isDrawerOpen && !isLookOpen && !isSleepOpen && !isListenOpen && !isSettingsOpen && !isSceneManagerOpen && !isSeeking && settings.get('autoHideMs') > 0) {
                setUiVisible(false);
            }
        }, delayMs);
    }

    function handleCanvasTap() {
        if (!isStarted) return;
        if (isSceneManagerOpen) {
            toggleSceneManagerModal(false);
            return;
        }
        if (isSettingsOpen) {
            toggleSettingsModal(false);
            return;
        }
        if (isDrawerOpen) {
            toggleChapterDrawer(false);
            return;
        }
        if (isLookOpen) {
            toggleLookPanel(false);
            return;
        }
        if (isSleepOpen) {
            toggleSleepPanel(false);
            return;
        }
        if (isListenOpen) {
            toggleListenPanel(false);
            return;
        }
        if (uiHidden) {
            resetAutoHideTimer();
        } else if (settings.get('autoHideMs') > 0) {
            clearTimeout(hideUiTimer);
            setUiVisible(false);
        }
    }

    // ==========================================
    // GESTA A ZÁMEK DOTYKU
    // ==========================================
    const gestureHint = document.getElementById('gestureHint');
    let gestureHintTimer = null;

    function showGestureHint(text, place = 'center') {
        gestureHint.textContent = text;
        gestureHint.className = `gesture-hint is-visible is-${place}`;
        clearTimeout(gestureHintTimer);
        gestureHintTimer = setTimeout(() => gestureHint.classList.remove('is-visible'), 900);
    }

    const panelOpen = () => isDrawerOpen || isLookOpen || isSleepOpen || isListenOpen || isSettingsOpen || isSceneManagerOpen;

    function onDoubleTap(zone, repeats) {
        if (audio.mode === 'external') {
            if (!externalUI.canControl()) return;
            if (zone === 'center') {
                showGestureHint(externalUI.isPlaying() ? 'Pauza' : 'Přehrávání');
                externalUI.toggle();
                return;
            }
            const backward = zone === 'back';
            const seconds = settings.get(backward ? 'skipBackSec' : 'skipFwdSec');
            externalUI.skip(backward ? -seconds : seconds);
            showGestureHint(`${backward ? '−' : '+'}${seconds * repeats} s`, backward ? 'left' : 'right');
            return;
        }
        if (!audiobook.hasChapters() || audio.mode !== 'audiobook') return;
        if (zone === 'center') {
            const wasPaused = audiobook.isPaused();
            audiobook.togglePlay();
            showGestureHint(wasPaused ? 'Přehrávání' : 'Pauza');
            return;
        }
        const back = zone === 'back';
        const step = settings.get(back ? 'skipBackSec' : 'skipFwdSec');
        audiobook.seekBy(back ? -step : step);
        showGestureHint(`${back ? '−' : '+'}${step * repeats} s`, back ? 'left' : 'right');
    }

    function onSwipeScene(direction) {
        const allowed = getAllowedSceneIndices();
        if (allowed.length < 2) return;
        const at = Math.max(0, allowed.indexOf(visual.currentScene));
        const next = allowed[(at + (direction === 'left' ? 1 : allowed.length - 1)) % allowed.length];
        selectScene(next);
        showGestureHint(sceneRegistry.getByIndex(next)?.name || 'Další scéna');
    }

    /** Hlasitost médií umí měnit jen aplikace v tabletu. */
    function onVolumeSteps(steps) {
        const level = window.AetherisNative?.adjustVolume?.(steps);
        if (level >= 0) showGestureHint(`Hlasitost ${level} %`);
    }

    attachGestures([canvas, glCanvas], {
        enabled: () => isStarted && settings.get('gestures') && !panelOpen(),
        onTap: () => handleCanvasTap(),
        onDoubleTap,
        onSwipe: onSwipeScene,
        onVolume: onVolumeSteps,
        touchScene: () => isStarted && !panelOpen() && visual.acceptsTouch(),
        onTouch: point => visual.setPointer(point)
    });

    touchLock = createTouchLock({
        native: window.AetherisNative,
        onChange: locked => {
            if (locked) {
                if (isDrawerOpen) toggleChapterDrawer(false);
                if (isLookOpen) toggleLookPanel(false);
                if (isSleepOpen) toggleSleepPanel(false);
                if (isListenOpen) toggleListenPanel(false);
                document.activeElement?.blur();
            }
            resetAutoHideTimer();
        }
    });
    document.getElementById('btnLock').addEventListener('click', () => touchLock.lock());

    [topBar, bottomBar, chapterDrawer, lookPanel, sleepPanel, listenPanel].forEach(el => {
        el.addEventListener('pointerdown', resetAutoHideTimer, { passive: true });
        el.addEventListener('touchstart', resetAutoHideTimer, { passive: true });
    });

    // ==========================================
    // NASTAVENÍ (MODAL & SYNCHRONIZACE)
    // ==========================================
    function syncSettingsUI() {
        const s = settings.getAll();
        const skipKey = `${s.skipBackSec}-${s.skipFwdSec}`;

        document.querySelectorAll('#settingsModal .segmented-group').forEach(group => {
            const key = group.dataset.setting;
            const currentVal = key === 'skipPreset' ? skipKey : String(s[key]);
            group.querySelectorAll('.seg-btn').forEach(btn => {
                btn.classList.toggle('active', btn.dataset.value === currentVal);
            });
        });

        btnAbBack.textContent = `−${s.skipBackSec} s`;
        btnAbFwd.textContent = `+${s.skipFwdSec} s`;
        window.AetherisNative?.nativeConfigure?.(s.skipBackSec, s.skipFwdSec, s.smartRewindSec);
        window.AetherisNative?.nativeConfigureButtons?.(s.headsetNext, s.headsetPrev);
    }

    function toggleSettingsModal(open) {
        isSettingsOpen = open;
        settingsModal.classList.toggle('is-closed', !open);
        if (open) {
            syncSettingsUI();
            clearTimeout(hideUiTimer);
            setUiVisible(true);
        } else {
            resetAutoHideTimer();
        }
    }

    // Záloha rozposlouchaných míst
    const backupStatus = document.getElementById('backupStatus');
    const backupActions = document.getElementById('backupActions');
    const backupConfirm = document.getElementById('backupConfirm');
    const backupSummary = document.getElementById('backupSummary');
    const backupSceneWarning = document.getElementById('backupSceneWarning');
    const backupFileInput = document.getElementById('backupFileInput');
    const btnBackupShare = document.getElementById('btnBackupShare');
    const backupBridge = isNative && window.AetherisNative.backupSnapshot ? window.AetherisNative : null;
    let pendingBackup = null;
    let lastSnapshot = '';

    const formatBackupDate = ms => new Date(ms).toLocaleString('cs-CZ', { dateStyle: 'medium', timeStyle: 'short' });

    function pushBackupSnapshot() {
        if (!backupBridge) return;
        const snapshot = JSON.stringify(collectWebData());
        if (snapshot === lastSnapshot) return;
        lastSnapshot = snapshot;
        backupBridge.backupSnapshot(snapshot);
    }

    function updateBackupStatus() {
        if (!backupBridge) return;
        let info = {};
        try {
            info = JSON.parse(backupBridge.getBackupInfo());
        } catch (_) {}
        btnBackupShare.classList.toggle('is-hidden', !info.at);
        backupStatus.textContent = info.at
            ? `Zálohuje se samo. Naposledy ${formatBackupDate(info.at)} do ${info.file}`
            : 'Zálohuje se samo do Download/Aetheris, jakmile bude co uložit';
    }

    function cancelRestore() {
        pendingBackup = null;
        backupConfirm.classList.add('is-hidden');
        backupActions.classList.remove('is-hidden');
    }

    document.getElementById('btnBackupNow').addEventListener('click', () => {
        audiobook.persistProgress();
        if (backupBridge) {
            pushBackupSnapshot();
            const path = backupBridge.backupNow();
            showToast(path ? `Záloha uložena: ${path}` : 'Zálohu se nepodařilo uložit', path ? 'success' : 'error');
            updateBackupStatus();
            return;
        }
        const backup = buildBackup();
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 1)], { type: 'application/json' }));
        link.download = `aetheris-zaloha-${new Date().toISOString().slice(0, 10)}.json`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    });

    btnBackupShare.addEventListener('click', () => backupBridge?.shareBackup());

    backupFileInput.addEventListener('change', async () => {
        const file = backupFileInput.files?.[0];
        backupFileInput.value = '';
        if (!file) return;
        try {
            if (file.size > 5 * 1024 * 1024) throw new Error('Tento soubor není záloha aplikace Aetheris.');
            pendingBackup = parseBackup(await file.text());
        } catch (err) {
            showToast(err.message, 'error');
            return;
        }
        const info = summarizeBackup(pendingBackup);
        const when = info.createdAt ? formatBackupDate(info.createdAt) : 'neznámé datum';
        const listened = info.listenedSec >= 60 ? ` · poslech: ${formatDuration(info.listenedSec)}` : '';
        backupSummary.textContent = `Záloha z ${when} · knihy: ${info.books} · záložky: ${info.bookmarks}${listened}. ` +
            'Místa v těchto knihách a nastavení se přepíšou. Současný stav se předtím uloží.';
        const scenes = newScenesInBackup(pendingBackup);
        backupSceneWarning.textContent = scenes.length
            ? `Pozor: záloha přidá vlastní scény, které tu zatím nejsou (${scenes.join(', ')}). ` +
              'Scéna je cizí program; běží odděleně od knihovny, nahrávek a ovládání. Obnovte jen zálohu, které věříte.'
            : '';
        backupSceneWarning.classList.toggle('is-hidden', !scenes.length);
        backupActions.classList.add('is-hidden');
        backupConfirm.classList.remove('is-hidden');
    });

    document.getElementById('btnBackupCancel').addEventListener('click', cancelRestore);

    document.getElementById('btnBackupApply').addEventListener('click', () => {
        if (!pendingBackup) return;
        try {
            audiobook.persistProgress();
            if (backupBridge) {
                pushBackupSnapshot();
                backupBridge.backupBeforeRestore();
            }
            audiobook.discardCurrentBook();
            const records = applyBackup(pendingBackup);
            if (backupBridge) {
                backupBridge.restoreNativeProgress(JSON.stringify(records));
                backupBridge.restoreListenStats?.(JSON.stringify(pendingBackup.stats));
                lastSnapshot = '';
                pushBackupSnapshot();
            }
            location.reload();
        } catch (_) {
            showToast('Obnova ze zálohy se nezdařila', 'error');
            cancelRestore();
        }
    });

    setInterval(pushBackupSnapshot, 20000);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') pushBackupSnapshot();
    });
    setTimeout(pushBackupSnapshot, 5000);

    btnSettings.addEventListener('click', () => {
        cancelRestore();
        pushBackupSnapshot();
        updateBackupStatus();
    });
    btnSettings.addEventListener('click', () => toggleSettingsModal(true));
    btnCloseSettings.addEventListener('click', () => toggleSettingsModal(false));
    settingsModal.addEventListener('click', e => {
        if (e.target === settingsModal) toggleSettingsModal(false);
    });

    btnResetSettings.addEventListener('click', () => {
        settings.reset();
        showToast('Obnoveno výchozí nastavení', 'info');
    });

    document.querySelectorAll('#settingsModal .segmented-group').forEach(group => {
        const key = group.dataset.setting;
        group.querySelectorAll('.seg-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const raw = btn.dataset.value;
                if (key === 'skipPreset') {
                    const [back, fwd] = raw.split('-').map(Number);
                    settings.updateMany({ skipBackSec: back, skipFwdSec: fwd });
                } else if (key === 'autoHideMs' || key === 'cycleIntervalSec' || key === 'smartRewindSec') {
                    settings.set(key, parseInt(raw, 10));
                } else if (key === 'dprLimit') {
                    settings.set(key, parseFloat(raw));
                } else if (key === 'beatGlow' || key === 'gestures' || key === 'evolve') {
                    settings.set(key, raw === 'true');
                } else {
                    settings.set(key, raw);
                }
            });
        });
    });

    settings.subscribe((all, key) => {
        syncSettingsUI();
        if (key === 'dprLimit' || key === '*') {
            visual.setDprLimit(all.dprLimit);
        }
        if (key === 'autoHideMs' || key === '*') {
            resetAutoHideTimer();
        }
        if (key === 'cycleIntervalSec' || key === '*') {
            cycleSecondsLeft = all.cycleIntervalSec;
            if (autoCycle) {
                cycleCountdown.textContent = `${cycleSecondsLeft}s`;
            }
        }
        if (key === 'cycleGroup' || key === '*') {
            // Pokud aktuální scéna nepatří do vybrané skupiny, přepneme na první z ní
            const allowed = getAllowedSceneIndices();
            if (!lookUI.isPinned() && !allowed.includes(visual.currentScene)) {
                selectScene(allowed[0]);
            }
        }
    });

    syncSettingsUI();

    // ==========================================
    // DRAWER: FRONTA KAPITOL, ZÁLOŽKY & KNIHOVNA
    // ==========================================
    function switchDrawerTab(tab) {
        activeDrawerTab = tab;
        const isQueue = tab === 'queue';
        const isBookmarks = tab === 'bookmarks';
        tabQueue.classList.toggle('active', isQueue);
        tabBookmarks.classList.toggle('active', isBookmarks);
        queuePane.classList.toggle('is-hidden', !isQueue);
        if (isQueue && isDrawerOpen) scrollToActiveChapter();
        bookmarksPane.classList.toggle('is-hidden', !isBookmarks);
    }

    function toggleListenPanel(open) {
        if (open) {
            if (isDrawerOpen) toggleChapterDrawer(false);
            if (isLookOpen) toggleLookPanel(false);
            if (isSleepOpen) toggleSleepPanel(false);
        }
        isListenOpen = open;
        listenPanel.classList.toggle('is-closed', !open);
        bottomBar.classList.toggle('is-replaced', open);
        if (open) {
            clearTimeout(hideUiTimer);
            setUiVisible(true);
            listenUI.opened();
        } else {
            resetAutoHideTimer();
        }
    }

    document.getElementById('btnCloseListen').addEventListener('click', () => toggleListenPanel(false));

    function toggleSleepPanel(open) {
        if (open) {
            if (isListenOpen) toggleListenPanel(false);
            if (isDrawerOpen) toggleChapterDrawer(false);
            if (isLookOpen) toggleLookPanel(false);
        }
        isSleepOpen = open;
        sleepPanel.classList.toggle('is-closed', !open);
        bottomBar.classList.toggle('is-replaced', open);
        if (open) {
            clearTimeout(hideUiTimer);
            setUiVisible(true);
            sleepUI.opened();
        } else {
            resetAutoHideTimer();
        }
    }

    document.getElementById('btnCloseSleep').addEventListener('click', () => toggleSleepPanel(false));

    function toggleLookPanel(open) {
        if (open && isSleepOpen) toggleSleepPanel(false);
        if (open && isListenOpen) toggleListenPanel(false);
        isLookOpen = open;
        lookPanel.classList.toggle('is-closed', !open);
        bottomBar.classList.toggle('is-replaced', open);
        if (open) {
            if (isDrawerOpen) toggleChapterDrawer(false);
            clearTimeout(hideUiTimer);
            setUiVisible(true);
            lookUI.opened();
        } else {
            resetAutoHideTimer();
        }
    }

    document.querySelectorAll('.js-open-look').forEach(btn => {
        btn.addEventListener('click', () => toggleLookPanel(true));
    });
    document.getElementById('btnCloseLook').addEventListener('click', () => toggleLookPanel(false));

    function toggleChapterDrawer(open, tab = null) {
        if (open && isLookOpen) toggleLookPanel(false);
        if (open && isSleepOpen) toggleSleepPanel(false);
        if (open && isListenOpen) toggleListenPanel(false);
        isDrawerOpen = open;
        chapterDrawer.classList.toggle('is-closed', !open);
        bottomBar.classList.toggle('is-replaced', open);
        if (tab) {
            switchDrawerTab(tab);
        }
        if (open) {
            clearTimeout(hideUiTimer);
            setUiVisible(true);
            if (activeDrawerTab === 'queue') scrollToActiveChapter();
        } else {
            editingBookmarkId = null;
            voiceNotes?.stop();
            resetAutoHideTimer();
        }
    }

    tabQueue.addEventListener('click', () => switchDrawerTab('queue'));
    tabBookmarks.addEventListener('click', () => switchDrawerTab('bookmarks'));

    function scrollToActiveChapter() {
        requestAnimationFrame(() => {
            chapterList.querySelector('.chapter-item.active')?.scrollIntoView({ block: 'center' });
        });
    }

    function chapterCount(n) {
        if (n === 1) return '1 kapitola';
        return n >= 2 && n <= 4 ? `${n} kapitoly` : `${n} kapitol`;
    }

    function renderChapterList(state) {
        const key = `${state.bookId || ''}:${state.totalChapters}:${state.currentIndex}:${state.bookTitle}:${state.marksRevision}`;
        if (key === lastRenderedChapterKey) return;
        lastRenderedChapterKey = key;

        const authorPart = state.bookAuthor ? ` — ${state.bookAuthor}` : '';
        chapterDrawerCount.textContent = state.hasChapters
            ? `${state.bookTitle}${authorPart} • ${chapterCount(state.totalChapters)}`
            : 'Žádná audiokniha ve frontě';
        const scrollTop = chapterList.scrollTop;
        chapterList.innerHTML = '';

        if (!state.hasChapters) {
            const empty = document.createElement('div');
            empty.className = 'empty-hint';
            empty.textContent = 'Zatím nejsou načtené žádné kapitoly. Vyberte složku, soubory nebo knihu z Knihovny.';
            chapterList.appendChild(empty);
            return;
        }

        state.chapters.forEach((chap, idx) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `chapter-item ${idx === state.currentIndex ? 'active' : ''}`;

            const name = chapterName(chap.title, state.sourceTitle);
            if (name) {
                const numSpan = document.createElement('span');
                numSpan.className = 'chapter-num';
                numSpan.textContent = `${idx + 1}.`;
                btn.appendChild(numSpan);
            }

            const nameSpan = document.createElement('span');
            nameSpan.className = 'chapter-name';
            nameSpan.textContent = name || `Kapitola ${idx + 1}`;
            btn.appendChild(nameSpan);

            if (chap.durationSec > 0) {
                const durSpan = document.createElement('span');
                durSpan.className = 'chapter-dur';
                durSpan.textContent = formatTime(chap.durationSec);
                btn.appendChild(durSpan);
            }

            const done = Boolean(state.marks.done[idx]);
            const pos = state.marks.pos[idx] || 0;
            if (done) {
                btn.classList.add('is-done');
                const check = document.createElement('span');
                check.className = 'chapter-done';
                check.innerHTML = icon('check');
                check.title = 'Doposlechnuto';
                btn.appendChild(check);
            } else if (pos > 0 && chap.durationSec > 0) {
                const bar = document.createElement('span');
                bar.className = 'chapter-progress';
                const fill = document.createElement('span');
                fill.style.width = `${Math.min(100, (pos / chap.durationSec) * 100)}%`;
                bar.appendChild(fill);
                btn.appendChild(bar);
            }

            btn.addEventListener('click', () => openChapterFromList(idx));

            chapterList.appendChild(btn);
        });
        chapterList.scrollTop = scrollTop;
    }

    async function openChapterFromList(idx) {
        const result = await audiobook.openChapter(idx);
        toggleChapterDrawer(false);
        if (!result) return;
        const { previous, startTime } = result;
        const from = startTime > 0 ? ` od ${formatTime(startTime)}` : '';
        showToast(`Kapitola ${idx + 1}${from}`, 'info', {
            label: `Zpět na ${previous.index + 1}. (${formatTime(previous.time)})`,
            run: () => audiobook.selectChapter(previous.index, true, previous.time)
        });
    }

    const voiceStore = createVoiceStore();
    voiceNotes = createVoiceNotes({
        store: voiceStore,
        pauseBook: async () => {
            if (audio.mode !== 'audiobook' || audiobook.isPaused()) return null;
            const bookId = audiobook.bookId;
            await audiobook.togglePlay();
            return async () => {
                if (audio.mode === 'audiobook' && audiobook.bookId === bookId && audiobook.isPaused()) {
                    await audiobook.togglePlay();
                }
            };
        },
        save: (id, seconds) => audiobook.setBookmarkVoice(id, seconds),
        onChange: () => renderBookmarksList(audiobook.getState()),
        onError: (error, kind, id) => {
            if (error.message === 'short') showToast('Nahrávka je moc krátká, neuložila se', 'info');
            else if (error.message === 'missing') {
                audiobook.setBookmarkVoice(id, 0);
                showToast('Nahrávka v tomhle zařízení není (do zálohy se neukládá)', 'info');
            } else if (error.name === 'NotAllowedError') {
                showToast('Bez povolení k mikrofonu nahrávat nejde', 'error');
            } else {
                showToast(kind === 'record' ? 'Nahrávání se nezdařilo' : 'Nahrávku se nepodařilo přehrát', 'error');
            }
        }
    });
    voiceStore.ids()
        .then(ids => Promise.all(orphanedNotes(ids).map(id => voiceStore.remove(id))))
        .catch(() => {});
    document.addEventListener('visibilitychange', () => {
        // Dialog s oprávněním stránku taky skryje; zastavit jen to, co už opravdu běží
        if (document.visibilityState === 'hidden' && voiceNotes.active()?.ready) voiceNotes.stop();
    });

    function renderBookmarksList(state) {
        const bookmarks = state.bookmarks || [];
        drawerBookmarksCount.textContent = String(bookmarks.length);

        const voice = voiceNotes.active();
        const bmKey = `${state.bookId || ''}|${editingBookmarkId || ''}|${voice ? `${voice.id}:${voice.kind}:${voice.ready}` : ''}|${bookmarks
            .map(b => `${b.id}:${b.note}:${b.voice || 0}`)
            .join(',')}`;
        if (bmKey === lastRenderedBookmarksKey) return;
        lastRenderedBookmarksKey = bmKey;

        bookmarksList.innerHTML = '';

        if (!state.hasChapters) {
            const empty = document.createElement('div');
            empty.className = 'empty-hint';
            empty.textContent = 'Nejprve otevřete audioknihu — pak si sem můžete ukládat záložky.';
            bookmarksList.appendChild(empty);
            return;
        }

        if (bookmarks.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'empty-hint';
            empty.textContent = 'Zatím žádné záložky. Klepněte na záložku v přehrávači nebo na „+ Uložit záložku“ výše.';
            bookmarksList.appendChild(empty);
            return;
        }

        bookmarks.forEach(bm => {
            const card = document.createElement('div');
            card.className = 'bookmark-card';

            const info = document.createElement('div');
            info.className = 'bookmark-info';

            const top = document.createElement('div');
            top.className = 'bookmark-top';

            const timeBadge = document.createElement('span');
            timeBadge.className = 'bookmark-time-badge';
            timeBadge.textContent = formatTime(bm.time);

            const chapLabel = document.createElement('span');
            chapLabel.className = 'bookmark-chapter';
            chapLabel.textContent = chapterLabel(bm.chapterIndex, bm.chapterTitle, state.sourceTitle);

            top.appendChild(timeBadge);
            top.appendChild(chapLabel);
            info.appendChild(top);

            if (bm.createdAt) {
                const when = document.createElement('div');
                when.className = 'setting-hint';
                when.textContent = new Date(bm.createdAt).toLocaleString('cs-CZ', {
                    day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit'
                });
                info.appendChild(when);
            }

            if (editingBookmarkId === bm.id) {
                const editRow = document.createElement('div');
                editRow.className = 'bookmark-edit-row';

                const input = document.createElement('input');
                input.type = 'text';
                input.className = 'bookmark-note-input';
                input.value = bm.note || '';
                input.maxLength = 120;
                input.placeholder = 'Poznámka k záložce…';

                const saveEdit = () => {
                    editingBookmarkId = null;
                    audiobook.updateBookmarkNote(bm.id, input.value);
                };

                input.addEventListener('keydown', e => {
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        saveEdit();
                    } else if (e.key === 'Escape') {
                        editingBookmarkId = null;
                        lastRenderedBookmarksKey = '';
                        renderBookmarksList(audiobook.getState());
                    }
                });

                const btnSave = document.createElement('button');
                btnSave.type = 'button';
                btnSave.className = 'source-card-primary mini-pill';
                btnSave.innerHTML = icon('check');
                btnSave.title = 'Uložit poznámku';
                btnSave.addEventListener('click', saveEdit);

                editRow.appendChild(input);
                editRow.appendChild(btnSave);
                info.appendChild(editRow);
                setTimeout(() => input.focus(), 10);
            } else {
                if (bm.note) {
                    const noteEl = document.createElement('div');
                    noteEl.className = 'bookmark-note-text';
                    noteEl.textContent = bm.note;
                    info.appendChild(noteEl);
                }
                info.addEventListener('click', () => openBookmark(bm, state.sourceTitle));
            }

            const job = voice?.id === bm.id ? voice : null;
            if (job?.kind === 'record') {
                const status = document.createElement('div');
                status.className = 'bookmark-recording';
                status.setAttribute('role', 'status');
                status.textContent = job.ready
                    ? `Nahrávám… čtverečkem uložíš (nejvýš ${VOICE_MAX_SEC} s)`
                    : 'Spouštím mikrofon…';
                info.appendChild(status);
            } else if (bm.voice) {
                const row = document.createElement('div');
                row.className = 'bookmark-edit-row';
                const btnVoice = document.createElement('button');
                btnVoice.type = 'button';
                btnVoice.className = `glass-pill mini-pill${job ? ' active' : ''}`;
                btnVoice.innerHTML = `${icon(job ? 'stop' : 'play')} Hlasová poznámka ${formatTime(bm.voice)}`;
                btnVoice.addEventListener('click', e => {
                    e.stopPropagation();
                    voiceNotes.play(bm.id);
                });
                row.appendChild(btnVoice);
                if (editingBookmarkId === bm.id) {
                    const btnDrop = document.createElement('button');
                    btnDrop.type = 'button';
                    btnDrop.className = 'glass-pill mini-pill';
                    btnDrop.textContent = 'Smazat nahrávku';
                    btnDrop.addEventListener('click', async e => {
                        e.stopPropagation();
                        await voiceNotes.stop();
                        const seconds = bm.voice;
                        // Zvuk zůstává do příštího spuštění, aby šlo smazání vrátit
                        audiobook.setBookmarkVoice(bm.id, 0);
                        showToast('Nahrávka odstraněna', 'info', {
                            label: 'Zpět',
                            run: () => audiobook.setBookmarkVoice(bm.id, seconds)
                        });
                    });
                    row.appendChild(btnDrop);
                }
                info.appendChild(row);
            }

            const actions = document.createElement('div');
            actions.className = 'library-actions';

            const btnPlay = document.createElement('button');
            btnPlay.type = 'button';
            btnPlay.className = 'glass-pill mini-pill';
            btnPlay.title = 'Přejít na záložku';
            btnPlay.innerHTML = icon('play');
            btnPlay.addEventListener('click', () => openBookmark(bm, state.sourceTitle));

            const btnEdit = document.createElement('button');
            btnEdit.type = 'button';
            btnEdit.className = 'glass-pill mini-pill';
            btnEdit.title = 'Upravit poznámku';
            btnEdit.innerHTML = icon('edit');
            btnEdit.addEventListener('click', () => {
                editingBookmarkId = editingBookmarkId === bm.id ? null : bm.id;
                lastRenderedBookmarksKey = '';
                renderBookmarksList(audiobook.getState());
            });

            const btnDel = document.createElement('button');
            btnDel.type = 'button';
            btnDel.className = 'glass-pill mini-pill';
            btnDel.title = 'Smazat záložku';
            btnDel.innerHTML = icon('trash');
            btnDel.addEventListener('click', () => {
                if (editingBookmarkId === bm.id) editingBookmarkId = null;
                audiobook.deleteBookmark(bm.id);
                showToast('Záložka odstraněna', 'info', {
                    label: 'Zpět',
                    run: () => audiobook.restoreBookmark(bm)
                });
            });

            actions.appendChild(btnPlay);
            if (!bm.voice) {
                const recording = job?.kind === 'record';
                const btnMic = document.createElement('button');
                btnMic.type = 'button';
                btnMic.className = `glass-pill mini-pill${recording ? ' is-recording' : ''}`;
                btnMic.title = recording ? 'Ukončit a uložit nahrávku' : 'Nahrát hlasovou poznámku';
                btnMic.setAttribute('aria-label', btnMic.title);
                btnMic.innerHTML = icon(recording ? 'stop' : 'mic');
                btnMic.addEventListener('click', () => voiceNotes.record(bm.id));
                actions.appendChild(btnMic);
            }
            actions.appendChild(btnEdit);
            actions.appendChild(btnDel);

            card.appendChild(info);
            card.appendChild(actions);
            bookmarksList.appendChild(card);
        });
    }

    function listNativeBooks() {
        if (!isNative || !window.AetherisNative.hasAudioPermission()) return [];
        try {
            return JSON.parse(window.AetherisNative.listDeviceAudiobooks() || '[]');
        } catch (_) {
            return [];
        }
    }

    function formatSleepLabel(state) {
        if (state.sleepMode === 'off') return 'Časovač';
        if (state.sleepMode === 'chapter') return 'Konec kap.';
        if (state.sleepSecondsLeft <= 60) return `${state.sleepSecondsLeft} s`;
        return `${Math.ceil(state.sleepSecondsLeft / 60)} min`;
    }

    const abCoverPlaceholder = document.getElementById('abCoverPlaceholder');
    abCoverThumb.addEventListener('error', () => {
        failedCovers.add(abCoverThumb.src);
        renderAudiobookUI(audiobook.getState());
    });

    function formatRemaining(seconds) {
        const mins = Math.round(seconds / 60);
        if (mins < 60) return `zbývá ${mins} min`;
        return `zbývá ${Math.floor(mins / 60)} h ${mins % 60} min`;
    }

    function renderAudiobookUI(state) {
        // V režimu jiného přehrávače se vzhled nepřipisuje naposledy otevřené knize
        lookUI?.setBook(audio.mode === 'external' ? { hasChapters: false } : state);
        journeyState = state;
        journeyBook = sceneBook(state);
        const showBar = state.hasChapters && audio.mode === 'audiobook';
        audiobookBar.classList.toggle('is-hidden', !showBar);
        sourceBar.classList.toggle('is-hidden', showBar || audio.mode === 'external');
        externalUI?.render();
        btnSaveToLibrary.classList.toggle('is-hidden', Boolean(state.isNativeBook));

        if (showBar) {
            const name = chapterName(state.chapterTitle, state.sourceTitle);
            abChapterTitle.textContent = `Kapitola ${state.currentIndex + 1} z ${state.totalChapters}${name ? ` · ${name}` : ''}`;

            const hasCover = Boolean(state.coverUrl) && !failedCovers.has(new URL(state.coverUrl, location.href).href);
            if (hasCover) {
                if (abCoverThumb.src !== new URL(state.coverUrl, location.href).href) {
                    abCoverThumb.src = state.coverUrl;
                }
            } else {
                abCoverThumb.removeAttribute('src');
                abCoverPlaceholder.textContent = initials(state.bookTitle);
            }
            abCoverThumb.classList.toggle('is-hidden', !hasCover);
            abCoverPlaceholder.classList.toggle('is-hidden', hasCover);

            const metaParts = [state.bookTitle].filter(Boolean);
            if (state.duration > 0) {
                metaParts.push(`${state.bookProgressPct || 0} %`);
                if (state.bookRemainingSec > 0) metaParts.push(formatRemaining(state.bookRemainingSec));
            }
            if (state.bookAuthor) metaParts.push(state.bookAuthor);
            const metaText = metaParts.join(' • ');
            abBookMeta.textContent = metaText;
            abBookMeta.classList.toggle('is-hidden', !metaText);

            if (!isSeeking) {
                abSeekSlider.max = state.duration > 0 ? String(state.duration) : '100';
                abSeekSlider.value = String(state.currentTime || 0);
                abTimeCurrent.textContent = formatTime(state.currentTime);
            }
            if (settings.get('showRemainingTime') && state.duration > 0) {
                const rem = Math.max(0, state.duration - (state.currentTime || 0));
                abTimeDuration.textContent = `-${formatTime(rem)}`;
            } else {
                abTimeDuration.textContent = formatTime(state.duration);
            }

            setIcon(btnAbPlayPause, state.isPlaying ? 'pause' : 'play');
            btnAbSpeed.textContent = formatRate(state.playbackRate);
            btnAbSpeed.classList.toggle('active', state.voiceBoost > 0 || state.skipSilence);

            const sleepSpan = btnAbSleep.querySelector('span');
            if (sleepSpan) {
                sleepSpan.textContent = formatSleepLabel(state);
            }
            btnAbSleep.classList.toggle('active', state.sleepMode !== 'off');
        }

        sleepUI?.render(state);
        listenUI?.render(state);
        renderChapterList(state);
        renderBookmarksList(state);
    }

    const audiobook = new AudiobookPlayer(localAudioEl, audio, {
        onStateChange: renderAudiobookUI,
        onToast: showToast,
        getSkipSteps: () => ({
            back: settings.get('skipBackSec'),
            fwd: settings.get('skipFwdSec')
        }),
        getSmartRewindSec: () => settings.get('smartRewindSec'),
        getHeadsetActions: () => ({ next: settings.get('headsetNext'), prev: settings.get('headsetPrev') }),
        onSleep: () => sleepUI?.fired()
    });

    // ==========================================
    // NAČÍTÁNÍ SLOŽEK, SOUBORŮ A KNIHOVNY
    // ==========================================
    async function collectAudioFromDirectoryHandle(dirHandle) {
        const files = [];
        async function walk(handle) {
            for await (const entry of handle.values()) {
                if (entry.kind === 'file') {
                    const file = await entry.getFile();
                    if ((file.type && file.type.startsWith('audio/')) || /\.(mp3|m4b|m4a|ogg|opus|wav|flac|aac|webm)$/i.test(file.name)) {
                        files.push(file);
                    }
                } else if (entry.kind === 'directory') {
                    await walk(entry);
                }
            }
        }
        await walk(dirHandle);
        return files;
    }

    async function handlePickFolder() {
        if (typeof window.showDirectoryPicker === 'function') {
            try {
                const dirHandle = await window.showDirectoryPicker({ mode: 'read' });
                showToast(`Prohledávám složku „${dirHandle.name}“…`, 'info');
                const files = await collectAudioFromDirectoryHandle(dirHandle);
                if (files.length === 0) {
                    showToast('Ve vybrané složce nejsou žádné audio soubory.', 'error');
                    return;
                }
                lastRenderedChapterKey = '';
                const info = await audiobook.loadFiles(files, { bookTitle: dirHandle.name });
                await onAppStarted(`Kniha: 1/${info.count}`, false);
                if (isDrawerOpen) toggleChapterDrawer(false);
                showToast(
                    info.restored
                        ? `Pokračuji: ${info.chapterTitle} (${formatTime(info.startTime)})`
                        : `Načtena složka „${dirHandle.name}“ (${info.count} kap.)`,
                    'success'
                );
                return;
            } catch (err) {
                if (err && err.name === 'AbortError') return;
                // Fallback na klasický <input webkitdirectory>
            }
        }
        folderInputFallback.click();
    }

    folderInputFallback.addEventListener('change', async e => {
        const files = e.target.files;
        if (!files || files.length === 0) return;
        try {
            lastRenderedChapterKey = '';
            const info = await audiobook.loadFiles(files);
            await onAppStarted(`Kniha: 1/${info.count}`, false);
            if (isDrawerOpen) toggleChapterDrawer(false);
            showToast(
                info.restored
                    ? `Pokračuji: ${info.chapterTitle} (${formatTime(info.startTime)})`
                    : `Načteno kapitol ze složky: ${info.count}`,
                'success'
            );
        } catch (_) {
            showToast('Ve vybrané složce nebyly nalezeny audio soubory.', 'error');
        } finally {
            e.target.value = '';
        }
    });

    async function handleAudiobookUpload(inputEl) {
        const files = inputEl.files;
        if (!files || files.length === 0) return;
        try {
            lastRenderedChapterKey = '';
            const info = await audiobook.loadFiles(files);
            await onAppStarted(`Kniha: 1/${info.count}`, false);
            if (isDrawerOpen) toggleChapterDrawer(false);
            if (info.restored) {
                showToast(`Pokračuji: ${info.chapterTitle} (${formatTime(info.startTime)})`, 'success');
            } else {
                showToast(`Načteno kapitol: ${info.count}`, 'success');
            }
            // iPhone aplikaci snadno ukončí; bez uložení by se kniha musela vybírat znovu
            if (IS_IOS) await saveCurrentBook();
        } catch (_) {
            showToast('Nepodařilo se načíst vybrané zvukové soubory.', 'error');
        } finally {
            inputEl.value = '';
        }
    }

    document.getElementById('appendFilesInput').addEventListener('change', async e => {
        const files = e.target.files;
        if (!files || files.length === 0) return;
        try {
            lastRenderedChapterKey = '';
            const res = await audiobook.appendFiles(files);
            if (res && typeof res.added === 'number') {
                showToast(
                    res.added > 0
                        ? `Přidáno do fronty: ${res.added} (celkem ${res.total} kap.)`
                        : 'Vybrané kapitoly už ve frontě jsou',
                    res.added > 0 ? 'success' : 'info'
                );
            } else {
                await onAppStarted(`Kniha: 1/${audiobook.chapters.length}`, false);
            }
        } catch (_) {
            showToast('Nepodařilo se přidat vybrané soubory.', 'error');
        } finally {
            e.target.value = '';
        }
    });

    document.getElementById('btnSaveToLibrary').addEventListener('click', () => saveCurrentBook());

    async function saveCurrentBook() {
        if (!audiobook.hasChapters()) {
            showToast('Nejprve načtěte audioknihu do fronty.', 'info');
            return;
        }
        try {
            const state = audiobook.getState();
            showToast(`Ukládám „${state.bookTitle}“ do knihovny…`, 'info');
            await library.saveBook({
                id: state.bookId,
                title: state.bookTitle,
                author: state.bookAuthor,
                coverBlob: state.coverBlob,
                chapters: state.chapters
            });
            audiobook.rememberLibraryBook(state.bookId);
            showToast(`Uloženo do knihovny (${state.totalChapters} kap.)`, 'success');
        } catch (_) {
            showToast('Uložení do knihovny selhalo (nedostatek místa nebo omezení prohlížeče).', 'error');
        }
    }

    async function onAppStarted(label, showSynthPause = false) {
        isStarted = true;
        welcomeOverlay.classList.add('is-dismissed');
        btnCloseWelcome.classList.remove('is-hidden');
        sourceName.textContent = label;

        btnSynthPlayPause.classList.toggle('is-hidden', !showSynthPause);
        if (showSynthPause) {
            setIcon(btnSynthPlayPause, 'pause');
        }

        renderAudiobookUI(audiobook.getState());
        resetAutoHideTimer();
    }

    function openMainMenu() {
        if (isDrawerOpen) toggleChapterDrawer(false);
        if (isLookOpen) toggleLookPanel(false);
        if (isSleepOpen) toggleSleepPanel(false);
        if (isListenOpen) toggleListenPanel(false);
        welcomeOverlay.classList.remove('is-dismissed');
        btnCloseWelcome.classList.toggle('is-hidden', !isStarted);
        clearTimeout(hideUiTimer);
        libraryHome.show();
        refreshDriveBooks();
    }

    const btnDiskAdd = document.getElementById('btnDiskAdd');
    btnDiskAdd.addEventListener('click', () => audiobook.persistProgress());
    if (IS_IOS) {
        // Parametr ?ios=1 pro zkoušení na počítači se musí přenést
        btnDiskAdd.href = `disk.html${location.search}`;
        btnDiskAdd.lastChild.textContent = ' Jak přidat z Disku';
    }

    /** Seznam knih na Disku se obnovuje nejvýš jednou za minutu, po výběru hned. */
    async function refreshDriveBooks({ force = false } = {}) {
        if (!driveBooks) return;
        btnDiskAdd.classList.toggle('is-hidden', !driveSync.client.isConnected());
        if (!force && Date.now() - driveRefreshedAt < 60_000) return;
        driveRefreshedAt = Date.now();
        try {
            await driveBooks.shareAuth();
            if (await driveBooks.refresh() || force) await libraryHome.render();
        } catch (err) {
            driveRefreshedAt = 0;
            if (force) showToast(err.message || 'Knihy z Disku se nenačetly.', 'error');
        }
    }

    function closeMainMenu() {
        if (!isStarted) return;
        welcomeOverlay.classList.add('is-dismissed');
        resetAutoHideTimer();
    }

    btnOpenMenu.addEventListener('click', openMainMenu);
    btnCloseWelcome.addEventListener('click', closeMainMenu);
    async function handleStartMic() {
        try {
            await audio.startMicrophone();
            await onAppStarted('Zdroj: Mikrofon tabletu', false);
            showToast('Mikrofon aktivní — vizualizace reaguje na okolní zvuk', 'success');
        } catch (_) {
            showToast('Přístup k mikrofonu byl zamítnut nebo není dostupný. Zkuste Ambient Demo.', 'error');
        }
    }

    async function handleStartSynth() {
        audio.startAmbientSynth();
        await onAppStarted('Zdroj: Ambient Demo', true);
        showToast('Spuštěn vestavěný ambientní syntezátor', 'success');
    }

    if (window.AetherisNative?.externalStart) {
        externalUI = createExternalUI({
            native: window.AetherisNative,
            audio,
            formatTime,
            showToast,
            getSkipSteps: () => ({ back: settings.get('skipBackSec'), fwd: settings.get('skipFwdSec') }),
            onModeStart: () => onAppStarted('Jiný přehrávač', false),
            onModeEnd: () => renderAudiobookUI(audiobook.getState())
        });
        const btnExternal = document.getElementById('btnExternal');
        btnExternal.classList.remove('is-hidden');
        btnExternal.addEventListener('click', async () => {
            if (!audiobook.isPaused()) await audiobook.togglePlay();
            await externalUI.start();
        });
    }

    // Propojení tlačítek pro výběr složky, souborů, knihovny a ostatních zdrojů
    document.getElementById('btnPickFolderWelcome').addEventListener('click', handlePickFolder);

    document.getElementById('fileInputWelcome').addEventListener('change', e => handleAudiobookUpload(e.target));

    document.getElementById('btnStartMic').addEventListener('click', handleStartMic);
    document.getElementById('btnStartSynth').addEventListener('click', handleStartSynth);

    btnSynthPlayPause.addEventListener('click', () => {
        const playing = audio.toggleSynthPlayPause();
        setIcon(btnSynthPlayPause, playing ? 'pause' : 'play');
    });

    // Ovládání přehrávače audioknih
    btnAbPlayPause.addEventListener('click', () => audiobook.togglePlay());
    document.getElementById('btnAbPrev').addEventListener('click', () => audiobook.prevChapter());
    document.getElementById('btnAbNext').addEventListener('click', () => audiobook.nextChapter());
    btnAbBack.addEventListener('click', () => audiobook.seekBy(-settings.get('skipBackSec')));
    btnAbFwd.addEventListener('click', () => audiobook.seekBy(settings.get('skipFwdSec')));

    btnAbSpeed.addEventListener('click', () => toggleListenPanel(true));

    function editBookmark(id) {
        toggleChapterDrawer(true, 'bookmarks');
        editingBookmarkId = id;
        lastRenderedBookmarksKey = '';
        renderBookmarksList(audiobook.getState());
    }

    btnAbAddBookmark.addEventListener('click', () => {
        const bm = audiobook.addBookmark('');
        if (bm) {
            showToast(`Záložka uložena (${formatTime(bm.time)})`, 'success', {
                label: 'Přidat poznámku',
                run: () => editBookmark(bm.id)
            });
        }
    });

    document.getElementById('btnShareBookmarks').addEventListener('click', async () => {
        const state = audiobook.getState();
        if (!state.bookmarks?.length) {
            showToast('V téhle knize zatím žádné záložky nejsou', 'info');
            return;
        }
        const text = bookmarksAsText(state);
        if (window.AetherisNative?.shareText) {
            window.AetherisNative.shareText(text);
            return;
        }
        try {
            await navigator.clipboard.writeText(text);
            showToast('Seznam záložek zkopírován do schránky', 'success');
        } catch (_) {
            showToast('Seznam se nepodařilo zkopírovat', 'error');
        }
    });

    function bookmarksAsText(state) {
        const head = [state.bookTitle, state.bookAuthor].filter(Boolean).join(' — ');
        const lines = state.bookmarks.map(bm => {
            const where = chapterLabel(bm.chapterIndex, bm.chapterTitle, state.sourceTitle);
            const note = [bm.note, bm.voice ? '(hlasová poznámka)' : ''].filter(Boolean).join(' ');
            return `• ${where}, ${formatTime(bm.time)}${note ? ` — ${note}` : ''}`;
        });
        return [`Záložky: ${head}`, ...lines].join('\n');
    }

    async function openBookmark(bm, sourceTitle) {
        await voiceNotes.stop();
        const previous = await audiobook.jumpToBookmark(bm);
        if (!previous) return;
        toggleChapterDrawer(false);
        showToast(`Záložka: ${chapterLabel(bm.chapterIndex, bm.chapterTitle, sourceTitle)} (${formatTime(bm.time)})`, 'info', {
            label: `Zpět na ${previous.index + 1}. (${formatTime(previous.time)})`,
            run: () => audiobook.selectChapter(previous.index, true, previous.time)
        });
    }

    function handleAddBookmarkFromDrawer() {
        if (!audiobook.hasChapters()) {
            showToast('Nejprve otevřete audioknihu.', 'info');
            return;
        }
        const bm = audiobook.addBookmark(bookmarkNoteInput.value);
        if (bm) {
            bookmarkNoteInput.value = '';
            showToast(`Záložka uložena (${formatTime(bm.time)})`, 'success');
        }
    }

    btnAddBookmarkDrawer.addEventListener('click', handleAddBookmarkFromDrawer);
    bookmarkNoteInput.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
            e.preventDefault();
            handleAddBookmarkFromDrawer();
        }
    });

    function toggleRemainingTimeDisplay() {
        settings.set('showRemainingTime', !settings.get('showRemainingTime'));
        renderAudiobookUI(audiobook.getState());
    }

    abTimeDuration.addEventListener('click', toggleRemainingTimeDisplay);
    abTimeDuration.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            toggleRemainingTimeDisplay();
        }
    });

    btnAbSleep.addEventListener('click', () => toggleSleepPanel(true));

    document.getElementById('btnOpenChapters').addEventListener('click', () => {
        toggleChapterDrawer(!isDrawerOpen, 'queue');
    });
    document.getElementById('btnCloseChapters').addEventListener('click', () => {
        toggleChapterDrawer(false);
    });

    let seekDirty = false;
    function endSeekInteraction() {
        isSeeking = false;
        seekDirty = false;
        resetAutoHideTimer();
    }

    abSeekSlider.addEventListener('pointerdown', () => {
        isSeeking = true;
        seekDirty = false;
        clearTimeout(hideUiTimer);
    });
    abSeekSlider.addEventListener('input', e => {
        isSeeking = true;
        seekDirty = true;
        abTimeCurrent.textContent = formatTime(parseFloat(e.target.value));
    });
    abSeekSlider.addEventListener('change', e => {
        if (seekDirty) {
            audiobook.seekTo(parseFloat(e.target.value));
        }
        endSeekInteraction();
    });
    abSeekSlider.addEventListener('pointerup', () => {
        if (!seekDirty) endSeekInteraction();
    });
    abSeekSlider.addEventListener('pointercancel', endSeekInteraction);
    abSeekSlider.addEventListener('blur', endSeekInteraction);

    // ==========================================
    // SCÉNY, PLUGINOVÝ SPRÁVCE, AUTO-STŘÍDÁNÍ & PALETY
    // ==========================================

    const visual = new VisualEngine(canvas, audio, sceneRegistry, {
        glCanvas,
        onSceneError(scene, err) {
            console.error(`Chyba ve scéně ${scene.name}:`, err);
            showToast(`Chyba ve scéně „${scene.name}“: ${err?.message || 'neznámá chyba'}`, 'error');
        }
    });
    visual.setDprLimit(settings.get('dprLimit'));

    const getAllowedSceneIndices = () => lookUI.allowedIndices();
    const selectScene = index => lookUI.selectScene(index);

    function renderCustomScenesList() {
        const customItems = sceneRegistry.getCustomScenes();
        customScenesList.innerHTML = '';

        if (customItems.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'empty-hint';
            empty.textContent = 'Zatím nemáte žádné vlastní scény. Klikněte na „Vložit ukázku“ nebo nahrajte vlastní .js soubor.';
            customScenesList.appendChild(empty);
            return;
        }

        customItems.forEach(({ scene, index }) => {
            const card = document.createElement('div');
            card.className = 'library-card';

            const meta = document.createElement('div');
            meta.className = 'library-meta';

            const title = document.createElement('div');
            title.className = 'library-title';
            title.textContent = `${scene.icon} ${scene.name}`;

            const sub = document.createElement('div');
            sub.className = 'library-sub';
            sub.textContent = scene.error
                ? `Neběží: ${scene.error}`
                : `ID: ${scene.id} • ${scene.opaque ? 'Plnobarevná' : 'Neon trail'}`;

            meta.appendChild(title);
            meta.appendChild(sub);

            const actions = document.createElement('div');
            actions.className = 'library-actions';

            const btnRun = document.createElement('button');
            btnRun.type = 'button';
            btnRun.className = 'glass-pill mini-pill';
            btnRun.innerHTML = `${icon('play')} Spustit`;
            btnRun.disabled = Boolean(scene.error);
            btnRun.addEventListener('click', () => {
                selectScene(index);
                toggleSceneManagerModal(false);
            });

            const btnDel = document.createElement('button');
            btnDel.type = 'button';
            btnDel.className = 'glass-pill mini-pill';
            btnDel.title = 'Smazat scénu';
            btnDel.innerHTML = icon('trash');
            btnDel.addEventListener('click', () => {
                const wasCurrent = visual.currentScene === index;
                sceneRegistry.removeCustomScene(scene.id);
                if (wasCurrent) {
                    selectScene(0);
                }
                showToast(`Scéna „${scene.name}“ odstraněna`, 'info');
            });

            actions.appendChild(btnRun);
            actions.appendChild(btnDel);
            card.appendChild(meta);
            card.appendChild(actions);
            customScenesList.appendChild(card);
        });
    }

    function toggleSceneManagerModal(open) {
        isSceneManagerOpen = open;
        sceneManagerModal.classList.toggle('is-closed', !open);
        cancelSceneImport();
        if (open) {
            renderCustomScenesList();
            clearTimeout(hideUiTimer);
            setUiVisible(true);
        } else {
            resetAutoHideTimer();
        }
    }

    btnOpenSceneManager.addEventListener('click', () => {
        toggleSettingsModal(false);
        toggleSceneManagerModal(true);
    });
    btnCloseSceneManager.addEventListener('click', () => toggleSceneManagerModal(false));
    sceneManagerModal.addEventListener('click', e => {
        if (e.target === sceneManagerModal) toggleSceneManagerModal(false);
    });

    btnLoadExampleScene.addEventListener('click', () => {
        cancelSceneImport();
        sceneCodeInput.value = EXAMPLE_SCENE_TEMPLATE;
        showToast('Vložena ukázková scéna „Soumrak v lese“', 'info');
    });

    async function importSceneFromSource(code, filenameHint = '') {
        try {
            const { scene, index } = await sceneRegistry.importFromCode(code, filenameHint);
            selectScene(index);
            toggleSceneManagerModal(false);
            showToast(`Scéna „${scene.icon} ${scene.name}“ importována`, 'success');
        } catch (err) {
            showToast(`Chyba při importu scény: ${err?.message || 'neplatný kód'}`, 'error');
        }
    }

    // Cizí scéna běží odděleně, ale i tak je to cizí program, proto se potvrzuje před importem
    function requestSceneImport(code, filenameHint = '') {
        if (!code.trim() || code === EXAMPLE_SCENE_TEMPLATE) {
            cancelSceneImport();
            importSceneFromSource(code, filenameHint);
            return;
        }
        pendingScene = { code, filenameHint };
        const source = filenameHint ? `soubor „${filenameHint}“` : 'vložený kód';
        sceneImportSource.textContent = `Importovat ${source} (řádků: ${code.trimEnd().split('\n').length})?`;
        sceneImportConfirm.classList.remove('is-hidden');
        sceneImportConfirm.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }

    function cancelSceneImport() {
        pendingScene = null;
        sceneImportConfirm.classList.add('is-hidden');
    }

    btnImportSceneCode.addEventListener('click', () => requestSceneImport(sceneCodeInput.value));
    sceneCodeInput.addEventListener('input', cancelSceneImport);
    btnSceneImportCancel.addEventListener('click', cancelSceneImport);
    btnSceneImportApply.addEventListener('click', async () => {
        const pending = pendingScene;
        if (!pending) return;
        cancelSceneImport();
        await importSceneFromSource(pending.code, pending.filenameHint);
    });

    sceneFileInput.addEventListener('change', async e => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const code = await file.text();
            sceneCodeInput.value = code;
            requestSceneImport(sceneCodeInput.value, file.name);
        } catch (_) {
            showToast('Nepodařilo se přečíst vybraný .js soubor.', 'error');
        } finally {
            e.target.value = '';
        }
    });

    sceneRegistry.subscribe(() => renderCustomScenesList());

    const btnAutoCycle = document.getElementById('btnAutoCycle');
    const cycleCountdown = document.getElementById('cycleCountdown');
    const autoCycleIcon = document.getElementById('autoCycleIcon');

    function setAutoCycle(on) {
        autoCycle = on;
        settings.set('autoCycle', on);
        if (autoCycle) {
            cycleSecondsLeft = settings.get('cycleIntervalSec');
        }
        btnAutoCycle.classList.toggle('active', autoCycle);
        autoCycleIcon.classList.toggle('icon-emerald', autoCycle);
        autoCycleIcon.classList.toggle('icon-muted', !autoCycle);
        cycleCountdown.textContent = autoCycle ? `${cycleSecondsLeft}s` : 'Vypnuto';
    }
    btnAutoCycle.addEventListener('click', () => setAutoCycle(!autoCycle));

    setInterval(() => {
        if (!isStarted || !autoCycle || !isAudible || lookUI.isPinned()) return;
        cycleSecondsLeft--;
        if (cycleSecondsLeft <= 0) {
            const allowed = getAllowedSceneIndices();
            const pos = allowed.indexOf(visual.currentScene);
            const nextScene = allowed[(pos + 1) % allowed.length];
            selectScene(nextScene);
        }
        cycleCountdown.textContent = `${cycleSecondsLeft}s`;
    }, 1000);

    lookUI = createLookUI({
        visual,
        registry: sceneRegistry,
        settings,
        showToast,
        onImport: () => toggleSceneManagerModal(true),
        onSceneChosen() {
            cycleSecondsLeft = settings.get('cycleIntervalSec');
            if (autoCycle) cycleCountdown.textContent = lookUI.isPinned() ? 'u této knihy stojí' : `${cycleSecondsLeft}s`;
        }
    });

    // Posuvník citlivosti
    const sensitivitySlider = document.getElementById('sensitivitySlider');
    const sensitivityValue = document.getElementById('sensitivityValue');
    function applySensitivity(val) {
        audio.sensitivity = val;
        sensitivityValue.textContent = `${val.toFixed(1)}×`;
    }
    sensitivitySlider.addEventListener('input', e => {
        applySensitivity(parseFloat(e.target.value));
    });
    sensitivitySlider.addEventListener('change', e => {
        settings.set('sensitivity', parseFloat(e.target.value));
    });

    // Celá obrazovka (Fullscreen API)
    const btnFullscreen = document.getElementById('btnFullscreen');
    const iconExpand = document.getElementById('iconExpand');
    const iconCompress = document.getElementById('iconCompress');

    btnFullscreen.addEventListener('click', async () => {
        try {
            if (!document.fullscreenElement) {
                await document.documentElement.requestFullscreen();
            } else {
                await document.exitFullscreen();
            }
        } catch (_) {
            showToast('Prohlížeč nepovolil přepnutí celé obrazovky.', 'info');
        }
    });

    document.addEventListener('fullscreenchange', () => {
        const isFs = Boolean(document.fullscreenElement);
        iconExpand.classList.toggle('is-hidden', isFs);
        iconCompress.classList.toggle('is-hidden', !isFs);
    });

    // Hlavní animační smyčka
    let lastIdleRender = 0;
    function animateLoop(now = performance.now()) {
        requestAnimationFrame(animateLoop);

        const audible = audio.mode === 'audiobook' ? !audiobook.isPaused() : audio.mode !== 'none' && audio.isPlaying;
        sleepUI.frame(audible);
        isAudible = audible;
        // Ve tmě po prodloužení smí displej zhasnout; během slábnutí musí jít klepnout
        wakeLock.setActive(Boolean(uploadUI?.isOpen()) || (audible && (!sleepUI.isDark() || sleepUI.isFading())));

        if (sleepUI.isDark()) return;
        // V pauze stačí pomalé překreslování — šetří baterii; pod prstem ale musí být scéna plynulá
        if (!audible && !visual.pointer) {
            if (now - lastIdleRender < 48) return;
            lastIdleRender = now;
        }

        if (audio.mode === 'external') {
            visual.setJourney(settings.get('evolve') ? externalUI.journey() : null);
            visual.setBook(externalUI.book());
        } else {
            const listening = settings.get('evolve') && audio.mode === 'audiobook' && journeyState?.hasChapters;
            visual.setJourney(listening && journeyState.duration > 0 ? journeyState.currentTime / journeyState.duration : null);
            visual.setBook(audio.mode === 'audiobook' ? journeyBook : null);
        }
        // statistiky přibývají pomalu, seznam knih stačí obnovit jednou za čas
        if (visual.wantsLibrary() && libraryHome && now - libraryShownAt > 5000) {
            libraryShownAt = now;
            visual.setLibrary(libraryHome.sceneLibrary());
        }
        visual.render();

        if (audio.isBeat && settings.get('beatGlow') && !sleepUI.isNight()) {
            const activeScene = sceneRegistry.getByIndex(visual.currentScene);
            const col = activeScene?.opaque ? visual.activeColors.accent : visual.activeColors.c1;
            const [r, g, b] = col;
            beatGlow.style.boxShadow = `inset 0 0 95px rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, 0.28)`;
            beatGlow.style.opacity = '1';
        } else {
            beatGlow.style.opacity = '0';
        }
    }

    async function openBook(entry) {
        if (entry.isActive) {
            closeMainMenu();
            if (audiobook.isPaused()) await audiobook.togglePlay();
            return;
        }
        try {
            lastRenderedChapterKey = '';
            lastRenderedBookmarksKey = '';
            let info;
            if (entry.kind === 'drive') {
                await driveBooks.shareAuth();
                info = await audiobook.loadDriveBook(entry.source);
            } else if (entry.kind === 'native') {
                info = await audiobook.loadNativeBook(entry.source);
            } else if (entry.kind === 'stored') {
                showToast(`Načítám „${entry.title}“…`, 'info');
                const files = await library.loadBookFiles(entry.bookId);
                info = await audiobook.loadFiles(files, {
                    bookTitle: entry.sourceTitle,
                    bookAuthor: entry.sourceAuthor,
                    coverBlob: entry.source.coverBlob || null,
                    libraryId: entry.source.id
                });
            } else {
                await audiobook.selectChapter(audiobook.currentIndex, true, audiobook.getCurrentTime());
                await onAppStarted(`Kniha: ${audiobook.currentIndex + 1}/${audiobook.chapters.length}`, false);
                return;
            }
            await onAppStarted(`Kniha: ${audiobook.currentIndex + 1}/${info.count}`, false);
            showToast(
                info.restored
                    ? `Pokračuji: ${info.chapterTitle} (${formatTime(info.startTime)})`
                    : `Spuštěno: ${entry.title}`,
                'success'
            );
        } catch (_) {
            showToast('Nepodařilo se přehrát tuhle audioknihu.', 'error');
        }
    }

    async function tryAutoResumeLastBook() {
        if (isStarted) return true;
        const last = getLastBookInfo();
        const launchMode = settings.get('launchMode');
        const autoPlay = launchMode === 'play';

        // A) Nativní Android audiokniha v paměti tabletu
        if (isNative && window.AetherisNative.hasAudioPermission()) {
            const books = listNativeBooks();

            if (books.length > 0) {
                let targetBook = null;
                if (last?.type === 'native') {
                    targetBook =
                        books.find(b => b.id === last.nativeId) ||
                        books.find(b => last.folder && b.folder === last.folder) ||
                        null;
                }
                if (!targetBook) {
                    targetBook = books.find(b => {
                        const tracks = Array.isArray(b.tracks) ? b.tracks : [];
                        if (!tracks.length) return false;
                        const items = tracks.map(t => ({
                            fileName: t.name || '',
                            title: t.title || '',
                            size: t.size || 0
                        }));
                        const sigId = audiobook.computeBookId(items);
                        return Boolean(localStorage.getItem(`aetheris_audiobook_v1_${sigId}`));
                    }) || (books.length === 1 ? books[0] : null);
                }

                if (targetBook) {
                    try {
                        lastRenderedChapterKey = '';
                        lastRenderedBookmarksKey = '';
                        const info = await audiobook.loadNativeBook(targetBook, { autoPlay });
                        await onAppStarted(`Kniha: ${audiobook.currentIndex + 1}/${info.count}`, false);
                        if (launchMode !== 'home') {
                            showToast(`${autoPlay ? 'Pokračuji' : 'Připraveno'}: ${info.chapterTitle} (${formatTime(info.startTime)})`, 'success');
                        }
                        return true;
                    } catch (_) {}
                }
            }
        }

        const driveBook = last?.type === 'drive' ? driveBooks?.find(last.driveKey) : null;
        if (driveBook) {
            try {
                lastRenderedChapterKey = '';
                lastRenderedBookmarksKey = '';
                await driveBooks.shareAuth();
                const info = await audiobook.loadDriveBook(driveBook, { autoPlay });
                await onAppStarted(`Kniha: ${audiobook.currentIndex + 1}/${info.count}`, false);
                if (launchMode !== 'home') {
                    showToast(`${autoPlay ? 'Pokračuji' : 'Připraveno'}: ${info.chapterTitle} (${formatTime(info.startTime)})`, 'success');
                }
                return true;
            } catch (_) {}
        }

        // B) Lokálně uložená kniha v IndexedDB knihovně
        if (last?.type === 'library' && last.libraryId) {
            try {
                const libBooks = await library.listBooks();
                const libBook = libBooks.find(b => b.id === last.libraryId);
                if (libBook) {
                    const files = await library.loadBookFiles(libBook.id);
                    if (files && files.length > 0) {
                        lastRenderedChapterKey = '';
                        lastRenderedBookmarksKey = '';
                        const info = await audiobook.loadFiles(files, {
                            bookTitle: libBook.title,
                            bookAuthor: libBook.author || '',
                            coverBlob: libBook.coverBlob || null,
                            autoPlay,
                            libraryId: libBook.id
                        });
                        await onAppStarted(`Kniha: ${audiobook.currentIndex + 1}/${info.count}`, false);
                        if (launchMode !== 'home') {
                            showToast(`${autoPlay ? 'Pokračuji' : 'Připraveno'}: ${info.chapterTitle} (${formatTime(info.startTime)})`, 'success');
                        }
                        return true;
                    }
                }
            } catch (_) {}
        }

        return false;
    }

    const btnHomeRefresh = document.getElementById('btnHomeRefresh');
    if (isNative) {
        document.getElementById('btnPickFolderWelcome').classList.add('is-hidden');
        document.getElementById('btnFullscreen').classList.add('is-hidden');
        btnHomeRefresh.classList.remove('is-hidden');
        document.getElementById('btnNativePerm').addEventListener('click', () => window.AetherisNative.requestAudioPermission());
        btnHomeRefresh.addEventListener('click', async () => {
            await libraryHome.render();
            showToast('Seznam audioknih aktualizován', 'info');
        });
        window.addEventListener('aetheris-permission-granted', async () => {
            showToast('Přístup k audioknihám povolen', 'success');
            if (!isStarted) await resumeOnLaunch();
            else await libraryHome.render();
        });
    }

    if (IS_IOS) {
        document.documentElement.classList.add('is-ios');
        // S filtrem audio/* nechá iOS v Souborech některé nahrávky (m4b) zašedlé
        for (const id of ['fileInputWelcome', 'appendFilesInput']) document.getElementById(id).removeAttribute('accept');
        document.querySelector('#sleepPanel .sleep-modes + .setting-hint').textContent =
            'Po vypršení se přehrávání pozastaví. Prodloužit ho můžeš ještě 3 minuty.';
        navigator.storage?.persist?.().catch(() => {});
    }
    // Aplikace v tabletu má soubory v sobě, ukládání pro běh bez internetu potřebuje jen web
    if (!isNative && 'serviceWorker' in navigator) {
        navigator.serviceWorker.register('sw.js').catch(err => console.warn('Běh bez internetu není dostupný:', err));
    }

    /** Připraví poslední knihu a podle nastavení nad ní nechá otevřenou knihovnu. */
    async function resumeOnLaunch() {
        // Knihovna se ukáže hned, i kdyby iPhone nahrávku bez klepnutí nenačetl
        if (IS_IOS && settings.get('launchMode') === 'home') openMainMenu();
        const resumed = await tryAutoResumeLastBook();
        const playing = resumed && !audiobook.isPaused();
        if (!resumed || (settings.get('launchMode') === 'home' && !playing)) openMainMenu();
    }

    await sceneRegistry.loadSavedCustomScenes();

    lookUI.restore();
    lookUI.setBook(audiobook.getState());

    sensitivitySlider.value = String(settings.get('sensitivity'));
    applySensitivity(settings.get('sensitivity'));
    if (settings.get('autoCycle')) setAutoCycle(true);

    sleepUI = createSleepUI({
        audiobook,
        settings,
        visual,
        showToast,
        closePanel: () => toggleSleepPanel(false),
        onWake: () => resetAutoHideTimer()
    });
    sleepUI.render(audiobook.getState());

    listenUI = createListenUI({ audiobook, settings });

    // Synchronizace vzniká dřív než knihovna, ta z jejího přihlášení čte knihy na Disku
    const driveSync = createDriveSync({
        audiobook,
        showToast,
        onApplied: () => {
            if (libraryHome && !welcomeOverlay.classList.contains('is-dismissed')) libraryHome.render();
        },
        onAuthChange: () => refreshDriveBooks({ force: true })
    });
    if (driveSync.client) {
        driveBooks = createDriveBooks({ client: driveSync.client, storage: localStorage, makeCover: blob => imageToCover(blob) });
    }

    libraryHome = createLibraryHome({
        drive: driveBooks,
        audio,
        audiobook,
        library,
        native: isNative
            ? {
                list: listNativeBooks,
                hasPermission: () => Boolean(window.AetherisNative.hasAudioPermission()),
                progress: id => {
                    try {
                        return JSON.parse(window.AetherisNative.getNativeProgress(id) || 'null');
                    } catch (_) {
                        return null;
                    }
                },
                restoreProgress: (id, record) => window.AetherisNative.restoreNativeProgress?.(JSON.stringify({ [id]: record })),
                listenStats: window.AetherisNative.getListenStats
                    ? () => {
                        try {
                            return JSON.parse(window.AetherisNative.getListenStats());
                        } catch (_) {
                            return null;
                        }
                    }
                    : null
            }
            : null,
        openBook,
        showToast,
        onBookMetaChanged: () => {
            lastRenderedChapterKey = '';
            lastRenderedBookmarksKey = '';
            audiobook.refreshBookMeta();
        }
    });
    if (isNative && window.AetherisNative.uploadStart) {
        uploadUI = createUploadUI({ native: window.AetherisNative, showToast, onClosed: () => libraryHome.render() });
    }
    animateLoop();
    // Nejdřív místa z Drive, ať se naváže na to novější; pomalá síť start nezdrží
    await Promise.race([driveSync.sync(), new Promise(done => setTimeout(done, 2500))]);
    await resumeOnLaunch();
    // Po návratu z výběru souborů se knihovna otevře a seznam se načte hned
    if (new URLSearchParams(location.search).has('disk')) {
        history.replaceState(null, '', location.pathname);
        openMainMenu();
        showToast('Načítám knihy z Disku…', 'info');
        refreshDriveBooks({ force: true });
    } else {
        refreshDriveBooks();
    }
    // Až po navázání na knihu, jinak by upozornění hned přepsalo její hlášení
    const brokenScenes = sceneRegistry.getCustomScenes().filter(item => item.scene.error).map(item => item.scene.name);
    if (brokenScenes.length) {
        showToast(`Vlastní scény neběží: ${brokenScenes.join(', ')}. Důvod je ve správci scén.`, 'error');
    }
});

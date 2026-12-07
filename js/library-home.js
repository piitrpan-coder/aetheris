/**
 * Úvodní obrazovka: „Pokračovat“, knihy s obaly, hledání, stav knihy a úprava jejích údajů.
 */
import { formatTime } from './audiobook-player.js';
import { formatBytes } from './library-store.js';
import { icon, initials } from './labels.js';
import { createStatsUI } from './stats-ui.js';
import { createUniverseUI } from './universe-ui.js';
import { parseStats, estimateFinish, formatFinish } from './listen-stats.js';
import { universeBooks } from './universe.js';
import {
    getBookMeta, setBookMeta, readBookProgress, describeProgress,
    matchesSearch, formatDuration, imageToCover
} from './book-meta.js';

const END_TAIL_SEC = 30;
const STATUS_ORDER = { started: 0, new: 1, finished: 2 };
const collator = new Intl.Collator('cs', { numeric: true, sensitivity: 'base' });

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

function statusText(entry) {
    if (entry.status === 'finished') return 'Doposlechnuto';
    if (entry.status === 'new') {
        const total = entry.durations.reduce((a, b) => a + b, 0);
        return total > 0 ? `Nové · ${formatDuration(total)}` : `Nové · ${entry.chapterCount} kap.`;
    }
    if (entry.remainingSec > 0) return `Zbývá ${formatDuration(entry.remainingSec)}`;
    return `Kapitola ${entry.index + 1} z ${entry.chapterCount}`;
}

export function createLibraryHome({ audio, audiobook, library, native, drive, openBook, showToast, onBookMetaChanged }) {
    const $ = id => document.getElementById(id);
    const hero = $('homeContinue');
    const search = $('homeSearch');
    const filters = [...document.querySelectorAll('#homeFilters [data-filter]')];
    const grid = $('homeGrid');
    const other = $('homeOther');
    const otherGrid = $('homeOtherGrid');
    const empty = $('homeEmpty');
    const permission = $('homePermission');

    const modal = $('bookModal');
    const coverPreview = $('bookCoverPreview');
    const coverInput = $('bookCoverInput');
    const btnCoverReset = $('btnBookCoverReset');
    const titleInput = $('bookTitleInput');
    const authorInput = $('bookAuthorInput');
    const info = $('bookInfo');
    const btnFinished = $('btnBookFinished');
    const btnRestart = $('btnBookRestart');
    const btnRemove = $('btnBookRemove');

    let entries = [];
    let filter = 'all';
    let editing = null;
    let pendingCover;       // undefined = beze změny, '' = původní, data URL = nový
    let removeArmed = false;
    let thumbUrls = [];
    let renderToken = 0;
    const failedCovers = new Set();
    const stats = createStatsUI({
        load: native?.listenStats,
        titleOf: bookId => entries.find(b => b.bookId === bookId)?.title
    });

    const universe = createUniverseUI({
        entries: () => entries.map(complete),
        loadStats: native?.listenStats,
        open
    });
    const btnUniverse = $('btnHomeUniverse');
    btnUniverse.addEventListener('click', () => universe.show());

    /** Věta s odhadem doposlechnutí rozečtené knihy, nebo '' když tempo neznáme. */
    function finishText(entry) {
        if (entry.status !== 'started' || !native?.listenStats) return '';
        const estimate = estimateFinish(parseStats(native.listenStats()), entry.bookId, entry.remainingSec);
        return estimate ? formatFinish(estimate) : '';
    }

    function createCover(url, title) {
        const placeholder = () => el('span', 'home-cover cover-placeholder', initials(title));
        if (!url || failedCovers.has(url)) return placeholder();
        const img = el('img', 'home-cover');
        img.alt = '';
        img.loading = 'lazy';
        img.addEventListener('error', () => {
            failedCovers.add(url);
            img.replaceWith(placeholder());
        });
        img.src = url;
        return img;
    }

    const isLoaded = bookId => audiobook.hasChapters() && audiobook.bookId === bookId;
    const isActive = bookId => isLoaded(bookId) && audio.mode === 'audiobook';

    /** Doplní knize vlastní údaje, uložené místo a stav. */
    function complete(base) {
        const meta = getBookMeta(base.bookId);
        let progress = readBookProgress(base.bookId, native?.progress(base.bookId));
        if (isLoaded(base.bookId)) {
            const state = audiobook.getState();
            progress = {
                chapterIndex: state.currentIndex,
                currentTime: state.currentTime,
                playbackRate: state.playbackRate,
                updatedAt: Number.MAX_SAFE_INTEGER,
                done: { ...progress.done, ...state.marks.done }
            };
        }
        return {
            ...base,
            ...describeProgress({ progress, chapterCount: base.chapterCount, durations: base.durations, meta }),
            title: meta.title || base.sourceTitle,
            author: meta.author || base.sourceAuthor,
            cover: meta.cover || base.sourceCover,
            updatedAt: progress.updatedAt,
            reachedEnd: Boolean(progress.done[base.chapterCount - 1]) && progress.chapterIndex === base.chapterCount - 1,
            isLoaded: isLoaded(base.bookId),
            isActive: isActive(base.bookId)
        };
    }

    async function collect() {
        const list = [];
        for (const book of native?.list() || []) {
            const described = audiobook.describeNativeBook(book);
            if (!described.chapterCount) continue;
            list.push({
                ...described,
                kind: 'native',
                source: book,
                sourceTitle: book.title,
                sourceAuthor: book.author || '',
                sourceCover: book.coverUrl || '',
                folder: book.folder || '',
                size: book.totalSize || 0,
                other: !book.isAudiobook
            });
        }
        if (list.every(b => b.other)) list.forEach(b => { b.other = false; });

        let stored = [];
        try {
            stored = await library.listBooks();
        } catch (_) {}
        thumbUrls.forEach(url => URL.revokeObjectURL(url));
        thumbUrls = [];
        for (const book of stored) {
            let url = '';
            if (book.coverBlob) {
                url = URL.createObjectURL(book.coverBlob);
                thumbUrls.push(url);
            }
            list.push({
                bookId: book.id,
                chapterCount: book.chapterCount,
                durations: [],
                kind: 'stored',
                source: book,
                sourceTitle: book.title,
                sourceAuthor: book.author || '',
                sourceCover: url,
                folder: '',
                size: book.totalSize || 0,
                other: false
            });
        }

        // Kniha, kterou má zařízení u sebe, má před stejnou knihou na Disku přednost
        for (const book of drive?.list() || []) {
            const described = audiobook.describeDriveBook(book);
            if (list.some(b => b.bookId === described.bookId)) continue;
            list.push({
                ...described,
                kind: 'drive',
                source: book,
                sourceTitle: book.title,
                sourceAuthor: book.author,
                sourceCover: book.cover,
                folder: 'Google Disk',
                size: book.size,
                other: false
            });
        }

        // Kniha otevřená ze souborů, která není v žádném seznamu
        if (audiobook.hasChapters() && !list.some(b => b.bookId === audiobook.bookId)) {
            const state = audiobook.getState();
            list.push({
                bookId: state.bookId,
                chapterCount: state.totalChapters,
                durations: state.chapters.map(c => c.durationSec || 0),
                kind: 'loaded',
                source: null,
                sourceTitle: state.sourceTitle,
                sourceAuthor: audiobook.sourceAuthor,
                sourceCover: audiobook.sourceCoverUrl || '',
                folder: '',
                size: state.totalSize,
                other: false
            });
        }
        return list.map(complete);
    }

    function continueCandidate() {
        const loaded = entries.find(b => b.isActive && (b.status !== 'finished' || !audiobook.isPaused()));
        if (loaded) return loaded;
        return entries
            .filter(b => b.status === 'started')
            .sort((a, b) => b.updatedAt - a.updatedAt)[0] || null;
    }

    function progressBar(entry) {
        const bar = el('span', 'home-progress');
        const fill = el('span');
        fill.style.width = `${Math.round(entry.fraction * 100)}%`;
        bar.appendChild(fill);
        return bar;
    }

    function renderHero() {
        // Při hledání karta „Pokračovat“ ustoupí, aby byly výsledky vidět i nad klávesnicí
        const entry = search.value.trim() ? null : continueCandidate();
        hero.innerHTML = '';
        hero.classList.toggle('is-hidden', !entry);
        if (!entry) return;

        hero.appendChild(createCover(entry.cover, entry.title));
        const body = el('div', 'home-continue-body');
        body.appendChild(el('div', 'home-continue-title', entry.title));
        if (entry.author) body.appendChild(el('div', 'home-sub', entry.author));
        const where = `Kapitola ${entry.index + 1} z ${entry.chapterCount} · ${formatTime(entry.time)}`;
        const left = entry.remainingSec > 0 ? ` · zbývá ${formatDuration(entry.remainingSec)}` : '';
        body.appendChild(el('div', 'home-sub', where + left));
        const finish = finishText(entry);
        if (finish) body.appendChild(el('div', 'home-sub', finish));
        body.appendChild(progressBar(entry));

        const actions = el('div', 'home-continue-actions');
        const playing = entry.isActive && !audiobook.isPaused();
        const go = el('button', 'source-card-primary mini-pill home-continue-btn');
        go.type = 'button';
        go.innerHTML = playing ? `${icon('play')} Zpět k poslechu` : `${icon('play')} Pokračovat`;
        go.addEventListener('click', () => open(entry));
        actions.appendChild(go);
        actions.appendChild(editButton(entry, 'glass-pill mini-pill', 'Upravit'));
        body.appendChild(actions);
        hero.appendChild(body);
    }

    function editButton(entry, className, label = '') {
        const btn = el('button', className);
        btn.type = 'button';
        btn.setAttribute('aria-label', `Upravit knihu ${entry.title}`);
        btn.innerHTML = `${icon('edit')}${label ? ` ${label}` : ''}`;
        btn.addEventListener('click', () => openEditor(entry));
        return btn;
    }

    function createCard(entry) {
        const card = el('div', `home-book is-${entry.status}${entry.isActive ? ' is-active' : ''}`);
        const main = el('button', 'home-book-main');
        main.type = 'button';
        main.appendChild(createCover(entry.cover, entry.title));
        main.appendChild(el('span', 'home-book-title', entry.title));
        main.appendChild(el('span', 'home-sub home-book-author', entry.author || entry.folder.split('/').pop() || ''));
        main.appendChild(el('span', 'home-book-status', statusText(entry)));
        main.appendChild(progressBar(entry));
        main.addEventListener('click', () => open(entry));
        card.appendChild(main);
        card.appendChild(editButton(entry, 'home-book-edit'));
        return card;
    }

    function renderGrid() {
        const query = search.value;
        const narrowed = filter !== 'all' || query.trim() !== '';
        const searched = entries.filter(b => matchesSearch(query, b.title, b.author, b.sourceTitle, b.folder));
        const matching = searched
            .filter(b => filter === 'all' || b.status === filter)
            .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]
                || (a.status === 'started' ? b.updatedAt - a.updatedAt : 0)
                || collator.compare(a.title, b.title));

        for (const btn of filters) {
            const key = btn.dataset.filter;
            btn.classList.toggle('active', key === filter);
            const count = searched.filter(b => (key === 'all' ? true : b.status === key)).length;
            btn.querySelector('.home-count').textContent = String(count);
        }

        // Bez hledání a filtru zůstává ostatní audio sbalené stranou od audioknih
        const main = narrowed ? matching : matching.filter(b => !b.other);
        const rest = narrowed ? [] : matching.filter(b => b.other);
        grid.replaceChildren(...main.map(createCard));
        otherGrid.replaceChildren(...rest.map(createCard));
        other.classList.toggle('is-hidden', rest.length === 0);
        $('homeOtherCount').textContent = String(rest.length);

        empty.classList.toggle('is-hidden', matching.length > 0);
        if (!matching.length) {
            if (query.trim()) empty.textContent = 'Hledání neodpovídá žádná kniha.';
            else if (filter !== 'all') empty.textContent = 'V tomhle stavu teď žádná kniha není.';
            else if (native) empty.textContent = 'V tabletu nejsou žádné audioknihy. Nahraj je do složky Audiobooks a klepni na Obnovit.';
            else empty.textContent = 'Knihovna je zatím prázdná. Vyber složku nebo soubory dole.';
        }
    }

    async function render() {
        const token = ++renderToken;
        const allowed = !native || native.hasPermission();
        permission.classList.toggle('is-hidden', allowed);
        const next = await collect();
        if (token !== renderToken) return;
        entries = next;
        renderHero();
        renderGrid();
        stats.renderButton();
        btnUniverse.classList.toggle('is-hidden', !entries.some(e => !e.other));
    }

    async function open(entry) {
        const fresh = complete(entry);
        const atEnd = fresh.reachedEnd
            && (!(fresh.durations[fresh.index] > 0) || fresh.durations[fresh.index] - fresh.time < END_TAIL_SEC);
        // Spuštění z knihovny ruší ruční označení stavu
        saveMeta(fresh.bookId, { finished: undefined });
        if (atEnd && fresh.kind !== 'loaded') {
            await restart(fresh, { play: true });
            return;
        }
        await openBook(fresh);
    }

    function saveMeta(bookId, patch) {
        try {
            setBookMeta(bookId, patch);
            return true;
        } catch (_) {
            showToast('Údaje se neuložily — v úložišti aplikace došlo místo', 'error');
            return false;
        }
    }

    /** Začne knihu znovu od první kapitoly; do vypršení hlášky jde vrátit. */
    async function restart(entry, { play = false } = {}) {
        const id = entry.bookId;
        saveMeta(id, { finished: undefined });
        const snapshot = isActive(id) ? await audiobook.restartBook() : resetStored(id);
        if (play) await openBook(complete(entry));
        await render();
        showToast(`„${entry.title}“ začíná od začátku`, 'info', {
            label: 'Zpět',
            run: async () => {
                if (isActive(id)) {
                    await audiobook.restorePlace(snapshot);
                } else {
                    restoreStored(id, snapshot);
                }
                await render();
            }
        });
    }

    function resetStored(id) {
        if (isLoaded(id)) audiobook.unload();
        const progress = readBookProgress(id, native?.progress(id));
        let pos = {};
        try {
            pos = JSON.parse(localStorage.getItem(`aetheris_chapters_v1_${id}`))?.pos || {};
        } catch (_) {}
        const record = { chapterIndex: 0, currentTime: 0, playbackRate: progress.playbackRate, updatedAt: Date.now() };
        localStorage.setItem(`aetheris_audiobook_v1_${id}`, JSON.stringify(record));
        localStorage.removeItem(`aetheris_chapters_v1_${id}`);
        native?.restoreProgress(id, { ...record, done: [] });
        return { index: progress.chapterIndex, time: progress.currentTime, rate: progress.playbackRate, marks: { pos, done: progress.done } };
    }

    function restoreStored(id, snapshot) {
        if (isLoaded(id)) audiobook.unload();
        const record = {
            chapterIndex: snapshot.index,
            currentTime: snapshot.time,
            playbackRate: snapshot.rate,
            updatedAt: Date.now()
        };
        localStorage.setItem(`aetheris_audiobook_v1_${id}`, JSON.stringify(record));
        localStorage.setItem(`aetheris_chapters_v1_${id}`, JSON.stringify(snapshot.marks));
        native?.restoreProgress(id, { ...record, done: Object.keys(snapshot.marks.done).map(Number) });
    }

    // ---------------------------------------------------------------- úprava knihy

    function showCover(url, title) {
        const node = createCover(url, title);
        node.id = 'bookCoverPreview';
        $('bookCoverPreview').replaceWith(node);
    }

    function updateEditorButtons() {
        btnFinished.textContent = editing.status === 'finished' ? 'Označit jako nedoposlechnutou' : 'Označit jako doposlechnutou';
        btnRestart.disabled = editing.status === 'new' && editing.time < 1;
        btnRemove.classList.toggle('is-hidden', editing.kind !== 'stored' && editing.kind !== 'drive');
        btnRemove.textContent = removeArmed ? 'Opravdu odebrat?' : 'Odebrat z knihovny';
    }

    function openEditor(entry) {
        editing = entry;
        pendingCover = undefined;
        removeArmed = false;
        const meta = getBookMeta(entry.bookId);
        titleInput.value = entry.title;
        titleInput.placeholder = entry.sourceTitle;
        authorInput.value = entry.author;
        authorInput.placeholder = entry.sourceAuthor || 'Autor';
        btnCoverReset.classList.toggle('is-hidden', !meta.cover);
        const parts = [`${entry.chapterCount} kap.`, formatBytes(entry.size)];
        if (entry.folder) parts.push(entry.folder);
        else if (entry.kind === 'stored') parts.push('uloženo v aplikaci');
        info.textContent = [parts.join(' · '), finishText(entry)].filter(Boolean).join('. ');
        showCover(entry.cover, entry.title);
        updateEditorButtons();
        modal.classList.remove('is-closed');
    }

    function closeEditor() {
        modal.classList.add('is-closed');
        document.activeElement?.blur();
        editing = null;
    }

    coverInput.addEventListener('change', async () => {
        const file = coverInput.files?.[0];
        coverInput.value = '';
        if (!file || !editing) return;
        try {
            pendingCover = await imageToCover(file);
            showCover(pendingCover, editing.title);
            btnCoverReset.classList.remove('is-hidden');
        } catch (_) {
            showToast('Tenhle obrázek se nepodařilo načíst', 'error');
        }
    });

    btnCoverReset.addEventListener('click', () => {
        pendingCover = '';
        showCover(editing.sourceCover, editing.sourceTitle);
        btnCoverReset.classList.add('is-hidden');
    });

    $('btnBookSave').addEventListener('click', async () => {
        const title = titleInput.value.trim();
        const author = authorInput.value.trim();
        const patch = {
            title: title === editing.sourceTitle ? '' : title,
            author: author === editing.sourceAuthor ? '' : author
        };
        if (pendingCover !== undefined) patch.cover = pendingCover;
        const id = editing.bookId;
        if (!saveMeta(id, patch)) return;
        closeEditor();
        if (isLoaded(id)) onBookMetaChanged();
        await render();
    });

    btnFinished.addEventListener('click', async () => {
        const finished = editing.status !== 'finished';
        if (!saveMeta(editing.bookId, { finished })) return;
        editing = complete(editing);
        updateEditorButtons();
        await render();
    });

    btnRestart.addEventListener('click', async () => {
        const entry = editing;
        closeEditor();
        await restart(entry);
    });

    btnRemove.addEventListener('click', async () => {
        if (!removeArmed) {
            removeArmed = true;
            updateEditorButtons();
            return;
        }
        const entry = editing;
        closeEditor();
        try {
            if (entry.kind === 'drive') drive.hide(entry.source.key);
            else await library.deleteBook(entry.bookId);
            showToast(`Odebráno z knihovny: ${entry.title}`, 'info');
        } catch (_) {
            showToast('Knihu se nepodařilo odebrat', 'error');
        }
        await render();
    });

    $('btnBookCancel').addEventListener('click', closeEditor);
    modal.addEventListener('click', e => {
        if (e.target === modal) closeEditor();
    });

    search.addEventListener('input', () => {
        renderHero();
        renderGrid();
    });
    search.addEventListener('keydown', e => {
        if (e.key === 'Enter') search.blur();
    });
    filters.forEach(btn => btn.addEventListener('click', () => {
        filter = btn.dataset.filter;
        renderGrid();
    }));

    /** Nové otevření knihovny začíná nahoře u „Pokračovat“. */
    function show() {
        hero.parentElement.scrollTop = 0;
        stats.close();
        universe.close();
        return render();
    }

    /** Knihy pro scénu Souhvězdí knih (`api.library`). */
    const sceneLibrary = () => {
        // čerstvě otevřené soubory seznam ještě nezná; do příštího dotazu se doplní
        if (audiobook.hasChapters() && !entries.some(b => b.bookId === audiobook.bookId)) render();
        return universeBooks(entries.map(complete), parseStats(native?.listenStats?.()));
    };

    return { render, show, sceneLibrary };
}

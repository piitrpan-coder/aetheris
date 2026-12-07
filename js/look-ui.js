/**
 * Panel „Vzhled“: náhledy a oblíbené scény, palety (i podle obalu) a vlastní vzhled ke knize.
 * Dokud kniha vlastní vzhled nemá, platí společná volba pro celou aplikaci.
 */
import { getBookMeta, setBookMeta } from './book-meta.js';
import { paletteFromImage } from './cover-palette.js';

const THUMB_WIDTH = 240;
const THUMB_HEIGHT = 150;
const GROUPS = [
    { key: 'animated', label: 'Animované' },
    { key: 'classic', label: 'Klasické' },
    { key: 'custom', label: 'Vlastní' }
];

export function createLookUI({ visual, registry, settings, showToast, onImport, onSceneChosen }) {
    const panel = document.getElementById('lookPanel');
    const strip = document.getElementById('sceneButtons');
    const btnPin = document.getElementById('btnLookPin');
    const paletteButtons = [...document.querySelectorAll('.palette-btn')];
    const coverButton = document.getElementById('btnPaletteCover');

    let book = { id: null, coverUrl: '' };
    let coverPalette = null;
    let palette = 0;                 // zvolená paleta: číslo nebo 'cover'
    let thumbs = new Map();          // klíč scéna + paleta → data URL
    let thumbTimer = null;
    let thumbRun = 0;
    let bookToken = 0;

    const favorites = () => {
        const list = settings.get('favoriteScenes');
        return Array.isArray(list) ? list : [];
    };
    const bookLook = () => (book.id ? getBookMeta(book.id).look || null : null);
    const indexOfScene = id => registry.getAll().findIndex(s => s.id === id);

    function allowedIndices() {
        const group = settings.get('cycleGroup');
        if (group !== 'favorites') return registry.getIndicesByGroup(group);
        const picked = favorites().map(indexOfScene).filter(i => i >= 0).sort((a, b) => a - b);
        return picked.length ? picked : registry.getIndicesByGroup('all');
    }

    function saveBookLook(look) {
        try {
            setBookMeta(book.id, { look });
            return true;
        } catch (_) {
            showToast('Vzhled se neuložil — v úložišti aplikace došlo místo', 'error');
            return false;
        }
    }

    function markActive() {
        strip.querySelectorAll('.scene-card').forEach(card => {
            const active = Number(card.dataset.scene) === visual.currentScene;
            card.classList.toggle('active', active);
            card.querySelector('.scene-btn').setAttribute('aria-pressed', String(active));
        });
    }

    /** Zapamatuje volbu: ke knize s vlastním vzhledem, jinak jako společnou. */
    function remember() {
        const sceneId = registry.getByIndex(visual.currentScene)?.id;
        if (!sceneId) return;
        if (bookLook()) saveBookLook({ scene: sceneId, palette });
        else settings.updateMany({ lastSceneId: sceneId, lastPaletteIdx: palette });
    }

    function showScene(index) {
        const total = registry.getAll().length;
        visual.setScene(index >= 0 && index < total ? index : 0);
        markActive();
        onSceneChosen();
    }

    function selectScene(index) {
        showScene(index);
        remember();
    }

    function showPalette(value) {
        const valid = value === 'cover' || (Number.isInteger(value) && value >= 0 && value < visual.palettes.length);
        palette = valid ? value : 0;
        // Kniha bez obalu dostane první paletu, volba „z obalu“ ale zůstane
        visual.setPalette(palette === 'cover' && !coverPalette ? 0 : palette);
        paletteButtons.forEach(btn => {
            btn.classList.toggle('active', btn.dataset.palette === String(palette));
        });
        queueThumbs();
    }

    function selectPalette(value) {
        showPalette(value);
        remember();
    }

    /** Nastaví vzhled, který platí pro otevřenou knihu. */
    function applyLook() {
        const look = bookLook();
        const sceneId = look ? look.scene : settings.get('lastSceneId');
        const index = indexOfScene(sceneId);
        showPalette(look ? look.palette : settings.get('lastPaletteIdx'));
        if (index >= 0) showScene(index);
    }

    function renderPin() {
        btnPin.classList.toggle('is-hidden', !book.id);
        const pinned = Boolean(bookLook());
        btnPin.classList.toggle('active', pinned);
        btnPin.setAttribute('aria-pressed', String(pinned));
        btnPin.querySelector('span').textContent = pinned ? 'Jen tato kniha' : 'Pro všechny knihy';
    }

    async function setBook(state) {
        const id = state.hasChapters ? state.bookId : null;
        const coverUrl = id ? state.coverUrl || '' : '';
        if (id === book.id && coverUrl === book.coverUrl) return;
        const changedBook = id !== book.id;
        book = { id, coverUrl };
        const token = ++bookToken;
        coverPalette = null;
        visual.setCoverPalette(null);
        coverButton.disabled = true;
        renderPin();
        if (changedBook) applyLook();
        const next = coverUrl ? await paletteFromImage(coverUrl) : null;
        if (token !== bookToken) return;
        coverPalette = next;
        visual.setCoverPalette(next);
        coverButton.disabled = !next;
        coverButton.title = next ? 'Barvy podle obalu' : 'Kniha nemá obal';
        coverButton.style.background = next
            ? `linear-gradient(135deg, rgb(${next.skyMid}), rgb(${next.accent}))`
            : '';
        showPalette(palette);
    }

    function toggleFavorite(id) {
        const list = favorites();
        settings.set('favoriteScenes', list.includes(id) ? list.filter(x => x !== id) : [...list, id]);
        renderStrip();
        strip.querySelector(`[data-id="${CSS.escape(id)}"] .scene-star`)?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    }

    function createCard(scene, index) {
        const card = document.createElement('div');
        card.className = 'scene-card';
        card.dataset.scene = String(index);
        card.dataset.id = scene.id;

        const choose = document.createElement('button');
        choose.type = 'button';
        choose.className = 'scene-btn glass-pill';
        const picture = document.createElement('span');
        picture.className = 'scene-thumb';
        picture.textContent = scene.icon;
        const name = document.createElement('span');
        name.className = 'scene-name';
        name.textContent = scene.name;
        choose.append(picture, name);
        choose.addEventListener('click', () => selectScene(index));

        const star = document.createElement('button');
        star.type = 'button';
        const on = favorites().includes(scene.id);
        star.className = `scene-star${on ? ' active' : ''}`;
        star.textContent = on ? '★' : '☆';
        star.setAttribute('aria-pressed', String(on));
        star.setAttribute('aria-label', on ? `Odebrat z oblíbených: ${scene.name}` : `Přidat do oblíbených: ${scene.name}`);
        star.addEventListener('click', () => toggleFavorite(scene.id));

        card.append(choose, star);
        return card;
    }

    function renderStrip() {
        const entries = registry.getAll().map((scene, index) => ({ scene, index }));
        const liked = new Set(favorites());
        const groups = [
            { label: 'Oblíbené', items: entries.filter(e => liked.has(e.scene.id)) },
            ...GROUPS.map(g => ({
                label: g.label,
                items: entries.filter(e => e.scene.category === g.key && !liked.has(e.scene.id))
            }))
        ].filter(g => g.items.length);

        const scroll = strip.scrollLeft;
        strip.replaceChildren();
        groups.forEach((group, i) => {
            if (i) {
                const divider = document.createElement('span');
                divider.className = 'scene-group-divider';
                divider.setAttribute('aria-hidden', 'true');
                strip.appendChild(divider);
            }
            const label = document.createElement('span');
            label.className = 'scene-group-label';
            label.textContent = group.label;
            strip.appendChild(label);
            group.items.forEach(e => strip.appendChild(createCard(e.scene, e.index)));
        });

        const importBtn = document.createElement('button');
        importBtn.type = 'button';
        importBtn.className = 'scene-import-pill';
        importBtn.title = 'Importovat vlastní vizualizační scénu (.js)';
        importBtn.textContent = '+ Import';
        importBtn.addEventListener('click', onImport);
        strip.appendChild(importBtn);
        strip.scrollLeft = scroll;
        markActive();
        queueThumbs();
    }

    /** Náhledy se kreslí po jednom, jen když je panel vidět, aby nezadrhla vizualizace. */
    function queueThumbs() {
        clearTimeout(thumbTimer);
        if (panel.classList.contains('is-closed')) return;
        const paletteKey = palette === 'cover' ? `cover:${book.coverUrl}` : String(palette);
        const pending = [...strip.querySelectorAll('.scene-card')]
            .filter(card => card.dataset.thumb !== paletteKey);
        const retries = new Map();     // scéna s obrázkem ho při prvním pokusu teprve načítá
        const run = ++thumbRun;        // náhled cizí scény přijde pozdě, mezitím mohla fronta začít znovu
        const next = async () => {
            const card = pending.shift();
            if (!card || panel.classList.contains('is-closed')) return;
            const key = `${card.dataset.id}|${paletteKey}`;
            let url = thumbs.get(key);
            if (!url) {
                const canvas = document.createElement('canvas');
                canvas.width = THUMB_WIDTH;
                canvas.height = THUMB_HEIGHT;
                const drawn = await visual.renderThumbnail(Number(card.dataset.scene), canvas);
                if (run !== thumbRun) return;
                if (drawn) {
                    url = canvas.toDataURL('image/jpeg', 0.8);
                    thumbs.set(key, url);
                }
            }
            if (url) {
                const picture = card.querySelector('.scene-thumb');
                picture.style.backgroundImage = `url("${url}")`;
                picture.textContent = '';
                card.dataset.thumb = paletteKey;
            } else if (!registry.getByIndex(Number(card.dataset.scene))?.foreign && (retries.get(card) || 0) < 4) {
                retries.set(card, (retries.get(card) || 0) + 1);
                pending.push(card);
            }
            thumbTimer = setTimeout(next, url || pending.length > 1 ? 30 : 200);
        };
        thumbTimer = setTimeout(next, 250);
    }

    btnPin.addEventListener('click', () => {
        if (!book.id) return;
        if (bookLook()) {
            if (!saveBookLook(undefined)) return;
            applyLook();
            showToast('Kniha se zase řídí společným vzhledem', 'info');
        } else {
            const sceneId = registry.getByIndex(visual.currentScene)?.id;
            if (!saveBookLook({ scene: sceneId, palette })) return;
            showToast('Scéna a barvy teď patří k této knize', 'success');
        }
        renderPin();
        onSceneChosen();
    });

    paletteButtons.forEach(btn => btn.addEventListener('click', () => {
        const raw = btn.dataset.palette;
        selectPalette(raw === 'cover' ? raw : Number(raw));
    }));

    registry.subscribe(() => {
        thumbs = new Map();
        renderStrip();
    });

    return {
        selectScene,
        allowedIndices,
        setBook,
        /** Kniha s vlastní scénou se automaticky nestřídá. */
        isPinned: () => Boolean(bookLook()),
        restore() {
            renderStrip();
            renderPin();
            applyLook();
        },
        opened() {
            renderPin();
            markActive();
            queueThumbs();
            requestAnimationFrame(() => {
                strip.querySelector('.scene-card.active')?.scrollIntoView({ inline: 'center', block: 'nearest' });
            });
        }
    };
}

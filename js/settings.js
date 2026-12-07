/**
 * Správa uživatelských nastavení aplikace Aetheris (perzistence v localStorage).
 */
const SETTINGS_KEY = 'aetheris_settings_v1';

export const DEFAULT_SETTINGS = {
    autoHideMs: 10000,       // 5000 | 10000 | 20000 | 30000 | 0 (nikdy)
    cycleIntervalSec: 25,    // 15 | 25 | 45 | 60 | 120
    cycleGroup: 'all',       // 'all' | 'animated' | 'classic' | 'favorites'
    favoriteScenes: [],      // ID oblíbených scén
    skipBackSec: 15,         // 10 | 15 | 30
    skipFwdSec: 30,          // 10 | 30 | 30
    beatGlow: true,          // boolean
    dprLimit: 2,             // 0.75 | 1 | 2 (= nativní rozlišení displeje)
    launchMode: 'home',      // 'home' (knihovna) | 'ready' (poslední kniha v pauze) | 'play'
    smartRewindSec: 3,       // 0 | 3 | 5 (vrácení po pauze > 10 s)
    gestures: true,          // gesta na ploše vizualizace
    evolve: true,            // scény se během kapitoly proměňují
    headsetNext: 'chapter',  // tlačítko „další“ na sluchátkách: 'chapter' | 'skip' | 'bookmark'
    headsetPrev: 'chapter',  // „předchozí“: 'chapter' | 'skip'
    showRemainingTime: false,// zbývající vs. celkový čas kapitoly
    sensitivity: 1.35,       // citlivost vizualizace na zvuk
    autoCycle: false,        // automatické střídání scén
    nightMode: 'auto',       // 'off' | 'auto' (jen s časovačem spánku) | 'on'
    lastSceneId: '',         // ID naposledy vybrané scény
    lastPaletteIdx: 0        // naposledy vybraná paleta: číslo nebo 'cover'
};

export class SettingsManager {
    constructor() {
        this.data = { ...DEFAULT_SETTINGS };
        this.listeners = new Set();
        this.load();
    }

    load() {
        try {
            const raw = localStorage.getItem(SETTINGS_KEY);
            if (!raw) return;
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
                this.data = { ...DEFAULT_SETTINGS, ...parsed };
                if (this.data.dprLimit === 1.5) this.data.dprLimit = 2;
                if (!parsed.launchMode && parsed.autoPlayOnLaunch === true) this.data.launchMode = 'play';
                delete this.data.autoPlayOnLaunch;
            }
        } catch (_) {}
    }

    save() {
        try {
            localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.data));
        } catch (_) {}
    }

    get(key) {
        return this.data[key];
    }

    getAll() {
        return { ...this.data };
    }

    set(key, value) {
        if (this.data[key] === value) return;
        this.data[key] = value;
        this.save();
        this.notify(key, value);
    }

    updateMany(patch) {
        let changed = false;
        for (const [k, v] of Object.entries(patch)) {
            if (this.data[k] !== v) {
                this.data[k] = v;
                changed = true;
            }
        }
        if (changed) {
            this.save();
            this.notify('*', this.getAll());
        }
    }

    reset() {
        this.data = { ...DEFAULT_SETTINGS };
        this.save();
        this.notify('*', this.getAll());
    }

    subscribe(fn) {
        this.listeners.add(fn);
        return () => this.listeners.delete(fn);
    }

    notify(key, value) {
        for (const fn of this.listeners) {
            try {
                fn(this.getAll(), key, value);
            } catch (_) {}
        }
    }
}

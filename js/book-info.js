/**
 * Údaje o rozposlouchané knize pro vizualizační scény (`api.book`).
 * Pozice v knize je číslo 0–1; když neznáme délky všech kapitol, má každá stejný díl.
 */
const clamp01 = x => Math.min(1, Math.max(0, x));

export function bookPosition(durations, index, time, currentDuration = 0) {
    const count = durations.length;
    if (!count || index < 0 || index >= count) return 0;
    if (durations.every(d => Number.isFinite(d) && d > 0)) {
        let total = 0;
        let before = 0;
        for (let i = 0; i < count; i++) {
            if (i < index) before += durations[i];
            total += durations[i];
        }
        return clamp01((before + Math.min(durations[index], Math.max(0, time))) / total);
    }
    const length = currentDuration > 0 ? currentDuration : durations[index];
    return clamp01((index + (length > 0 ? clamp01(time / length) : 0)) / count);
}

/** Vteřiny knihy před daným místem; null, když neznáme délky všech dřívějších kapitol. */
export function bookElapsed(durations, index, time) {
    const before = durations.slice(0, Math.max(0, index));
    if (!before.every(d => Number.isFinite(d) && d > 0)) return null;
    return before.reduce((sum, d) => sum + d, Math.max(0, time || 0));
}

export function sceneBook(state) {
    if (!state?.hasChapters || !state.bookId) return null;
    const durations = state.chapters.map(c => c.durationSec);
    return {
        id: state.bookId,
        progress: bookPosition(durations, state.currentIndex, state.currentTime, state.duration),
        chapterIndex: state.currentIndex,
        chapterCount: state.totalChapters,
        elapsedSec: bookElapsed(durations, state.currentIndex, state.currentTime),
        chapterRemainingSec: state.duration > 0
            ? Math.max(0, state.duration - state.currentTime) / (state.playbackRate || 1)
            : null,
        // Záložka zná jen kapitolu a čas; délku cizí kapitoly bere ze seznamu
        bookmarks: (state.bookmarks || []).map(b => bookPosition(durations, b.chapterIndex, b.time))
    };
}

/** Postup v tom, co hraje v cizím přehrávači (0–1), nebo null, když délku nehlásí. */
export function externalJourney(state) {
    return state?.found && state.durationMs > 0 ? clamp01(state.positionMs / state.durationMs) : null;
}

/**
 * `api.book` pro cizí přehrávač. Kapitoly ani záložky neznáme, celá stopa je jeden díl;
 * `external` a `title` scénám říkají, že nemají psát „Kapitola 1 z 1“.
 */
export function externalBook(state) {
    const progress = externalJourney(state);
    if (progress === null) return null;
    return {
        external: true,
        title: state.title || state.app || 'Jiný přehrávač',
        id: `external:${state.package}:${state.album || state.title || ''}`,
        progress,
        chapterIndex: 0,
        chapterCount: 1,
        elapsedSec: state.positionMs / 1000,
        chapterRemainingSec: (state.durationMs - state.positionMs) / 1000 / (state.speed || 1),
        bookmarks: []
    };
}

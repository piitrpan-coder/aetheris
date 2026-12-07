/**
 * iPhone a iPad v prohlížeči nebo z plochy. Zvuk tam nesmí jít přes Web Audio (po zamčení
 * utichne), hlasitost nejde měnit a některé funkce chybí. `?ios=1` zapne totéž pro zkoušení.
 */
export const IS_IOS = typeof navigator !== 'undefined' && !globalThis.AetherisNative && (
    /iPhone|iPad|iPod/.test(navigator.userAgent)
    // iPadOS se hlásí jako Mac, od Macu ho odliší dotyk
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    || /[?&]ios=1\b/.test(globalThis.location?.search || '')
);

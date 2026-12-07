/**
 * Zámek dotyku: obrazovka dál ukazuje vizualizaci, ale na dotyky nereaguje.
 * Odemyká se podržením tlačítka, aby se to nepovedlo omylem.
 */
const HOLD_MS = 1200;
const PROMPT_MS = 3500;

export function createTouchLock({ onChange, native }) {
    const overlay = document.getElementById('lockOverlay');
    const button = document.getElementById('btnUnlock');
    let locked = false;
    let hideTimer = null;
    let holdTimer = null;

    function prompt() {
        overlay.classList.add('is-prompting');
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => overlay.classList.remove('is-prompting'), PROMPT_MS);
    }

    function cancelHold() {
        clearTimeout(holdTimer);
        holdTimer = null;
        button.classList.remove('is-holding');
    }

    function set(next) {
        if (locked === next) return;
        locked = next;
        cancelHold();
        clearTimeout(hideTimer);
        overlay.classList.toggle('is-hidden', !locked);
        overlay.classList.remove('is-prompting');
        native?.setTouchLocked?.(locked);
        onChange(locked);
        if (locked) prompt();
    }

    overlay.addEventListener('pointerdown', prompt);
    button.addEventListener('pointerdown', e => {
        // Skryté tlačítko se prvním dotykem teprve ukáže
        const visible = overlay.classList.contains('is-prompting');
        e.stopPropagation();
        prompt();
        if (!visible) return;
        button.setPointerCapture?.(e.pointerId);
        button.classList.add('is-holding');
        clearTimeout(hideTimer);
        holdTimer = setTimeout(() => set(false), HOLD_MS);
    });
    for (const type of ['pointerup', 'pointercancel']) {
        button.addEventListener(type, () => {
            if (!holdTimer) return;
            cancelHold();
            prompt();
        });
    }
    button.addEventListener('contextmenu', e => e.preventDefault());
    // Klávesnice a čtečky obrazovky podržet neumí
    button.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') set(false);
    });

    return {
        lock: () => set(true),
        isLocked: () => locked
    };
}

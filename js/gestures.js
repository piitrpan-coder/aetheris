/**
 * Gesta na ploše vizualizace: dvojklep (skok / přehrát), tah do strany (scéna),
 * tah nahoru a dolů (hlasitost). Jedno klepnutí dál ukazuje a skrývá ovládání.
 * Ve scénách, které reagují na dotyk, patří prst po krátkém přidržení scéně.
 */
export const DOUBLE_TAP_MS = 280;
export const HOLD_MS = 300;        // přidržení, po kterém prst patří scéně
const TAP_SLOP = 14;        // o kolik se smí prst při klepnutí pohnout
const SWIPE_MIN = 70;
const EDGE = 28;            // okraje patří systémovým gestům Androidu
export const VOLUME_STEP_PX = 36;

/** Část plochy, na kterou se dvojklep trefil. */
export function tapZone(x, width) {
    if (x < width * 0.35) return 'back';
    if (x > width * 0.65) return 'forward';
    return 'center';
}

export function nearEdge(x, y, width, height) {
    return x < EDGE || y < EDGE || x > width - EDGE || y > height - EDGE;
}

/** Směr tahu podle posunu prstu: null, dokud není jasný. */
export function dragAxis(dx, dy) {
    if (Math.hypot(dx, dy) <= TAP_SLOP) return null;
    return Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
}

export function swipeDirection(dx, dy) {
    if (Math.abs(dx) < SWIPE_MIN || Math.abs(dx) < Math.abs(dy) * 1.5) return null;
    return dx < 0 ? 'left' : 'right';
}

/**
 * @param targets prvky, na kterých se gesta poslouchají
 * @param enabled vrací false, když mají klepnutí jen ovládat lišty (gesta vypnutá, otevřený panel)
 * @param onTap jedno klepnutí
 * @param onDoubleTap (zone, počet skoků v řadě)
 * @param onSwipe ('left' | 'right')
 * @param onVolume počet kroků hlasitosti (+ nahoru)
 * @param touchScene vrací true, když zobrazená scéna reaguje na dotyk
 * @param onTouch poloha prstu předaného scéně ({ x, y }), null po puštění
 */
export function attachGestures(targets, { enabled, onTap, onDoubleTap, onSwipe, onVolume, touchScene = () => false, onTouch }) {
    let pointer = null;
    let tapTimer = null;
    let lastTap = null;     // { at, zone, repeats }

    function tap(x, width) {
        const zone = tapZone(x, width);
        const now = performance.now();
        if (lastTap && lastTap.zone === zone && now - lastTap.at < DOUBLE_TAP_MS) {
            clearTimeout(tapTimer);
            lastTap = { at: now, zone, repeats: lastTap.repeats + 1 };
            // Uprostřed se přepíná jen jednou, po stranách každé další klepnutí přidá skok
            if (zone !== 'center' || lastTap.repeats === 1) onDoubleTap(zone, lastTap.repeats);
            return;
        }
        clearTimeout(tapTimer);
        lastTap = { at: now, zone, repeats: 0 };
        tapTimer = setTimeout(onTap, DOUBLE_TAP_MS);
    }

    /** Zahodí rozdělané gesto; scéně řekne, že prst zmizel. */
    function release() {
        clearTimeout(pointer?.holdTimer);
        if (pointer?.claimed) onTouch(null);
        pointer = null;
    }

    function claim(x, y) {
        clearTimeout(pointer.holdTimer);
        clearTimeout(tapTimer);
        lastTap = null;
        pointer.claimed = true;
        onTouch({ x, y });
    }

    function down(e) {
        release();
        if (!e.isPrimary) return;
        const start = { id: e.pointerId, x: e.clientX, y: e.clientY, axis: null, volumeSteps: 0, claimed: false };
        pointer = start;
        if (touchScene() && !nearEdge(start.x, start.y, window.innerWidth, window.innerHeight)) {
            start.holdTimer = setTimeout(() => {
                if (pointer === start && touchScene()) claim(start.x, start.y);
            }, HOLD_MS);
        }
        e.target.setPointerCapture?.(e.pointerId);
    }

    function move(e) {
        if (!pointer || e.pointerId !== pointer.id) return;
        if (pointer.claimed) {
            onTouch({ x: e.clientX, y: e.clientY });
            return;
        }
        const dx = e.clientX - pointer.x;
        const dy = e.clientY - pointer.y;
        if (dragAxis(dx, dy)) {
            // Pohyb před přidržením je tah; s vypnutými gesty si ho ale není s čím plést
            clearTimeout(pointer.holdTimer);
            if (!enabled() && touchScene() && !nearEdge(pointer.x, pointer.y, window.innerWidth, window.innerHeight)) {
                claim(e.clientX, e.clientY);
                return;
            }
        }
        if (!enabled()) return;
        pointer.axis ||= dragAxis(dx, dy);
        if (pointer.axis !== 'y' || nearEdge(pointer.x, pointer.y, window.innerWidth, window.innerHeight)) return;
        const steps = Math.trunc(-dy / VOLUME_STEP_PX);
        if (steps !== pointer.volumeSteps) {
            onVolume(steps - pointer.volumeSteps);
            pointer.volumeSteps = steps;
        }
    }

    function up(e) {
        if (!pointer || e.pointerId !== pointer.id) return;
        const start = pointer;
        if (start.claimed) {
            release();
            return;
        }
        clearTimeout(start.holdTimer);
        pointer = null;
        const dx = e.clientX - start.x;
        const dy = e.clientY - start.y;
        if (!start.axis && !dragAxis(dx, dy)) {
            if (enabled()) tap(e.clientX, window.innerWidth);
            else onTap();
            return;
        }
        if (!enabled() || nearEdge(start.x, start.y, window.innerWidth, window.innerHeight)) return;
        const direction = swipeDirection(dx, dy);
        if (direction) onSwipe(direction);
    }

    for (const target of targets) {
        target.style.touchAction = 'none';
        target.addEventListener('pointerdown', down);
        target.addEventListener('pointermove', move);
        target.addEventListener('pointerup', up);
        target.addEventListener('pointercancel', release);
        target.addEventListener('contextmenu', e => e.preventDefault());
    }
}

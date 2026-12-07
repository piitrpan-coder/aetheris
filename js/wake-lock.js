/**
 * Rozsvícený displej jen po dobu, kdy něco opravdu hraje.
 * V nativní aplikaci přepíná příznak okna, v prohlížeči používá Screen Wake Lock API.
 */
export class WakeLockManager {
    constructor() {
        this.wakeLock = null;
        this.isDesired = false;
        this.badgeDot = document.getElementById('wakeLockDot');
        this.badgeText = document.getElementById('wakeLockText');

        document.addEventListener('visibilitychange', () => {
            if (this.isDesired && document.visibilityState === 'visible') {
                this.apply();
            }
        });
        this.apply();
    }

    setActive(active) {
        if (this.isDesired === active) return;
        this.isDesired = active;
        this.apply();
    }

    async apply() {
        if (window.AetherisNative?.setKeepScreenOn) {
            window.AetherisNative.setKeepScreenOn(this.isDesired);
            this.updateUI(this.isDesired);
            return;
        }
        if (!('wakeLock' in navigator)) {
            this.updateUI(false);
            return;
        }
        try {
            if (this.isDesired && !this.wakeLock) {
                this.wakeLock = await navigator.wakeLock.request('screen');
                this.wakeLock.addEventListener('release', () => {
                    this.wakeLock = null;
                });
            } else if (!this.isDesired && this.wakeLock) {
                await this.wakeLock.release();
            }
            this.updateUI(this.isDesired);
        } catch (err) {
            console.warn('Wake Lock nelze přepnout:', err);
            this.updateUI(false);
        }
    }

    updateUI(active) {
        if (!this.badgeDot) return;
        this.badgeDot.className = active ? 'dot dot-emerald' : 'dot dot-amber';
        this.badgeText.textContent = active ? 'Displej zůstane rozsvícený' : 'Displej může zhasnout';
    }
}

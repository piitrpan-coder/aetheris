/** Čitelné popisky kapitol — názvy typu „17. Temny ohen“ jen opakují číslo a název knihy. */
const plain = text => String(text || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');

/** Vlastní název kapitoly bez pořadového čísla; prázdný, pokud nic neříká. */
export function chapterName(title, bookTitle) {
    const name = String(title || '')
        .replace(/^\s*\d+\s*(?:[.\-_):–]\s*|\s+|$)/, '')
        .trim();
    const key = plain(name);
    if (!key || key === plain(bookTitle) || /^(kapitola|chapter|track|stopa|cast|part)?\d*$/.test(key)) {
        return '';
    }
    return name;
}

export function chapterLabel(index, title, bookTitle) {
    const name = chapterName(title, bookTitle);
    return name ? `Kapitola ${index + 1} · ${name}` : `Kapitola ${index + 1}`;
}

/** Náhradní obal z počátečních písmen. */
export function initials(title) {
    const words = String(title || '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    return words.slice(0, 2).map(w => w[0].toUpperCase()).join('') || '♪';
}

export function icon(name) {
    return `<svg class="i" aria-hidden="true"><use href="#i-${name}"/></svg>`;
}

export function setIcon(button, name) {
    const use = button.querySelector('use');
    if (use && use.getAttribute('href') !== `#i-${name}`) use.setAttribute('href', `#i-${name}`);
}

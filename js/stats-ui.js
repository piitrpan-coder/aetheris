/**
 * Statistiky poslechu v knihovně: souhrnné tlačítko a panel s posledními sedmi dny a knihami.
 */
import { parseStats, summarizeStats, formatListened } from './listen-stats.js';

const weekday = new Intl.DateTimeFormat('cs-CZ', { weekday: 'short' });
const fullDay = new Intl.DateTimeFormat('cs-CZ', { weekday: 'long', day: 'numeric', month: 'numeric' });

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

/** `load` vrací surová data z nativní části, `titleOf` současný název knihy v knihovně. */
export function createStatsUI({ load, titleOf }) {
    const $ = id => document.getElementById(id);
    const button = $('btnHomeStats');
    const modal = $('statsModal');
    const chart = $('statsChart');
    const readout = $('statsReadout');
    const list = $('statsBooks');

    const read = () => summarizeStats(parseStats(load?.()));

    function renderButton() {
        button.classList.toggle('is-hidden', !load);
        if (!load) return;
        const s = read();
        $('homeStatsText').textContent = s.totalSec < 1
            ? 'Statistiky poslechu'
            : `Dnes ${formatListened(s.todaySec)} · 7 dní ${formatListened(s.weekSec)} · celkem ${formatListened(s.totalSec)}`;
    }

    function renderChart(week) {
        const max = Math.max(...week.map(d => d.seconds));
        const peak = week.findIndex(d => d.seconds === max);
        const columns = week.map((day, i) => {
            const today = i === week.length - 1;
            const name = today ? 'dnes' : weekday.format(day.date);
            const text = `${today ? 'Dnes' : fullDay.format(day.date)}: ${formatListened(day.seconds)}`;
            const column = el('button', 'stats-column');
            column.type = 'button';
            column.setAttribute('aria-label', text);
            const plot = el('span', 'stats-plot');
            if (i === peak && max > 0) plot.appendChild(el('span', 'stats-value', formatListened(max)));
            const bar = el('span', 'stats-bar');
            bar.style.height = day.seconds > 0 ? `max(4px, ${(day.seconds / max) * 80}%)` : '0';
            plot.appendChild(bar);
            column.append(plot, el('span', 'stats-day', name));
            const select = () => {
                readout.textContent = text;
                columns.forEach(c => c.classList.toggle('active', c === column));
            };
            column.addEventListener('click', select);
            column.addEventListener('pointerenter', select);
            column.select = select;
            return column;
        });
        chart.replaceChildren(...columns);
        columns[columns.length - 1].select();
    }

    function renderBooks(books) {
        const max = books[0]?.totalSec || 1;
        list.replaceChildren(...books.map(book => {
            const row = el('li', 'stats-book');
            row.appendChild(el('span', 'stats-book-title', titleOf(book.bookId) || book.title || 'Neznámá kniha'));
            row.appendChild(el('span', 'stats-book-total', formatListened(book.totalSec)));
            const bar = el('span', 'home-progress');
            const fill = el('span');
            fill.style.width = `${Math.max(1, (book.totalSec / max) * 100)}%`;
            bar.appendChild(fill);
            row.appendChild(bar);
            row.appendChild(el('span', 'home-sub', book.weekSec >= 1
                ? `za 7 dní ${formatListened(book.weekSec)}`
                : 'za 7 dní nic'));
            return row;
        }));
    }

    function open() {
        const s = read();
        $('statsToday').textContent = formatListened(s.todaySec);
        $('statsWeek').textContent = formatListened(s.weekSec);
        $('statsTotal').textContent = formatListened(s.totalSec);
        const empty = s.totalSec < 1;
        $('statsEmpty').classList.toggle('is-hidden', !empty);
        $('statsDetail').classList.toggle('is-hidden', empty);
        if (!empty) {
            renderChart(s.week);
            renderBooks(s.books);
        }
        modal.querySelector('.settings-body').scrollTop = 0;
        modal.classList.remove('is-closed');
    }

    const close = () => modal.classList.add('is-closed');
    button.addEventListener('click', open);
    $('btnStatsClose').addEventListener('click', close);
    modal.addEventListener('click', e => {
        if (e.target === modal) close();
    });

    return { renderButton, close };
}

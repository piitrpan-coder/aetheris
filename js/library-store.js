/**
 * Lokální IndexedDB knihovna audioknih (aetheris_library_v1)
 * Ukládá metadata knih a audio stopy (Blob) pro spuštění jedním klepnutím bez opakovaného hledání souborů.
 */
const DB_NAME = 'aetheris_library_v1';
const DB_VERSION = 1;
const STORE_BOOKS = 'books';
const STORE_TRACKS = 'tracks';

export class LibraryStore {
    constructor() {
        this.dbPromise = null;
    }

    open() {
        if (this.dbPromise) return this.dbPromise;
        this.dbPromise = new Promise((resolve, reject) => {
            if (!('indexedDB' in window)) {
                reject(new Error('IndexedDB není v tomto prohlížeči podporováno.'));
                return;
            }
            const req = indexedDB.open(DB_NAME, DB_VERSION);
            req.onupgradeneeded = () => {
                const db = req.result;
                if (!db.objectStoreNames.contains(STORE_BOOKS)) {
                    db.createObjectStore(STORE_BOOKS, { keyPath: 'id' });
                }
                if (!db.objectStoreNames.contains(STORE_TRACKS)) {
                    const trackStore = db.createObjectStore(STORE_TRACKS, { keyPath: 'key' });
                    trackStore.createIndex('by_book', 'bookId', { unique: false });
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error || new Error('Chyba při otevírání IndexedDB.'));
        });
        return this.dbPromise;
    }

    async saveBook({ id, title, author = '', coverBlob = null, chapters }) {
        const db = await this.open();
        const totalSize = chapters.reduce((acc, c) => acc + (c.file?.size || 0), 0);

        return new Promise((resolve, reject) => {
            const tx = db.transaction([STORE_BOOKS, STORE_TRACKS], 'readwrite');
            const booksStore = tx.objectStore(STORE_BOOKS);
            const tracksStore = tx.objectStore(STORE_TRACKS);

            booksStore.put({
                id,
                title,
                author,
                coverBlob: coverBlob || null,
                chapterCount: chapters.length,
                totalSize,
                savedAt: Date.now()
            });

            chapters.forEach((chap, index) => {
                const file = chap.file;
                tracksStore.put({
                    key: `${id}_${index}`,
                    bookId: id,
                    index,
                    name: file.name,
                    type: file.type || 'audio/mpeg',
                    size: file.size,
                    blob: file
                });
            });

            tx.oncomplete = () => resolve({ id, title, chapterCount: chapters.length, totalSize });
            tx.onerror = () => reject(tx.error || new Error('Nepodařilo se uložit audioknihu do knihovny.'));
        });
    }

    async listBooks() {
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_BOOKS, 'readonly');
            const store = tx.objectStore(STORE_BOOKS);
            const req = store.getAll();
            req.onsuccess = () => {
                const books = (req.result || []).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
                resolve(books);
            };
            req.onerror = () => reject(req.error);
        });
    }

    async loadBookFiles(bookId) {
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_TRACKS, 'readonly');
            const index = tx.objectStore(STORE_TRACKS).index('by_book');
            const req = index.getAll(bookId);
            req.onsuccess = () => {
                const tracks = (req.result || []).sort((a, b) => a.index - b.index);
                const files = tracks.map(t => new File([t.blob], t.name, { type: t.type || 'audio/mpeg' }));
                resolve(files);
            };
            req.onerror = () => reject(req.error);
        });
    }

    async deleteBook(bookId) {
        const db = await this.open();
        return new Promise((resolve, reject) => {
            const tx = db.transaction([STORE_BOOKS, STORE_TRACKS], 'readwrite');
            tx.objectStore(STORE_BOOKS).delete(bookId);

            const trackStore = tx.objectStore(STORE_TRACKS);
            const idx = trackStore.index('by_book');
            const cursorReq = idx.openKeyCursor(IDBKeyRange.only(bookId));
            cursorReq.onsuccess = () => {
                const cursor = cursorReq.result;
                if (cursor) {
                    trackStore.delete(cursor.primaryKey);
                    cursor.continue();
                }
            };

            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    }
}

export function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
    const mb = bytes / (1024 * 1024);
    if (mb >= 1024) {
        return `${(mb / 1024).toFixed(2)} GB`;
    }
    return `${mb.toFixed(1)} MB`;
}

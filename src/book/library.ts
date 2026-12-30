// Your books, kept in this browser on this device. Nothing here is ever sent anywhere.

export type SavedMark = { id: string; page: number; from: number; to: number; ink: number; text: string };
export type SavedWord = { word: string; page: number; sentence: string };

export type SavedBook = {
  /** The PDF's own fingerprint, or "free:alice" for the free books. */
  key: string;
  title: string;
  author: string;
  pageCount: number;
  page: number;
  openedAt: number;
  cover: string;
  bookmarks: number[];
  marks: SavedMark[];
  words: SavedWord[];
};

const databaseName = 'same-page';
let opening: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('books', { keyPath: 'key' });
      request.result.createObjectStore('files');
    };
    request.onsuccess = () => {
      request.result.onclose = () => {
        opening = null;
      };
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('blocked'));
  });
  opening.catch(() => {
    opening = null;
  });
  return opening;
}

async function run<Result>(
  stores: string[],
  mode: IDBTransactionMode,
  work: (transaction: IDBTransaction) => IDBRequest<Result> | void,
): Promise<Result | undefined> {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(stores, mode);
    const request = work(transaction);
    transaction.oncomplete = () => resolve(request ? request.result : undefined);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

export async function listBooks(): Promise<SavedBook[]> {
  const books = (await run<SavedBook[]>(['books'], 'readonly', (t) => t.objectStore('books').getAll())) ?? [];
  return books.sort((one, two) => two.openedAt - one.openedAt);
}

export async function saveBook(book: SavedBook): Promise<void> {
  await run(['books'], 'readwrite', (t) => {
    t.objectStore('books').put(book);
  });
}

export async function saveFile(key: string, file: Blob): Promise<void> {
  // Older Safari versions lose Blobs kept in IndexedDB, so the raw bytes are kept instead.
  const bytes = await file.arrayBuffer();
  await run(['files'], 'readwrite', (t) => {
    t.objectStore('files').put(bytes, key);
  });
}

export async function readFile(key: string): Promise<Blob | null> {
  const bytes = await run<ArrayBuffer>(['files'], 'readonly', (t) => t.objectStore('files').get(key));
  return bytes ? new Blob([bytes], { type: 'application/pdf' }) : null;
}

export async function removeBook(key: string): Promise<void> {
  await run(['books', 'files'], 'readwrite', (t) => {
    t.objectStore('books').delete(key);
    t.objectStore('files').delete(key);
  });
}

/** Asks the browser not to clear the books when space runs low. */
export async function askToKeepBooks(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}

import type { Backend, Meta, SavedRecord } from './save';

/**
 * IndexedDB backend: one record per puzzle, plus one "meta" record.
 * Kept thin; the logic around it lives in save.ts and is unit-tested there.
 */
const DB_NAME = 'arukone';
const OPEN_TIMEOUT_MS = 5000;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    let timedOut = false;
    // Safari has had bugs where open() never answers.
    const timer = setTimeout(() => {
      timedOut = true;
      reject(new Error('IndexedDB did not open'));
    }, OPEN_TIMEOUT_MS);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('meta');
      req.result.createObjectStore('puzzles', { keyPath: 'id' });
    };
    req.onsuccess = () => {
      clearTimeout(timer);
      if (timedOut) req.result.close();
      else resolve(req.result);
    };
    req.onerror = () => {
      clearTimeout(timer);
      reject(req.error);
    };
  });
}

export async function openIdb(): Promise<Backend> {
  let db: IDBDatabase | null = null;
  const connect = async () => {
    const opened = await openDb();
    opened.onclose = () => (db = null);
    opened.onversionchange = () => {
      opened.close();
      db = null;
    };
    db = opened;
    return opened;
  };
  await connect();

  /** Run a transaction; if the connection died (iOS drops it in the background), reconnect once. */
  async function run<T>(mode: IDBTransactionMode, body: (tx: IDBTransaction) => () => T): Promise<T> {
    const attempt = (conn: IDBDatabase) =>
      new Promise<T>((resolve, reject) => {
        const tx = conn.transaction(['meta', 'puzzles'], mode);
        const result = body(tx);
        tx.oncomplete = () => resolve(result());
        tx.onabort = () => reject(tx.error ?? new Error('Transaction aborted'));
      });
    try {
      return await attempt(db ?? (await connect()));
    } catch {
      (db as IDBDatabase | null)?.close();
      return attempt(await connect());
    }
  }

  return {
    load: () =>
      run('readonly', (tx) => {
        const meta: IDBRequest<Meta | undefined> = tx.objectStore('meta').get('meta');
        const records: IDBRequest<SavedRecord[]> = tx.objectStore('puzzles').getAll();
        return () => ({ meta: meta.result, records: records.result });
      }),
    commit: (meta, changes) =>
      run('readwrite', (tx) => {
        if (meta) tx.objectStore('meta').put(meta, 'meta');
        const puzzles = tx.objectStore('puzzles');
        for (const [id, record] of changes) {
          if (record) puzzles.put(record);
          else puzzles.delete(id);
        }
        return () => undefined;
      }),
  };
}

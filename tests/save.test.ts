import { describe, expect, it } from 'vitest';
import type { Puzzle } from '../src/core/types';
import {
  type Backend, type KeyValue, type Meta, type SavedRecord,
  FALLBACK_KEY, JOURNAL_KEY, LEGACY_KEY, MOVED_KEY, Saver, openSave,
} from '../src/storage/save';
import { type SaveFile, emptySave } from '../src/storage/store';

const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function memoryKv(init: Record<string, string> = {}, quota = Infinity) {
  const map = new Map(Object.entries(init));
  const kv: KeyValue = {
    get: (k) => map.get(k) ?? null,
    set: (k, v) => {
      const others = [...map].reduce((n, [key, val]) => n + (key === k ? 0 : val.length), 0);
      if (others + v.length > quota) throw new Error('QuotaExceeded');
      map.set(k, v);
    },
    remove: (k) => void map.delete(k),
  };
  return { kv, map };
}

/** In-memory database that survives "restarts" and can be told to fail. */
function memoryDb() {
  const db = { meta: undefined as Meta | undefined, records: new Map<string, SavedRecord>(), failCommit: false, sizes: [] as number[] };
  const backend: Backend = {
    load: async () => copy({ meta: db.meta, records: [...db.records.values()] }),
    commit: async (meta, changes) => {
      const snap = copy({ meta, changes });
      if (db.failCommit) throw new Error('commit failed');
      if (snap.meta) db.meta = snap.meta;
      for (const [id, r] of snap.changes) r ? db.records.set(id, r) : db.records.delete(id);
      db.sizes.push(changes.length);
    },
  };
  return { db, open: async () => backend };
}
const broken = async (): Promise<Backend> => {
  throw new Error('IndexedDB unavailable');
};

function add(data: SaveFile, id: string, at = data.counter + 1) {
  data.puzzles[id] = { id, seed: at, size: 9, pairs: [], number: ++data.counter, createdAt: at } as Puzzle;
  data.progress[id] = { puzzleId: id, paths: [[1, 2]], elapsedMs: at, updatedAt: at };
}
function saveWith(n: number): SaveFile {
  const data = emptySave();
  for (let i = 1; i <= n; i++) add(data, `p${i}`);
  return data;
}
const ids = (d: SaveFile) => Object.keys(d.puzzles).sort();

describe('migration from localStorage', () => {
  it('moves everything, keeps the old copy until the next start', async () => {
    const old = saveWith(1200);
    const { kv, map } = memoryKv({ [LEGACY_KEY]: JSON.stringify(old) });
    const { db, open } = memoryDb();
    expect((await openSave(open, kv)).data).toEqual(old);
    expect(db.records.size).toBe(1200);
    expect(map.has(LEGACY_KEY)).toBe(true);
    expect((await openSave(open, kv)).data).toEqual(old);
    expect(map.has(LEGACY_KEY)).toBe(false);
  });

  it('a failed migration leaves the old save in use and is retried', async () => {
    const old = saveWith(3);
    const { kv, map } = memoryKv({ [LEGACY_KEY]: JSON.stringify(old) });
    const { db, open } = memoryDb();
    db.failCommit = true;
    const first = await openSave(open, kv);
    expect(first).toMatchObject({ data: old, backend: null, fallbackKey: LEGACY_KEY, archiveMissing: false });
    add(first.data, 'new');
    await new Saver(() => first.data, null, kv, undefined, first.fallbackKey).flush();
    db.failCommit = false;
    expect(ids((await openSave(open, kv)).data)).toEqual(['new', 'p1', 'p2', 'p3']);
    expect(map.has(MOVED_KEY)).toBe(true);
  });

  it('is repeated if it was interrupted before the last step', async () => {
    const old = saveWith(3);
    const { kv } = memoryKv({ [LEGACY_KEY]: JSON.stringify(old) });
    const { db, open } = memoryDb();
    db.records.set('p1', { id: 'p1', puzzle: old.puzzles.p1 }); // half-copied, no meta
    expect((await openSave(open, kv)).data).toEqual(old);
    expect(db.records.size).toBe(3);
  });

  it('works when localStorage is completely full', async () => {
    const raw = JSON.stringify(saveWith(50));
    const { kv, map } = memoryKv({ [LEGACY_KEY]: raw }, raw.length);
    const { db, open } = memoryDb();
    await openSave(open, kv);
    expect(db.records.size).toBe(50);
    expect([...map.keys()]).toEqual([MOVED_KEY]);
  });

  it('starts empty on a new device', async () => {
    const { data, archiveMissing } = await openSave(memoryDb().open, memoryKv().kv);
    expect(data).toEqual(emptySave());
    expect(archiveMissing).toBe(false);
  });
});

describe('Saver', () => {
  async function started(n: number) {
    const { kv, map } = memoryKv({ [LEGACY_KEY]: JSON.stringify(saveWith(n)) });
    const { db, open } = memoryDb();
    const { data, backend } = await openSave(open, kv);
    db.sizes = [];
    const results: boolean[] = [];
    const saver = new Saver(() => data, backend, kv, (ok) => results.push(ok));
    return { kv, map, db, open, data, saver, results };
  }

  it('writes only the puzzles that changed', async () => {
    const { db, data, saver, map } = await started(100);
    data.progress.p7.elapsedMs = 999;
    saver.touch('p7');
    await saver.flush();
    await saver.flush();
    expect(db.sizes).toEqual([1, 0]);
    expect(db.records.get('p7')!.progress!.elapsedMs).toBe(999);
    expect(map.has(JOURNAL_KEY)).toBe(false);
  });

  it('saves deletions', async () => {
    const { kv, open, data, saver } = await started(3);
    saver.touch('p2');
    delete data.puzzles.p2;
    delete data.progress.p2;
    await saver.flush();
    expect(ids((await openSave(open, kv)).data)).toEqual(['p1', 'p3']);
  });

  it('recovers from the journal when the app dies before the database write', async () => {
    const { kv, map, db, open, data, saver, results } = await started(3);
    db.failCommit = true;
    data.progress.p1.elapsedMs = 777;
    data.counter = 42;
    saver.touch('p1');
    void saver.flush();
    expect(map.has(JOURNAL_KEY)).toBe(true); // synchronously, before any await
    await Promise.resolve();
    db.failCommit = false;
    const next = await openSave(open, kv);
    expect(next.data.progress.p1.elapsedMs).toBe(777);
    expect(next.data.counter).toBe(42);
    expect(db.records.get('p1')!.progress!.elapsedMs).toBe(777);
    expect(map.has(JOURNAL_KEY)).toBe(false);
    expect(results).toEqual([true]); // journaled, so nothing is lost
  });

  it('recovered changes stay pending if the database still fails', async () => {
    const { kv, db, open, data, saver } = await started(3);
    db.failCommit = true;
    data.progress.p1.elapsedMs = 777;
    saver.touch('p1');
    await saver.flush();
    const next = await openSave(open, kv);
    expect(next.pending).toEqual(['p1']);
    const saver2 = new Saver(() => next.data, next.backend, kv);
    next.pending.forEach((id) => saver2.touch(id));
    db.failCommit = false;
    await saver2.flush();
    expect(db.records.get('p1')!.progress!.elapsedMs).toBe(777);
  });

  it('a change made during a write is written by the next one', async () => {
    const { db, data, saver, map } = await started(3);
    data.progress.p1.elapsedMs = 1000;
    saver.touch('p1');
    const first = saver.flush();
    data.progress.p1.elapsedMs = 2000;
    saver.touch('p1');
    const second = saver.flush();
    await Promise.all([first, second]);
    expect(db.records.get('p1')!.progress!.elapsedMs).toBe(2000);
    expect(map.has(JOURNAL_KEY)).toBe(false);
  });

  it('reports when nothing can be saved, and when it works again', async () => {
    const data = saveWith(1);
    const { db, open } = memoryDb();
    const { kv } = memoryKv({}, 10);
    const results: boolean[] = [];
    const saver = new Saver(() => data, await open(), kv, (ok) => results.push(ok));
    db.failCommit = true;
    await saver.flush();
    db.failCommit = false;
    await saver.flush();
    expect(results).toEqual([false, true]);
  });
});

describe('IndexedDB temporarily unavailable', () => {
  it('says the archive is missing and merges the games played meanwhile', async () => {
    const { kv, map } = memoryKv({ [LEGACY_KEY]: JSON.stringify(saveWith(3)) });
    const { open } = memoryDb();
    await openSave(open, kv);
    await openSave(open, kv);

    const down = await openSave(broken, kv);
    expect(down).toMatchObject({ backend: null, archiveMissing: true, fallbackKey: FALLBACK_KEY });
    add(down.data, 'meanwhile', 500);
    await new Saver(() => down.data, null, kv, undefined, down.fallbackKey).flush();

    const back = await openSave(open, kv);
    expect(ids(back.data)).toEqual(['meanwhile', 'p1', 'p2', 'p3']);
    expect(back.data.puzzles.meanwhile.number).toBe(4);
    expect(map.has(FALLBACK_KEY)).toBe(false);
    expect(ids((await openSave(open, kv)).data)).toEqual(ids(back.data));
  });
});

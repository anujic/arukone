import type { Puzzle } from '../core/types';
import { type Progress, type SaveFile, emptySave, parseSave } from './store';

/**
 * Loading and saving (SPEC §2.10).
 *
 * The save lives in IndexedDB, one record per puzzle, so its size is not
 * bound by localStorage's ~5 MB and a move only rewrites one record.
 * localStorage only holds small or temporary things:
 * - JOURNAL: changes not yet committed to IndexedDB. Written synchronously, so
 *   nothing is lost if the app is killed before the transaction completes.
 * - LEGACY: the whole save of older app versions. Migrated on the first start,
 *   deleted on the next start, once IndexedDB has proven readable.
 * - FALLBACK: the whole save while IndexedDB is unavailable; merged back later.
 *   (If IndexedDB has never worked here, LEGACY simply stays in use.)
 */
export const LEGACY_KEY = 'arukone:save';
export const JOURNAL_KEY = 'arukone:journal';
export const FALLBACK_KEY = 'arukone:fallback';
/** Set once the save is in IndexedDB. */
export const MOVED_KEY = 'arukone:moved';

export type Meta = Omit<SaveFile, 'puzzles' | 'progress'>;
export interface SavedRecord {
  id: string;
  puzzle: Puzzle;
  progress?: Progress;
}
/** null = deleted. */
export type Change = [id: string, record: SavedRecord | null];

export interface Backend {
  load(): Promise<{ meta: Meta | undefined; records: SavedRecord[] }>;
  /** All or nothing. meta null = leave it as it is. */
  commit(meta: Meta | null, changes: Change[]): Promise<void>;
}

/** Synchronous key-value store (localStorage). set may throw when full. */
export interface KeyValue {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

interface Journal {
  meta: Meta;
  changes: Change[];
}

const metaOf = ({ puzzles: _p, progress: _g, ...meta }: SaveFile): Meta => meta;

const recordOf = (data: SaveFile, id: string): SavedRecord | null =>
  data.puzzles[id] ? { id, puzzle: data.puzzles[id], progress: data.progress[id] } : null;

function applyChange(data: SaveFile, [id, record]: Change): void {
  delete data.puzzles[id];
  delete data.progress[id];
  if (!record) return;
  data.puzzles[id] = record.puzzle;
  if (record.progress) data.progress[id] = record.progress;
}

function readJournal(kv: KeyValue): Journal | null {
  try {
    const j = JSON.parse(kv.get(JOURNAL_KEY) ?? 'null') as Journal | null;
    return j?.meta?.version === 1 && Array.isArray(j.changes) ? j : null;
  } catch {
    return null;
  }
}

/** Add games played while IndexedDB was unavailable. Returns the ids that changed. */
function mergeFallback(data: SaveFile, extra: SaveFile): string[] {
  const changed: string[] = [];
  for (const p of Object.values(extra.puzzles).sort((a, b) => a.createdAt - b.createdAt)) {
    const theirs = extra.progress[p.id];
    if (data.puzzles[p.id]) {
      if ((theirs?.updatedAt ?? 0) <= (data.progress[p.id]?.updatedAt ?? 0)) continue;
      data.progress[p.id] = theirs;
    } else {
      data.puzzles[p.id] = { ...p, number: ++data.counter };
      if (theirs) data.progress[p.id] = theirs;
    }
    changed.push(p.id);
  }
  return changed;
}

export interface OpenedSave {
  data: SaveFile;
  /** null = IndexedDB unavailable, saving to localStorage instead. */
  backend: Backend | null;
  /** localStorage key for the whole save when backend is null. */
  fallbackKey: string;
  /** Changes in data that could not be written yet; hand these to Saver.touch. */
  pending: string[];
  /** The archive exists but could not be opened this time. */
  archiveMissing: boolean;
}

export async function openSave(open: () => Promise<Backend>, kv: KeyValue): Promise<OpenedSave> {
  const journal = readJournal(kv);
  const withJournal = (data: SaveFile) => {
    if (!journal) return data;
    Object.assign(data, journal.meta);
    journal.changes.forEach((c) => applyChange(data, c));
    return data;
  };

  try {
    const backend = await open();
    const { meta, records } = await backend.load();
    const opened = { backend, fallbackKey: FALLBACK_KEY, archiveMissing: false };
    if (!meta) return { ...opened, data: await migrate(backend, kv, withJournal), pending: [] };

    const data: SaveFile = { ...emptySave(), ...meta };
    for (const r of records) applyChange(data, [r.id, r]);
    withJournal(data);
    const fallback = parseSave(kv.get(FALLBACK_KEY));
    const changed = new Set(journal?.changes.map(([id]) => id));
    if (fallback) mergeFallback(data, fallback).forEach((id) => changed.add(id));
    if (journal || fallback) {
      try {
        await backend.commit(metaOf(data), [...changed].map((id) => [id, recordOf(data, id)]));
        kv.remove(JOURNAL_KEY);
        kv.remove(FALLBACK_KEY);
        changed.clear();
      } catch {
        /* returned as pending; both keys stay until a write succeeds */
      }
    }
    // The migrated save was just read back from IndexedDB: the old copy is no longer needed.
    if (parseSave(kv.get(LEGACY_KEY))) kv.remove(LEGACY_KEY);
    if (kv.get(MOVED_KEY) === null) markMoved(kv);
    return { ...opened, data, pending: [...changed] };
  } catch {
    const legacy = kv.get(LEGACY_KEY);
    const data = parseSave(kv.get(FALLBACK_KEY)) ?? parseSave(legacy) ?? emptySave();
    const moved = kv.get(MOVED_KEY) !== null;
    return {
      data: withJournal(data),
      backend: null,
      fallbackKey: moved ? FALLBACK_KEY : LEGACY_KEY,
      pending: [],
      archiveMissing: moved && legacy === null,
    };
  }
}

function markMoved(kv: KeyValue): boolean {
  try {
    kv.set(MOVED_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

/**
 * First start with IndexedDB: copy the old save over and read it back. The meta
 * record is written last and marks the migration as complete; without it, the
 * next start migrates again from the untouched old save.
 */
async function migrate(backend: Backend, kv: KeyValue, withJournal: (d: SaveFile) => SaveFile): Promise<SaveFile> {
  const data = withJournal(parseSave(kv.get(FALLBACK_KEY)) ?? parseSave(kv.get(LEGACY_KEY)) ?? emptySave());
  const ids = Object.keys(data.puzzles);
  await backend.commit(null, ids.map((id) => [id, recordOf(data, id)]));
  const check = await backend.load();
  const copied = new Set(check.records.map((r) => r.id));
  if (!ids.every((id) => copied.has(id))) throw new Error('Migration incomplete');
  await backend.commit(metaOf(data), []);
  kv.remove(JOURNAL_KEY);
  kv.remove(FALLBACK_KEY);
  // localStorage completely full: make room by dropping the old copy now instead of on the next start.
  if (!markMoved(kv)) {
    kv.remove(LEGACY_KEY);
    markMoved(kv);
  }
  return data;
}

/** Writes changed puzzles. Call touch(id) for every puzzle that was added, changed or deleted. */
export class Saver {
  /** Puzzles not yet committed → number of the touch that last changed them. */
  private uncommitted = new Map<string, number>();
  private touches = 0;
  private writes = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly get: () => SaveFile,
    private readonly backend: Backend | null,
    private readonly kv: KeyValue,
    /** Told after every write whether progress is being saved. */
    private readonly onResult: (ok: boolean) => void = () => {},
    private readonly fallbackKey = FALLBACK_KEY,
    private readonly delay = 300,
  ) {}

  touch(id: string): void {
    this.uncommitted.set(id, ++this.touches);
  }

  schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.delay);
  }

  /** Write now. The journal is written before this returns, the database shortly after. */
  async flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const data = this.get();
    if (!this.backend) {
      this.onResult(this.trySet(this.fallbackKey, JSON.stringify(data)));
      return;
    }
    const write = ++this.writes;
    const batch = [...this.uncommitted];
    const meta = metaOf(data);
    const changes = batch.map(([id]): Change => [id, recordOf(data, id)]);
    const journaled = this.trySet(JOURNAL_KEY, JSON.stringify({ meta, changes } satisfies Journal));
    try {
      await this.backend.commit(meta, changes);
    } catch {
      this.onResult(journaled);
      return;
    }
    for (const [id, touch] of batch) if (this.uncommitted.get(id) === touch) this.uncommitted.delete(id);
    // A newer write has its own journal, which must survive until that write is done.
    if (write === this.writes) this.kv.remove(JOURNAL_KEY);
    this.onResult(true);
  }

  private trySet(key: string, value: string): boolean {
    try {
      this.kv.set(key, value);
      return true;
    } catch {
      return false;
    }
  }
}

/** localStorage, or a no-op store where it is blocked. */
export const browserKv: KeyValue = {
  get(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: (key, value) => window.localStorage.setItem(key, value),
  remove(key) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      /* blocked */
    }
  },
};

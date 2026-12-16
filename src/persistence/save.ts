/**
 * persistence — IndexedDB autosave, versioned envelope, forward migrations, .workshop export/import
 * (TECHNICAL_ARCHITECTURE §5.5, task M2-16). No dependencies: tiny promise wrapper over IndexedDB.
 */
import { SAVE_VERSION, STUD_BAR, upgradeToLatheOpening, type GameState } from '../game/state';
import { newTooling } from '../game/tooling';

export interface SaveEnvelope {
  saveVersion: number;
  contentVersions: Record<string, number>;
  savedAt: string;
  game: GameState;
}

const CONTENT_VERSIONS = { core: 1 };

/** One function per version step: migrations[n] upgrades n → n+1. */
const migrations: Record<number, (g: any) => any> = {
  // v1 → v2: real-time manual operation added carriage-stop position, tailstock and live state to the lathe
  1: (g) => {
    const sim = g.lathe?.sim;
    if (sim) {
      sim.stopZ ??= null;
      sim.tail ??= { drill: null, tip: 200 };
      sim.live ??= { lastAp: 0, chatter: false, dwell: 0, engaged: false, lastWarnT: -10, pAvg: 0 };
    }
    return g;
  },
  // v2 → v3: the opening moved from bench brackets to the inherited lathe; bench state removed
  2: (g) => upgradeToLatheOpening(g),
  // v3 → v4: shop-made bar stop
  3: (g) => { g.barStop ??= { made: false, setting: null, uses: 0, minutesSaved: 0 }; return g; },
  // v4 → v5: single-point threading — change gears, half-nut, top-slide swing, the 60° tool, ½ in bar for R3
  4: (g) => {
    const sim = g.lathe?.sim;
    if (sim) {
      sim.compoundDeg ??= 0;
      sim.thread ??= { tpi: null, rev: 0, ls: 0, halfNut: 'open', phase: 0 };
      sim.wear ??= {};
      sim.wear['hss-thread60'] ??= 0;
    }
    g.tools ??= [];
    if (!g.tools.includes('hss-thread60')) g.tools.push('hss-thread60');
    if (!(g.stock ?? []).some((s: any) => s.id === STUD_BAR.id)) g.stock.push({ ...STUD_BAR });
    g.lathe.tailLocked ??= false;
    return g;
  },
  // v5 → v6: the four-jaw chuck (and parts with an off-centre history)
  5: (g) => {
    const sim = g.lathe?.sim;
    if (sim) { sim.chuckKind ??= 'three'; sim.four ??= null; sim.cutInSetup ??= false; }
    g.hasFourJaw ??= false;
    return g;
  },
  // v6 → v7: the tailstock centre — its offset is a new error source on every surface; the sim learns
  // whether the tailstock locks (R3) and where its centre sits
  6: (g) => {
    addContribSource(g, 'tailstock');
    const sim = g.lathe?.sim;
    if (sim) {
      if (sim.cond) { sim.cond.tailOff ??= 0.11; sim.cond.tailLocks ??= !!g.lathe.tailLocked; }
      if (sim.tail) sim.tail.centre ??= null;
    }
    if (g.lathe) { g.lathe.tailSetovers ??= 0; g.lathe.tailAligned ??= false;
    }
    return g;
  },
  // v7 → v8: the headstock bearings (R5): as found they're loose
  7: (g) => {
    const sim = g.lathe?.sim;
    if (sim?.cond) sim.cond.bearing ??= 0.05;
    if (g.lathe) { g.lathe.bearingsAdjusted ??= false; g.lathe.bearingRunIn ??= false; g.lathe.bearingLift ??= null; }
    return g;
  },
  // v8 → v9: shop-made tooling in one place (game/tooling.ts), each with how well it was made
  8: (g) => {
    const t = newTooling();
    const cs = g.carriageStop, bs = g.barStop;
    if (cs?.made) Object.assign(t['carriage-stop'], { made: true, how: 'quick', q: { repeat: 0.01 }, uses: cs.uses ?? 0, minutesSaved: cs.minutesSaved ?? 0 });
    if (bs?.made) Object.assign(t['bar-stop'], { made: true, how: 'quick', q: { repeat: 0.01 }, uses: bs.uses ?? 0, minutesSaved: bs.minutesSaved ?? 0, setting: bs.setting ?? null });
    g.tooling ??= t;
    delete g.carriageStop; delete g.barStop;
    if (g.lathe?.sim?.cond && t['carriage-stop'].made) g.lathe.sim.cond.stopRepeat ??= 0.01;
    return g;
  },
  // v9 → v10: milling stamps carry the angle the part was turned to in the vise ([u, v, w, r, kind] → […, angle 0])
  9: (g) => {
    const fix = (rec: any) => {
      if (!rec?.stamps || rec.stride === 6) return;
      const out: number[] = [];
      for (let i = 0; i + 4 < rec.stamps.length; i += 5) out.push(rec.stamps[i], rec.stamps[i + 1], rec.stamps[i + 2], rec.stamps[i + 3], rec.stamps[i + 4], 0);
      rec.stamps = out;
    };
    const seen = new Set<unknown>();
    const walk = (o: any) => {
      if (!o || typeof o !== 'object' || seen.has(o)) return;
      seen.add(o);
      if (Array.isArray(o.stamps) && typeof o.tram === 'number') { fix(o); return; }
      for (const k of Object.keys(o)) walk(o[k]);
    };
    walk(g);
    return g;
  },
  // v10 → v11: shop tooling made on one machine for the other (edge finder, mill table nut, lathe gib, dividing head)
  10: (g) => {
    const t = newTooling();
    g.tooling = { ...t, ...(g.tooling ?? {}) };
    return g;
  },
};

/** Every saved surface (in the sim, the parts tray, stock offcuts, four-jaw bases) gets a zero array for a new error source. */
function addContribSource(root: unknown, key: string) {
  const seen = new Set<unknown>();
  const walk = (o: any) => {
    if (!o || typeof o !== 'object' || seen.has(o)) return;
    seen.add(o);
    if (o.contrib && typeof o.contrib === 'object' && Array.isArray(o.contrib.backlash) && !o.contrib[key]) {
      o.contrib[key] = new Array(o.contrib.backlash.length).fill(0);
    }
    for (const v of Object.values(o)) walk(v);
  };
  walk(root);
}

export function migrate(env: SaveEnvelope): SaveEnvelope {
  let g = env.game as any;
  for (let v = env.saveVersion; v < SAVE_VERSION; v++) {
    const m = migrations[v];
    if (!m) throw new Error(`No migration from save version ${v}`);
    g = m(g);
  }
  return { ...env, saveVersion: SAVE_VERSION, game: { ...g, version: SAVE_VERSION } };
}

export const envelope = (game: GameState): SaveEnvelope => ({
  saveVersion: SAVE_VERSION, contentVersions: CONTENT_VERSIONS, savedAt: new Date().toISOString(), game,
});

/* ---------------- IndexedDB ---------------- */

const DB = 'workshop';
const STORE = 'saves';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function idbPut(key: string, env: SaveEnvelope): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(env, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function idbGet(key: string): Promise<SaveEnvelope | null> {
  const db = await openDb();
  const v = await new Promise<SaveEnvelope | null>((resolve, reject) => {
    const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
    req.onsuccess = () => resolve((req.result as SaveEnvelope) ?? null);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return v;
}

export async function idbDelete(key: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
  db.close();
}

/** Ask the browser not to evict saves (important on iOS/Safari; RK-6). */
export async function requestPersistence(): Promise<boolean | null> {
  try { return (await navigator.storage?.persist?.()) ?? null; } catch { return null; }
}

/* ---------------- export / import ---------------- */

export async function exportBlob(env: SaveEnvelope): Promise<Blob> {
  const json = JSON.stringify(env);
  if (typeof CompressionStream !== 'undefined') {
    const cs = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
    return new Response(cs).blob();
  }
  return new Blob([json], { type: 'application/json' });
}

export async function importFile(file: Blob): Promise<SaveEnvelope> {
  const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  let text: string;
  if (head[0] === 0x1f && head[1] === 0x8b && typeof DecompressionStream !== 'undefined') {
    text = await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text();
  } else text = await file.text();
  const env = JSON.parse(text) as SaveEnvelope;
  if (typeof env.saveVersion !== 'number' || !env.game) throw new Error('Not a Workshop save file');
  return migrate(env);
}

/* ---------------- several careers on one device ---------------- */

/** One career kept in this browser: its save lives under `career:<id>`. */
export interface CareerMeta { id: string; name: string; seed: string; day: number; cash: number; savedAt: string }
export interface CareerIndex { current: string; list: CareerMeta[] }

async function idbRaw<T>(key: string, value?: T): Promise<T | null> {
  const db = await openDb();
  const out = await new Promise<T | null>((resolve, reject) => {
    const tx = db.transaction(STORE, value === undefined ? 'readonly' : 'readwrite');
    const os = tx.objectStore(STORE);
    if (value === undefined) { const req = os.get(key); req.onsuccess = () => resolve((req.result as T) ?? null); req.onerror = () => reject(req.error); }
    else { os.put(value, key); tx.oncomplete = () => resolve(value); tx.onerror = () => reject(tx.error); }
  });
  db.close();
  return out;
}

export const careerKey = (id: string) => `career:${id}`;
export const getIndex = () => idbRaw<CareerIndex>('careers');
export const putIndex = (ix: CareerIndex) => idbRaw<CareerIndex>('careers', ix);
export const newCareerId = () => `c${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
export const metaOf = (id: string, name: string, g: GameState): CareerMeta => ({ id, name, seed: g.seed, day: g.day, cash: Math.round(g.cash), savedAt: new Date().toISOString() });

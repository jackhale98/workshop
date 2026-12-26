/**
 * persistence — IndexedDB autosave, versioned envelope, forward migrations, .workshop export/import
 * (TECHNICAL_ARCHITECTURE §5.5, task M2-16). No dependencies: tiny promise wrapper over IndexedDB.
 */
import { SAVE_VERSION, STUD_BAR, upgradeToLatheOpening, type GameState } from '../game/state';
import { newTooling } from '../game/tooling';
import { newTally, RENT_SLATE } from '../game/money';

export interface SaveEnvelope {
  saveVersion: number;
  contentVersions: Record<string, number>;
  savedAt: string;
  /** a new mark on every write, so a tab can tell its own save from one another tab has written since */
  rev?: string;
  game: GameState;
}

/** Why a save couldn't be opened: made by a later version of the game, or something in it is missing or wrong. */
export class SaveError extends Error {
  constructor(readonly kind: 'newer' | 'damaged', message: string) { super(message); this.name = 'SaveError'; }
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
  // v11 → v12: bills the till can't cover go on a slate (cash no longer runs below nought), and the day keeps a tally
  11: (g) => {
    g.owed ??= g.cash < 0 ? Math.min(RENT_SLATE, Math.round(-g.cash * 100) / 100) : 0;
    if (g.cash < 0) g.cash = 0;
    g.today ??= newTally();
    return g;
  },
  // v12 → v13: the design bench — the player's own tools, and two HSS blanks in the drawer to grind them from;
  // and four more ready drawings (big dial, bore gauge, test bar, soft jaws)
  12: (g) => { g.designs ??= []; g.blanks ??= 2; g.tooling = { ...newTooling(), ...(g.tooling ?? {}) }; return g; },
  // v13 → v14: the record of how the shop got to where it is. An older career's is filled in the first time it's looked at (game/accuracy)
  13: (g) => { g.steps ??= []; return g; },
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

/** Bring a save up to this version of the game. Throws a SaveError rather than hand back something that won't play. */
export function migrate(env: SaveEnvelope): SaveEnvelope {
  if (!env || typeof env !== 'object' || !Number.isInteger(env.saveVersion) || !env.game) throw new SaveError('damaged', 'It isn’t a Workshop save, or part of it is missing.');
  if (env.saveVersion > SAVE_VERSION) throw new SaveError('newer', `It was saved by a newer version of the game (save format ${env.saveVersion}; this one reads up to ${SAVE_VERSION}).`);
  let g = env.game as any;
  try {
    for (let v = env.saveVersion; v < SAVE_VERSION; v++) {
      const m = migrations[v];
      if (!m) throw new Error(`no upgrade from save format ${v}`);
      g = m(g);
    }
  } catch (e) { throw new SaveError('damaged', `It couldn’t be brought up to date: ${(e as Error).message}.`); }
  const wrong = whatsWrong(g);
  if (wrong) throw new SaveError('damaged', `Part of it is missing or wrong: ${wrong}.`);
  return { ...env, saveVersion: SAVE_VERSION, game: { ...g, version: SAVE_VERSION } };
}

/** The parts every screen relies on: the first one that's missing or the wrong shape, or null if the save is sound. */
export function whatsWrong(g: any): string | null {
  const obj = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v);
  if (!obj(g)) return 'the game itself';
  for (const k of ['day', 'minute', 'cash']) if (typeof g[k] !== 'number' || !Number.isFinite(g[k])) return k;
  if (typeof g.seed !== 'string') return 'the seed';
  for (const k of ['stock', 'parts', 'tools', 'instruments', 'jobs', 'notes', 'listings', 'readings', 'log', 'binderSeen', 'designs', 'steps']) if (!Array.isArray(g[k])) return k;
  for (const k of ['lathe', 'rel', 'tooling', 'flags', 'capability', 'stats', 'rng']) if (!obj(g[k])) return k;
  for (const j of g.jobs) if (!obj(j) || typeof j.id !== 'string' || typeof j.customer !== 'string' || !Array.isArray(j.features)) return 'a job card';
  for (const s of g.stock) if (!obj(s) || typeof s.id !== 'string' || typeof s.materialId !== 'string' || !Number.isFinite(s.length)) return 'a bar in the rack';
  for (const p of g.parts) if (!obj(p) || typeof p.id !== 'string' || !obj(p.wp) || !obj(p.wp.outer)) return 'a part in the tray';
  const sim = g.lathe.sim;
  if (sim != null && !(obj(sim) && obj(sim.x) && obj(sim.wear) && obj(sim.tail) && obj(sim.live))) return 'the lathe';
  return null;
}

const newRev = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
export const envelope = (game: GameState): SaveEnvelope => ({
  saveVersion: SAVE_VERSION, contentVersions: CONTENT_VERSIONS, savedAt: new Date().toISOString(), rev: newRev(), game,
});

/* ---------------- IndexedDB ---------------- */

const DB = 'workshop';
const STORE = 'saves';

/** One connection, kept open: a write as the page closes can't wait for the database to open first. */
let dbp: Promise<IDBDatabase> | null = null;
function openDb(): Promise<IDBDatabase> {
  dbp ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); dbp = null; };
      db.onclose = () => { dbp = null; };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  }).catch((e) => { dbp = null; throw e; });
  return dbp;
}

/** Run one transaction; `body` returns the request whose result is wanted (or nothing). */
async function run<T>(mode: IDBTransactionMode, body: (os: IDBObjectStore, done: (v: T) => void) => void): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    let out: T;
    const tx = db.transaction(STORE, mode);
    body(tx.objectStore(STORE), (v) => { out = v; });
    tx.oncomplete = () => resolve(out);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('the write was dropped'));
  });
}

export const idbPut = (key: string, env: SaveEnvelope) => run<void>('readwrite', (os) => { os.put(env, key); });
export const idbGet = (key: string) => run<SaveEnvelope | null>('readonly', (os, done) => { const r = os.get(key); r.onsuccess = () => done((r.result as SaveEnvelope) ?? null); });
export const idbDelete = (key: string) => run<void>('readwrite', (os) => { os.delete(key); });

/**
 * Write a save only if what's stored is still the one we last read or wrote (its rev). False: another tab has
 * saved this career since, and nothing was written.
 */
export const idbPutIf = (key: string, env: SaveEnvelope, expected: string | undefined | null) => run<boolean>('readwrite', (os, done) => {
  const r = os.get(key);
  r.onsuccess = () => {
    const there = r.result as SaveEnvelope | undefined;
    if (there && there.rev !== (expected ?? undefined)) { done(false); return; }
    os.put(env, key); done(true);
  };
});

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
  let env: SaveEnvelope;
  try { env = JSON.parse(text) as SaveEnvelope; } catch { throw new SaveError('damaged', 'It isn’t a Workshop save file.'); }
  return migrate(env);
}

/* ---------------- several careers on one device ---------------- */

/** One career kept in this browser: its save lives under `career:<id>`. */
export interface CareerMeta { id: string; name: string; seed: string; day: number; cash: number; savedAt: string }
export interface CareerIndex { current: string; list: CareerMeta[] }

export const careerKey = (id: string) => `career:${id}`;
export const getIndex = () => run<CareerIndex | null>('readonly', (os, done) => { const r = os.get('careers'); r.onsuccess = () => done((r.result as CareerIndex) ?? null); });
/** Change the list of careers as it stands on disk now, so careers added in another tab aren't dropped from it. */
export const updateIndex = (change: (ix: CareerIndex) => CareerIndex) => run<CareerIndex>('readwrite', (os, done) => {
  const r = os.get('careers');
  r.onsuccess = () => {
    const was = r.result as CareerIndex | undefined;
    const next = change({ current: was?.current ?? '', list: Array.isArray(was?.list) ? was!.list : [] });
    os.put(next, 'careers'); done(next);
  };
});

/* ---------------- the last moment ---------------- */

/** As the page closes there may be no time for the database: the game is also left in localStorage, written at once. */
const lastKey = (id: string) => `workshop:last:${id}`;
export function leaveLast(id: string, env: SaveEnvelope, base: string | undefined | null) {
  try { localStorage.setItem(lastKey(id), JSON.stringify({ base: base ?? null, env })); } catch { /* full, or no storage */ }
}
export function clearLast(id: string) { try { localStorage.removeItem(lastKey(id)); } catch { /* no storage */ } }

/** A career's save: the one in the database, or the one left at closing if that follows straight on from it. */
export async function readCareer(id: string): Promise<SaveEnvelope | null> {
  const env = await idbGet(careerKey(id));
  let last: { base: string | null; env: SaveEnvelope } | null = null;
  try { last = JSON.parse(localStorage.getItem(lastKey(id)) ?? 'null'); } catch { /* unreadable: the database copy stands */ }
  if (!last?.env?.game) return env;
  if (env && (env.rev ?? null) !== last.base) { clearLast(id); return env; }   // it was written after all, or something newer was
  try { migrate(structuredClone(last.env)); } catch { return env; }
  await idbPut(careerKey(id), last.env);
  clearLast(id);
  return last.env;
}
export const newCareerId = () => `c${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
export const metaOf = (id: string, name: string, g: GameState): CareerMeta => ({ id, name, seed: g.seed, day: g.day, cash: Math.round(g.cash), savedAt: new Date().toISOString() });

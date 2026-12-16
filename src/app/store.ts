/**
 * app/store — orchestration: holds the game state, runs actions on a cloned draft, autosaves,
 * and exposes a tiny subscribe API (useSyncExternalStore). The only place UI touches game/sim.
 */
import { useSyncExternalStore } from 'react';
import * as G from '../game/state';
import { ensureGeom, needsGeom } from './geom';
import type { GameState } from '../game/state';
import { toolZ, type MachineCommand, type SimEvent } from '../sim/lathe';
import type { Workpiece } from '../sim/workpiece';
import { millDemo } from '../game/demo';
import { careerKey, envelope, exportBlob, getIndex, idbDelete, idbGet, idbPut, importFile, metaOf, migrate, newCareerId, putIndex, requestPersistence, type CareerMeta } from '../persistence/save';
import { audio } from '../audio/cutting';

export type Screen = 'shop' | 'lathe' | 'mill' | 'jobs' | 'market' | 'binder' | 'ledger' | 'log' | 'settings';

export interface CutAnim { before: Workpiece; after: Workpiece; zFrom: number; zTo: number; t0: number; dur: number; op: string }

export interface UIState {
  screen: Screen;
  binderPage: string | null;
  toast: { text: string; kind: 'info' | 'warn' | 'bad' | 'good'; id: number } | null;
  captions: { text: string; id: number; kind: string }[];
  modal: { kind: 'report'; jobId: string } | { kind: 'note'; id: string } | { kind: 'deliver'; jobId: string } | { kind: 'job'; jobId: string } | { kind: 'text'; title: string; body: string } | null;
  latheTab: 'setup' | 'machine' | 'measure' | 'restore' | 'gear';
  view: '2d' | '3d';
  measureS: number;
  anim: CutAnim | null;
  live: import('../sim/manual').FrameReport | null;
  showAssists: boolean;
  /** phone: how far the controls sheet is pulled up */
  sheet: 'min' | 'half' | 'full';
  muted: boolean;
  units: 'metric' | 'imperial';
  lastSaved: string | null;
  persisted: boolean | null;
  /** a demo shop (?demo=mill): never saved, so the career in storage is untouched */
  demo: string | null;
}

interface Root { game: GameState; ui: UIState }

let root: Root = {
  game: G.newGame(),
  ui: {
    screen: 'shop', binderPage: null, toast: null, captions: [], modal: null, latheTab: 'setup', view: '2d', measureS: 8,
    anim: null, live: null, showAssists: false, sheet: 'half', muted: (() => { try { return localStorage.getItem('workshop:muted') === '1'; } catch { return false; } })(), units: 'metric', lastSaved: null, persisted: null, demo: null,
  },
};
const listeners = new Set<() => void>();
let seq = 1;

function emit() { for (const l of listeners) l(); }
export function subscribe(l: () => void) { listeners.add(l); return () => listeners.delete(l); }
export const getRoot = () => root;
export function useRoot<T>(sel: (r: Root) => T): T {
  return useSyncExternalStore(subscribe, () => sel(root));
}
export const useGame = () => useRoot((r) => r.game);
export const useUI = () => useRoot((r) => r.ui);

export function setUI(patch: Partial<UIState>) {
  root = { ...root, ui: { ...root.ui, ...patch } };
  emit();
}

export function toast(text: string, kind: 'info' | 'warn' | 'bad' | 'good' = 'info') {
  setUI({ toast: { text, kind, id: seq++ } });
}
export function caption(text: string, kind = 'info') {
  if (root.ui.captions[0]?.text === text) return; // same sound still going: don't stack it
  const caps = [{ text, id: seq++, kind }, ...root.ui.captions].slice(0, 6);
  setUI({ captions: caps });
}

/** Run a game action on a draft copy of the state. */
export function act<T>(fn: (g: GameState) => T): T {
  const draft = structuredClone(root.game);
  const out = fn(draft);
  root = { ...root, game: draft };
  emit();
  scheduleSave();
  if (typeof out === 'string' && out) toast(out, 'warn');
  return out;
}

/**
 * A small, frequent change in place (a handwheel being turned on a side project): no copy of the whole
 * game per event, just a new top-level reference so the screen updates, and a save soon after.
 */
export function nudge(fn: (g: GameState) => void) {
  fn(root.game);
  root = { ...root, game: { ...root.game } };
  emit();
  scheduleSave();
}

/* ---------------- lathe commands with animation, audio and captions ---------------- */

export function lathe(cmd: MachineCommand) {
  const before = root.game.lathe.sim?.wp ? structuredClone(root.game.lathe.sim.wp) : null;
  const zBefore = root.game.lathe.sim ? toolZOf(root.game) : 0;
  const out = act((g) => G.latheCmd(g, cmd));
  handleEvents(out.events, before, zBefore);
  return out;
}

const toolZOf = (g: GameState) => toolZ(g.lathe.sim!);

function handleEvents(events: SimEvent[], before: Workpiece | null, zBefore: number) {
  for (const e of events) {
    switch (e.type) {
      case 'cut': {
        const s = e.summary;
        const after = root.game.lathe.sim?.wp;
        const dur = Math.min(2200, Math.max(500, s.timeS * 12));
        if (before && after && (s.op === 'turn' || s.op === 'bore')) {
          setUI({ anim: { before, after: structuredClone(after), zFrom: zBefore, zTo: toolZOf(root.game), t0: performance.now(), dur, op: s.op } });
        }
        if (!root.ui.muted) audio.cut(s, dur);
        const sound = s.chatter ? (s.chatterHz > 0 ? `♪ chatter (~${Math.round(s.chatterHz)} Hz)` : '♪ chatter') : s.rub ? '♪ rubbing squeal' : s.stall ? '♪ motor labouring' : '♪ clean cut';
        const extra = [
          s.op === 'turn' || s.op === 'bore' ? `depth ${s.apMax.toFixed(2)} mm` : s.op,
          s.vc ? `${s.vc.toFixed(0)} m/min` : '',
          `${s.chip} chips`,
          s.ra ? `Ra≈${s.ra.toFixed(1)} µm` : '',
          s.bue ? 'built-up edge' : '',
          s.soften ? 'tool edge overheated' : '',
          s.workHardened ? 'surface glazed (work-hardened)' : '',
        ].filter(Boolean).join(' · ');
        caption(`${sound} — ${extra}`, s.chatter || s.rub || s.stall || s.soften ? 'warn' : 'info');
        break;
      }
      case 'touch': caption(e.axis === 'x' ? '♪ tick — the tool just marks the work (touched off)' : '♪ tick — tool kisses the end face', 'info'); if (!root.ui.muted) audio.tick(); break;
      case 'crash': toast(e.message, 'bad'); caption(`✕ ${e.message}`, 'bad'); break;
      case 'warn': toast(e.message, 'warn'); break;
      case 'info': caption(e.message, 'info'); break;
      case 'parted': toast(`Parted off: ${e.piece.zEnd.toFixed(1)} mm piece — it’s in your parts tray.`, 'good'); break;
    }
  }
}

export function spindle(on: boolean, rpm?: number) {
  const s = root.game.lathe.sim; if (!s) return;
  lathe({ kind: 'spindle', on, rpm: rpm ?? s.rpm });
  if (!root.ui.muted) { if (on) audio.motorOn(rpm ?? s.rpm); else audio.motorOff(); }
}

/* ---------------- persistence ---------------- */

let saveTimer: ReturnType<typeof setTimeout> | null = null;
/** The career being played, and the careers kept on this device (Settings). */
let current: CareerMeta | null = null;
let careers: CareerMeta[] = [];
const careerListeners = new Set<() => void>();
let careerSnap: { current: string | null; list: CareerMeta[] } = { current: null, list: [] };
const subscribeCareers = (f: () => void) => { careerListeners.add(f); return () => { careerListeners.delete(f); }; };
export const useCareers = () => useSyncExternalStore(subscribeCareers, () => careerSnap);
const careersChanged = () => { careerSnap = { current: current?.id ?? null, list: careers }; for (const f of careerListeners) f(); };

async function writeCurrent() {
  if (root.ui.demo || !current) return;
  current = { ...metaOf(current.id, current.name, root.game) };
  careers = [current, ...careers.filter((c) => c.id !== current!.id)];
  await idbPut(careerKey(current.id), envelope(root.game));
  await putIndex({ current: current.id, list: careers });
  careersChanged();
}

function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  if (root.ui.demo) return;
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    if (root.ui.demo) return;
    try {
      await writeCurrent();
      setUI({ lastSaved: G.clock(root.game) });
    } catch { /* storage unavailable (private mode / sandbox): keep playing */ }
  }, 700);
}
/** Write now (before switching careers, say), not in 700 ms. */
async function flushSave() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  try { await writeCurrent(); } catch { /* no storage */ }
}

/** Sound on or off, remembered on this device. */
export function setMuted(m: boolean) {
  try { localStorage.setItem('workshop:muted', m ? '1' : '0'); } catch { /* no storage */ }
  if (m) audio.motorOff();
  setUI({ muted: m });
}

/** The demos you can open by link: ?demo=mill. */
const DEMOS: Record<string, () => GameState> = { mill: millDemo };
const demoParam = () => { try { return new URLSearchParams(location.search).get('demo'); } catch { return null; } };

const nextName = () => {
  for (let n = careers.length + 1; ; n++) { const name = `Career ${n}`; if (!careers.some((c) => c.name === name)) return name; }
};

export async function boot() {
  try {
    const ix = await getIndex();
    if (ix?.list.length) { careers = ix.list; current = ix.list.find((c) => c.id === ix.current) ?? ix.list[0]; }
    else {
      // the first time with careers: the old single save (if there is one) becomes Career 1
      const old = await idbGet('auto');
      const g = old?.game ? migrate(old).game : root.game;
      current = metaOf(newCareerId(), 'Career 1', g);
      careers = [current];
      root = { ...root, game: g };
      await idbPut(careerKey(current.id), envelope(g));
      await putIndex({ current: current.id, list: careers });
    }
  } catch { /* no storage: play without saving */ }
  const d = demoParam();
  if (d && DEMOS[d]) {
    root = { ...root, game: DEMOS[d](), ui: { ...root.ui, demo: d, screen: d === 'mill' ? 'mill' : 'shop' } };
    emit(); careersChanged();
    return;
  }
  try {
    if (current) { const env = await idbGet(careerKey(current.id)); if (env?.game) root = { ...root, game: migrate(env).game }; }
  } catch { /* no storage */ }
  emit(); careersChanged();
  const p = await requestPersistence();
  setUI({ persisted: p });
  if (needsGeom(root.game)) void ensureGeom().then(() => afterGeom());
}

/** The geometry library arrived: anything waiting on it can be filled in now. */
export function afterGeom() {
  if (root.game.lathe.sim?.four?.raysStale) act((g) => { G.refreshFourRays(g); });
}

/** Leave a demo for the career in storage (a reload without ?demo). */
export function leaveDemo() {
  const u = new URL(location.href); u.searchParams.delete('demo');
  location.assign(u.toString());
}

/** Play this game as the current career (it's saved under that career from now on). */
function play(g: GameState, meta: CareerMeta) {
  // loading or starting a real career ends a demo: drop it from the address so a reload keeps the career
  if (root.ui.demo) { try { const u = new URL(location.href); u.searchParams.delete('demo'); history.replaceState(null, '', u.toString()); } catch { /* no history */ } }
  current = meta;
  careers = [meta, ...careers.filter((c) => c.id !== meta.id)];
  root = { ...root, game: g, ui: { ...root.ui, screen: 'shop', anim: null, demo: null } };
  emit(); careersChanged();
  // which career is current is written at once: a reload straight after a switch keeps it
  void flushSave();
  if (needsGeom(g)) void ensureGeom().then(() => afterGeom());
}

/** Replace the current career's game (kept under the same name). */
export function loadGame(g: GameState) {
  play(g, current ?? metaOf(newCareerId(), nextName(), g));
}

/** A new career kept alongside the others: its own lathe and market, from a new seed or one you were given. */
export async function newCareer(seed?: string, name?: string) {
  await flushSave();
  const g = G.newGame(seed?.trim() || undefined, { varied: true });
  play(g, metaOf(newCareerId(), name?.trim() || nextName(), g));
}

/** Start this career over: a new shop, under the same name. */
export async function startOver(seed?: string) {
  await flushSave();
  const g = G.newGame(seed?.trim() || undefined, { varied: true });
  play(g, current ? { ...current, seed: g.seed } : metaOf(newCareerId(), nextName(), g));
}

/** Switch to another career on this device. */
export async function switchCareer(id: string): Promise<string | null> {
  const meta = careers.find((c) => c.id === id); if (!meta) return 'No such career.';
  if (current?.id === id && !root.ui.demo) return null;
  await flushSave();
  try {
    const env = await idbGet(careerKey(id));
    if (!env?.game) return 'That career’s save is missing.';
    play(migrate(env).game, meta);
    return null;
  } catch (e) { return `Couldn’t open it: ${(e as Error).message}`; }
}

export async function renameCareer(id: string, name: string) {
  const n = name.trim(); if (!n) return;
  careers = careers.map((c) => (c.id === id ? { ...c, name: n } : c));
  if (current?.id === id) current = { ...current, name: n };
  try { await putIndex({ current: current?.id ?? id, list: careers }); } catch { /* no storage */ }
  careersChanged();
}

/** Delete a career that isn't being played. */
export async function deleteCareer(id: string): Promise<string | null> {
  if (current?.id === id && !root.ui.demo) return 'That’s the one you’re playing — switch to another first.';
  careers = careers.filter((c) => c.id !== id);
  try { await idbDelete(careerKey(id)); await putIndex({ current: current?.id ?? '', list: careers }); } catch { /* no storage */ }
  careersChanged();
  return null;
}

export async function exportSave(): Promise<Blob> { return exportBlob(envelope(root.game)); }
/** A backup file of any career on this device. */
export async function exportCareer(id: string): Promise<Blob | null> {
  if (current?.id === id && !root.ui.demo) return exportSave();
  const env = await idbGet(careerKey(id));
  return env ? exportBlob(env) : null;
}
/** Restore a backup file as a new career alongside the others, and play it. */
export async function importSave(file: Blob) {
  const env = await importFile(file);
  await flushSave();
  play(env.game, metaOf(newCareerId(), `${nextName()} (restored)`, env.game));
}
export const envelopeOf = () => envelope(root.game);

/** Live loop: the lathe sim was mutated in place — publish shallow copies so views re-render. */
export function liveCommit(patch?: Partial<UIState>) {
  const g = root.game;
  root = {
    game: { ...g, lathe: { ...g.lathe, sim: g.lathe.sim ? { ...g.lathe.sim } : null } },
    ui: patch ? { ...root.ui, ...patch } : root.ui,
  };
  emit();
}
export const liveSave = () => scheduleSave();

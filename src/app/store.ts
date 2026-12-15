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
import { envelope, exportBlob, idbGet, idbPut, importFile, migrate, requestPersistence } from '../persistence/save';
import { audio } from '../audio/cutting';

export type Screen = 'shop' | 'lathe' | 'mill' | 'jobs' | 'market' | 'binder' | 'ledger' | 'log';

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
    anim: null, live: null, showAssists: false, sheet: 'half', muted: false, units: 'metric', lastSaved: null, persisted: null, demo: null,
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
function scheduleSave() {
  if (saveTimer) clearTimeout(saveTimer);
  if (root.ui.demo) return;
  saveTimer = setTimeout(async () => {
    if (root.ui.demo) return;
    try {
      await idbPut('auto', envelope(root.game));
      setUI({ lastSaved: G.clock(root.game) });
    } catch { /* storage unavailable (private mode / sandbox): keep playing */ }
  }, 700);
}

/** The demos you can open by link: ?demo=mill. */
const DEMOS: Record<string, () => GameState> = { mill: millDemo };
const demoParam = () => { try { return new URLSearchParams(location.search).get('demo'); } catch { return null; } };

export async function boot() {
  const d = demoParam();
  if (d && DEMOS[d]) {
    root = { ...root, game: DEMOS[d](), ui: { ...root.ui, demo: d, screen: d === 'mill' ? 'mill' : 'shop' } };
    emit();
    return;
  }
  try {
    const env = await idbGet('auto');
    if (env?.game) { root = { ...root, game: migrate(env).game }; emit(); }
  } catch { /* no storage */ }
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

export function loadGame(g: GameState) {
  // loading or starting a real career ends a demo: drop it from the address so a reload keeps the career
  if (root.ui.demo) { try { const u = new URL(location.href); u.searchParams.delete('demo'); history.replaceState(null, '', u.toString()); } catch { /* no history */ } }
  root = { ...root, game: g, ui: { ...root.ui, screen: 'shop', anim: null, demo: null } };
  emit();
  scheduleSave();
  if (needsGeom(g)) void ensureGeom().then(() => afterGeom());
}

/** A new career: a lathe and market of its own, rolled from a new seed — or from a seed you were given. */
export function newCareer(seed?: string) {
  loadGame(G.newGame(seed?.trim() || undefined, { varied: true }));
}

export async function exportSave(): Promise<Blob> { return exportBlob(envelope(root.game)); }
export async function importSave(file: Blob) { const env = await importFile(file); loadGame(env.game); }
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

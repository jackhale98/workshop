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
import { holdText, noticeSteps, stepBefore, whatChanged, type ShopStep } from '../game/accuracy';
import { millDemo } from '../game/demo';
import { freeShop } from '../game/freeplay';
import { KINDS, type DesignKind } from '../game/design';
import {
  careerKey, clearLast, envelope, exportBlob, getIndex, idbDelete, idbGet, idbPut, idbPutIf, importFile, leaveLast, metaOf, migrate, newCareerId, readCareer,
  requestPersistence, SaveError, updateIndex, type CareerMeta, type SaveEnvelope,
} from '../persistence/save';
import { audio } from '../audio/cutting';

export type Screen = 'shop' | 'lathe' | 'mill' | 'bench' | 'jobs' | 'market' | 'binder' | 'ledger' | 'log' | 'settings';

export interface CutAnim { before: Workpiece; after: Workpiece; zFrom: number; zTo: number; t0: number; dur: number; op: string; /** the chips' colour, and the depth of cut */ chip?: string; depth?: number }

export interface UIState {
  screen: Screen;
  binderPage: string | null;
  toast: { text: string; kind: 'info' | 'warn' | 'bad' | 'good'; id: number; action?: { label: string; run: () => void } } | null;
  captions: { text: string; id: number; kind: string }[];
  modal: { kind: 'landed'; key: string; back?: boolean } | { kind: 'runs' } | { kind: 'report'; jobId: string } | { kind: 'note'; id: string } | { kind: 'deliver'; jobId: string } | { kind: 'job'; jobId: string } | { kind: 'text'; title: string; body: string } | { kind: 'inhand' }
    | { kind: 'confirm'; title: string; body: string; yes: string; no: string; danger?: boolean; run: () => void; /** the job card to go back to on 'no' */ jobId?: string } | null;
  /** the day's summary is waiting (it opens once nothing else is) */
  morning: boolean;
  latheTab: 'setup' | 'machine' | 'measure' | 'restore' | 'gear';
  view: '2d' | '3d';
  measureS: number;
  /** the seized lathe: how far round the chuck (degrees) or along the bed the carriage (mm) is rocked just now */
  rocked: number;
  /** Measure: the part from the tray being measured (blank: the work in the chuck) */
  measurePart: string;
  /** the job in hand at the lathe, when there are several (blank: whichever suits the bar) */
  jobInHand: string;
  /** the bench: which section, which ready drawing is open, and the tool on the drawing board */
  bench: { sec: 'ready' | 'own' | 'mine' | 'grinder'; open: string; draft: DraftTool };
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
  /** the career in storage couldn't be opened: nothing is played or saved until the player chooses what to do */
  broken: BrokenSave | null;
  /** how saving is going: 'elsewhere' = this career has been saved from another tab since, so this tab has stopped */
  saving: 'ok' | 'off' | 'failed' | 'elsewhere';
}
/** a tool being thought about: nothing's drawn up yet */
export interface DraftTool { kind: DesignKind; p: Record<string, number>; mat: string; /** the job it's for */ job: string }
export interface BrokenSave { id: string; name: string; kind: 'newer' | 'damaged' | 'missing'; message: string }

interface Root { game: GameState; ui: UIState }

let root: Root = {
  game: G.newGame(),
  ui: {
    screen: 'shop', binderPage: null, toast: null, captions: [], modal: null, morning: false, latheTab: 'setup', view: '2d', measureS: 8, measurePart: '', jobInHand: '',
    bench: { sec: 'ready', open: '', draft: { kind: 'bar', p: { ...KINDS.bar.start }, mat: 'steel-1018', job: '' } },
    rocked: 0, anim: null, live: null, showAssists: false, sheet: 'half', muted: (() => { try { return localStorage.getItem('workshop:muted') === '1'; } catch { return false; } })(), units: 'metric', lastSaved: null, persisted: null, demo: null, broken: null, saving: 'ok',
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

export function toast(text: string, kind: 'info' | 'warn' | 'bad' | 'good' = 'info', action?: { label: string; run: () => void }) {
  setUI({ toast: { text, kind, id: seq++, action } });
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
  const step = look(draft);
  root = { ...root, game: draft };
  emit();
  scheduleSave();
  clockMoved();
  if (typeof out === 'string' && out) toast(out, 'warn');
  if (step) landed(step);
  return out;
}

/** Anything new in the shop goes in its record (game/accuracy). The record is a nicety: it never stops the game. */
function look(g: GameState) { try { return noticeSteps(g); } catch { return null; } }
/** A game just opened, with its record brought up to date. */
const adopt = (g: GameState) => { look(g); return g; };

/** Something new is in, and it's changed what the shop can do: the same test piece, before and after. Something bought gets a line instead. */
function landed(step: ShopStep) {
  const before = stepBefore(root.game, step.key); if (!before) return;
  const { proof, work } = whatChanged(before, step);
  if (step.kind !== 'bought') { if ((proof.length || work.length) && !root.ui.modal) setUI({ modal: { kind: 'landed', key: step.key } }); return; }
  const w = work[0]; if (w) toast(`${step.label}. ${w.h.name}: ${holdText(w.h, w.to)}${w.from == null ? '' : `, was ${holdText(w.h, w.from)}`}.`, 'good');
}

/** The clock as last seen, whatever moved it: closing time and the morning after are noticed here. */
let seen = { day: 1, minute: 0 };
const LATE = G.MAX_MINUTES - 30;
const sawClock = () => { seen = { day: root.game.day, minute: root.game.minute }; };
function clockMoved() {
  const { day, minute } = root.game, was = seen;
  if (day === was.day && minute === was.minute) return;
  sawClock();
  if (day !== was.day) { audio.silence(); if (root.game.lastDay) setUI({ morning: true, live: null }); }
  else if (was.minute < LATE && minute >= LATE) toast('Half past seven. The shop locks up at eight; anything unfinished waits till morning.', 'warn');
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
  clockMoved();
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
          setUI({ anim: { before, after: structuredClone(after), zFrom: zBefore, zTo: toolZOf(root.game), t0: performance.now(), dur, op: s.op, chip: s.chipHex, depth: s.apMax } });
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
  // stopping is always heard: the hum mustn't outlive the spindle because the sound was off when it stopped
  if (!on) audio.motorOff(); else if (!root.ui.muted) audio.motorOn(rpm ?? s.rpm);
}

/* ---------------- persistence ---------------- */

let saveTimer: ReturnType<typeof setTimeout> | null = null;
/** When the first unsaved change was made (null: everything's saved). */
let dirtySince: number | null = null;
/** The career being played, and the careers kept on this device (Settings). */
let current: CareerMeta | null = null;
let careers: CareerMeta[] = [];
/** The mark on the save this tab last read or wrote: if storage holds another, someone else has saved since. */
let rev: string | undefined;
const careerListeners = new Set<() => void>();
let careerSnap: { current: string | null; list: CareerMeta[] } = { current: null, list: [] };
const subscribeCareers = (f: () => void) => { careerListeners.add(f); return () => { careerListeners.delete(f); }; };
export const useCareers = () => useSyncExternalStore(subscribeCareers, () => careerSnap);
const careersChanged = () => { careerSnap = { current: current?.id ?? null, list: careers }; for (const f of careerListeners) f(); };

/** The list as it is on disk, with this career's line put at the top (or another change made to it). */
async function saveIndex(change: (list: CareerMeta[]) => CareerMeta[] = (l) => l) {
  const ix = await updateIndex((was) => {
    const list = change(was.list);
    return { current: current?.id ?? was.current, list: current ? [current, ...list.filter((c) => c.id !== current!.id)] : list };
  });
  careers = ix.list;
  careersChanged();
}

/** Whether this tab may write: not a demo, not a career that wouldn't open, not one being played elsewhere. */
const canSave = () => !root.ui.demo && !root.ui.broken && !!current && root.ui.saving !== 'elsewhere';

/** Writes go one at a time: each has to see the mark the last one left. */
let writing: Promise<void> = Promise.resolve();
function writeCurrent(): Promise<void> {
  const next = writing.then(async () => {
    if (!canSave()) return;
    const since = dirtySince;
    dirtySince = null;
    const env = envelope(root.game);
    const meta = metaOf(current!.id, current!.name, root.game);
    try {
      if (!(await idbPutIf(careerKey(meta.id), env, rev))) { setUI({ saving: 'elsewhere' }); return; }
      if (current?.id !== meta.id) return;
      rev = env.rev;
      clearLast(meta.id);
      current = { ...meta, name: current.name };
      await saveIndex();
      setUI({ lastSaved: G.clock(root.game), saving: 'ok' });
    } catch (e) {
      dirtySince ??= since ?? performance.now();
      if (root.ui.saving === 'ok') setUI({ saving: typeof indexedDB === 'undefined' ? 'off' : 'failed' });
      throw e;
    }
  });
  writing = next.catch(() => { /* reported in ui.saving; the next change tries again */ });
  return next;
}

const SAVE_QUIET = 700, SAVE_LONGEST = 3000;
/** Save once things have been quiet for a moment, and every few seconds while they aren't (a long feed). */
function scheduleSave() {
  if (!canSave()) return;
  const now = performance.now();
  dirtySince ??= now;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { saveTimer = null; void writeCurrent().catch(() => { /* reported */ }); }, Math.max(0, Math.min(SAVE_QUIET, dirtySince + SAVE_LONGEST - now)));
}
/** Write now (before switching careers, say), not in 700 ms. */
async function flushSave() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  try { await writeCurrent(); } catch { /* reported */ }
}

/** The page is going away or into the background: leave the game where it can't be lost, then save as usual. */
function saveOnLeaving() {
  if (dirtySince == null || !canSave()) return;
  leaveLast(current!.id, envelope(root.game), rev);
  void flushSave();
}
/** Back in view: if another tab has played on meanwhile and this one has nothing unsaved, carry on from there. */
async function onReturn() {
  if (dirtySince != null || !canSave()) return;
  try {
    const there = await idbGet(careerKey(current!.id));
    if (dirtySince != null || !there || there.rev === rev) return;
    if ((await takeLatest()) == null) toast('Picked up where your other tab left off.', 'info');
  } catch { /* the next save will say if something's wrong */ }
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveOnLeaving(); else void onReturn(); });
  window.addEventListener('pagehide', saveOnLeaving);
}

/** Sound on or off, remembered on this device. */
export function setMuted(m: boolean) {
  try { localStorage.setItem('workshop:muted', m ? '1' : '0'); } catch { /* no storage */ }
  setUI({ muted: m });
  const sim = root.game.lathe.sim;
  if (m) audio.silence(); else if (sim?.spindleOn && root.ui.screen === 'lathe') audio.motorOn(sim.rpm);
}

/** The demos you can open by link: ?demo=mill. */
const DEMOS: Record<string, () => GameState> = { mill: millDemo };
const demoParam = () => { try { return new URLSearchParams(location.search).get('demo'); } catch { return null; } };

const nextName = () => {
  for (let n = careers.length + 1; ; n++) { const name = `Career ${n}`; if (!careers.some((c) => c.name === name)) return name; }
};

/** Read a career and make it playable, or say why it can't be. */
async function openCareer(meta: CareerMeta): Promise<{ env: SaveEnvelope } | { broken: BrokenSave }> {
  const env = await readCareer(meta.id);
  if (!env) return { broken: { id: meta.id, name: meta.name, kind: 'missing', message: 'Its save isn’t in this browser any more.' } };
  try { return { env: migrate(env) }; } catch (e) {
    return { broken: { id: meta.id, name: meta.name, kind: e instanceof SaveError ? e.kind : 'damaged', message: (e as Error).message } };
  }
}

export async function boot() {
  let broken: BrokenSave | null = null;
  try {
    const ix = await getIndex();
    if (ix) {
      careers = Array.isArray(ix.list) ? ix.list : [];
      current = careers.find((c) => c.id === ix.current) ?? careers[0] ?? null;
    }
    const d = demoParam();
    if (d && DEMOS[d]) {
      root = { ...root, game: adopt(DEMOS[d]()), ui: { ...root.ui, demo: d, screen: d === 'mill' ? 'mill' : 'shop' } };
      sawClock();
      emit(); careersChanged();
      return;
    }
    if (current) {
      const r = await openCareer(current);
      if ('env' in r) { root = { ...root, game: adopt(r.env.game) }; rev = r.env.rev; } else broken = r.broken;
    } else {
      // no careers yet: the old single save, from before there were several (if there is one), becomes Career 1
      const old = ix ? null : await idbGet('auto');
      current = metaOf(newCareerId(), 'Career 1', root.game);
      if (old) {
        try { root = { ...root, game: adopt(migrate(old).game) }; } catch (e) {
          await idbPut(careerKey(current.id), old);
          broken = { id: current.id, name: 'Career 1', kind: e instanceof SaveError ? e.kind : 'damaged', message: (e as Error).message };
        }
      }
      if (!broken) { const env = envelope(root.game); await idbPut(careerKey(current.id), env); rev = env.rev; current = metaOf(current.id, current.name, root.game); }
      await saveIndex();
    }
  } catch { root = { ...root, ui: { ...root.ui, saving: 'off' } }; /* no storage here (private mode, a sandbox): play without saving, and say so */ }
  if (broken) root = { ...root, ui: { ...root.ui, broken } };
  sawClock();
  emit(); careersChanged();
  if (broken) return;
  const p = await requestPersistence();
  setUI({ persisted: p });
  if (needsGeom(root.game)) void ensureGeom().then(() => afterGeom());
}

/** Another tab has saved this career since: pick up from there, dropping what this tab did after it. */
export async function takeLatest(): Promise<string | null> {
  if (!current) return null;
  try {
    const r = await openCareer(current);
    if ('broken' in r) return r.broken.message;
    rev = r.env.rev; dirtySince = null;
    root = { ...root, game: adopt(r.env.game), ui: { ...root.ui, saving: 'ok', anim: null, modal: null, morning: false, live: null } };
    sawClock();
    emit();
    return null;
  } catch (e) { return (e as Error).message; }
}
/** …or keep both: this tab's game carries on as a career of its own. */
export function keepAsNew() {
  if (!current) return;
  play(root.game, metaOf(newCareerId(), `${current.name} (other tab)`, root.game));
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

/** Play this game as the current career (it's saved under that career from now on). `from`: the mark on the save it came from. */
function play(g: GameState, meta: CareerMeta, from?: string) {
  // loading or starting a real career ends a demo: drop it from the address so a reload keeps the career
  if (root.ui.demo) { try { const u = new URL(location.href); u.searchParams.delete('demo'); history.replaceState(null, '', u.toString()); } catch { /* no history */ } }
  current = meta; rev = from;
  careers = [meta, ...careers.filter((c) => c.id !== meta.id)];
  root = { ...root, game: adopt(g), ui: { ...root.ui, screen: 'shop', anim: null, live: null, modal: null, morning: false, measurePart: '', demo: null, broken: null, saving: root.ui.saving === 'off' ? 'off' : 'ok' } };
  dirtySince = performance.now();
  sawClock();
  emit(); careersChanged();
  // which career is current is written at once: a reload straight after a switch keeps it
  void flushSave();
  if (needsGeom(g)) void ensureGeom().then(() => afterGeom());
}

/** A new career kept alongside the others: its own lathe and market, from a new seed or one you were given. */
export async function newCareer(seed?: string, name?: string) {
  await flushSave();
  const g = G.newGame(seed?.trim() || undefined, { varied: true });
  play(g, metaOf(newCareerId(), name?.trim() || nextName(), g));
}

/** A shop with everything in it, no rent and nobody waiting: kept alongside the careers like any other. */
export async function newFreeShop() {
  await flushSave();
  const g = freeShop();
  const n = careers.filter((c) => /^Free shop/.test(c.name)).length;
  play(g, metaOf(newCareerId(), n ? `Free shop ${n + 1}` : 'Free shop', g));
}

/** Start this career over: a new shop, under the same name. */
export async function startOver(seed?: string) {
  await flushSave();
  const g = G.newGame(seed?.trim() || undefined, { varied: true });
  play(g, current ? { ...current, seed: g.seed } : metaOf(newCareerId(), nextName(), g), rev);
}

/** Switch to another career on this device. */
export async function switchCareer(id: string): Promise<string | null> {
  const meta = careers.find((c) => c.id === id); if (!meta) return 'No such career.';
  if (current?.id === id && !root.ui.demo && !root.ui.broken) return null;
  await flushSave();
  try {
    const r = await openCareer(meta);
    if ('broken' in r) return `Couldn’t open ${meta.name}. ${r.broken.message} It hasn’t been changed.`;
    play(r.env.game, meta, r.env.rev);
    return null;
  } catch (e) { return `Couldn’t open it: ${(e as Error).message}`; }
}

export async function renameCareer(id: string, name: string) {
  const n = name.trim(); if (!n) return;
  const named = (l: CareerMeta[]) => l.map((c) => (c.id === id ? { ...c, name: n } : c));
  careers = named(careers);
  if (current?.id === id) current = { ...current, name: n };
  careersChanged();
  try { await saveIndex(named); } catch { /* no storage */ }
}

/** Delete a career that isn't being played. */
export async function deleteCareer(id: string): Promise<string | null> {
  if (current?.id === id && !root.ui.demo) return 'That’s the one you’re playing — switch to another first.';
  const without = (l: CareerMeta[]) => l.filter((c) => c.id !== id);
  careers = without(careers);
  if (current?.id === id) { current = careers[0] ?? null; rev = undefined; }   // from the demo: the career underneath
  careersChanged();
  try { await idbDelete(careerKey(id)); clearLast(id); await saveIndex(without); } catch { /* no storage */ }
  return null;
}

export async function exportSave(): Promise<Blob> { return exportBlob(envelope(root.game)); }
/** A backup file of any career on this device. */
export async function exportCareer(id: string): Promise<Blob | null> {
  if (current?.id === id && !root.ui.demo && !root.ui.broken) return exportSave();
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
  clockMoved();
}
export const liveSave = () => scheduleSave();

/** Go to the bench: a section, with a ready drawing open or a tool on the board. */
export function openBench(patch: Partial<UIState['bench']>) {
  setUI({ modal: null, morning: false, screen: 'bench', bench: { ...root.ui.bench, ...patch } });
}

import { describe, expect, it } from 'vitest';
import { envelope, exportBlob, importFile, migrate, SaveError } from '../src/persistence/save';
import * as G from '../src/game/state';
import { newGame, SAVE_VERSION } from '../src/game/state';

describe('persistence contract', () => {
  it('export (.workshop gzip) → import round-trips the game exactly', async () => {
    const g = newGame('persist');
    const blob = await exportBlob(envelope(g));
    const head = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
    expect([head[0], head[1]]).toEqual([0x1f, 0x8b]);
    const env = await importFile(blob);
    expect(JSON.stringify(env.game)).toEqual(JSON.stringify(g));
  });
  it('current-version saves pass through the migration runner unchanged', () => {
    const g = newGame('mig');
    const env = migrate(envelope(g));
    expect(env.saveVersion).toBe(SAVE_VERSION);
  });
  it('v1 saves migrate forward (lathe gains live/tailstock/stop state)', () => {
    const g: any = newGame('old');
    g.version = 1;
    g.lathe.sim = { x: {}, wear: {} };
    const env = migrate({ saveVersion: 1, contentVersions: { core: 1 }, savedAt: '', game: g });
    expect(env.saveVersion).toBe(SAVE_VERSION);
    expect((env.game.lathe.sim as any).tail).toEqual({ drill: null, tip: 200, centre: null });
    expect((env.game.lathe.sim as any).stopZ).toBeNull();
  });
  it('v4 saves gain threading: gears, half-nut, top-slide swing, the 60° tool and the ½ in bar', () => {
    const g: any = newGame('v4');
    delete g.lathe.sim.thread; delete g.lathe.sim.compoundDeg; delete g.lathe.sim.wear['hss-thread60'];
    g.tools = g.tools.filter((t: string) => t !== 'hss-thread60');
    g.stock = g.stock.filter((s: any) => s.id !== 'stk-steel-half');
    delete g.lathe.tailLocked;
    const env = migrate({ saveVersion: 4, contentVersions: { core: 1 }, savedAt: '', game: g });
    const sim = env.game.lathe.sim!;
    expect(sim.thread).toEqual({ tpi: null, rev: 0, ls: 0, halfNut: 'open', phase: 0 });
    expect(sim.compoundDeg).toBe(0);
    expect(env.game.tools).toContain('hss-thread60');
    expect(env.game.stock.some((s) => s.dia === 12.7)).toBe(true);
    expect(env.game.lathe.tailLocked).toBe(false);
  });
  it('v6 saves gain the tailstock: a zero tailstock contribution on every surface, its offset, whether it locks', () => {
    const g: any = newGame('v6');
    G.freeLathe(g);
    G.chuckStock(g, 'stk-steel-2', 40);
    const wp = g.lathe.sim.wp;
    for (const surf of [wp.outer, wp.inner]) delete surf.contrib.tailstock;
    delete g.lathe.sim.cond.tailOff; delete g.lathe.sim.cond.tailLocks; delete g.lathe.sim.tail.centre;
    g.lathe.tailLocked = true;
    const env = migrate({ saveVersion: 6, contentVersions: { core: 1 }, savedAt: '', game: g });
    const sim = env.game.lathe.sim!;
    expect(sim.wp!.outer.contrib.tailstock).toHaveLength(sim.wp!.outer.contrib.backlash.length);
    expect(sim.wp!.outer.contrib.tailstock.every((v) => v === 0)).toBe(true);
    expect(sim.cond.tailOff).toBeCloseTo(0.11);
    expect(sim.cond.tailLocks).toBe(true);
    expect(sim.tail.centre).toBeNull();
  });
  it('rejects files that are not saves', async () => {
    await expect(importFile(new Blob(['{"hello":1}']))).rejects.toThrow();
    await expect(importFile(new Blob(['not json at all']))).rejects.toThrow(/isn’t a Workshop save/);
  });
  it('a save from a newer version is refused, not relabelled as this one', () => {
    const env = { ...envelope(newGame('future')), saveVersion: SAVE_VERSION + 1 };
    expect(() => migrate(env)).toThrow(SaveError);
    try { migrate(env); } catch (e) { expect((e as SaveError).kind).toBe('newer'); }
  });
  it('a save with a part missing or wrong is refused as damaged', () => {
    for (const spoil of [(g: any) => delete g.instruments, (g: any) => { g.cash = null; }, (g: any) => { g.jobs = [{}]; }, (g: any) => { g.lathe.sim = {}; }, (g: any) => { g.stock[0].length = null; }]) {
      const env = structuredClone(envelope(newGame('torn')));
      spoil(env.game);
      expect(() => migrate(env)).toThrow(/missing or wrong/);
    }
  });
});

describe('upgrading saves from the bracket opening', () => {
  it('a v2 save without a lathe gets the seized Southfield and the hinge-pin job', async () => {
    const { upgradeToLatheOpening } = await import('../src/game/state');
    const g: any = newGame('legacy');
    g.version = 2;
    g.lathe = { owned: false, seized: true, sim: null, nutInstalled: false, gibAdjusted: false, spindleSeconds: 0, nutFit: null };
    g.jobs = [{ id: 'key-bracket1', key: 'bracket1', kind: 'bracket', status: 'delivered' }];
    g.listings = [{ id: 'lst-lathe', kind: 'lathe' }];
    g.brackets = []; g.jigs = []; g.sample = null;
    g.stock.push({ id: 'stk-flat', materialId: 'steel-1018', shape: 'flat', dia: 0, length: 400, label: 'flat' });
    const env = migrate({ saveVersion: 2, contentVersions: { core: 1 }, savedAt: '', game: g });
    expect(env.game.lathe.owned && env.game.lathe.seized && !!env.game.lathe.sim).toBe(true);
    expect(env.game.jobs.some((j) => j.key === 'hingepin')).toBe(true);
    expect(env.game.jobs.some((j: any) => j.kind === 'bracket')).toBe(false);
    expect(env.game.listings.length).toBe(0);
    expect(env.game.stock.some((s) => s.shape === 'flat')).toBe(false);
    void upgradeToLatheOpening;
  });
});

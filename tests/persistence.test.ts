import { describe, expect, it } from 'vitest';
import { envelope, exportBlob, importFile, migrate } from '../src/persistence/save';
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
    expect((env.game.lathe.sim as any).tail).toEqual({ drill: null, tip: 200 });
    expect((env.game.lathe.sim as any).stopZ).toBeNull();
  });
  it('rejects files that are not saves', async () => {
    await expect(importFile(new Blob(['{"hello":1}']))).rejects.toThrow();
  });
});

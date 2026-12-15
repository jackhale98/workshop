/**
 * app/geom — loads the 3D geometry library (manifold WASM, ~230 KB gzipped) only when the game needs
 * it: a four-jaw in the shop, or a part that has been held off-centre. Then hands it to geom/ and
 * fills in anything that was waiting for it (rays for a part with a history already in the chuck).
 */
import { setWasm, getWasm } from '../geom/wasm';
import type { Wasm } from '../geom/solid';
import type { GameState } from '../game/state';

let loading: Promise<Wasm> | null = null;

export function ensureGeom(): Promise<Wasm> {
  const have = getWasm();
  if (have) return Promise.resolve(have);
  loading ??= (async () => {
    const [{ default: Module }, { default: url }] = await Promise.all([import('manifold-3d'), import('manifold-3d/manifold.wasm?url')]);
    const w = (await Module({ locateFile: () => url })) as Wasm;
    w.setup();
    setWasm(w);
    return w;
  })();
  return loading;
}

/** Does this game need the geometry library? */
export const needsGeom = (g: GameState) => !!g.hasFourJaw || g.parts.some((p) => p.wp.geom) || g.stock.some((s) => s.wp?.geom) || !!g.lathe.sim?.wp?.geom;

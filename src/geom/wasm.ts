/**
 * geom/wasm — the loaded manifold module, shared. The app loads it in the browser (lazily, when a part
 * first goes off-centre or the four-jaw goes on); tests load it in node. Game code asks for it and
 * degrades gracefully when it isn't there yet.
 */
import type { Wasm } from './solid';

let mod: Wasm | null = null;
export const setWasm = (w: Wasm) => { mod = w; };
export const getWasm = (): Wasm | null => mod;

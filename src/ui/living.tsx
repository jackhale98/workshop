/**
 * What the drawing shows while the machine's working: the outside of the work as it's really been left (bright, plain, torn
 * or chattered), the chips in the colour the heat makes them, and the tool and the work springing apart under the cut.
 */
import { solidAt, zAt, FLAG_CHATTER, type Workpiece } from '../sim/workpiece';

export type Finish = 'stock' | 'chatter' | 'rough' | 'plain' | 'smooth' | 'bright';
export const finishOf = (turned: boolean, ra: number, flags: number): Finish =>
  !turned ? 'stock' : flags & FLAG_CHATTER ? 'chatter' : ra < 1 ? 'bright' : ra < 2 ? 'smooth' : ra < 4 ? 'plain' : 'rough';

/** how much light each finish throws back, and the marks the tool left */
const LOOK: Record<Finish, { shine: number; marks: string }> = {
  stock: { shine: 0.12, marks: '' }, chatter: { shine: 0.1, marks: 'url(#mk-chatter)' }, rough: { shine: 0.18, marks: 'url(#mk-rough)' },
  plain: { shine: 0.4, marks: 'url(#mk-plain)' }, smooth: { shine: 0.65, marks: 'url(#mk-smooth)' }, bright: { shine: 0.95, marks: '' },
};

interface Run { finish: Finish; pts: [number, number][] }
function runs(wp: Workpiece, step: number): Run[] {
  const out: Run[] = []; let cur: Run | null = null;
  for (let i = 0; i < wp.n; i += step) {
    if (!solidAt(wp, i)) { cur = null; continue; }
    const p: [number, number] = [zAt(i), wp.outer.r[i]], finish = finishOf(wp.outer.pass[i] > 0, wp.outer.ra[i], wp.outer.flags[i]);
    if (cur && cur.finish !== finish) { cur.pts.push(p); cur = null; }
    if (!cur) { cur = { finish, pts: [] }; out.push(cur); }
    cur.pts.push(p);
  }
  return out.filter((r) => r.pts.length > 1);
}

export const Marks = () => <>
  <pattern id="mk-rough" width="5" height="8" patternUnits="userSpaceOnUse"><path d="M1 0 V8" stroke="#1b1d21" strokeWidth="1.6" strokeOpacity=".5" /><path d="M3 0 V8" stroke="#fff" strokeWidth="1" strokeOpacity=".5" /></pattern>
  <pattern id="mk-plain" width="4" height="8" patternUnits="userSpaceOnUse"><path d="M1 0 V8" stroke="#1b1d21" strokeWidth=".9" strokeOpacity=".3" /></pattern>
  <pattern id="mk-smooth" width="3" height="8" patternUnits="userSpaceOnUse"><path d="M1 0 V8" stroke="#1b1d21" strokeWidth=".6" strokeOpacity=".14" /></pattern>
  <pattern id="mk-chatter" width="11" height="14" patternUnits="userSpaceOnUse"><path d="M2 -1 Q8 3 4 7 T6 15" fill="none" stroke="#8a1c14" strokeWidth="3" strokeOpacity=".6" /></pattern>
</>;

/** The near side of the work, below the centre line: what you'd see, where the half above is cut through. */
export function Outside({ wp, colour, X, Y, step, from }: { wp: Workpiece; colour: string; X: (z: number) => number; Y: (r: number) => number; step: number; /** where the gripped part starts */ from: number }) {
  const rs = runs(wp, step); if (!rs.length) return null;
  const band = (pts: [number, number][], a: number, b: number) => `M${pts.map(([z, r]) => `${X(z).toFixed(1)},${Y(-a * r).toFixed(1)}`).join('L')}L${[...pts].reverse().map(([z, r]) => `${X(z).toFixed(1)},${Y(-b * r).toFixed(1)}`).join('L')}Z`;
  const grip: [number, number][] = [[from, rs[0].pts[0][1]], rs[0].pts[0]];
  return (
    <g>
      {from < rs[0].pts[0][0] && <><path d={band(grip, 0, 1)} fill={colour} /><path d={band(grip, 0.45, 0.62)} fill="#fff" fillOpacity=".12" /></>}
      {rs.map((r, i) => {
        const look = LOOK[r.finish], all = band(r.pts, 0, 1);
        return (
          <g key={i} data-finish={r.finish}>
            <path d={all} fill={colour} />{look.marks && <path d={all} fill={look.marks} />}
            <path d={band(r.pts, 0.42, r.finish === 'bright' ? 0.7 : 0.62)} fill="#fff" fillOpacity={look.shine} />
            {r.finish === 'bright' && <path d={band(r.pts, 0.12, 0.18)} fill="#fff" fillOpacity=".6" />}
            <path d={band(r.pts, 0.84, 1)} fill="#1b1d21" fillOpacity=".22" />
            {r.finish === 'chatter' && <path d={`M${r.pts.map(([z, q]) => `${X(z).toFixed(1)},${Y(-q).toFixed(1)}`).join('L')}`} fill="none" stroke="#b3261e" strokeWidth="2.4" />}
          </g>
        );
      })}
    </g>
  );
}

const CURL = 'M0 0 c5 -7 13 -5 12 2 c-1 6 -9 6 -9 1 c0 -3 4 -4 5 -1';
const CRUMB = 'M0 0 l5 -2 l2 4 l-5 2 Z';
/** Chips coming off the tip: curls from steel, crumbs from brass and the like. */
export function Chips({ x, y, hex, depth, crumbs, way }: { x: number; y: number; hex: string; depth: number; crumbs: boolean; /** which way they come off: +1 up, −1 down */ way: 1 | -1 }) {
  const size = Math.min(2.6, 1.3 + depth * 0.8);
  return (
    <g transform={`translate(${x} ${y})`} pointerEvents="none" data-testid="chips">
      {[[96, -58], [150, -24], [70, -96], [176, -66], [124, -100], [118, 6]].map(([dx, dy], i) => (
        <g key={i} className="chip-fly" style={{ '--dx': `${dx}px`, '--dy': `${dy * way}px`, animationDelay: `${-i * 0.11}s` } as React.CSSProperties}>
          <path d={crumbs ? CRUMB : CURL} transform={`scale(${size})`} fill={crumbs ? hex : 'none'} stroke="#1b1d21" strokeWidth={crumbs ? 0.7 : 4.2} strokeLinecap="round" />
          {!crumbs && <path d={CURL} transform={`scale(${size})`} fill="none" stroke={hex} strokeWidth="2.6" strokeLinecap="round" />}
        </g>
      ))}
    </g>
  );
}

/** How far to draw something springing `mm`: far bigger than life, and levelling off so a wild cut stays on the page. */
export const bend = (mm: number) => 26 * (1 - Math.exp(-Math.max(0, mm) / 0.03));

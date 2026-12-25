import { act, toast } from '../app/store';
import * as G from '../game/state';
import { nextPass, whyNotPass } from '../game/repeat';
import { useGame } from '../app/store';
import { audio } from '../audio/cutting';
import { useState } from 'react';
import { SOUTHFIELD_9 } from '../content/equipment';
import { gearLabel, threadDial, type LatheState } from '../sim/lathe';

/**
 * The thread dial on the apron and the half-nut lever. The dial's worm wheel rides the leadscrew, so
 * the dial turns while the carriage stands still and stops when the half-nut is closed. Drop the
 * lever in as your line comes up to the mark — the chart plate says which lines suit which threads.
 */
export function ThreadingControls({ sim }: { sim: LatheState }) {
  const teeth = SOUTHFIELD_9.threadDialTeeth;
  const d = ((threadDial(sim) % teeth) + teeth) % teeth;
  const angle = -(d / teeth) * 360;
  const hn = sim.thread.halfNut;
  const R = 40;
  const lines = Array.from({ length: 8 }, (_, i) => i);
  return (
    <div className="threading">
      <svg viewBox="-50 -54 100 104" width={104} height={108} role="img" aria-label={`Thread dial at ${(d / (teeth / 4) + 1).toFixed(1)}`}>
        <circle r={R + 4} fill="#fffdf8" stroke="#1b1d21" strokeWidth={2} />
        <g transform={`rotate(${angle})`}>
          {lines.map((i) => {
            const numbered = i % 2 === 0;
            return (
              <g key={i} transform={`rotate(${i * 45})`}>
                <line x1={0} y1={-R} x2={0} y2={numbered ? -R + 13 : -R + 8} stroke="#1b1d21" strokeWidth={numbered ? 2.4 : 1.2} />
              </g>
            );
          })}
          <circle r={6} fill="#d6d1c4" stroke="#1b1d21" />
        </g>
        {/* numbers stay upright, riding round with their lines */}
        {[0, 2, 4, 6].map((i) => {
          const th = ((i * 45 + angle) * Math.PI) / 180, r = R - 22;
          return <text key={i} x={r * Math.sin(th)} y={-r * Math.cos(th) + 4} fontSize={11} textAnchor="middle" fontFamily="var(--mono)">{i / 2 + 1}</text>;
        })}
        <path d="M-6,-54 L6,-54 L0,-45 Z" fill="#b3261e" />
      </svg>
      <div className="stack" style={{ gap: 4, minWidth: 0 }}>
        <div className="small"><b>{gearLabel(sim)}</b> · thread dial{sim.thread.metric ? ' (no use for metric)' : ''}</div>
        <button data-coach="btn:halfnut" className={`btn lever ${hn === 'closed' ? 'on' : hn === 'closing' ? '' : 'primary'}`}
          onClick={() => act((g) => G.halfNut(g, hn === 'open'))}>
          {hn === 'open' ? 'Close half-nut' : hn === 'closing' ? 'Dropping in… (tap to lift)' : 'Half-nut closed · open'}
        </button>
        <NextPass />
        {sim.thread.metric
          ? <p className="small muted" style={{ margin: 0 }}>Metric on an inch leadscrew: close the half-nut once and leave it. At the end of a pass stop, wind out, run back in reverse, stop, wind in to your number, forward.</p>
          : <p className="small muted" style={{ margin: 0 }}>Chart: even TPI — any line · odd — any numbered line · ½ threads — 1 or 3 · 8, 16, 32 — anywhere. Key: H.</p>}
      </div>
    </div>
  );
}

/** Once you've cut the first passes yourself: another the same way, a chosen bit deeper. */
function NextPass() {
  const g = useGame();
  const [div, setDiv] = useState(4);
  const sim = g.lathe.sim!;
  if (sim.toolId !== 'hss-thread60' || !sim.wp) return null;
  const no = whyNotPass(g), n = sim.wp.thread?.at?.n ?? 0;
  if (!n) return null;
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="row tight">
        <button className="btn sm primary" disabled={!!no} onClick={() => { let r = { ok: false, text: '' }; act((d) => { r = nextPass(d, div); }); if (!g.lathe.sim?.spindleOn || sim.thread.metric) audio.motorOff(); toast(r.text, r.ok ? 'good' : 'warn'); }}>Do the next pass</button>
        <select aria-label="How much deeper, divisions on the top slide" value={div} onChange={(e) => setDiv(+e.target.value)}>{[1, 2, 3, 4, 6, 8, 10].map((d) => <option key={d} value={d}>in {d} div</option>)}</select>
      </div>
      <p className="small muted" style={{ margin: 0 }}>{no ?? `${n} pass${n === 1 ? '' : 'es'} so far. Take less as it gets deeper, and try the nut.`}</p>
    </div>
  );
}

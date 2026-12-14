import { useState } from 'react';
import { setUI, useGame } from '../app/store';
import { ERROR_META, ERROR_SOURCES, type ErrSource } from '../sim/errors';
import { zoneContrib, zoneStats, type Workpiece } from '../sim/workpiece';

/**
 * Error breakdown (D16, M1-24): each feature's deviation split by cause, diametral.
 * Diagnose first, then reveal. The truth is shown only here (and in customer inspection reports).
 */
export function Breakdown({ wp, s }: { wp: Workpiece; s: number }) {
  const g = useGame();
  const [which, setWhich] = useState<'od' | 'id'>('od');
  const [half, setHalf] = useState(2);
  const [guess, setGuess] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const z = zoneStats(wp, Math.max(0, s - half), s + half, which);
  if (!z) return <p className="small muted">No {which === 'od' ? 'outside' : 'bore'} surface at s = {s.toFixed(1)} mm.</p>;
  const c = zoneContrib(wp, z.samples, which);
  if (c.covered < 0.5) return <p className="small muted">That zone hasn’t been cut since it was last touched off — nothing to break down (it’s stock or drilled surface).</p>;
  const rows: { key: ErrSource | 'interaction'; v: number }[] = ERROR_SOURCES.map((k) => ({ key: k, v: 2 * c.contrib[k] }));
  const sum = rows.reduce((a, r) => a + r.v, 0);
  rows.push({ key: 'interaction', v: 2 * c.deviation - sum });
  const max = Math.max(...rows.map((r) => Math.abs(r.v)), 0.005);
  const biggest = rows.reduce((a, b) => (Math.abs(b.v) > Math.abs(a.v) ? b : a));
  const dialDia = 2 * c.ideal;
  const trueDia = z.mean;
  return (
    <div className="stack">
      <div className="row">
        <div className="seg"><button className={which === 'od' ? 'on' : ''} onClick={() => { setWhich('od'); setRevealed(false); }}>Outside Ø</button><button className={which === 'id' ? 'on' : ''} onClick={() => { setWhich('id'); setRevealed(false); }}>Bore Ø</button></div>
        <span className="small">zone s = {Math.max(0, s - half).toFixed(1)}…{(s + half).toFixed(1)} mm</span>
        <div className="seg">{[1, 2, 5].map((h) => <button key={h} className={half === h ? 'on' : ''} onClick={() => setHalf(h)}>±{h}</button>)}</div>
      </div>
      <dl className="kv">
        <dt>Dial said</dt><dd>Ø{dialDia.toFixed(3)} mm ({(dialDia / 25.4).toFixed(4)} in)</dd>
        <dt>True size (20 °C)</dt><dd>{revealed ? `Ø${trueDia.toFixed(3)} mm · taper ${(z.max - z.min).toFixed(3)} · Ra ${z.raMax.toFixed(2)} µm` : '— hidden until you reveal —'}</dd>
      </dl>
      {!revealed && (
        <div className="stack">
          <div className="label">Diagnose first: what moved it most?</div>
          <div className="row tight">
            {rows.filter((r) => r.key !== 'interaction').map((r) => (
              <button key={r.key} className={`btn sm ${guess === r.key ? 'on' : ''}`} onClick={() => setGuess(r.key)}>{ERROR_META[r.key].label}</button>
            ))}
          </div>
          <button className="btn primary" onClick={() => setRevealed(true)}>Reveal the breakdown</button>
        </div>
      )}
      {revealed && (
        <div className="stack">
          {guess && <p className={guess === biggest.key ? 'good' : 'warn'}>{guess === biggest.key ? 'Right — that was the biggest contributor.' : `Not quite: the biggest was ${ERROR_META[biggest.key].label.toLowerCase()}.`}</p>}
          <div className="breakdown">
            {rows.map((r) => (
              <FragmentRow key={r.key} label={ERROR_META[r.key].label} v={r.v} max={max} onBinder={() => setUI({ screen: 'binder', binderPage: ERROR_META[r.key].binder })} />
            ))}
            <div style={{ fontWeight: 700 }}>Total deviation</div><div /><div className="mono" style={{ textAlign: 'right', fontWeight: 700 }}>{fmt(2 * c.deviation)}</div>
          </div>
          <p className="small muted">Diametral, mm (+ = bigger than the dial implied). Calculation: each effect evaluated separately at the cut and summed (linear superposition); any remainder is shown as interaction. Workpiece Ø, stickout, force F<sub>p</sub> = 0.4·k<sub>c</sub>·a<sub>p</sub>·f, δ = F·L³/(3EI) … see the binder page for each source.</p>
          {g.lathe.sim && which === 'od' && <p className="small">Stickout to this zone: {(wp.zEnd - s).toFixed(1)} mm on Ø{trueDia.toFixed(1)} → L:D ≈ {((wp.zEnd - s) / trueDia).toFixed(1)}.</p>}
        </div>
      )}
    </div>
  );
}

const fmt = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(3)}`;

function FragmentRow({ label, v, max, onBinder }: { label: string; v: number; max: number; onBinder: () => void }) {
  const w = (Math.abs(v) / max) * 50;
  return (
    <>
      <button className="btn sm" style={{ textAlign: 'left', minHeight: 28, padding: '2px 6px', border: 0, textDecoration: 'underline' }} onClick={onBinder}>{label}</button>
      <div className="axis" style={{ marginLeft: '50%' }}>
        <div className={`bar ${v < 0 ? 'neg' : ''}`} style={{ position: 'absolute', top: 1, width: `${w}%`, ...(v < 0 ? { right: '100%' } : { left: 0 }), marginLeft: v < 0 ? 0 : 0 }} />
      </div>
      <div className="mono" style={{ textAlign: 'right' }}>{fmt(v)}</div>
    </>
  );
}

import { useState } from 'react';
import { liveCommit, setUI, useGame } from '../app/store';
import { hands } from '../app/live';
import { INSTRUMENTS } from '../content/equipment';
import { indicatorRadius } from '../sim/manual';
import { Wheel } from './Wheel';

/**
 * Dialling in on the four-jaw: an indicator on the work, the chuck turned by hand, and the chuck key
 * on each pair of jaws. Find the high jaw, tighten it half the difference; the other pair; again.
 * The screen shows only what the indicator shows — no "offset" number.
 */
export function FourJawPanel() {
  const g = useGame();
  const sim = g.lathe.sim!;
  const wp = sim.wp!;
  const f = sim.four!;
  const owned = ['dti', 'dial-ind'].filter((i) => g.instruments.includes(i));
  const [inst, setInst] = useState(owned[0] ?? '');
  const [s, setS] = useState(Math.min(4, Math.max(1, wp.zEnd - (wp.jawZ ?? 0) - 1)));
  const [zero, setZero] = useState<number | null>(null);
  const z = Math.max(0.05, wp.zEnd - s);
  const r = indicatorRadius(sim, z, hands.chuckDeg) ?? 0;
  const I = inst ? INSTRUMENTS[inst] : null;
  const travel = inst === 'dti' ? 0.5 : 10;               // DTI ±0.5 mm; plunger 10 mm of travel
  const ref = zero ?? r;
  const dev = r - ref;
  // the plunger indicator is set with 2 mm of preload, so it reads both ways from where you zero it
  const pegged = inst === 'dti' ? Math.abs(dev) > travel : dev < -2 || dev > travel - 2;
  const q = I ? Math.round(dev / (I.units === 'imperial' ? 25.4 : 1) / I.resolution) * I.resolution : 0;
  const shown = I ? (I.units === 'imperial' ? `${q >= 0 ? '+' : ''}${q.toFixed(4)} in` : `${q >= 0 ? '+' : ''}${q.toFixed(2)} mm`) : '—';
  const needle = Math.max(-170, Math.min(170, (dev / (inst === 'dti' ? 0.2 : 1)) * 360));
  const top = ((Math.round(((hands.chuckDeg % 360) + 360) % 360 / 90) % 4) + 4) % 4;
  return (
    <div className="card" data-coach="panel:fourjaw">
      <div className="title">Dial it in — four-jaw</div>
      {!owned.length ? (
        <p className="small">You need an indicator on the work to see where it runs. <button className="btn sm" onClick={() => setUI({ screen: 'market' })}>Market</button></p>
      ) : (<>
        <div className="row tight">
          {owned.map((i) => <button key={i} className={`btn sm ${inst === i ? 'on' : ''}`} onClick={() => { setInst(i); setZero(null); }}>{INSTRUMENTS[i].name.split(' +')[0]}</button>)}
        </div>
        <div className="row"><span className="label">On the outside</span><input type="range" min={0.5} max={Math.max(1, wp.zEnd - (wp.jawZ ?? 0) - 0.5)} step={0.5} value={s} onChange={(e) => { setS(+e.target.value); setZero(null); }} style={{ flex: 1 }} /><span className="mono">{s.toFixed(1)} mm from the end</span></div>
        <div className="fourjaw-row">
          <svg viewBox="-50 -50 100 100" width={110} height={110} role="img" aria-label={`Indicator ${shown}`}>
            <circle r={46} fill="#fffdf8" stroke="#1b1d21" strokeWidth={2} />
            {Array.from({ length: 50 }, (_, k) => <line key={k} x1={0} y1={-44} x2={0} y2={k % 5 ? -40 : -36} stroke="#1b1d21" strokeWidth={k % 5 ? 0.6 : 1.2} transform={`rotate(${k * 7.2})`} />)}
            <line x1={0} y1={6} x2={0} y2={-38} stroke={pegged ? '#b3261e' : '#1b1d21'} strokeWidth={1.6} transform={`rotate(${needle})`} />
            <circle r={3} fill="#1b1d21" />
          </svg>
          <div className="stack" style={{ gap: 4 }}>
            <div className="mono" style={{ fontSize: 18 }}>{pegged ? 'off the scale' : shown}</div>
            <button className="btn sm" onClick={() => setZero(r)}>Zero the bezel here</button>
            <div className="small muted">Jaw {top + 1} at the top</div>
          </div>
        </div>
      </>)}
      {sim.spindleOn ? <p className="small warn">Stop the spindle to turn the chuck by hand and use the key.</p> : (
        <div className="wheels">
          <Wheel label="Chuck, by hand" angle={hands.chuckDeg} onTurn={(d) => { hands.chuckDeg += d; liveCommit(); }} size={112} reading={`jaw ${top + 1} up`} hint="turn it slowly; watch the needle" />
          <Wheel label="Key: jaws 1–3" angle={0} onTurn={(d) => { hands.jaw13Deg += d; }} size={96} hint="clockwise tightens jaw 1" />
          <Wheel label="Key: jaws 2–4" angle={0} onTurn={(d) => { hands.jaw24Deg += d; }} size={96} hint="clockwise tightens jaw 2" />
        </div>
      )}
      <p className="small muted">{f.cut ? 'You’ve cut in this setting: the jaws are committed now.' : 'Jaw up, read it; turn half a turn to the opposite jaw, read it. Tighten the high one by half the difference, then the other pair. Or set it off on purpose: the swing is twice the offset.'}</p>
      <button className="btn sm" onClick={() => setUI({ screen: 'binder', binderPage: 'four-jaw' })}>Binder: the four-jaw</button>
    </div>
  );
}

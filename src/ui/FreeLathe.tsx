import { useRef, useState } from 'react';
import { act, getRoot, setUI, useGame, useUI } from '../app/store';
import { audio } from '../audio/cutting';
import { holdDef, holdsNow, holdText } from '../game/accuracy';
import { ARC_FREE, freeing, OIL_POINTS, oilCup, oiled, rock, RUN_FREE, stage } from '../game/free';
import { freeLathe } from '../game/state';
import { Wheel } from './Wheel';

const INK = '#1b1d21', IRON = '#efe9dc', RUST = '#b3622a', OIL = '#1f4e79';
/** where the oil goes on the drawing below */
const CUPS: [number, number][] = [[52, 50], [100, 50], [232, 62], [318, 112], [36, 158]];
const MM = 0.68, MID = 232; // the carriage: px a mm, and where it stuck
/** the handwheel moves the carriage this far a turn: faster than when it's cutting, or it'd be a long afternoon */
const MM_PER_TURN = 90;

const thud = (hz: number, s: number) => { if (!getRoot().ui.muted) audio.tick(hz, s); try { navigator.vibrate?.(hz < 120 ? 40 : 12); } catch { /* no buzzer */ } };

/** The seized lathe, in the lathe's own drawing: the oil cups to fill, and it moves as you rock it. */
export function SeizedLathe() {
  const g = useGame(), pos = useUI().rocked;
  const f = freeing(g), at = stage(g);
  const spin = at === 'chuck' ? pos : 0, cx = MID + (at === 'carriage' ? pos : 0) * MM, wiped = at === 'carriage' ? f.run * MM : 0;
  return (
    <svg className="seized" viewBox="0 0 400 186" role="group" aria-label="The seized lathe, from the front">
      <defs><pattern id="rust2" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="#e6c6a8" /><line x1="0" y1="0" x2="0" y2="5" stroke={RUST} strokeWidth="1.6" /></pattern></defs>
      <g stroke={INK} strokeWidth="1.5" strokeLinejoin="round">
        <path d="M24 138 H64 L58 176 H18 Z M336 138 H376 L382 176 H342 Z" fill={IRON} />
        <rect x="16" y="118" width="368" height="22" fill={IRON} />
        {/* rust on the ways, wiped off as far as the carriage has been */}
        <rect x="132" y="112" width={Math.max(0, MID - 32 - wiped - 132)} height="6" fill="url(#rust2)" strokeWidth=".6" />
        <rect x={MID + 32 + wiped} y="112" width={Math.max(0, 384 - MID - 32 - wiped)} height="6" fill="url(#rust2)" strokeWidth=".6" />
        <path d="M22 158 H378" stroke={f.oiled.includes(4) ? INK : RUST} strokeWidth="4" /><path d="M22 158 H378" stroke="#fffdf8" strokeWidth="1" strokeDasharray="2 4" />
        <rect x="22" y="58" width="96" height="60" fill={IRON} />
        <path d="M44 66 H56 V112 H44 Z M60 72 H70 V106 H60 Z M74 78 H84 V100 H74 Z" fill="#fffdf8" strokeWidth=".8" />
        {/* the chuck, edge on: its jaws come round the front as it turns */}
        <rect x="118" y="58" width="16" height="54" fill={at === 'chuck' ? 'url(#rust2)' : '#fffdf8'} />
        {[0, 120, 240].map((a) => { const r = ((a + spin + 20) * Math.PI) / 180; return Math.cos(r) > -0.15 && <rect key={a} x="122" y={81 + 22 * Math.sin(r)} width="20" height={8} fill="#d6d1c4" />; })}
        <path d="M348 84 H322 L310 88 L322 92 H348 Z" fill="#fffdf8" /><rect x="340" y="72" width="36" height="40" fill={IRON} />
        {/* the carriage */}
        <g transform={`translate(${cx - MID} 0)`}>
          <path d="M200 104 H264 V118 H254 V152 H210 V118 H200 Z" fill={IRON} /><rect x="214" y="92" width="36" height="12" fill="#fffdf8" /><rect x="224" y="76" width="16" height="16" fill={IRON} />
          <g transform={`rotate(${at === 'carriage' ? (pos / MM_PER_TURN) * 360 : 0} 232 134)`}><circle cx="232" cy="134" r="11" fill="#fffdf8" /><path d="M232 134 V124 M232 134 L223 140 M232 134 L241 140" /></g>
        </g>
      </g>
      {CUPS.map(([x, y], i) => {
        const full = f.oiled.includes(i), xx = i === 2 ? x + cx - MID : x, put = () => { if (full) return; act((d) => oilCup(d, i)); thud(700, 0.06); };
        return (
          <g key={i} role="button" tabIndex={full ? -1 : 0} aria-label={`${OIL_POINTS[i].name}: ${full ? 'oiled' : 'put oil in'}`} aria-disabled={full} className={`cup ${full ? 'full' : ''}`}
            onClick={put} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); put(); } }}>
            <circle cx={xx} cy={y} r="22" fill="transparent" />
            <circle className="ring" cx={xx} cy={y} r="9" fill={full ? OIL : '#fffdf8'} stroke={full ? OIL : RUST} strokeWidth="2.5" />
            <path d={`M${xx} ${y - 5.5} c3 4 4 5 4 7 a4 4 0 0 1 -8 0 c0 -2 1 -3 4 -7 Z`} fill={full ? '#fff' : RUST} />
          </g>
        );
      })}
    </svg>
  );
}

/** R0: rock it loose. The lathe itself is in the drawing. */
export function FreeCard() {
  const g = useGame(), pos = useUI().rocked;
  const f = freeing(g), at = stage(g);
  const [feel, setFeel] = useState('');
  const last = useRef(0), pushed = useRef(0);
  if (at === 'done') return <p className="small good"><b>It runs ✓</b></p>;
  const lim = at === 'chuck' ? f.arc : f.run, dry = !oiled(g, at);
  const turn = (deg: number) => {
    const d = at === 'chuck' ? deg : (deg / 360) * MM_PER_TURN, to = Math.max(-lim, Math.min(lim, getRoot().ui.rocked + d)), side = Math.abs(to) >= lim ? Math.sign(to) : 0;
    setUI({ rocked: to });
    if (!side) { pushed.current = 0; return; }
    if (side === last.current) {
      pushed.current += Math.abs(deg);
      if (pushed.current > 90) { pushed.current = 0; setFeel('Don’t force it. Rock it back the other way.'); }
      return;
    }
    last.current = side; pushed.current = 0;
    let said = ''; act((x) => { said = rock(x); });
    const after = stage(getRoot().game);
    setFeel(said); thud(after !== at ? 80 : dry ? 320 : 190, after !== at ? 0.45 : 0.14);
    if (after !== at) { setUI({ rocked: 0 }); last.current = 0; }
    if (after === 'done') setUI({ modal: { kind: 'runs' } });
  };
  const left = OIL_POINTS.length - f.oiled.length;
  return (
    <div className="free" data-coach="btn:free" data-testid="freeing">
      <p className="small" style={{ marginTop: 0 }}>Nothing’s broken: it’s dried oil and rust. Put oil in the cups on the drawing, then rock it back and forth. Each time it’ll go a little further.</p>
      <div className="free-work">
        <Wheel label={at === 'chuck' ? 'Rock the chuck' : 'Rock the carriage'} angle={at === 'chuck' ? pos : (pos / MM_PER_TURN) * 360} onTurn={turn} size={168}
          reading={at === 'chuck' ? `turns ${Math.round(Math.min(f.arc, 180))}° each way` : `runs ${Math.round(f.run)} mm each way`} hint={null} accent />
        <div className="grow">
          <p className="small" style={{ marginTop: 0 }}><b>{left ? `Oil: ${left} cup${left > 1 ? 's' : ''} to go. Tap each one.` : at === 'chuck' ? 'Now the chuck. Turn it till it binds, then back the other way.' : 'The chuck’s free. Now the carriage, the same way.'}</b></p>
          <div className="meter" role="img" aria-label="How free it is"><div style={{ width: `${at === 'chuck' ? 50 * Math.min(1, Math.log(f.arc / 5) / Math.log(ARC_FREE / 5)) : 50 + 50 * Math.min(1, Math.log(f.run / 4) / Math.log(RUN_FREE / 4))}%`, background: OIL }} /></div>
          <p className="small free-feel" role="status">{feel}</p>
        </div>
      </div>
      <p className="small muted" style={{ marginBottom: 0 }}>An hour and a half of the shop’s day, either way. <button className="linkish" onClick={() => act((d) => freeLathe(d))}>Free it without me</button></p>
    </div>
  );
}

/** It turns over for the first time in years: what you've got, and what you'll do about it. */
export function ItRuns({ onClose }: { onClose: () => void }) {
  const g = useGame();
  return (
    <div className="stack">
      <p style={{ margin: 0, fontSize: 17 }}>The chuck goes round and the carriage runs the length of the bed, for the first time in years.</p>
      <p style={{ margin: 0 }}>It’s worn everywhere a lathe can be. With everything going well, it’ll turn a pin to <b className="mono">{holdText(holdDef('od'), holdsNow(g).od.mm)}</b> mm.</p>
      <p style={{ margin: 0 }}><b>Nearly everything that would put it right, you can make on it.</b> The better it gets, the better the next part you make for it.</p>
      <div className="row"><button className="btn primary" onClick={onClose}>Get to work</button></div>
    </div>
  );
}

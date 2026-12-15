import { useState } from 'react';
import { act, nudge, setUI, toast, useGame } from '../app/store';
import * as M from '../game/mill';
import { MILL_DEFS, depthGrid, flatOf, holeOf, keywayOf, radiusAt, sectionAt, toolPos, type Axis, type MillEvent, type MillKind, type MillState } from '../sim/mill';
import { Wheel } from './Wheel';

const say = (e: MillEvent | MillEvent[] | string | null | undefined) => {
  if (!e) return;
  if (typeof e === 'string') { toast(e, 'warn'); return; }
  for (const x of Array.isArray(e) ? e : [e]) toast(x.message, x.type === 'bad' ? 'bad' : x.type === 'good' ? 'good' : x.type === 'warn' ? 'warn' : 'info');
};

/** Milling: on the lathe with the vertical slide, or on the mill. */
export function MillScreen() {
  const g = useGame();
  const [kind, setKind] = useState<MillKind>(g.hasMill && !g.flags.demo ? 'mill' : 'vslide');
  const [tab, setTab] = useState<'machine' | 'restore'>('machine');
  return (
    <div className="stack">
      <h1>Milling</h1>
      <div className="row tight" role="tablist">
        <button role="tab" className={`btn sm ${kind === 'vslide' ? 'primary' : ''}`} onClick={() => setKind('vslide')}>On the lathe</button>
        <button role="tab" className={`btn sm ${kind === 'mill' ? 'primary' : ''}`} onClick={() => setKind('mill')}>The mill</button>
        {kind === 'mill' && g.hasMill && <>
          <span className="grow" />
          <button className={`btn sm ${tab === 'machine' ? 'primary' : ''}`} onClick={() => setTab('machine')}>Work</button>
          <button className={`btn sm ${tab === 'restore' ? 'primary' : ''}`} onClick={() => setTab('restore')}>Restore</button>
        </>}
      </div>
      {kind === 'vslide' ? <VSlide /> : !g.hasMill ? <NoMill /> : tab === 'restore' ? <MillRestore /> : <Station kind="mill" />}
    </div>
  );
}

/** Try milling now, in a ready-made shop that isn't saved (opens ?demo=mill). */
export function DemoLink() {
  const g = useGame();
  if (g.flags.demo) return null;
  return <a className="btn" href="?demo=mill">Try it in the demo shop</a>;
}

function NoMill() {
  return (
    <div className="panel"><header><h2>No mill yet</h2></header><div className="body stack">
      <p className="small">There’s a small vertical mill for sale in the Market — worn, out of a school workshop. Until then, the vertical slide on the lathe mills short parts: keyways, flats, cross-holes.</p>
      <div className="row tight"><button className="btn" onClick={() => setUI({ screen: 'market' })}>Market</button><DemoLink /></div>
    </div></div>
  );
}

function VSlide() {
  const g = useGame();
  if (!g.hasVSlide) return (
    <div className="panel"><header><h2>Milling on the lathe</h2></header><div className="body stack">
      <p className="small">A vertical slide bolts to the cross-slide in place of the top slide. The end mill goes in the chuck, the work in a little vise on the slide: the cross-slide moves it along, the slide’s own screw raises it, and the carriage feeds it into the cutter. Short parts only, and the slide gives under a heavy cut.</p>
      <div className="row tight"><button className="btn" onClick={() => setUI({ screen: 'market' })}>Market: the vertical slide</button><DemoLink /></div>
    </div></div>
  );
  if (!g.mills?.vslide) return (
    <div className="panel"><header><h2>Milling on the lathe</h2></header><div className="body stack">
      <p className="small">Top slide off, vertical slide on. The lathe can’t turn while it’s there.{g.kit?.includes('collet') ? ' The end mill goes in the collet chuck.' : ' The end mill goes in the three-jaw — it’ll run out by half the chuck’s TIR, and the slot comes out that much wide. A collet chuck holds it true.'}</p>
      <button className="btn primary" onClick={() => say(act((d) => M.mountVSlide(d)))}>Bolt the vertical slide on (30 min)</button>
    </div></div>
  );
  return <Station kind="vslide" />;
}

function Station({ kind }: { kind: MillKind }) {
  const g = useGame();
  const s = g.mills?.[kind];
  if (!s) return <button className="btn primary" onClick={() => act((d) => { if (kind === 'mill') M.ensureMill(d); })}>Go to the mill</button>;
  return (
    <>
      <SetupCard kind={kind} />
      {s.item && s.st.work && <>
        <Views st={s.st} />
        <Controls kind={kind} />
        <MeasureCard st={s.st} />
      </>}
    </>
  );
}

function SetupCard({ kind }: { kind: MillKind }) {
  const g = useGame();
  const s = g.mills![kind]!;
  const [pick, setPick] = useState('');
  const [flip, setFlip] = useState(false);
  const tools = M.millTools(g);
  const d = MILL_DEFS[kind];
  return (
    <div className="panel"><header><h2>{d.name}</h2><span className="grow" />{kind === 'vslide' && !s.item && <button className="btn sm" onClick={() => say(act((x) => M.unmountVSlide(x)))}>Take the slide off (20 min)</button>}</header>
      <div className="body stack">
        {!s.item ? <>
          <label className="small">Part to clamp (up to {d.maxLen} long, Ø{d.maxSize})</label>
          <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Part to clamp">
            <option value="">— choose a part from the tray —</option>
            {g.parts.map((p) => <option key={p.id} value={p.id}>{p.label} · {p.wp.zEnd.toFixed(0)} long</option>)}
          </select>
          <label className="row small"><input type="checkbox" checked={flip} onChange={(e) => setFlip(e.target.checked)} /> the other end out (the drawing measures from the end)</label>
          <button className="btn primary" disabled={!pick} onClick={() => say(act((x) => M.clampPart(x, kind, pick, flip)))}>Clamp it in the vise (10 min)</button>
        </> : <>
          <div className="row"><span className="grow small"><b>{s.item.label}</b> in the vise{s.flip ? ', the other end out' : ''}.</span>
            <button className="btn sm" onClick={() => say(act((x) => M.unclampPart(x, kind)))}>Take it out</button></div>
          <div className="row tight">
            <select aria-label="Cutter" value={s.st.tool?.id ?? ''} onChange={(e) => say(act((x) => M.millSetTool(x, kind, e.target.value || null)))} style={{ flex: 1, minWidth: 0 }}>
              <option value="">— no cutter —</option>
              {tools.map((t) => <option key={t.id} value={t.id}>{M.toolLabel(t)}</option>)}
            </select>
            <button className={`btn sm ${s.st.spindle ? 'danger' : 'primary'}`} onClick={() => say(act((x) => M.millSpindle(x, kind, !s.st.spindle)))}>{s.st.spindle ? 'Stop' : 'Start'} spindle</button>
          </div>
          {!g.kit?.includes('endmills') && <p className="small warn">No end mills yet — just the drills. A set is in the Market.</p>}
        </>}
      </div>
    </div>
  );
}

const AXES: Axis[] = ['x', 'y', 'z'];

function Controls({ kind }: { kind: MillKind }) {
  const g = useGame();
  const st = g.mills![kind]!.st;
  const d = MILL_DEFS[kind];
  return (
    <div className="panel"><header><h2>Handwheels</h2><span className="grow" /><span className={`tag ${st.spindle ? 'good' : 'idle'}`}>{st.spindle ? 'running' : 'stopped'}</span></header>
      <div className="body stack">
        <div className="wheels">
          {AXES.map((a) => {
            const div = (st[a].s - st[a].zero) / st[a].mmPerGrad;
            return (
              <div key={a} className="stack" style={{ alignItems: 'center', gap: 4 }}>
                <Wheel label={d.axes[a].label} angle={div * 3.6} grads={100} size={118}
                  onTurn={(deg) => nudge((x) => say(M.millWheel(x, kind, a, deg / 3.6)))}
                  reading={`${div.toFixed(1)} div`} hint={`${(div * st[a].mmPerGrad).toFixed(3)} mm`} />
                <div className="row tight">
                  <button className="btn sm" onClick={() => say(act((x) => M.millTouchOff(x, kind, a)))}>Touch</button>
                  <button className="btn sm" onClick={() => nudge((x) => M.millZeroDial(x, kind, a))}>Zero</button>
                </div>
              </div>
            );
          })}
        </div>
        <p className="small muted">{d.axes.x.hint}; {d.axes.y.hint}; {d.axes.z.hint}. A division is {d.axes.x.mmPerGrad} mm{d.axes.z.mmPerGrad !== d.axes.x.mmPerGrad ? ` (depth ${d.axes.z.mmPerGrad})` : ''}. Touch the side below centre height, the top from above, the end from beyond it — then zero and wind to the numbers, always coming at a number the same way.</p>
      </div>
    </div>
  );
}

/** Top view (along × across) with the cut shaded by depth, and an end view through the cutter. */
function Views({ st }: { st: MillState }) {
  const wk = st.work!;
  const p = toolPos(st);
  const r = st.tool ? st.tool.dia / 2 : 0;
  const R = wk.size / 2;
  const cell = Math.max(0.5, wk.len / 120);
  const grid = depthGrid(st, cell);
  // frame the part and the cutter together
  const uLo = Math.min(-2, p.u - r - 2), uHi = Math.max(wk.len + 2, p.u + r + 2);
  const vLo = Math.min(-R - 2, p.v - r - 2), vHi = Math.max(R + 2, p.v + r + 2);
  const W = 340, H = 130;
  const sc = Math.min(W / (uHi - uLo), H / (vHi - vLo));
  const ox = -uLo * sc + (W - (uHi - uLo) * sc) / 2, oy = -vLo * sc + (H - (vHi - vLo) * sc) / 2 + 5;
  const prof: string[] = [];
  for (let u = 0; u <= wk.len; u += 0.5) prof.push(`${ox + u * sc},${oy - radiusAt(wk, u) * sc}`);
  for (let u = wk.len; u >= 0; u -= 0.5) prof.push(`${ox + u * sc},${oy + radiusAt(wk, u) * sc}`);
  const sec = sectionAt(st, Math.max(0, Math.min(wk.len, p.u)));
  // end view: the section and the cutter, framed together
  const eLo = Math.min(-R - 2, p.v - r - 2), eHi = Math.max(R + 2, p.v + r + 2);
  const wLo = -R - 2, wHi = Math.max(R + 2, Math.min(p.w + 6, R + 30));
  const es = Math.min(116 / (eHi - eLo), 124 / (wHi - wLo)), ex = 6 - eLo * es, ey = 8 + wHi * es;
  const below = p.w < radiusAt(wk, Math.max(0, Math.min(wk.len, p.u)));
  return (
    <div className="panel"><header><h2>Looking down · and end on</h2></header><div className="body">
      <svg viewBox={`0 0 ${W + 132} 145`} style={{ width: '100%', background: '#fffdf8', border: '1px solid var(--ink)' }} role="img" aria-label="The work from above and end on">
        <polygon points={prof.join(' ')} fill="#e7e4dc" stroke="#1b1d21" strokeWidth="1" />
        {grid && grid.d.map((dd, k) => {
          if (dd < 0.02) return null;
          const i = Math.floor(k / grid.nv), j = k % grid.nv;
          return <rect key={k} x={ox + (grid.u0 + i * grid.cell) * sc} y={oy + (grid.v0 + j * grid.cell) * sc} width={grid.cell * sc + 0.3} height={grid.cell * sc + 0.3} fill="#3d4a5c" opacity={Math.min(0.85, 0.2 + dd / 4)} />;
        })}
        <circle cx={ox + p.u * sc} cy={oy + p.v * sc} r={Math.max(1.5, r * sc)} fill="none" stroke={below ? '#b23a2a' : '#1b1d21'} strokeDasharray={below ? '' : '3 2'} strokeWidth="1.4" />
        <text x={ox} y={143} fontSize="9" fontFamily="var(--mono)">← the end</text>
        {/* end view */}
        <g transform={`translate(${W + 8},0)`}>
          <rect x="0" y="0" width="124" height="134" fill="none" stroke="#1b1d2122" />
          <circle cx={ex} cy={ey} r={R * es} fill="#e7e4dc" stroke="#1b1d21" strokeDasharray="2 2" />
          <polyline points={sec.map(([v, w]) => `${ex + v * es},${ey - w * es}`).join(' ')} fill="none" stroke="#1b1d21" strokeWidth="1.4" />
          {st.tool && <rect x={ex + (p.v - r) * es} y={ey - (p.w + 6) * es} width={2 * r * es} height={6 * es} fill={below ? '#b23a2a55' : '#1b1d2133'} stroke="#1b1d21" strokeWidth=".8" />}
          <text x={60} y={143} fontSize="9" textAnchor="middle" fontFamily="var(--mono)">end on, at {p.u.toFixed(1)}</text>
        </g>
      </svg>
    </div></div>
  );
}

/** Calipers on what's been cut so far. */
function MeasureCard({ st }: { st: MillState }) {
  const [txt, setTxt] = useState<string[] | null>(null);
  const wk = st.work!;
  const go = () => {
    const R = (u: number) => radiusAt(wk, u);
    const out: string[] = [];
    const k = keywayOf(st.rec, R(wk.len / 2), 0, wk.len);
    if (k && k.depth > 0.2 && k.width < 2 * R(wk.len / 2)) out.push(`Slot: ${k.width.toFixed(2)} wide, ${k.depth.toFixed(2)} deep from the crown, ${Math.abs(k.off).toFixed(2)} off centre, from ${k.from.toFixed(1)} to ${k.to.toFixed(1)}.`);
    const f = flatOf(st.rec, R(wk.len / 2), 0, wk.len);
    if (f && f.across < 2 * R(wk.len / 2) - 0.05) out.push(`Across the flat: ${f.across.toFixed(2)}.`);
    for (let s = 0; s <= wk.len; s += 8) { const h = holeOf(st.rec, R(s), s); if (h && !out.some((o) => o.startsWith(`Hole at ${h.at.toFixed(1)}`))) out.push(`Hole at ${h.at.toFixed(1)} from the end, Ø${h.dia.toFixed(2)}, ${h.through ? 'through' : 'not through yet'}.`); }
    setTxt(out.length ? out : ['Nothing cut yet.']);
  };
  return (
    <div className="panel"><header><h2>Measure</h2><span className="grow" /><button className="btn sm" onClick={go}>Calipers on it</button></header>
      {txt && <div className="body small">{txt.map((t, i) => <p key={i} style={{ margin: '2px 0' }}>{t}</p>)}<p className="muted" style={{ margin: 0 }}>Positions are from the end that’s facing out.</p></div>}
    </div>
  );
}

function MillRestore() {
  const g = useGame();
  const m = g.mill!;
  const [over, setOver] = useState('0.20');
  const [jaw, setJaw] = useState('0.20');
  const done = (b?: boolean) => <span className={`tag ${b ? 'good' : 'warn'}`}>{b ? 'done' : 'to do'}</span>;
  return (
    <div className="stack">
      <div className="panel"><header><h2>Machine record</h2></header><div className="body">
        <table className="small" style={{ width: '100%' }}><tbody>
          {M.MILL_COMPONENTS.map((c) => <tr key={c.id}><td className="mono">{c.code}</td><td>{c.name}</td><td className="mono">{c.effect(g)}</td><td>{done(c.done(g))}</td></tr>)}
        </tbody></table>
      </div></div>
      <div className="card"><div className="title">M1 · Table feed nuts {done(m.nutsDone)}</div>
        <p className="small">Split nuts on the table screws: tighten the adjuster to take up the slack. Too far and the table binds at the screw’s worn middle. Slack now: about {m.cond.bx.toFixed(2)} mm on X — wind a handwheel back and forth with an indicator on the table to see it.</p>
        <div className="row tight">{[0.02, 0.05, 0.1].map((t) => <button key={t} className="btn sm" onClick={() => say(act((x) => M.adjustTableNuts(x, t)))}>Take up {t} (20 min)</button>)}
          <button className="btn sm" onClick={() => say(act((x) => M.adjustTableNuts(x, -0.02)))}>Ease 0.02</button></div>
      </div>
      <div className="card"><div className="title">M2 · Gibs {done(m.gibDone)}</div>
        <p className="small">The table and knee rock on their slack gibs: under a cut the cutter lifts out. Snug them, with a little drag.</p>
        <button className="btn sm" disabled={m.gibDone} onClick={() => say(act((x) => M.millGibs(x)))}>Adjust the gibs (40 min)</button>
      </div>
      <div className="card"><div className="title">M3 · Tram the head {done(m.tramDone)}</div>
        <p className="small">Indicator on an arm in the spindle, swung over the table: the difference between left and right over 100 mm. A head out of tram leaves a flat stepped, and tips a slot’s floor. Read it, loosen the head bolts, nudge it the amount, lock, read again.</p>
        <div className="row tight">
          <button className="btn sm" onClick={() => toast(act((x) => M.readTram(x)), 'info')}>Sweep the indicator (10 min)</button>
          <input className="mono" style={{ width: 80 }} value={over} onChange={(e) => setOver(e.target.value)} aria-label="Nudge the head by (mm over 100)" />
          <button className="btn sm" onClick={() => say(act((x) => M.nudgeHead(x, parseFloat(over) || 0)))}>Nudge the head (15 min)</button>
        </div>
        {m.tramRead != null && <p className="small mono">Last reading: {m.tramRead >= 0 ? '+' : ''}{m.tramRead.toFixed(2)} mm over 100</p>}
      </div>
      <div className="card"><div className="title">M4 · Square the vise {done(m.viseDone)}</div>
        <p className="small">Indicator on the spindle, against the fixed jaw: wind the table 100 mm and watch the needle. A vise off square sends a keyway across the shaft as it goes. Tap it round with a soft hammer by the amount, tighten, read again.</p>
        <div className="row tight">
          <button className="btn sm" onClick={() => toast(act((x) => M.readVise(x)), 'info')}>Run along the jaw (10 min)</button>
          <input className="mono" style={{ width: 80 }} value={jaw} onChange={(e) => setJaw(e.target.value)} aria-label="Tap the vise by (mm over 100)" />
          <button className="btn sm" onClick={() => say(act((x) => M.tapVise(x, parseFloat(jaw) || 0)))}>Tap it round (8 min)</button>
        </div>
        {m.viseRead != null && <p className="small mono">Last reading: {m.viseRead >= 0 ? '+' : ''}{m.viseRead.toFixed(2)} mm over 100</p>}
      </div>
    </div>
  );
}

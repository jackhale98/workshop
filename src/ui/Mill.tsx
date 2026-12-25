import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { act, nudge, setUI, toast, useGame, useUI } from '../app/store';
import * as M from '../game/mill';
import { MILL_DEFS, depthGrid, radiusAt, sectionAt, topHeight, toolPos, type Axis, type MillEvent, type MillKind, type MillMeasure, type MillState } from '../sim/mill';
import { INSTRUMENTS } from '../content/equipment';
import { TOOLING, dividingSigma, type ToolingId } from '../game/tooling';
import { SheetHandle } from './Lathe';
import { ToolingCard } from './Tooling';
import { useNarrow, useSection } from './Segments';
import { Coach } from './Coach';
import { activeGuide } from '../game/tutorial';
import { Wheel } from './Wheel';
import { JobInHand } from './JobInHand';
import { handPaper, type Paper } from './words';

const say = (e: MillEvent | MillEvent[] | string | null | undefined) => {
  if (!e) return;
  if (typeof e === 'string') { toast(e, 'warn'); return; }
  for (const x of Array.isArray(e) ? e : [e]) toast(x.message, x.type === 'bad' ? 'bad' : x.type === 'good' ? 'good' : x.type === 'warn' ? 'warn' : 'info');
};

/** Milling: on the lathe with the vertical slide, or on the mill. */
export function MillScreen() {
  const g = useGame();
  const [kind, setKind] = useState<MillKind>(g.hasMill && !g.flags.demo ? 'mill' : 'vslide');
  const [tab, setTab] = useSection<'machine' | 'restore' | 'tooling'>('mill-tab', 'machine');
  const narrow = useNarrow(979);
  const station = kind === 'vslide' ? !!(g.hasVSlide && g.mills?.vslide) : !!g.hasMill;
  return (
    <div className="stack mill-screen">
      <div className="row tight mill-head">
        <h1>Milling</h1>
        <span className="grow" />
        {narrow && <button className="btn sm" onClick={() => setUI({ modal: { kind: 'inhand' } })}>Drawing</button>}
        <div className="seg" role="tablist" aria-label="Which machine">
          <button role="tab" aria-selected={kind === 'vslide'} className={kind === 'vslide' ? 'on' : ''} onClick={() => setKind('vslide')}>On the lathe</button>
          <button role="tab" aria-selected={kind === 'mill'} className={kind === 'mill' ? 'on' : ''} onClick={() => setKind('mill')}>The mill</button>
        </div>
      </div>
      {station ? <Station key={kind} kind={kind} tab={tab} setTab={setTab} /> : (
        <>
          <Coach where="machine" />
          <div className="row tight">
            <button className={`btn sm ${tab !== 'tooling' ? 'primary' : ''}`} onClick={() => setTab('machine')}>Machine</button>
            <button className={`btn sm ${tab === 'tooling' ? 'primary' : ''}`} onClick={() => setTab('tooling')} data-coach="tab:mill-tooling">Tooling</button>
          </div>
          {tab === 'tooling' ? <CrossTooling /> : kind === 'vslide' ? <VSlide /> : <NoMill />}
        </>
      )}
    </div>
  );
}

/** Try milling now, in a ready-made shop that isn't saved (opens ?demo=mill). */
export function DemoLink() {
  const g = useGame();
  if (g.flags.demo) return null;
  return <a className="btn" href="?demo=mill">Try it in the demo shop</a>;
}

/** Tooling one machine makes for the other: the shop bootstrapping itself. */
function CrossTooling() {
  const g = useGame();
  const ids = (Object.keys(TOOLING) as ToolingId[]).filter((id) => TOOLING[id].madeOn === 'mill' || TOOLING[id].improves === 'mill');
  const dh = dividingSigma(g.tooling);
  const [open, setOpen] = useState('');
  return (
    <div className="stack">
      <p className="small">Each machine can make the other better. A part is only as good as the machine that made it, so improvements climb in turns: the lathe turns the mill a new table nut, the mill mills the lathe a new gib… and both together make a dividing head.</p>
      <div className="card"><div className="title">Dividing head {dh != null ? <span className="tag good">together</span> : <span className="tag warn">two parts to make</span>}</div>
        <p className="small">{dh != null ? `On the mill, a part in it turns by any division — eighths, twelfths — to about ±${(2 * dh).toFixed(2)}°.` : 'A spindle turned on the lathe and a body milled on the mill. Together they index any number of faces, holes or teeth on the mill.'}</p>
      </div>
      {ids.map((id) => <ToolingCard key={id} id={id} open={open === id} onToggle={() => setOpen(open === id ? '' : id)} />)}
    </div>
  );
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
      <button className="btn primary" data-coach="btn:mount-vslide" onClick={() => say(act((d) => M.mountVSlide(d)))}>Bolt the vertical slide on (30 min)</button>
    </div></div>
  );
  return null;
}

/** Which deck tab a step of the keyway guide happens on. */
const DECK_FOR_STEP: Record<string, 'setup' | 'wheels' | 'measure'> = {
  setup: 'setup', clamp: 'setup', cutter: 'setup', side: 'wheels', centre: 'wheels', top: 'wheels', end: 'wheels', start: 'wheels', cut: 'wheels', measure: 'measure', key: 'measure', out: 'setup',
};

type Deck = 'setup' | 'wheels' | 'measure';

function Station({ kind, tab, setTab }: { kind: MillKind; tab: 'machine' | 'restore' | 'tooling'; setTab: (t: 'machine' | 'restore' | 'tooling') => void }) {
  const g = useGame();
  const ui = useUI();
  const narrow = useNarrow(979);
  const s = g.mills?.[kind];
  const [deck, setDeck] = useSection<Deck>(`mill-deck-${kind}`, s?.item && s.st.tool ? 'wheels' : 'setup');
  // the deck follows the guide: the tab its step happens on
  const a = activeGuide(g);
  const stepId = a && a.guide.id === 'keyway' ? a.guide.steps[a.idx].id : null;
  // (measuring waits for the spindle to stop: the step begins with winding clear and stopping it, on the wheels)
  const spinning = !!s?.st.spindle;
  useEffect(() => {
    const want = stepId ? DECK_FOR_STEP[stepId] : null;
    if (!want || (want === 'measure' && spinning)) return;
    setDeck(want); setTab('machine');
  }, [stepId, spinning]); // eslint-disable-line react-hooks/exhaustive-deps
  // a cutter going in means the wheels are next
  const tool = s?.st.tool ?? null;
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } if (tool && s?.item && !stepId) setDeck('wheels'); }, [tool]); // eslint-disable-line react-hooks/exhaustive-deps
  // the mill's setup is made the first time you walk up to it
  useEffect(() => { if (!s && kind === 'mill') act((d) => { M.ensureMill(d); }); }, [s, kind]);
  const stationRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = stationRef.current; const vp = el?.querySelector('.viewport') as HTMLElement | null;
    if (!el || !vp) return;
    const fit = () => {
      const room = window.innerHeight - (vp.getBoundingClientRect().bottom + window.scrollY) - 6;
      const h = Math.max(window.innerHeight * 0.42, Math.min(window.innerHeight * 0.66, room));
      el.style.setProperty('--sheet-half', `${Math.round(h)}px`);
    };
    fit();
    const ro = new ResizeObserver(fit); ro.observe(vp);
    window.addEventListener('resize', fit);
    return () => { ro.disconnect(); window.removeEventListener('resize', fit); };
  });
  if (!s) return null;
  const work = !!(s.item && s.st.work);
  const shown: Deck | 'restore' | 'tooling' = tab !== 'machine' ? tab : !work ? 'setup' : deck;
  const items: { id: Deck | 'restore' | 'tooling'; label: string }[] = [
    { id: 'setup', label: 'Setup' }, { id: 'wheels', label: 'Wheels' }, { id: 'measure', label: 'Measure' },
    ...(kind === 'mill' ? [{ id: 'restore' as const, label: 'Restore' }] : []), { id: 'tooling', label: 'Tooling' },
  ];
  return (
    <div className="station mill-station" data-sheet={ui.sheet} ref={stationRef}>
      <div className="stack">
        <div className="viewport">
          {work ? <Views st={s.st} job={handPaper(g, ui.jobInHand)} flip={!!s.flip} /> : <EmptyVise />}
          <MillReadout kind={kind} />
        </div>
        {!narrow && <div className="panel"><header><h2>In hand</h2></header><div className="body"><JobInHand /></div></div>}
      </div>
      <div className="controls panel">
        <SheetHandle />
        <Coach where="machine" />
        <div className="tabs" role="tablist" aria-label="Mill controls">
          {items.map((t) => (
            <button key={t.id} role="tab" data-coach={t.id === 'tooling' ? 'tab:mill-tooling' : `tab:mill-${t.id}`} aria-selected={shown === t.id} className={shown === t.id ? 'on' : ''}
              onClick={() => { if (t.id === 'restore' || t.id === 'tooling') setTab(t.id); else { setTab('machine'); setDeck(t.id); } }}>{t.label}</button>
          ))}
        </div>
        <div className="body">
          {shown === 'setup' && <SetupCard kind={kind} />}
          {shown === 'wheels' && <Controls kind={kind} />}
          {shown === 'measure' && <MeasureCard kind={kind} />}
          {shown === 'restore' && <MillRestore />}
          {shown === 'tooling' && <CrossTooling />}
        </div>
      </div>
    </div>
  );
}

/** Under the view: the three dials, the cutter and whether it's turning. */
function MillReadout({ kind }: { kind: MillKind }) {
  const g = useGame();
  const st = g.mills![kind]!.st;
  const d = MILL_DEFS[kind];
  return (
    <div className="compact-readout mill-readout">
      {AXES.map((a) => { const div = (st[a].s - st[a].zero) / st[a].mmPerGrad; return <span key={a}><span className="label">{a.toUpperCase()}</span> <b className="mono">{div.toFixed(0)}</b><span className="small mono muted"> {(div * d.axes[a].mmPerGrad).toFixed(2)}</span></span>; })}
      <span className={st.spindle ? 'good' : 'muted'}>{st.tool ? `${M.toolLabel(st.tool).replace('End mill ', '⌀').replace(' mm', '').replace('Centre drill No. 2', 'CD')}${st.spindle ? ' ▶' : ''}` : '—'}</span>
    </div>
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
          <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Part to clamp" data-coach="sel:clamp-part">
            <option value="">— choose a part from the tray —</option>
            {g.parts.map((p) => <option key={p.id} value={p.id}>{p.label} · {p.wp.zEnd.toFixed(0)} long</option>)}
            {g.stock.some((x) => x.shape !== 'round') && <optgroup label="From the rack, as sawn">
              {g.stock.filter((x) => x.shape !== 'round').map((x) => <option key={x.id} value={`stock:${x.id}`}>{x.label}</option>)}
            </optgroup>}
          </select>
          <label className="row small"><input type="checkbox" checked={flip} onChange={(e) => setFlip(e.target.checked)} /> the other end out (the drawing measures from the end)</label>
          <button className="btn primary" disabled={!pick} onClick={() => say(act((x) => (pick.startsWith('stock:') ? M.clampStock(x, kind, pick.slice(6)) : M.clampPart(x, kind, pick, flip))))}>Clamp it in the vise (10 min)</button>
        </> : <>
          <div className="row"><span className="grow small"><b>{s.item.label}</b> in the vise{s.flip ? ', the other end out' : ''}.</span>
            <button className="btn sm" data-coach="btn:take-out" onClick={() => say(act((x) => M.unclampPart(x, kind)))}>Take it out</button></div>
          <div className="row tight">
            <select aria-label="Cutter" data-coach="sel:cutter" value={s.st.tool?.id ?? ''} onChange={(e) => say(act((x) => M.millSetTool(x, kind, e.target.value || null)))} style={{ flex: 1, minWidth: 0 }}>
              <option value="">— no cutter —</option>
              {tools.map((t) => <option key={t.id} value={t.id}>{M.toolLabel(t)}</option>)}
            </select>
            {s.st.spindle && <button className="btn sm danger" onClick={() => say(act((x) => M.millSpindle(x, kind, false)))}>Stop spindle</button>}
          </div>
          {!g.kit?.includes('endmills') && <p className="small warn">No end mills yet — just the drills. A set is in the Market.</p>}
          <TurnRow kind={kind} />
        </>}
      </div>
    </div>
  );
}

/** Turn the part in the vise about its own axis: for a second flat, a square, a hex, the next face of a block. */
function TurnRow({ kind }: { kind: MillKind }) {
  const g = useGame();
  const wk = g.mills![kind]!.st.work;
  if (!wk) return null;
  const dh = kind === 'mill' && dividingSigma(g.tooling) != null;
  const turns = wk.rect ? [90, 180] : dh ? [90, 60, 45, 30, 180] : [90, 60, 180];
  const nominal = Math.round(((wk.angle ?? 0) % 360 + 360) % 360 / 15) * 15 % 360;
  const label = (d: number) => (d === 90 ? '¼ turn' : d === 60 ? '⅙ turn' : d === 45 ? '⅛ turn' : d === 30 ? '1/12 turn' : '½ turn');
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="row tight" data-coach="row:turn">
        <span className="small">Turn it in the vise:</span>
        {turns.map((d) => <button key={d} className="btn sm" onClick={() => say(act((x) => M.millTurnPart(x, kind, d)))}>{label(d)}</button>)}
      </div>
      <p className="small muted" style={{ margin: 0 }}>
        {nominal ? `About ${nominal}° round from how it went in. ` : ''}
        {wk.rect ? 'A block turns onto its next face against the fixed jaw.' : `Quarters ${M.turnHow(g, kind, 90).how}; sixths ${M.turnHow(g, kind, 60).how}.`}
      </p>
    </div>
  );
}

const AXES: Axis[] = ['x', 'y', 'z'];

function Controls({ kind }: { kind: MillKind }) {
  const g = useGame();
  const narrow = useNarrow();
  const st = g.mills![kind]!.st;
  const d = MILL_DEFS[kind];
  return (
    <div className="panel"><div className="body stack">
        <div className="row machine-strip">
          <button data-coach="btn:mill-spindle" className={`btn lever ${st.spindle ? 'on' : 'primary'}`} disabled={!st.tool} onClick={() => say(act((x) => M.millSpindle(x, kind, !st.spindle)))}>{st.spindle ? '■ Stop spindle' : '▶ Start spindle'}</button>
          <span className="small muted">{st.tool ? M.toolLabel(st.tool) : 'No cutter in (Setup).'}</span>
        </div>
        <div className="wheels mill-wheels">
          {AXES.map((a) => {
            const div = (st[a].s - st[a].zero) / st[a].mmPerGrad;
            return (
              <div key={a} className="stack" style={{ alignItems: 'center', gap: 4 }} data-coach={`wheel:${a}`}>
                <Wheel label={d.axes[a].label} angle={div * 3.6} grads={100} size={narrow ? 92 : 118}
                  onTurn={(deg) => nudge((x) => say(M.millWheel(x, kind, a, deg / 3.6)))}
                  reading={`${div.toFixed(1)} div`} hint={narrow ? null : `${(div * st[a].mmPerGrad).toFixed(3)} mm`} />
                <div className="row tight">
                  <button className="btn sm" data-coach={`btn:touch-${a}`} onClick={() => say(act((x) => M.millTouchOff(x, kind, a)))}>Touch</button>
                  <button className="btn sm" onClick={() => nudge((x) => M.millZeroDial(x, kind, a))}>Zero</button>
                </div>
              </div>
            );
          })}
        </div>
        <details className="small"><summary>How the wheels go</summary>
          <p className="muted" style={{ margin: '4px 0 0' }}>{d.axes.x.hint}; {d.axes.y.hint}; {d.axes.z.hint}. A division is {d.axes.x.mmPerGrad} mm{d.axes.z.mmPerGrad !== d.axes.x.mmPerGrad ? ` (depth ${d.axes.z.mmPerGrad})` : ''}. Touch the side below centre height, the top from above, the end from beyond it — then zero and wind to the numbers, always coming at a number the same way.</p>
        </details>
      </div></div>
  );
}

function EmptyVise() {
  return (
    <svg viewBox="0 0 480 145" style={{ width: '100%', background: '#fffdf8', display: 'block' }} role="img" aria-label="An empty vise">
      <g fill="#efe9dc" stroke="#1b1d21"><rect x="60" y="24" width="250" height="26" /><rect x="60" y="96" width="250" height="26" /><rect x="170" y="122" width="30" height="16" /></g>
      <text x="185" y="78" fontSize="13" textAnchor="middle" fill="#4a4d52">Nothing in the vise: clamp a part (Setup)</text>
    </svg>
  );
}

/** What the drawing asks for, laid over the work: dashed, where it has to go. */
function Wanted({ job, len, x, y, sc }: { job: Paper; len: number; x: (u: number) => number; y: number; sc: number }) {
  const dash = { fill: 'none', stroke: '#a85c00', strokeWidth: 1.2, strokeDasharray: '5 3' };
  return <g pointerEvents="none">{job.features.map((f, i) => {
    if (f.kind === 'keyway') return <rect key={i} {...dash} x={x(f.s0)} y={y - (f.nominal / 2) * sc} width={(Math.min(f.s1, len) - f.s0) * sc} height={f.nominal * sc} rx={(f.nominal / 2) * sc} />;
    if (f.kind === 'xhole') return <circle key={i} {...dash} cx={x(f.s)} cy={y} r={(f.dia / 2) * sc} />;
    if (f.kind === 'holes') return f.pts.map(([s, v], k) => <circle key={`${i}.${k}`} {...dash} cx={x(s)} cy={y + v * sc} r={(f.dia / 2) * sc} />);
    if (f.kind === 'flat' || f.kind === 'flats') return <g key={i}>{[f.s0, f.s1].map((s, k) => (s > 0.2 && s < len - 0.2) && <line key={k} {...dash} x1={x(s)} x2={x(s)} y1={8} y2={132} />)}</g>;
    return null;
  })}</g>;
}

/** Top view (along × across) with the cut shaded by depth, and an end view through the cutter. */
function Views({ st, job, flip }: { st: MillState; job?: Paper; flip: boolean }) {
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
    <div>
      <svg viewBox={`0 0 ${W + 132} 145`} style={{ width: '100%', background: '#fffdf8', border: '1px solid var(--ink)' }} role="img" aria-label="The work from above and end on">
        <polygon points={prof.join(' ')} fill="#e7e4dc" stroke="#1b1d21" strokeWidth="1" />
        {grid && grid.d.map((dd, k) => {
          if (dd < 0.02) return null;
          const i = Math.floor(k / grid.nv), j = k % grid.nv;
          return <rect key={k} x={ox + (grid.u0 + i * grid.cell) * sc} y={oy + (grid.v0 + j * grid.cell) * sc} width={grid.cell * sc + 0.3} height={grid.cell * sc + 0.3} fill="#3d4a5c" opacity={Math.min(0.85, 0.2 + dd / 4)} />;
        })}
        <circle cx={ox + p.u * sc} cy={oy + p.v * sc} r={Math.max(1.5, r * sc)} fill="none" stroke={below ? '#b23a2a' : '#1b1d21'} strokeDasharray={below ? '' : '3 2'} strokeWidth="1.4" />
        {job && !flip && <Wanted job={job} len={wk.len} x={(u) => ox + u * sc} y={oy} sc={sc} />}
        {/* a rule along it, from the end */}
        {Array.from({ length: Math.floor(wk.len / 10) + 1 }, (_, k) => <g key={k}><line x1={ox + k * 10 * sc} x2={ox + k * 10 * sc} y1={134} y2={k % 5 ? 136 : 138} stroke="#1b1d21" strokeWidth=".7" />{(k % (wk.len > 60 ? 2 : 1) === 0) && <text x={ox + k * 10 * sc} y={144} fontSize="7.5" textAnchor="middle" fontFamily="var(--mono)">{k * 10}</text>}</g>)}
        {/* where the cutter is, and how far down */}
        <text x={2} y={9} fontSize="8.5" fontFamily="var(--mono)" fill="#4a4d52">from above · mm from the end</text>
        {st.tool && <text x={W - 2} y={9} fontSize="8.5" textAnchor="end" fontFamily="var(--mono)" fill={below ? '#b23a2a' : '#4a4d52'}>{below ? `${(topHeight(wk, 0) - p.w).toFixed(2)} below the top` : 'clear of the work'}</text>}
        {/* end view */}
        <g transform={`translate(${W + 8},0)`}>
          <rect x="0" y="0" width="124" height="134" fill="none" stroke="#1b1d2122" />
          {wk.rect
            ? <rect x={ex - radiusAt(wk, 0) * es} y={ey - topHeight(wk, 0) * es} width={2 * radiusAt(wk, 0) * es} height={2 * topHeight(wk, 0) * es} fill="#e7e4dc" stroke="#1b1d21" strokeDasharray="2 2" />
            : <circle cx={ex} cy={ey} r={R * es} fill="#e7e4dc" stroke="#1b1d21" strokeDasharray="2 2" />}
          <polyline points={sec.map(([v, w]) => `${ex + v * es},${ey - w * es}`).join(' ')} fill="none" stroke="#1b1d21" strokeWidth="1.4" />
          {st.tool && <rect x={ex + (p.v - r) * es} y={ey - (p.w + 6) * es} width={2 * r * es} height={6 * es} fill={below ? '#b23a2a55' : '#1b1d2133'} stroke="#1b1d21" strokeWidth=".8" />}
          <text x={60} y={143} fontSize="9" textAnchor="middle" fontFamily="var(--mono)">{p.u < 0 ? 'end view (cutter off the end)' : p.u > wk.len ? 'the far end' : `cut across at ${p.u.toFixed(1)}`}</text>
        </g>
      </svg>
    </div>
  );
}

const WHATS: MillMeasure[] = ['slot-width', 'under-slot', 'wall-near', 'wall-far', 'across-flat', 'hole-pin', 'floor-sweep'];

/** Instruments on the work in the vise: choose what to measure, where, and with what. */
function MeasureCard({ kind }: { kind: MillKind }) {
  const g = useGame();
  const st = g.mills![kind]!.st;
  const wk = st.work!;
  const [what, setWhat] = useState<MillMeasure>('slot-width');
  const [at, setAt] = useState(() => (wk.len / 3).toFixed(1));
  const [to2, setTo2] = useState(() => ((2 * wk.len) / 3).toFixed(1));
  const owned = g.instruments.filter((id) => INSTRUMENTS[id]?.measures.includes(M.MEASURE_KIND[what]));
  const [inst, setInst] = useState('');
  const use = owned.includes(inst) ? inst : owned[0] ?? '';
  const [log, setLog] = useState<string[]>([]);
  const hasKey = g.jobs.some((j) => j.status === 'active' && j.features.some((f) => f.kind === 'keyway'));
  const take = () => {
    const r = act((d) => M.millMeasure(d, kind, use, what, parseFloat(at) || 0, parseFloat(to2) || 0));
    if (typeof r === 'string') { toast(r, 'warn'); return; }
    const line = r.reading.ok
      ? `${M.MEASURE_LABEL[what]}${r.at ? ` ${r.at}` : ''}: ${r.reading.text}${r.reading.units === 'in' ? ' in' : ''} (${INSTRUMENTS[use].name.replace(/ \(.*\)$/, '')})${r.reading.note ? ` — ${r.reading.note}` : ''}`
      : `${M.MEASURE_LABEL[what]}: ${r.reading.text}${r.reading.note ? ` — ${r.reading.note}` : ''}`;
    setLog((l) => [line, ...l].slice(0, 8));
  };
  return (
    <div className="panel" data-testid="mill-measure"><header><h2>Measure</h2><span className="grow" /><span className="small muted">from the end facing out</span></header>
      <div className="body stack">
        <select aria-label="What to measure" data-coach="sel:measure" value={what} onChange={(e) => setWhat(e.target.value as MillMeasure)}>
          {WHATS.map((w) => <option key={w} value={w}>{M.MEASURE_LABEL[w]}</option>)}
        </select>
        <div className="row tight">
          {what === 'floor-sweep'
            ? <><label className="small">from</label><input className="mono" style={{ width: 70 }} aria-label="From (mm from the end)" value={at} onChange={(e) => setAt(e.target.value)} /><label className="small">to</label><input className="mono" style={{ width: 70 }} aria-label="To (mm from the end)" value={to2} onChange={(e) => setTo2(e.target.value)} /></>
            : what === 'hole-pin'
              ? <><label className="small">the hole near</label><input className="mono" style={{ width: 70 }} aria-label="Near (mm from the end)" value={at} onChange={(e) => setAt(e.target.value)} /></>
              : <><label className="small">at</label><input className="mono" style={{ width: 70 }} aria-label="At (mm from the end)" value={at} onChange={(e) => setAt(e.target.value)} /><span className="small">mm from the end</span></>}
        </div>
        <div className="row tight">
          <select aria-label="Instrument" value={use} onChange={(e) => setInst(e.target.value)} style={{ flex: 1, minWidth: 0 }}>
            {owned.length ? owned.map((id) => <option key={id} value={id}>{INSTRUMENTS[id].name}</option>) : <option value="">— nothing that takes this reading —</option>}
          </select>
          <button className="btn primary sm" disabled={!use} onClick={take}>Take a reading</button>
        </div>
        {hasKey && <button className="btn sm" data-coach="btn:try-key" onClick={() => toast(act((d) => M.tryKey(d, kind)), 'info')}>Try the customer’s key in the slot</button>}
        {log.length > 0 && <div className="small mono">{log.map((l, i) => <p key={i} style={{ margin: '2px 0', opacity: i ? 0.65 : 1 }}>{l}</p>)}</div>}
        <p className="small muted" style={{ margin: 0 }}>
          {what === 'wall-near' || what === 'wall-far' ? 'Take both walls: half the difference is how far the slot is off centre.'
            : what === 'under-slot' ? 'Depth below the crown = the shaft’s diameter − this.'
              : what === 'hole-pin' ? 'The pin is the biggest drill shank that goes in the hole.'
                : what === 'floor-sweep' ? 'An indicator on the spindle, the table wound along: shows a tilted or rising floor.'
                  : what === 'slot-width' ? 'Inside jaws read a touch small in a narrow slot. The customer’s key tells you more.'
                    : 'Measure at both ends of the flat: if they differ, the head’s out of tram.'}
        </p>
      </div>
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

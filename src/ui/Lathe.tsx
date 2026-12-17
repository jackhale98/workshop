import { useEffect, useRef, useState } from 'react';
import { act, getRoot, lathe, setUI, spindle, toast, useGame, useUI } from '../app/store';
import * as G from '../game/state';
import { centreHole, gearLabel, METRIC_PITCHES, MAX_OUT_SUPPORTED, diaByDial, feedMm, maxOD, tool, toolX, toolZ, xDialGrads, zReadout } from '../sim/lathe';
import { cuttingSpeed, spindleRpm, LUBE, type LubeMode } from '../sim/physics';
import { DRILLS, INSTRUMENTS, SOUTHFIELD_9, TOOLS } from '../content/equipment';
import { material } from '../content/materials';
import { ProfileView } from './ProfileView';
import { Wheel } from './Wheel';
import { useNarrow } from './Segments';
import { Coach } from './Coach';
import { hands, startLive, stopLive } from '../app/live';
import { liveCommit } from '../app/store';
import { fitCentre, fitDrill, removeCentre, removeDrill } from '../sim/manual';
import { Breakdown } from './Breakdown';
import { LatheScene } from '../render/latheScene';
import { evaluateNut, CLAMP_STUD, tryNut } from '../sim/fit';
import { ThreadingControls } from './ThreadDial';
import { FourJawPanel } from './FourJaw';
import { GearTab } from './GearTab';
import { Drawing } from './Drawing';
import { TOOLING, type ToolingId } from '../game/tooling';
import { LATHE_COMPONENTS } from '../game/machine';
import { ensureGeom } from '../app/geom';
import { getWasm } from '../geom/wasm';
import { spindleFrameMesh } from '../geom/solid';
import { startThreadGuide } from '../game/tutorial';
import type { MeasureTarget } from '../sim/measure';

export function LatheStation() {
  const g = useGame();
  const ui = useUI();
  const [zoom, setZoom] = useState<'fit' | 'tool'>('fit');
  useEffect(() => {
    startLive();
    // typing in a field, or turning a control that takes its own arrow keys (the measuring dial)
    const typing = (e: KeyboardEvent) => { const t = e.target as HTMLElement | null; return /^(INPUT|SELECT|TEXTAREA)$/.test(t?.tagName ?? '') || !!t?.closest?.('[data-ownkeys]'); };
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return;
      if (e.key === ' ') { hands.powerFeed = hands.powerFeed === 'off' ? 'long' : 'off'; liveCommit(); e.preventDefault(); return; }
      if (e.key === 'h' || e.key === 'H') { const sim = getRoot().game.lathe.sim; if (sim?.thread.tpi) { act((d) => { G.halfNut(d, d.lathe.sim!.thread.halfNut === 'open'); }); } return; }
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '[', ']', 'PageUp', 'PageDown', 'Shift'].includes(e.key)) {
        hands.keys.add(e.key);
        if (e.key !== 'Shift') e.preventDefault();
      }
    };
    const up = (e: KeyboardEvent) => { hands.keys.delete(e.key); };
    const blur = () => hands.keys.clear();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => { stopLive(); window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); hands.keys.clear(); };
  }, []);
  if (!g.lathe.owned || !g.lathe.sim) {
    return (
      <div className="panel"><header><h2>Lathe</h2></header><div className="body">
        <p>There’s an empty space where a lathe should go. Keep an eye on the classifieds.</p>
        <button className="btn" onClick={() => setUI({ screen: 'market' })}>Open the market</button>
      </div></div>
    );
  }
  const sim = g.lathe.sim;
  const wp = sim.wp;
  const od = wp ? maxOD(wp) : 0;
  const vc = wp ? cuttingSpeed(sim.rpm, Math.max(od, 1)) : 0;
  const dd = diaByDial(sim);
  return (
    <div className="station" data-sheet={ui.sheet}>
      <div className="stack">
        <div className="viewport">
          <div className="row tight" style={{ padding: 4, borderBottom: '1px solid var(--line)' }}>
            <div className="seg"><button className={ui.view === '2d' ? 'on' : ''} onClick={() => setUI({ view: '2d' })}>2D</button><button className={ui.view === '3d' ? 'on' : ''} onClick={() => setUI({ view: '3d' })}>3D</button></div>
            {ui.view === '2d' && <div className="seg"><button className={zoom === 'fit' ? 'on' : ''} onClick={() => setZoom('fit')}>Fit</button><button className={zoom === 'tool' ? 'on' : ''} onClick={() => setZoom('tool')}>Tool</button></div>}
            <span style={{ flex: 1 }} />
            <button className="btn sm" onClick={() => setUI({ muted: !ui.muted })} aria-pressed={ui.muted}>{ui.muted ? 'Sound off' : 'Sound on'}</button>
          </div>
          {ui.view === '2d' ? <ProfileView zoom={zoom} /> : <Scene3D />}
          <div className="compact-readout mono">
            <span>X <b>{xDialGrads(sim).toFixed(1)}</b> div{dd != null ? <> · Ø<b>{dd.toFixed(3)}</b></> : null}</span>
            <span>Z <b>{zReadout(sim).toFixed(2)}</b></span>
            <span>{sim.spindleOn ? `${sim.rpm} rpm` : 'stopped'}</span>
          </div>
          <div className="readouts">
            <div><span className="label">X dial</span><b>{xDialGrads(sim).toFixed(0)} <small className="muted">div</small></b><span className="small mono">{(xDialGrads(sim) * 0.0508).toFixed(2)} mm off Ø</span></div>
            <div><span className="label">Z readout</span><b>{zReadout(sim).toFixed(2)}</b><span className="small mono">mm from zero</span></div>
            <div><span className="label">{dd != null ? 'Ø by dial' : 'Speed'}</span><b>{dd != null ? dd.toFixed(3) : `${sim.spindleOn ? sim.rpm : 0}`}</b><span className="small mono">{dd != null ? 'mm (assist)' : `rpm · ${vc.toFixed(0)} m/min`}</span></div>
          </div>
          <div className="readouts" style={{ borderTop: '1px solid var(--line)' }}>
            <div><span className="label">Tool</span><span className="small">{TOOLS[sim.toolId].name}</span><span className="small mono"> wear {(100 * (sim.wear[sim.toolId] ?? 0)).toFixed(0)}%</span></div>
            <div><span className="label">Feed · lube</span><span className="small mono">{feedMm(sim).toFixed(2)} mm/rev · {LUBE[sim.lube].label}</span></div>
            <div><span className="label">Work</span><span className="small mono">{wp ? `${material(wp.materialId).name.split(' ')[0]} ${wp.tempC.toFixed(0)} °C` : 'nothing chucked'}</span></div>
          </div>
          <LiveStrip />
          <div className="captions" aria-live="polite">
            {ui.captions.length === 0 && <div className="muted">Sound captions appear here.</div>}
            {ui.captions.slice(0, 2).map((c) => <div key={c.id} className={c.kind} title={c.text}>{c.text}</div>)}
          </div>
        </div>
      </div>
      <div className="controls panel">
        <SheetHandle />
        <Coach where="lathe" />
        <div className="tabs" role="tablist">
          {(g.gear ? ['setup', 'machine', 'measure', 'restore', 'gear'] as const : ['setup', 'machine', 'measure', 'restore'] as const).map((t) => (
            <button key={t} data-coach={`tab:${t}`} role="tab" aria-selected={ui.latheTab === t} className={ui.latheTab === t ? 'on' : ''} onClick={() => setUI({ latheTab: t })}>{t}</button>
          ))}
        </div>
        <div className="body">
          {g.lathe.seized && ui.latheTab !== 'restore' && <p className="warn"><b>Seized.</b> Open Restore to free it.</p>}
          {ui.latheTab === 'setup' && <SetupTab />}
          {ui.latheTab === 'machine' && <MachineDeck />}
          {ui.latheTab === 'measure' && <MeasureTab />}
          {ui.latheTab === 'restore' && <RestoreTab />}
          {ui.latheTab === 'gear' && <GearTab />}
        </div>
      </div>
    </div>
  );
}

function Scene3D() {
  const ref = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<LatheScene | null>(null);
  const g = useGame();
  const sim = g.lathe.sim!;
  useEffect(() => {
    if (!ref.current) return;
    try { sceneRef.current = new LatheScene(ref.current); } catch { toast('3D view unavailable on this device — the 2D view has everything.', 'warn'); }
    const onR = () => sceneRef.current?.resize();
    window.addEventListener('resize', onR);
    return () => { window.removeEventListener('resize', onR); sceneRef.current?.dispose(); sceneRef.current = null; };
  }, []);
  // off-centre work: rebuild its solid a few times a second at most (a boolean on a phone is ~10 ms)
  const solidRef = useRef<{ key: string; at: number; solid: { key: string; positions: Float32Array; indices: Uint32Array } | null }>({ key: '', at: 0, solid: null });
  const [, kick] = useState(0);
  useEffect(() => {
    const wp = sim.wp;
    const w = getWasm();
    const f = sim.four;
    const wants = !!wp && !!w && (!!f?.offAxis || !!wp.geom);
    let timer: ReturnType<typeof setTimeout> | null = null;
    if (!wants) solidRef.current = { key: '', at: 0, solid: null };
    else {
      const key = `${wp!.id}:${wp!.zEnd.toFixed(3)}:${f ? `${f.ex.toFixed(3)},${f.ey.toFixed(3)}` : ''}:${wp!.outer.r.reduce((a, b, i) => a + b * ((i % 7) + 1), 0).toFixed(3)}:${wp!.inner.r.reduce((a, b) => a + b, 0).toFixed(3)}`;
      const now = performance.now();
      if (key !== solidRef.current.key) {
        if (now - solidRef.current.at > 250) {
          const m = spindleFrameMesh(w!, sim);
          solidRef.current = { key, at: now, solid: m ? { key, positions: m.positions, indices: m.indices } : null };
        } else timer = setTimeout(() => kick((k) => k + 1), 260);
      }
    }
    const gripR = f ? (f.base.outer.r[Math.max(0, Math.floor((f.base.jawZ ?? 0) / 0.05) - 1)] || f.base.stockDia / 2) : 0;
    sceneRef.current?.update({
      wp: sim.wp, toolZ: toolZ(sim), toolX: toolX(sim), toolKind: tool(sim).kind, spindleOn: sim.spindleOn, rpm: sim.rpm,
      solid: solidRef.current.solid, chuckKind: sim.chuckKind, four: f ? { ex: f.ex, ey: f.ey, gripR } : null, dog: sim.dog ?? null,
      tail: { tip: sim.tail.tip, centre: !!sim.tail.centre, drillDia: sim.tail.drill?.dia ?? null },
    });
    return () => { if (timer) clearTimeout(timer); };
  });
  return <canvas ref={ref} aria-label="3D view of the lathe (drag to orbit)" />;
}

function SetupTab() {
  const g = useGame();
  const sim = g.lathe.sim!;
  const wp = sim.wp;
  const round = g.stock.filter((s) => s.shape === 'round' || s.shape === 'square');
  const [pick, setPick] = useState(round[0]?.id ?? '');
  const [stick, setStick] = useState(40);
  const [flip, setFlip] = useState(true);
  const [grip, setGrip] = useState(12);
  // between centres only parts (with centre holes) go on
  const pk = sim.chuckKind === 'centres' && !pick.startsWith('part:') && g.parts[0] ? `part:${g.parts[0].id}` : pick;
  const chosen = sim.chuckKind === 'centres' ? undefined : round.find((s) => s.id === pk);
  const part = pk.startsWith('part:') ? g.parts.find((p) => `part:${p.id}` === pk) : undefined;
  const od = wp ? maxOD(wp) : chosen?.dia ?? 25;
  const m = wp ? material(wp.materialId) : chosen ? material(chosen.materialId) : null;
  const rec = m ? spindleRpm((m.hssSpeed[0] + m.hssSpeed[1]) / 2 * (TOOLS[sim.toolId].toolMaterial === 'carbide' ? 2.5 : 1), od) : null;
  return (
    <div className="stack">
      <h3 className="label">Workholding — {sim.chuckKind === 'four' ? 'four-jaw chuck' : sim.chuckKind === 'centres' ? 'between centres' : 'three-jaw chuck'}</h3>
      {!wp && !g.lathe.seized && (
        <div className="seg" aria-label="Which chuck">
          <button className={sim.chuckKind === 'three' ? 'on' : ''} onClick={() => act((d) => G.mountChuck(d, 'three'))}>Three-jaw</button>
          {g.hasFourJaw && <button className={sim.chuckKind === 'four' ? 'on' : ''} onClick={() => { act((d) => G.mountChuck(d, 'four')); void ensureGeom(); }}>Four-jaw (15 min)</button>}
          <button className={sim.chuckKind === 'centres' ? 'on' : ''} onClick={() => act((d) => G.mountChuck(d, 'centres'))}>Centres (10 min)</button>
        </div>
      )}
      {wp && sim.chuckKind === 'centres' ? (
        <div className="row"><span className="grow small">Between centres: {wp.origin ? `${wp.origin.label} — ` : ''}{material(wp.materialId).name}, {wp.zEnd.toFixed(1)} long, {sim.onMandrel ? 'on the mandrel' : 'the dog on the left end'}. {sim.tail.centre?.seated ? '' : <b className="warn">Bring the tailstock centre up before you start.</b>}</span>
          <button className="btn" onClick={() => act((d) => G.unchuck(d))}>Take it out</button></div>
      ) : wp ? (
        <div className="row"><span className="grow small">Chucked: {wp.origin ? `${wp.origin.label} — ` : ''}{material(wp.materialId).name}, {sim.four?.base.geom?.profile ? `□${sim.four.base.stockDia.toFixed(1)} square` : `Ø${(sim.four?.offAxis ? maxOD(sim.four.base) : maxOD(wp)).toFixed(2)}`}{sim.four?.offAxis ? ' (swinging off-centre)' : ''}, {(wp.zEnd - (wp.jawZ ?? 0)).toFixed(1)} mm out of the jaws.</span>
          <button className="btn" onClick={() => act((d) => G.unchuck(d))}>Unchuck</button></div>
      ) : null}
      {wp && !wp.origin && sim.chuckKind === 'three' && <BarControls />}
      {wp && sim.four && <FourJawPanel />}
      {wp ? null : (
        <div className="stack">
          {sim.chuckKind === 'centres' && g.parts.length === 0 && <p className="small muted">Nothing in the parts tray. Cut a part to length in a chuck and centre drill both ends first.</p>}
          <select value={pk} onChange={(e) => setPick(e.target.value)} style={{ width: '100%' }} aria-label="What to chuck">
            {sim.chuckKind !== 'centres' && <optgroup label="Stock">{round.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</optgroup>}
            {g.parts.length > 0 && <optgroup label="Parts tray (second operation)">{g.parts.map((p) => <option key={p.id} value={`part:${p.id}`}>{p.label}</option>)}</optgroup>}
          </select>
          {chosen && <div className="row"><span className="label">Stickout</span><input type="range" min={8} max={Math.min(MAX_OUT_SUPPORTED, chosen.length - 8)} value={Math.min(stick, chosen.length - 8)} onChange={(e) => setStick(+e.target.value)} style={{ flex: 1 }} /><span className="mono">{Math.min(stick, chosen.length - 8)} mm</span></div>}
          {chosen && <p className="small muted">L:D {(Math.min(stick, chosen.length - 8) / chosen.dia).toFixed(1)} — past ~3 the work springs away from the tool; past ~5 it chatters.{Math.min(stick, chosen.length - 8) > 5 * chosen.dia ? ' That far out it wants the tailstock centre.' : ''}</p>}
          {part && <>
            <div className="row"><span className="label">End out</span>
              <div className="seg"><button className={!flip ? 'on' : ''} onClick={() => setFlip(false)}>As it came off</button><button className={flip ? 'on' : ''} onClick={() => setFlip(true)}>Turned round (parted end out)</button></div></div>
            {sim.chuckKind === 'centres' ? (centreHole(part.wp, 'start') && centreHole(part.wp, 'end')
              ? <p className="small muted">It rides on its two centre holes and comes back to the same axis every time. The dog goes on the left end: you can’t turn under it.</p>
              : g.tooling.mandrel.made
                ? <p className="small muted">No centre holes: it goes on the ⅝ in mandrel by its bore ({TOOLING.mandrel.effect(g.tooling.mandrel.q)}). You can turn all of the outside.</p>
                : <p className="small warn">No centre holes in both ends — and no mandrel to put a bored part on (Restore → Tooling).</p>) : <>
            <div className="row"><span className="label">In the jaws</span><input type="range" min={5} max={Math.max(5, Math.floor(part.wp.zEnd - 3))} value={Math.min(grip, Math.floor(part.wp.zEnd - 3))} onChange={(e) => setGrip(+e.target.value)} style={{ flex: 1 }} /><span className="mono">{Math.min(grip, Math.floor(part.wp.zEnd - 3))} mm</span></div>
            <p className="small muted">Grip it on a finished diameter and it carries the chuck’s runout (≈{(sim.cond.chuckTir).toFixed(2)} mm TIR) — check it with the DTI. A soft collar or a bit of shim protects the finish.</p>
            </>}
          </>}
          <button className="btn primary" data-coach="btn:chuck" disabled={!chosen && !part} onClick={() => {
            const e = part
              ? act((d) => G.chuckPart(d, part.id, flip, Math.min(grip, part.wp.zEnd - 3)))
              : act((d) => G.chuckStock(d, pk, Math.min(stick, (chosen?.length ?? 60) - 8)));
            if (!e) setUI({ latheTab: 'machine' });
          }}>{sim.chuckKind === 'centres' ? 'Put it between centres (3 min)' : 'Chuck it (1 min)'}</button>
        </div>
      )}
      <h3 className="label">Tailstock drill chuck</h3>
      <TailstockSetup />
      <h3 className="label">Tool (lantern toolpost — 3 min to change)</h3>
      <div className="row tight">
        {g.tools.map((t) => <button key={t} data-coach={`btn:tool-${t}`} className={`btn sm ${sim.toolId === t ? 'on' : ''}`} onClick={() => lathe({ kind: 'tool', toolId: t })}>{TOOLS[t].name.replace(' (ground)', '')}</button>)}
      </div>
      <h3 className="label">Spindle speed (belt &amp; back gear)</h3>
      <div className="row tight">
        {SOUTHFIELD_9.speeds.map((r) => (
          <button key={r} className={`btn sm ${sim.rpm === r ? 'on' : ''}`} onClick={() => lathe({ kind: 'spindle', rpm: r, on: sim.spindleOn })}>
            {r}<span className="muted small"> · {cuttingSpeed(r, Math.max(od, 1)).toFixed(0)}m/min</span>
          </button>
        ))}
      </div>
      {rec && m && <p className="small muted">{m.name}: HSS ≈ {m.hssSpeed[0]}–{m.hssSpeed[1]} m/min → about {rec.toFixed(0)} rpm at Ø{od.toFixed(1)}. <button className="btn sm" onClick={() => setUI({ screen: 'binder', binderPage: 'speeds-feeds' })}>Binder</button></p>}
      <h3 className="label">Power feed (mm/rev)</h3>
      <div className="row tight">
        {SOUTHFIELD_9.feedsIn.map((f, i) => <button key={f} className={`btn sm ${sim.feedIdx === i ? 'on' : ''}`} onClick={() => lathe({ kind: 'feed', idx: i })}>{(f * 25.4).toFixed(2)}</button>)}
      </div>
      <p className="small muted">The gearbox is marked {SOUTHFIELD_9.feedsIn[sim.feedIdx].toFixed(3)} in/rev. Theoretical Ra = f²/(32·r<sub>ε</sub>) ≈ {((feedMm(sim) ** 2) / (32 * Math.max(TOOLS[sim.toolId].noseRadius, 0.05)) * 1000).toFixed(2)} µm.</p>
      <ThreadSetup />
      <h3 className="label">Lubrication</h3>
      <div className="seg">{(['dry', 'oil'] as LubeMode[]).map((l) => <button key={l} className={sim.lube === l ? 'on' : ''} onClick={() => lathe({ kind: 'lube', mode: l })}>{LUBE[l].label}</button>)}</div>
      <div className="row" style={{ marginTop: 8 }}>
        <button className={`btn ${sim.spindleOn ? 'on' : 'primary'}`} disabled={g.lathe.seized} onClick={() => spindle(!sim.spindleOn)}>{sim.spindleOn ? 'Stop spindle' : 'Start spindle'}</button>
        <button className="btn" onClick={() => setUI({ latheTab: 'machine' })}>Go to the machine →</button>
      </div>
    </div>
  );
}

function ThreadSetup() {
  const g = useGame();
  const sim = g.lathe.sim!;
  const cur = sim.thread.metric ? `m${sim.thread.metric.pitch}` : sim.thread.tpi ? String(sim.thread.tpi) : 'feeds';
  const [tpi, setTpi] = useState<string>(cur);
  return (
    <>
      <h3 className="label">Change gears — threading</h3>
      <div className="row tight">
        <select aria-label="Change gears" value={tpi} onChange={(e) => setTpi(e.target.value)}>
          <option value="feeds">Power feeds</option>
          <optgroup label="Inch (the gear chart)">{SOUTHFIELD_9.threadsTpi.map((t) => <option key={t} value={String(t)}>{t} TPI</option>)}</optgroup>
          {sim.cond.metricTrain && <optgroup label={`Metric (through the ${sim.cond.metricTrain} train)`}>{METRIC_PITCHES.map((p) => <option key={p} value={`m${p}`}>{p} mm pitch</option>)}</optgroup>}
        </select>
        <button className="btn sm" data-coach="btn:gears" disabled={tpi === cur || sim.thread.halfNut !== 'open'} onClick={() => lathe(tpi.startsWith('m') ? { kind: 'gears', tpi: null, metric: +tpi.slice(1) } : { kind: 'gears', tpi: tpi === 'feeds' ? null : +tpi })}>Change gears ({SOUTHFIELD_9.gearChangeMin} min)</button>
        <span className="small muted">Now: {gearLabel(sim)}</span>
      </div>
      <h3 className="label">Top slide</h3>
      <div className="seg">
        <button className={sim.compoundDeg === 0 ? 'on' : ''} onClick={() => lathe({ kind: 'compound', deg: 0 })}>Parallel to the bed</button>
        <button data-coach="btn:compound" className={sim.compoundDeg !== 0 ? 'on' : ''} onClick={() => lathe({ kind: 'compound', deg: 60.5 })}>Swung to 29½° (threading)</button>
      </div>
    </>
  );
}

function AssistsPanel() {
  const g = useGame();
  const sim = g.lathe.sim!;
  const t = tool(sim);
  const [feedTo, setFeedTo] = useState(-20);
  const [refDia, setRefDia] = useState('');
  const [drillId, setDrillId] = useState(DRILLS.find((d) => d.dia > 10.2)?.id ?? DRILLS[0].id);
  const [depth, setDepth] = useState(30);
  const dial = (grads: number) => lathe({ kind: 'dial', axis: 'x', grads });
  return (
    <div className="stack">
      {!sim.wp && <p className="warn small">Chuck something first (Setup).</p>}
      <p className="small muted">Assists issue the same machine commands as your hands (D2). Use them to step through a setup quickly; the game is played on the wheels.</p>
      <h3 className="label">Cross-slide in exact divisions</h3>
      <div className="inc">
        {[-10, -5, -1, 1, 5, 10].map((v) => <button key={v} className="btn sm" onClick={() => dial(v)}>{v > 0 ? `in ${v}` : `out ${-v}`}</button>)}
      </div>
      <div className="row tight">
        <button className="btn sm" onClick={() => dial(-100)}>Wind out 1 turn</button>
        <button className="btn sm" onClick={() => dial(100)}>Wind in 1 turn</button>
        <button className="btn sm" onClick={() => lathe({ kind: 'touchOff', axis: 'x' })} title="Assist: brings the tool to the surface, approaching inward, and zeroes the dial">Touch off X (assist)</button>
      </div>
      <div className="row tight">
        <button className="btn sm" onClick={() => { lathe({ kind: 'zero', axis: 'x', refDia: refDia ? +refDia : null }); toast(refDia ? `Dial zeroed at Ø${refDia} — Ø by dial shown.` : 'Dial collar zeroed.', 'info'); }}>Zero X dial here</button>
        <input type="number" placeholder="Ø at zero (opt.)" value={refDia} onChange={(e) => setRefDia(e.target.value)} style={{ width: 150 }} />
      </div>

      <h3 className="label">Carriage (Z) — handwheel</h3>
      <div className="inc">
        {[-10, -1, -0.1, 0.1, 1, 10].map((v) => <button key={v} className="btn sm" onClick={() => lathe({ kind: 'jogZ', delta: v })}>{v > 0 ? `+${v}` : v}</button>)}
      </div>
      <p className="small muted">−Z moves towards the chuck. Moving the carriage with the tool in the work is a hand-fed cut (rougher finish).</p>
      <h3 className="label">Top slide — facing depth, 1 div ≈ 0.025 mm</h3>
      <div className="inc">
        {[-10, -5, -1, 1, 5, 10].map((v) => <button key={v} className="btn sm" onClick={() => lathe({ kind: 'dial', axis: 'top', grads: v })}>{v > 0 ? `in ${v}` : `out ${-v}`}</button>)}
      </div>
      <div className="row tight">
        <button className="btn sm" onClick={() => lathe({ kind: 'touchOff', axis: 'z' })}>Touch off face (assist)</button>
        <button className="btn sm" onClick={() => lathe({ kind: 'zero', axis: 'z' })}>Zero Z readout</button>
      </div>

      <h3 className="label">Assisted passes (automatic)</h3>
      <div className="row tight">
        <span>Power-feed Z to</span>
        <input type="number" step="0.5" value={feedTo} onChange={(e) => setFeedTo(+e.target.value)} style={{ width: 96 }} />
        <span className="mono">mm</span>
        <button className="btn primary" onClick={() => lathe({ kind: 'feedZ', to: feedTo })}>{t.kind === 'parting' ? 'Move' : 'Feed'}</button>
      </div>
      <p className="small muted">{sim.carriageStop ? `Carriage stop fitted: the feed knocks off within ±${(2 * (sim.cond.stopRepeat ?? 0.01)).toFixed(3)} mm.` : 'No carriage stop: you knock the feed off by eye (±0.08 mm).'}</p>
      <div className="row tight">
        <button className="btn" disabled={t.kind !== 'turning'} onClick={() => lathe({ kind: 'face' })}>Face to centre</button>
        <button className="btn" disabled={t.kind !== 'parting'} onClick={() => lathe({ kind: 'partOff', partId: `part-${g.day}-${Math.round(g.minute)}-${g.parts.length}` })}>Part off here</button>
      </div>
      <div className="row tight">
        <span>Tailstock drill</span>
        <select value={drillId} onChange={(e) => setDrillId(e.target.value)}>{DRILLS.map((d) => <option key={d.id} value={d.id}>{d.label} ({d.dia.toFixed(2)})</option>)}</select>
        <input type="number" value={depth} onChange={(e) => setDepth(+e.target.value)} style={{ width: 70 }} /><span className="mono">mm</span>
        <button className="btn" onClick={() => { const d = DRILLS.find((x) => x.id === drillId)!; lathe({ kind: 'drill', dia: d.dia, depth, label: d.label }); }}>Drill</button>
      </div>
    </div>
  );
}

function MeasureTab() {
  const g = useGame();
  const ui = useUI();
  const sim = g.lathe.sim!;
  const [inst, setInst] = useState(g.instruments.includes('mic-0-1') ? 'mic-0-1' : 'calipers');
  const [kind, setKind] = useState<MeasureTarget['kind']>('od');
  const [partId, setPartId] = useState<string>('');
  const part = g.parts.find((p) => p.id === partId);
  const wp = part ? part.wp : sim.wp;
  const target: MeasureTarget = kind === 'length' ? { kind } : { kind, s: ui.measureS };
  return (
    <div className="stack">
      <div className="row">
        <span className="label">Measure</span>
        <select value={partId} onChange={(e) => setPartId(e.target.value)}>
          <option value="">work in the chuck</option>
          {g.parts.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
      </div>
      <div className="row tight">
        {g.instruments.map((i) => <button key={i} className={`btn sm ${inst === i ? 'on' : ''}`} onClick={() => { setInst(i); if (!INSTRUMENTS[i].measures.includes(kind)) setKind(INSTRUMENTS[i].measures[0]); }}>{INSTRUMENTS[i].name}</button>)}
      </div>
      <div className="row">
        <div className="seg">{(['od', 'id', 'length', 'runout', 'pd'] as const).filter((k) => k !== 'pd' || INSTRUMENTS[inst].measures.includes('pd')).map((k) => <button key={k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{k === 'od' ? 'Outside Ø' : k === 'id' ? 'Bore Ø' : k === 'length' ? (part || wp?.origin ? 'Length' : 'Stickout') : k === 'pd' ? 'Thread pitch Ø' : 'Runout'}</button>)}</div>
      </div>
      {kind !== 'length' && wp && <MeasureDial s={ui.measureS} max={wp.zEnd} />}
      <div className="row">
        <button className="btn primary" data-coach="btn:measure" disabled={!wp} onClick={() => {
          const r = act((d) => G.measureOnLathe(d, inst, target, part ? d.parts.find((x) => x.id === part.id) : undefined));
          if (typeof r !== 'string' && !r.ok && r.note) toast(r.note, 'warn');
        }}>Take reading ({INSTRUMENTS[inst].timeMin} min)</button>
        <button className="btn" onClick={() => act((d) => G.waitCool(d, 10))}>Let it cool 10 min</button>
        {wp?.thread && <button className="btn" data-coach="btn:trynut" onClick={() => { const r = act((d) => G.tryClampNut(d, part?.id)); toast(typeof r === 'string' ? r : r.feel, typeof r === 'string' ? 'warn' : r.verdict === 'good' || r.verdict === 'snug' ? 'good' : 'warn'); }}>Try {G.nutFor(g, wp).name} (1 min)</button>}
      </div>
      {wp && kind === 'od' && <p className="small muted">Rule of ten: {INSTRUMENTS[inst].name.split(' (')[0]} is good for tolerances of about ±{(INSTRUMENTS[inst].resolution * (INSTRUMENTS[inst].units === 'imperial' ? 25.4 : 1) * 5).toFixed(3)} mm.</p>}
      <table className="paper">
        <thead><tr><th>Instrument</th><th>What</th><th>Reading</th></tr></thead>
        <tbody>
          {g.readings.slice(0, 8).map((r, i) => (
            <tr key={i}><td className="small">{INSTRUMENTS[r.instrumentId].name.split(' (')[0]}</td><td className="small">{r.target.kind}{'s' in r.target ? ` @ ${r.target.s}` : ''}</td><td className="mono">{r.ok && r.units === 'in' ? <>{r.mm.toFixed(3)} mm<span className="muted small"> ({r.text} on the dial)</span></> : r.text}{r.note ? <div className="small warn">{r.note}</div> : null}</td></tr>
          ))}
        </tbody>
      </table>
      {wp && <>
        <h3 className="label">Error breakdown — why is it this size?</h3>
        <Breakdown wp={wp} s={ui.measureS} />
      </>}
    </div>
  );
}

/**
 * Slide the instrument along the work with a dial instead of typing a position:
 * one turn = 20 mm (fine 5:1 below it). The marker on the profile follows.
 */
function MeasureDial({ s, max }: { s: number; max: number }) {
  const [fine, setFine] = useState(false);
  const mmPerDeg = (fine ? 4 : 20) / 360;
  const move = (d: number) => {
    const cur = getRoot().ui.measureS;
    const next = Math.min(max, Math.max(0, cur + d * mmPerDeg));
    setUI({ measureS: Math.round(next * 20) / 20 });
  };
  return (
    <div className="row" style={{ alignItems: 'center', flexWrap: 'nowrap' }}>
      <Wheel label="Instrument position" angle={-s * 18} onTurn={(d) => move(-d)} size={112}
        reading={`${s.toFixed(2)} mm`} hint="from the end face" />
      <div className="stack" style={{ minWidth: 0 }}>
        <p className="small" style={{ margin: 0 }}>Turn the dial to slide the {`instrument`} along the work — clockwise moves it towards the end face. The orange line on the profile shows where it sits. You can also tap the profile.</p>
        <button className={`btn sm ${fine ? 'on' : ''}`} onClick={() => setFine((f) => !f)}>Fine 5:1</button>
      </div>
    </div>
  );
}

function RestoreTab() {
  const g = useGame();
  const sim = g.lathe.sim!;
  return (
    <div className="stack">
      {/* the machine's restorations, in the order the registry lists them (game/machine.ts) */}
      {LATHE_COMPONENTS.filter((c) => c.code && RESTORE_CARDS[c.id]).map((c) => { const Card = RESTORE_CARDS[c.id]; return <Card key={c.id} />; })}
      {g.flags.metricStory && <ProjectCard />}
      {(Object.keys(TOOLING) as ToolingId[]).filter((id) => TOOLING[id].madeOn === 'lathe' || TOOLING[id].improves === 'lathe').map((id) => <ToolingCard key={id} id={id} />)}
      <div className="card">
        <div className="title">Bench grinder · touch up HSS tools</div>
        <div className="row tight">
          {g.tools.filter((t) => TOOLS[t].toolMaterial === 'hss').map((t) => (
            <button key={t} className="btn sm" onClick={() => act((d) => G.regrind(d, t))}>{TOOLS[t].name.split(' (')[0]} · wear {(100 * (sim.wear[t] ?? 0)).toFixed(0)}%</button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** R0: the seized carriage. */
function FreeCard() {
  const g = useGame();
  return (
    <div className="card">
      <div className="title">R0 · Free the seized carriage</div>
      <p className="small">Clean and oil the ways, leadscrews and oil cups; work everything free a little at a time. (~2½ h)</p>
      <button className="btn primary" data-coach="btn:free" disabled={!g.lathe.seized} onClick={() => act((d) => G.freeLathe(d))}>{g.lathe.seized ? 'Free it' : 'Done ✓'}</button>
    </div>
  );
}

/** R1: lost motion on the cross-slide, and the nut that fixes it. */
function NutCard() {
  const g = useGame();
  const [msg, setMsg] = useState('');
  const nuts = g.parts.filter((p) => p.materialId === 'bronze-932' || p.materialId === 'brass-360');
  return (
    <>
      <div className="card">
        <div className="title">Diagnose · lost motion on the cross-slide</div>
        <p className="small">Wind the handle in, then out, and count the divisions before the slide moves.</p>
        <button className="btn" data-coach="btn:backlash" disabled={g.lathe.seized} onClick={() => { let m = ''; act((d) => { m = G.checkBacklash(d); }); setMsg(m); }}>Check backlash (3 min)</button>
        {msg && <p className="mono small">{msg}</p>}
      </div>
      <div className="card">
        <div className="title">R1 · New cross-slide nut</div>
        <p className="small">Bronze. Body Ø0.750 in (19.05 mm) sliding fit in the housing; length 24.6–25.6 mm; bore to tap-drill size 10.25–10.65 mm, then tap 1/2-10 Acme by hand. Make it on this lathe — the worn nut and all. How well it fits sets the backlash you’ll have from then on.</p>
        <p className="small">Tap: {g.hasTap ? 'owned ✓' : <>not owned — <button className="btn sm" onClick={() => setUI({ screen: 'market' })}>buy (40 ¤)</button></>} · Nut: {g.lathe.nutInstalled ? <b className="good">installed ✓</b> : 'worn'}</p>
        {g.lathe.nutFit && <p className="small mono">Last fit check: body Ø{g.lathe.nutFit.odMax.toFixed(3)}, bore Ø{g.lathe.nutFit.bore.toFixed(2)}, length {g.lathe.nutFit.length.toFixed(2)} → backlash {(g.lathe.nutFit.backlashMm / 25.4).toFixed(4)} in. {g.lathe.nutFit.notes.join(' ')}</p>}
        {nuts.length === 0 && <p className="small muted">Part off a bronze blank first — it lands in your parts tray.</p>}
        {nuts.map((p) => {
          const f = evaluateNut(p.wp);
          return (
            <div key={p.id} className="list-item">
              <div className="grow small">{p.label}<div className="muted">{p.tapped ? 'tapped' : 'not tapped'}</div></div>
              {!p.tapped && <button className="btn sm" onClick={() => act((d) => G.tapNut(d, p.id))}>Tap (25 min)</button>}
              {p.tapped && !g.lathe.nutInstalled && <button className="btn sm primary" onClick={() => { const r = act((d) => G.installNut(d, p.id)); if (typeof r !== 'string') toast(`Installed. Backlash now ${r.fit.backlashMm.toFixed(2)} mm.`, 'good'); }}>Install (40 min)</button>}
              {f.odMax > 19.045 && <button className="btn sm" title="Too tight for the housing? Ease the body with emery." onClick={() => act((d) => G.easePart(d, p.id))}>Ease with emery (10 min)</button>}
              <button className="btn sm danger" onClick={() => act((d) => G.scrapPart(d, p.id))}>Scrap</button>
            </div>
          );
        })}
      </div>
    </>
  );
}

/** R2: the cross-slide gib. */
function GibCard() {
  const g = useGame();
  return (
    <div className="card">
      <div className="title">R2 · Adjust the cross-slide gib</div>
      <p className="small">Snug the gib so the slide moves smoothly with a little drag. Stiffer tool support: less chatter, better finish.</p>
      <button className="btn" disabled={g.lathe.seized || g.lathe.gibAdjusted} onClick={() => act((d) => G.adjustGib(d))}>{g.lathe.gibAdjusted ? 'Done ✓' : 'Adjust (35 min)'}</button>
    </div>
  );
}

/** Restoration cards by component id (game/machine.ts lists them in order). */
const RESTORE_CARDS: Record<string, () => JSX.Element> = {
  ways: FreeCard, 'cross-nut': NutCard, gib: GibCard, 'tail-stud': StudCard, tailstock: TailstockCard, bearings: BearingsCard,
};

/** R3: a new tailstock clamp stud — the first single-point thread. */
function StudCard() {
  const g = useGame();
  const studs = g.parts.filter((p) => p.wp.thread);
  const S = CLAMP_STUD;
  return (
    <div className="card">
      <div className="title">R3 · Tailstock clamp stud</div>
      <p className="small">The old stud is stripped, so the tailstock creeps when you drill. Make a new one from the ½ in bar: {S.length[0]}–{S.length[1]} mm long, the end turned to about Ø12.5 and single-pointed ½-13 for at least {S.threadLen} mm. The old clamp nut is your gauge — it should run on smoothly.</p>
      <p className="small muted">Setup: gears on 13 TPI, the 60° threading tool, top slide swung to 29½°, slow speed. Then: set the cross-slide, infeed on the top slide, drop the half-nut in on your number, open it at the end of the thread, wind out a full turn, back to the start, in again — repeat.</p>
      <p className="small">Tailstock: {g.lathe.tailLocked ? <b className="good">locks solid ✓</b> : 'creeps under the drill'} · <button className="btn sm" onClick={() => setUI({ screen: 'binder', binderPage: 'threading' })}>Binder: cutting a thread</button></p>
      {!g.lathe.tailLocked && typeof g.flags.thStep !== 'number' && <button className="btn primary" onClick={() => { act((d) => startThreadGuide(d)); setUI({ latheTab: 'setup' }); }}>Guide me through my first thread</button>}
      {!g.lathe.tailLocked && studs.map((p) => {
        const f = tryNut(p.wp);
        return (
          <div key={p.id} className="list-item">
            <div className="grow small">{p.label}<div className="muted">{f.feel}</div></div>
            <button className="btn sm primary" data-coach="btn:fitstud" disabled={!f.installable} onClick={() => { const r = act((d) => G.installStud(d, p.id)); if (typeof r === 'string') toast(r, 'warn'); else toast('Fitted. The tailstock locks solid now.', 'good'); }}>Fit it (15 min)</button>
            <button className="btn sm danger" onClick={() => act((d) => G.scrapPart(d, p.id))}>Scrap</button>
          </div>
        );
      })}
    </div>
  );
}

/** A piece of shop tooling: knock one up quickly, or make it to the drawing — how well it's made sets what it does. */
export function ToolingCard({ id }: { id: ToolingId }) {
  const g = useGame();
  const def = TOOLING[id];
  const t = g.tooling[id];
  const [show, setShow] = useState(false);
  const fits = g.parts.filter((p) => p.materialId === def.materialId);
  const [pick, setPick] = useState('');
  const chosen = fits.find((p) => p.id === pick) ?? fits[0];
  const verdict = chosen ? G.judgeTooling(g, id, chosen.id) : null;
  return (
    <div className="card">
      <div className="title">Tooling · {def.name}{def.madeOn !== def.improves ? <span className="small muted"> · made on the {def.madeOn}, for the {def.improves}</span> : null}</div>
      <p className="small">{def.blurb}</p>
      <p className="small">{t.made ? <><b className="good">{t.how === 'drawing' ? 'Made to the drawing ✓' : 'Knocked up from an offcut ✓'}</b> — {def.effect(t.q)}.</> : 'Not made yet.'}</p>
      <div className="row tight">
        {!t.made && def.quick && <button className="btn" disabled={g.lathe.seized} onClick={() => act((d) => G.makeToolingQuick(d, id))}>Knock one up quickly ({def.quick.minutes} min, offcut)</button>}
        <button className="btn sm" onClick={() => setShow((v) => !v)}>{show ? 'Hide the drawing' : t.made ? 'Make a better one to the drawing' : 'Make it to the drawing'}</button>
      </div>
      {show && <>
        <Drawing job={{ title: def.name, features: def.drawing, materialId: def.materialId, qty: 1, units: 'metric', ...(def.stock ? { stock: def.stock } : {}) }} />
        <p className="small muted">Make it on the {def.madeOn === 'mill' ? 'mill (or the vertical slide)' : 'lathe'}{def.stock ? `, from ${def.stock.shape === 'flat' ? 'flat bar' : 'a sawn block'} straight off the rack` : ''}; it lands in your parts tray. Then fit it here: how close to the drawing you got sets what it does.</p>
        {fits.length > 0 && <div className="row tight">
          <select value={chosen?.id ?? ''} onChange={(e) => setPick(e.target.value)} aria-label="Part to fit">{fits.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
          <button className="btn sm primary" disabled={!verdict?.ok} onClick={() => act((d) => G.fitTooling(d, id, chosen!.id))}>Fit it (15 min)</button>
        </div>}
        {verdict && <p className={`small ${verdict.ok ? 'good' : 'warn'}`}>{verdict.ok ? `That one would do: ${def.effect(verdict.q)}.` : verdict.notes.join(' ')}</p>}
      </>}
    </div>
  );
}

/** The finale: a metric conversion gear. Pick the way: the true 127, or the 47/37 pair. */
function ProjectCard() {
  const g = useGame();
  return (
    <div className="card">
      <div className="title">Project · Metric conversion gear</div>
      <p className="small">An inch leadscrew cuts metric through a 127-tooth gear (127 = 5 × 25.4). There isn’t one in the box, and 127 is prime: the bull gear’s 60 holes can’t divide it. Make a dividing plate, a blank, a fly cutter, then the gear. Or the quick way: a 47 and a 37 — fewer teeth, smaller blanks, threads 0.021 % long.</p>
      {g.gear ? <p className="small">On it: {g.gear.route === '127' ? 'the 127' : 'the 47/37 pair'}. <button className="btn sm" onClick={() => setUI({ latheTab: 'gear' })}>Open the project →</button></p> : (
        <div className="row tight">
          <button className="btn primary" onClick={() => { act((d) => G.startGearProject(d, '127')); setUI({ latheTab: 'gear' }); }}>The true 127</button>
          <button className="btn" onClick={() => { act((d) => G.startGearProject(d, '47/37')); setUI({ latheTab: 'gear' }); }}>The 47/37 pair</button>
        </div>
      )}
    </div>
  );
}

/** R5: the headstock's plain bearings — lift test, take up the caps a little, run it in and feel it. */
function BearingsCard() {
  const g = useGame();
  const sim = g.lathe.sim!;
  const [turned, setTurned] = useState(0);   // degrees on the cap nuts (1 turn ≈ 0.02 mm of clearance)
  const [msg, setMsg] = useState('');
  const mm = (turned / 360) * 0.02;
  const hasInd = g.instruments.includes('dial-ind') || g.instruments.includes('dti');
  return (
    <div className="card">
      <div className="title">R5 · Spindle bearings</div>
      <p className="small">The spindle runs in two plain bronze bearings with shimmed caps. Worn loose, it lifts under a cut: chatter and a poorer finish. Indicator on the chuck, lever it up and read the lift. Take the caps up a little at a time — too tight and the bearing runs hot. Run it in and feel the headstock.</p>
      <p className="small">{g.lathe.bearingsAdjusted ? <b className="good">Taken up and run in ✓</b> : 'As found: it rocks when you lever the chuck.'}{g.lathe.bearingLift != null ? ` Last lift test: ${g.lathe.bearingLift.toFixed(2)} mm.` : ''} <button className="btn sm" onClick={() => setUI({ screen: 'binder', binderPage: 'bearings' })}>Binder: spindle bearings</button></p>
      <div className="row tight">
        <button className="btn sm" disabled={!hasInd || g.lathe.seized || sim.spindleOn} onClick={() => { let m = ''; act((d) => { m = G.liftTest(d); }); setMsg(m); }}>Lift test (5 min)</button>
        <button className="btn sm" disabled={g.lathe.seized || sim.spindleOn} onClick={() => { let m = ''; act((d) => { m = G.bearingRunIn(d).text; }); setMsg(m); }}>Run it in, feel it (20 min)</button>
      </div>
      {!hasInd && <p className="small muted">A dial indicator (Market) to read the lift.</p>}
      {msg && <p className="small mono">{msg}</p>}
      <div className="row" style={{ alignItems: 'center' }}>
        <Wheel label="Bearing caps" angle={turned} onTurn={(d) => setTurned((t) => t + d)} size={112}
          reading={`${mm >= 0 ? 'up ' : 'off '}${Math.abs(mm).toFixed(3)} mm`} hint="clockwise = tighter · 0.02 mm a turn" />
        <div className="stack" style={{ gap: 6 }}>
          <button className="btn primary" disabled={Math.abs(mm) < 0.0005 || g.lathe.seized || sim.spindleOn} onClick={() => { act((d) => G.adjustBearings(d, mm)); setTurned(0); setMsg(''); }}>Set the caps (15 min)</button>
        </div>
      </div>
    </div>
  );
}

/** R4: line the tailstock up with the spindle by test cut — loosen, turn the set-over screws, lock. */
function TailstockCard() {
  const g = useGame();
  const sim = g.lathe.sim!;
  const [turned, setTurned] = useState(0);   // degrees on the set-over screws since loosening (1 turn = 1 mm)
  const [loose, setLoose] = useState(false);
  const mm = turned / 360;
  return (
    <div className="card">
      <div className="title">R4 · Line up the tailstock</div>
      <p className="small">Work held by the centre comes out tapered if the tailstock isn’t on the spindle’s axis. Test it: a bar with the centre in, a skim at each end on the same dial setting, measure both. Move the tailstock half the difference — towards you if the end came out bigger.</p>
      <p className="small">{G.tailWitness(sim.cond.tailOff)} {g.lathe.tailAligned ? <b className="good">Lined up ✓</b> : g.lathe.tailSetovers ? `Set over ${g.lathe.tailSetovers}× so far.` : ''} <button className="btn sm" onClick={() => setUI({ screen: 'binder', binderPage: 'tailstock' })}>Binder: the tailstock</button></p>
      {!g.lathe.tailLocked ? <p className="small muted">First the clamp stud (R3): it won’t hold any setting without it.</p>
        : sim.tail.centre?.seated ? <p className="small muted">Back the centre off to loosen the tailstock.</p>
          : !loose ? <button className="btn" onClick={() => { setLoose(true); setTurned(0); }}>Loosen the tailstock</button> : (
            <div className="row" style={{ alignItems: 'center' }}>
              <Wheel label="Set-over screws" angle={turned} onTurn={(d) => setTurned((t) => t + d)} size={112}
                reading={`${mm >= 0 ? '+' : '−'}${Math.abs(mm).toFixed(2)} mm`} hint="clockwise = towards you · 1 mm a turn" />
              <div className="stack" style={{ gap: 6 }}>
                <button className="btn primary" onClick={() => { act((d) => G.setOverTailstock(d, mm)); setLoose(false); setTurned(0); }}>Lock it (8 min)</button>
                <button className="btn sm" onClick={() => { setLoose(false); setTurned(0); }}>Leave it</button>
              </div>
            </div>
          )}
    </div>
  );
}

/**
 * Phone controls sheet handle: drag it up or down with a thumb (it follows the finger and snaps
 * to the nearest of minimised / half / full on release), tap the grip to cycle, or use ▲ ▼.
 */
export function SheetHandle() {
  const ui = useUI();
  const drag = useRef<{ y: number; h: number; moved: boolean; el: HTMLElement } | null>(null);
  const snaps = () => ({ min: 128, half: window.innerHeight * 0.52, full: window.innerHeight * 0.88 });
  const end = (e: React.PointerEvent) => {
    const d = drag.current; drag.current = null;
    if (!d) return;
    const h = d.el.getBoundingClientRect().height;
    d.el.style.height = '';
    d.el.style.transition = '';
    if (!d.moved) {
      if (!(e.target as HTMLElement).closest('button')) setUI({ sheet: ui.sheet === 'full' ? 'half' : ui.sheet === 'half' ? 'min' : 'half' });
      return;
    }
    const s = snaps();
    const best = (Object.keys(s) as (keyof typeof s)[]).reduce((a, k) => (Math.abs(s[k] - h) < Math.abs(s[a] - h) ? k : a), 'half');
    setUI({ sheet: best });
  };
  return (
    <div className="sheet-handle" role="toolbar" aria-label="Controls panel size — drag to resize"
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        const el = (e.currentTarget as HTMLElement).closest('.controls') as HTMLElement;
        try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* synthetic or already released */ }
        drag.current = { y: e.clientY, h: el.getBoundingClientRect().height, moved: false, el };
        el.style.transition = 'none';
      }}
      onPointerMove={(e) => {
        const d = drag.current; if (!d) return;
        const dy = d.y - e.clientY;
        if (Math.abs(dy) > 4) d.moved = true;
        if (!d.moved) return;
        const h = Math.max(96, Math.min(window.innerHeight * 0.92, d.h + dy));
        d.el.style.height = `${h}px`;
      }}
      onPointerUp={end}
      onPointerCancel={end}>
      <button aria-label="Pull the controls up" onClick={() => setUI({ sheet: ui.sheet === 'min' ? 'half' : 'full' })} disabled={ui.sheet === 'full'}>▲</button>
      <span className="grip" />
      <button aria-label="Push the controls down" onClick={() => setUI({ sheet: ui.sheet === 'full' ? 'half' : 'min' })} disabled={ui.sheet === 'min'}>▼</button>
    </div>
  );
}

/** Pull the bar further out of the chuck for the next part: by eye, or against the shop-made bar stop. */
function BarControls() {
  const g = useGame();
  const wp = g.lathe.sim!.wp!;
  const [mm, setMm] = useState(14);
  const bs = g.tooling['bar-stop'];
  return (
    <div className="stack" style={{ borderLeft: '3px solid var(--line)', paddingLeft: 8 }}>
      <div className="small muted">Bar: {wp.zEnd.toFixed(1)} mm out, about {wp.gripLength.toFixed(0)} mm still in the jaws.</div>
      <div className="row tight">
        <button className="btn sm" onClick={() => act((d) => G.pullBar(d, mm))}>Pull out about</button>
        <input type="number" value={mm} min={2} max={60} onChange={(e) => setMm(+e.target.value)} style={{ width: 70 }} aria-label="mm to pull out" /><span className="mono">mm</span>
        <span className="small muted">by eye — ±½ mm</span>
      </div>
      {bs.made && (
        <div className="row tight">
          <button className="btn sm" onClick={() => act((d) => G.setBarStop(d))}>Set the bar stop here ({wp.zEnd.toFixed(1)} mm)</button>
          <button className="btn sm primary" disabled={bs.setting == null || bs.setting - wp.zEnd <= 0.5} onClick={() => act((d) => G.pullBar(d, 'stop'))}>
            Pull out to the bar stop{bs.setting != null ? ` (${bs.setting.toFixed(1)} mm)` : ''}
          </button>
        </div>
      )}
    </div>
  );
}

function TailstockSetup() {
  const g = useGame();
  const sim = g.lathe.sim!;
  const [drillId, setDrillId] = useState(DRILLS.find((d) => d.dia > 10.2)?.id ?? DRILLS[0].id);
  if (sim.tail.drill) return (
    <div className="row"><span className="grow small">{sim.tail.drill.label} {sim.tail.drill.centre ? '' : 'drill '}in the tailstock — feed it with the quill wheel{sim.tail.drill.centre ? ' until the countersink is about Ø4' : ''}.</span>
      <button className="btn sm" onClick={() => act((d) => { removeDrill(d.lathe.sim!); G.spend(d, 1); })}>Remove</button></div>
  );
  if (sim.tail.centre) {
    const hole = sim.wp ? centreHole(sim.wp) : null;
    return (
      <div className="stack" style={{ gap: 6 }}>
        <div className="row"><span className="grow small">Live centre in the tailstock. {sim.tail.centre.seated ? <b className="good">In the centre hole, holding the end.</b> : !sim.wp ? '' : hole ? 'Wind it up with the quill wheel until it seats.' : 'The end has no centre hole yet — centre drill it first.'}</span>
          <button className="btn sm" onClick={() => act((d) => { removeCentre(d.lathe.sim!); G.spend(d, 1); })}>Remove</button></div>
        {!g.lathe.tailLocked && <p className="small warn">The tailstock won’t lock without its clamp stud (R3): it slides back as soon as the centre takes a load.</p>}
      </div>
    );
  }
  return (
    <div className="row tight">
      <select value={drillId} onChange={(e) => setDrillId(e.target.value)}>{DRILLS.map((d) => <option key={d.id} value={d.id}>{d.label} ({d.dia.toFixed(2)} mm)</option>)}</select>
      <button className="btn sm" disabled={!sim.wp} onClick={() => act((d) => {
        const dr = DRILLS.find((x) => x.id === drillId)!;
        const over = G.drillOversize(d); // drilled holes run slightly over; less once the tailstock locks (R3) [VERIFY]
        fitDrill(d.lathe.sim!, dr.dia, dr.label, over, dr.centre);
        G.spend(d, 2);
      })}>{DRILLS.find((x) => x.id === drillId)?.centre ? 'Fit centre drill' : 'Fit drill (centre-drilled first)'}</button>
      <button className="btn sm" onClick={() => act((d) => { fitCentre(d.lathe.sim!); G.spend(d, 1); })}>Live centre</button>
    </div>
  );
}

function LiveStrip() {
  const ui = useUI();
  const g = useGame();
  const r = ui.live;
  const sim = g.lathe.sim!;
  const load = r ? Math.min(1.6, r.powerW / r.powerAvail) : 0;
  return (
    <div className="livestrip" aria-live="off">
      <div className="num"><span className="label">Feed</span><b className="mono">{r && r.engaged ? r.f.toFixed(3) : '—'}</b></div>
      <div className="num"><span className="label">Depth</span><b className="mono">{r && r.engaged ? r.ap.toFixed(2) : '—'}</b></div>
      <div className="grow"><span className="label">Spindle load {sim.spindleOn ? `· ${Math.round(r?.rpmActual ?? sim.rpm)} rpm` : '· stopped'}</span>
        <div className="meter"><div style={{ width: `${(load / 1.6) * 100}%`, background: load > 1 ? 'var(--red)' : load > 0.7 ? 'var(--amber)' : 'var(--blue)' }} /><i style={{ left: `${100 / 1.6}%` }} /></div></div>
      <div title="chip colour" className="chips"><span className="label">Chips</span><span className="chip" style={{ background: r && r.engaged ? r.chipHex : 'transparent' }} /></div>
      <div className="state"><span className={`tag ${r?.chatter ? 'bad' : r?.rub ? 'warn' : 'idle'}`}>{r?.chatter ? 'chatter' : r?.rub ? 'rubbing' : r?.engaged ? 'cutting' : 'idle'}</span></div>
    </div>
  );
}

const SPEEDS = SOUTHFIELD_9.speeds;

function MachineDeck() {
  const g = useGame();
  const ui = useUI();
  const sim = g.lathe.sim!;
  const [refDia, setRefDia] = useState('');
  const od = sim.wp ? maxOD(sim.wp) : 25;
  const setFeed = (pf: typeof hands.powerFeed) => { hands.powerFeed = pf; liveCommit(); };
  const dd = diaByDial(sim);
  const narrow = useNarrow();
  return (
    <div className="stack">
      {!sim.wp && <p className="warn small">Chuck some stock first (Setup).</p>}
      {sim.thread.tpi != null && <ThreadingControls sim={sim} />}
      <div className="machine-strip">
      <div className="row">
        <button data-coach="btn:spindle" className={`btn lever ${sim.spindleOn ? 'on' : 'primary'}`} disabled={g.lathe.seized} onClick={() => spindle(!sim.spindleOn)}>{sim.spindleOn ? '■ Stop spindle' : (sim.spindleDir ?? 1) < 0 ? '◀ Start in reverse' : '▶ Start spindle'}</button>
        {sim.thread.tpi != null && <button className={`btn sm ${(sim.spindleDir ?? 1) < 0 ? 'on' : ''}`} title="Motor direction: reverse runs the carriage back on the leadscrew" onClick={() => lathe({ kind: 'spindle', rpm: sim.rpm, on: false, dir: (sim.spindleDir ?? 1) < 0 ? 1 : -1 })}>{(sim.spindleDir ?? 1) < 0 ? 'Reverse ✓' : 'Reverse'}</button>}
        <select aria-label="Spindle speed" value={sim.rpm} onChange={(e) => lathe({ kind: 'spindle', rpm: +e.target.value, on: sim.spindleOn })}>
          {SPEEDS.map((r) => <option key={r} value={r}>{r} rpm</option>)}
        </select>
      </div>
      <div className="row">
        <span className="label">{narrow ? 'Feed' : 'Power feed'}</span>
        <div className="seg">
          <button className={hands.powerFeed === 'off' ? 'on' : ''} onClick={() => setFeed('off')}>Off</button>
          <button className={hands.powerFeed === 'long' ? 'on' : ''} disabled={!sim.spindleOn} onClick={() => setFeed('long')}>◀ Carriage</button>
          <button className={hands.powerFeed === 'cross' ? 'on' : ''} disabled={!sim.spindleOn} onClick={() => setFeed('cross')}>▼ Cross</button>
        </div>
        <select aria-label="Feed rate" value={sim.feedIdx} onChange={(e) => lathe({ kind: 'feed', idx: +e.target.value })}>
          {SOUTHFIELD_9.feedsIn.map((f, i) => <option key={f} value={i}>{(f * 25.4).toFixed(2)} mm/rev</option>)}
        </select>
        <div className="seg" title="Speed up time while the power feed runs">{[1, 3, 10].map((w) => <button key={w} className={hands.warp === w ? 'on' : ''} onClick={() => { hands.warp = w; liveCommit(); }}>×{w}</button>)}</div>
      </div>
      </div>
      {!narrow && <p className="small muted" style={{ margin: 0 }}>Knock the feed off yourself before the shoulder{sim.stopZ != null ? ' — or let the carriage stop do it' : ''}. Space toggles it.</p>}
      <div className="wheels">
        <Wheel ownKeys={false} coach="wheel:carriage" label="Carriage" angle={hands.angle.carriage} onTurn={(d) => { hands.carriageDeg += d; }} size={narrow ? 112 : 164}
          reading={`Z ${zReadout(sim).toFixed(2)} mm`} hint={hands.geared ? 'slows 6:1 into the work' : narrow ? 'cw → right' : 'clockwise → right · anticlockwise → left'} accent={hands.geared} />
        <Wheel ownKeys={false} coach="wheel:cross" label="Cross-slide" angle={xDialGrads(sim) * 3.6} grads={100} onTurn={(d) => { hands.crossDeg += d; }} size={narrow ? 112 : 164}
          reading={`${xDialGrads(sim).toFixed(1)} div${dd != null ? ` · Ø${dd.toFixed(3)}` : ''}`} hint={narrow ? 'cw = in' : 'clockwise = in · 0.05 Ø/div'} />
        <Wheel ownKeys={false} coach="wheel:top" label="Top slide" angle={((sim.top.zero - sim.top.s) / sim.top.mmPerGrad) * 3.6} grads={100} onTurn={(d) => { hands.topDeg += d; }} size={narrow ? 104 : 112}
          reading={`${((sim.top.zero - sim.top.s) / sim.top.mmPerGrad).toFixed(1)} div`} hint={sim.compoundDeg ? 'thread infeed · 29½°' : 'facing depth'} />
        {sim.tail.drill ? (
          <Wheel ownKeys={false} label="Tailstock quill" angle={hands.angle.quill} onTurn={(d) => { hands.quillDeg += d; }} size={narrow ? 104 : 112}
            reading={sim.wp ? `${Math.max(0, sim.wp.zEnd - sim.tail.tip).toFixed(1)} mm deep` : ''} hint={`${sim.tail.drill.label} · slow, steady turns`} />
        ) : sim.tail.centre ? (
          <Wheel ownKeys={false} label="Tailstock quill" angle={hands.angle.quill} onTurn={(d) => { hands.quillDeg += d; }} size={narrow ? 104 : 112}
            reading={sim.tail.centre.seated ? 'centre in' : sim.wp ? `${Math.max(0, sim.tail.tip - sim.wp.zEnd).toFixed(1)} mm off` : ''} hint="live centre · clockwise = in" accent={sim.tail.centre.seated} />
        ) : narrow ? null : <div className="small muted" style={{ alignSelf: 'center' }}>Fit a drill or the live centre in the tailstock (Setup).</div>}
      </div>


      <div className="row tight">
        <button className="btn sm" data-coach="btn:zeroX" onClick={() => { lathe({ kind: 'zero', axis: 'x', refDia: refDia ? +refDia : null }); toast(refDia ? `X dial zeroed at Ø${refDia}.` : 'X dial collar zeroed.', 'info'); }}>Zero X dial</button>
        <input type="number" placeholder="Ø here (opt.)" value={refDia} onChange={(e) => setRefDia(e.target.value)} style={{ width: 130 }} aria-label="Diameter at the zero, optional" />
        <button className="btn sm" onClick={() => lathe({ kind: 'zero', axis: 'z' })}>Zero Z here</button>
        {g.tooling['carriage-stop'].made && (sim.stopZ == null
          ? <button className="btn sm" onClick={() => act((d) => { d.lathe.sim!.stopZ = d.lathe.sim!.carriage; G.spend(d, 1); })}>Clamp carriage stop here</button>
          : <button className="btn sm on" onClick={() => act((d) => { d.lathe.sim!.stopZ = null; })}>Carriage stop set · remove</button>)}
      </div>
      {!narrow && <p className="small muted">Keys: ← → carriage · ↓ cross-slide in, ↑ out · [ ] top slide · PgUp/PgDn quill · hold Shift for slow · Space = power feed{sim.thread.tpi ? ' · H = half-nut' : ''}.</p>}
      <details open={ui.showAssists} onToggle={(e) => setUI({ showAssists: (e.target as HTMLDetailsElement).open })}>
        <summary className="label" style={{ cursor: 'pointer', padding: '6px 0' }}>Assists (touch-off helpers, exact increments, automatic passes)</summary>
        <AssistsPanel />
      </details>
    </div>
  );
}

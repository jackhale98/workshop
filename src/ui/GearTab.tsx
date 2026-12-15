/**
 * The finale's workbench: dividing plate, fly cutter, teeth, and the gear on the banjo (game/gear.ts).
 * Handwheels here keep their turns locally (or nudge the game in place) — no full copy of the game per event.
 */
import { useState } from 'react';
import { act, nudge, setUI, toast, useGame } from '../app/store';
import * as G from '../game/state';
import { divsPerRev, gearSize, templateLook, DEPTH_PER_DIV } from '../game/gear';
import { Wheel } from './Wheel';

export function GearTab() {
  const g = useGame();
  const p = g.gear;
  if (!p) return <p className="small muted">No project yet.</p>;
  const sizes = (p.route === '127' ? [127] : [47, 37]).map((n) => gearSize(n));
  return (
    <div className="stack">
      <div className="card">
        <div className="title">Metric conversion {p.route === '127' ? 'gear: 127 teeth' : 'pair: 47 and 37'}</div>
        <p className="small">20 DP, 14½°, ½ in face, ⅝ in bore. {sizes.map((s) => `${s.teeth}T: blank Ø${s.od.toFixed(2)}, whole depth ${s.depth.toFixed(2)} mm (${(s.depth / 25.4 * 1000).toFixed(0)} thou)`).join(' · ')}.</p>
        <p className="small muted">1. Dividing plate · 2. Blank (turn it on the lathe: face, bore ⅝, outside, part off, face the back) · 3. Fly cutter · 4. Teeth · 5. On the banjo. <button className="btn sm" onClick={() => setUI({ screen: 'binder', binderPage: 'conversion-gear' })}>Binder</button></p>
      </div>
      <PlateCard />
      <CutterCard />
      <TeethCard />
      <GearsCard />
    </div>
  );
}

function PlateCard() {
  const g = useGame();
  const p = g.gear!;
  const sim = g.lathe.sim!;
  const [moves, setMoves] = useState<number[]>([]);
  const [ring, setRing] = useState(0);
  const pending = moves.reduce((a, b) => a + b, 0);
  if (!p.plate) {
    const disc = g.stock.some((s) => s.materialId === 'al-6061' && s.dia >= 140 && s.length <= 10);
    return (
      <div className="card">
        <div className="title">1 · Dividing plate</div>
        <p className="small">An aluminium disc on the faceplate and a drill in a holder on the toolpost. Put the threading gears on and close the half-nut: turning the leadscrew by hand turns the spindle a fraction at a time. Work out how many divisions apart the holes are, and drill.</p>
        <p className="small">{disc ? 'Disc: in the rack ✓' : 'Disc: buy an aluminium disc (Market).'} · Gears: {sim.thread.tpi && !sim.thread.metric ? `${sim.thread.tpi} TPI ✓` : 'not on a thread (Setup)'}{sim.wp ? ' · take the work out of the chuck first' : ''}</p>
        <button className="btn primary" onClick={() => act((d) => G.beginPlate(d))}>Set up the plate (45 min)</button>
      </div>
    );
  }
  const tpi = g.flags.plateTpi as number;
  const per = divsPerRev(tpi);
  const r = p.plate.rings[ring];
  const read = (p.index?.read ?? 0) + pending;
  const commit = () => { if (moves.length) { const m = moves; setMoves([]); nudge((d) => G.leadscrewMoves(d, m)); } };
  const chk = r.angles.length >= r.n ? G.ringCheck(r) : null;
  return (
    <div className="card">
      <div className="title">1 · Dividing plate</div>
      <p className="small">Gears on {tpi} TPI: the leadscrew turns {tpi / 8} times for one turn of the spindle — {per} divisions on its dial. {p.plate.rings.length > 1 ? 'Two rings: ' : ''}{p.plate.rings.map((x) => `${x.n} holes`).join(' and ')}. Always come up to a reading turning forward.</p>
      {p.plate.rings.length > 1 && <div className="seg">{p.plate.rings.map((x, i) => <button key={i} className={ring === i ? 'on' : ''} onClick={() => { commit(); setRing(i); }}>{x.n}-hole ring</button>)}</div>}
      {!chk && <div className="row" style={{ alignItems: 'center' }}>
        <Wheel label="Leadscrew, by hand" angle={read * 3.6} grads={100} size={128}
          onTurn={(deg) => setMoves((m) => { const d = deg / 3.6; const last = m[m.length - 1]; return last != null && Math.sign(last) === Math.sign(d) ? [...m.slice(0, -1), last + d] : [...m, d]; })}
          reading={`${read.toFixed(1)} div`} hint={`${Math.floor(read / 100)} turns + ${(((read % 100) + 100) % 100).toFixed(1)}`} />
        <div className="stack" style={{ gap: 6 }}>
          <button className="btn primary" onClick={() => { commit(); act((d) => G.drillPlateHole(d, ring)); }}>Drill a hole here (2 min)</button>
          <button className="btn" disabled={r.angles.length < 5} onClick={() => { commit(); let m = ''; act((d) => { m = G.carryOnRing(d, ring); }); toast(m, 'info'); }}>Carry on round ({2 * (r.n - r.angles.length)} min)</button>
          <span className="small muted">{r.angles.length} of {r.n} holes{r.angles.length < 5 ? ' — five by hand first' : ''}</span>
        </div>
      </div>}
      {r.reads && r.reads.length > 0 && <p className="small mono">Drilled at: {r.reads.slice(0, 8).map((x) => x.toFixed(1)).join(', ')}{r.reads.length > 8 ? ` … ${r.reads[r.reads.length - 1].toFixed(1)}` : ''}</p>}
      {chk && <p className={`small ${chk.ok ? 'good' : 'bad'}`}>{chk.text}{r.method ? ` (Carried on at ${r.method}.)` : ''}</p>}
      <button className="btn sm danger" onClick={() => act((d) => G.scrapPlate(d))}>Scrap the plate</button>
    </div>
  );
}

function CutterCard() {
  const g = useGame();
  const c = g.gear!.cutter;
  const [amt, setAmt] = useState(0.03);
  return (
    <div className="card">
      <div className="title">3 · Fly cutter</div>
      <p className="small">A ⅜ in HSS blank, ground to the shape of the tooth space against a template made for 20 DP. Hold it up to the light and touch up whatever shows.</p>
      {!c ? <button className="btn primary" onClick={() => act((d) => G.roughGrindCutter(d))}>Rough it out on the grinder (25 min)</button> : <>
        <p className="small"><b>Against the template:</b> {templateLook(c)} {c.ready && <b className="good">Ready ✓</b>}</p>
        <div className="row tight">
          <span className="label">Take off</span>
          <div className="seg">{[0.01, 0.03, 0.06].map((a) => <button key={a} className={amt === a ? 'on' : ''} onClick={() => setAmt(a)}>{a.toFixed(2)}</button>)}</div>
        </div>
        <div className="row tight">
          {(['left', 'right', 'tip'] as const).map((w) => <button key={w} className="btn sm" onClick={() => act((d) => G.touchUpCutter(d, w, amt))}>Grind the {w === 'tip' ? 'tip' : `${w} flank`} (5 min)</button>)}
        </div>
        <p className="small muted">Grinding takes off roughly what you aim for, give or take a third. Go past the line and the light shows — you can’t put metal back. <button className="btn sm" onClick={() => act((d) => G.roughGrindCutter(d))}>Start again from a fresh blank (25 min)</button></p>
      </>}
    </div>
  );
}

function TeethCard() {
  const g = useGame();
  const p = g.gear!;
  const c = p.cutting;
  const sim = g.lathe.sim!;
  const plateDone = p.plate?.rings.map((r, i) => ({ i, n: r.n, ok: r.angles.length >= r.n })) ?? [];
  const [blank, setBlank] = useState('');
  const [ring, setRing] = useState(0);
  if (!c) {
    const n = plateDone[ring]?.n ?? (p.route === '127' ? 127 : 47);
    const chosen = g.parts.find((x) => x.id === (blank || g.parts[0]?.id));
    const chk = chosen ? G.blankCheck(chosen.wp, n) : null;
    return (
      <div className="card">
        <div className="title">4 · Teeth</div>
        <p className="small">The blank and plate on the arbor, the arbor on the vertical slide on the cross-slide, the fly cutter in the chuck. Touch the cutter on the outside of the blank, zero the cross-slide, wind in the whole depth, and pass the blank across the cutter on the vertical slide. Plunger into the next hole, again.</p>
        <p className="small">Vertical slide: {g.hasVSlide ? 'owned ✓' : 'not yet (Market)'} · Plate: {plateDone.length ? plateDone.map((r) => `${r.n} holes${r.ok ? ' ✓' : ' (unfinished)'}`).join(', ') : 'not made'} · Cutter: {p.cutter ? (p.cutter.ready ? 'ready ✓' : 'not to the template yet') : 'not ground'}{sim.wp ? ' · the chuck has work in it' : ''}</p>
        {plateDone.length > 1 && <div className="seg">{plateDone.map((r) => <button key={r.i} className={ring === r.i ? 'on' : ''} onClick={() => setRing(r.i)}>{r.n} teeth</button>)}</div>}
        <select aria-label="Blank" value={chosen?.id ?? ''} onChange={(e) => setBlank(e.target.value)} style={{ width: '100%' }}>
          {g.parts.length === 0 && <option value="">Nothing in the parts tray</option>}
          {g.parts.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
        </select>
        {chk && <p className={`small ${chk.ok ? 'good' : 'warn'}`}>{chk.ok ? `A good ${n}-tooth blank: Ø${chk.od.toFixed(2)}, bore Ø${chk.bore.toFixed(3)}, ${chk.width.toFixed(2)} wide.` : chk.notes.join(' ')}</p>}
        <button className="btn primary" disabled={!chosen} onClick={() => act((d) => G.setUpGearCut(d, chosen!.id, ring))}>Set up to cut (60 min)</button>
      </div>
    );
  }
  const depth = (c.dial - (c.zero ?? 0)) * DEPTH_PER_DIV;
  const want = gearSize(c.teeth).depth;
  return (
    <div className="card">
      <div className="title">4 · Teeth — {c.cut.length} of {c.teeth} cut · plunger in hole {c.hole + 1}</div>
      <div className="wheels">
        <Wheel label="Cross-slide" angle={c.dial * 3.6} grads={100} size={128}
          onTurn={(deg) => nudge((d) => { const m = G.gearCross(d, deg / 3.6); if (m) toast(m, 'info'); })}
          reading={`${(c.dial - (c.zero ?? 0)).toFixed(1)} div`} hint={`${depth.toFixed(2)} mm deep`} />
        <Wheel label="Vertical slide" angle={c.traverse * 720} size={128}
          onTurn={(deg) => { if (deg > 0) nudge((d) => { const m = G.gearTraverse(d, deg / 720); if (m) toast(m, m.startsWith('Cut') ? 'good' : 'warn'); }); }}
          reading={`${Math.round(c.traverse * 100)} % across`} hint="2 turns: one pass" />
      </div>
      <p className="small muted">Whole depth {want.toFixed(2)} mm = {(want / 0.0254).toFixed(0)} divisions from the touch. The cross-slide reads 0.001 in a division.</p>
      <div className="row tight">
        <button className="btn sm" onClick={() => nudge((d) => { d.gear!.cutting!.zero = d.gear!.cutting!.dial; })}>Zero the dial here</button>
        <button className="btn sm" onClick={() => act((d) => G.gearIndex(d))}>Next hole (1 min)</button>
        <button className="btn primary" disabled={c.cut.length < 3} onClick={() => act((d) => G.finishGearCut(d))}>Carry on round ({(c.teeth - c.cut.length) * 4 + 30} min)</button>
      </div>
      {c.cut.length > 0 && <p className="small mono">Cut: {c.cut.map((t) => `#${t.hole + 1} ${t.depth.toFixed(2)}`).join(' · ')}</p>}
      {c.cut.length < 3 && <p className="small muted">Cut the first three by hand; the rest go round at the depth of the last one.</p>}
    </div>
  );
}

function GearsCard() {
  const g = useGame();
  const p = g.gear!;
  const [msg, setMsg] = useState('');
  if (!p.gears.length) return null;
  return (
    <div className="card">
      <div className="title">5 · On the banjo</div>
      {p.gears.map((gm) => (
        <div key={gm.id} className="list-item">
          <div className="grow small">{gm.teeth}-tooth gear{gm.installed ? ' — on the banjo ✓' : ''}<div className="muted">{gm.verdict ? `Meshed: ${gm.verdict.replace('-', ' ')}` : 'Not tried yet'}</div></div>
          <button className="btn sm" onClick={() => { let m = ''; act((d) => { m = G.meshGear(d, gm.id); }); setMsg(m); }}>Mesh it by hand (5 min)</button>
          {!gm.installed && <button className="btn sm primary" onClick={() => act((d) => G.installGear(d, gm.id))}>Put it on (20 min)</button>}
        </div>
      ))}
      {msg && <p className="small">{msg}</p>}
      {g.lathe.sim?.cond.metricTrain && <p className="small good">The {g.lathe.sim.cond.metricTrain} train is on: metric pitches are on the gear chart (Setup).</p>}
    </div>
  );
}

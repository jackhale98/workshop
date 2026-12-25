import { useState } from 'react';
import { act, openBench, setUI, toast, useGame } from '../app/store';
import * as G from '../game/state';
import { GIB_SCREWS, gibSet, rockSlide, turnGibScrew, windSlide } from '../game/gib';
import { LATHE_COMPONENTS } from '../game/machine';
import { startThreadGuide } from '../game/tutorial';
import { evaluateNut, CLAMP_STUD, tryNut } from '../sim/fit';
import { Fold } from './Tooling';
import { scrap } from './PartsTray';
import { Wheel } from './Wheel';

/** The repair to do next: the first in the registry's order that isn't done, or the one a guide is walking through. */
function nextRepair(g: G.GameState): string {
  if (typeof g.flags.thStep === 'number' && !g.lathe.tailLocked) return 'tail-stud';
  return LATHE_COMPONENTS.find((c) => c.code && c.done && !c.done(g))?.id ?? '';
}
const FIRST_BUTTON: Record<string, string> = { ways: 'btn:free', 'cross-nut': 'btn:backlash', 'tail-stud': 'btn:fitstud' };

/** Putting the lathe right: the repairs in order, the next one open. */
export function RestoreTab() {
  const g = useGame();
  const next = nextRepair(g);
  const [open, setOpen] = useState<string | null>(null);     // null: whichever's next
  const shown = open ?? next;
  const toggle = (id: string) => setOpen(shown === id ? '' : id);
  const repairs = LATHE_COMPONENTS.filter((c) => c.code && RESTORE_CARDS[c.id]);
  const left = repairs.filter((c) => !c.done?.(g)).length;
  return (
    <div className="stack">
      <p className="small muted" style={{ margin: 0 }}>{left ? `${repairs.length - left} of ${repairs.length} repairs done. Each one lets you hold a closer size.` : 'All put right. From here on, what makes it better is what you make for it.'}</p>
      {repairs.map((c) => {
        const Body = RESTORE_CARDS[c.id], done = !!c.done?.(g), r = c.record(g);
        return (
          <Fold key={c.id} title={`${c.code} · ${TITLE[c.id] ?? c.name}`} sub={shown === c.id ? undefined : `${r.condition}: ${r.effect}`} open={shown === c.id} onToggle={() => toggle(c.id)}
            tag={done ? 'done' : c.id === next ? 'next' : 'to do'} tone={done ? 'good' : c.id === next ? 'warn' : ''} coach={shown === c.id ? undefined : FIRST_BUTTON[c.id]}><Body /></Fold>
        );
      })}
      {!!g.flags.metricStory && <Fold title="Project · Metric conversion gear" sub={g.lathe.sim?.cond.metricTrain ? `on the banjo: the ${g.lathe.sim.cond.metricTrain}` : g.gear ? 'under way' : 'cuts metric threads'} open={shown === 'project'} onToggle={() => toggle('project')} tag={g.lathe.sim?.cond.metricTrain ? 'done' : 'to do'} tone={g.lathe.sim?.cond.metricTrain ? 'good' : ''}><ProjectCard /></Fold>}
      <div className="note-line row small"><span className="grow">Stops, gauges, steadies and tools of your own are made at the bench. Worn tools are sharpened there too.</span><button className="btn sm" onClick={() => openBench({ sec: 'ready' })}>The bench</button></div>
    </div>
  );
}

const TITLE: Record<string, string> = {
  ways: 'Free the seized carriage', 'cross-nut': 'New cross-slide nut', gib: 'Adjust the cross-slide gib', 'tail-stud': 'Tailstock clamp stud', tailstock: 'Line up the tailstock', bearings: 'Spindle bearings',
};

/** R0: the seized carriage. */
function FreeCard() {
  const g = useGame();
  return (
    <>
      <p className="small">Clean and oil the ways, leadscrews and oil cups; work everything free a little at a time. (~2½ h)</p>
      <button className="btn primary" data-coach="btn:free" disabled={!g.lathe.seized} onClick={() => act((d) => G.freeLathe(d))}>{g.lathe.seized ? 'Free it' : 'Done ✓'}</button>
    </>
  );
}

/** R1: lost motion on the cross-slide, and the nut that fixes it. */
function NutCard() {
  const g = useGame();
  const [msg, setMsg] = useState('');
  const nuts = g.parts.filter((p) => p.materialId === 'bronze-932' || p.materialId === 'brass-360');
  const now = g.lathe.sim!.x.b;
  return (
    <>
      <div className="row"><p className="small grow" style={{ margin: 0 }}>Lost motion: wind the handle in, then out, and count the divisions before the slide moves.</p>
        <button className="btn" data-coach="btn:backlash" disabled={g.lathe.seized} onClick={() => { let m = ''; act((d) => { m = G.checkBacklash(d); }); setMsg(m); }}>Check backlash (3 min)</button></div>
      {msg && <p className="mono small" role="status">{msg}</p>}
      <p className="small">Bronze. Body Ø0.750 in (19.05 mm) sliding fit in the housing; length 24.6–25.6 mm; bore to tap-drill size 10.25–10.65 mm, then tap 1/2-10 Acme by hand. Make it on this lathe — the worn nut and all. How well it fits sets the backlash you’ll have from then on.</p>
      <p className="small">Tap: {g.hasTap ? 'owned ✓' : <>not owned — <button className="btn sm" onClick={() => setUI({ screen: 'market' })}>buy ({G.itemPrice(g, 'tap')} ¤)</button></>} · Nut: {g.lathe.nutInstalled ? <b className="good">installed ✓</b> : 'worn'}{g.lathe.nutInstalled && <span className="muted"> (a closer one can still replace it)</span>}</p>
      {g.lathe.nutFit && <p className="small mono">Last fit check: body Ø{g.lathe.nutFit.odMax.toFixed(3)}, bore Ø{g.lathe.nutFit.bore.toFixed(2)}, length {g.lathe.nutFit.length.toFixed(2)} → backlash {(g.lathe.nutFit.backlashMm / 25.4).toFixed(4)} in. {g.lathe.nutFit.notes.join(' ')}</p>}
      {nuts.length === 0 && !g.lathe.nutInstalled && <p className="small muted">Part off a bronze blank first — it lands in your parts tray.</p>}
      {nuts.map((p) => {
        const f = evaluateNut(p.wp);
        return (
          <div key={p.id} className="list-item">
            <div className="grow small">{p.label}<div className="muted">{p.tapped ? `tapped · would leave ${f.backlashMm.toFixed(2)} mm of slack (${now.toFixed(2)} now)` : 'not tapped'}</div></div>
            <div className="part-do">
              {!p.tapped && <button className="btn sm" disabled={!g.hasTap} onClick={() => act((d) => G.tapNut(d, p.id))}>Tap (25 min)</button>}
              {p.tapped && <button className="btn sm primary" onClick={() => { const r = act((d) => G.installNut(d, p.id)); if (typeof r !== 'string') toast(`Installed. Backlash now ${r.fit.backlashMm.toFixed(2)} mm.`, 'good'); }}>{g.lathe.nutInstalled ? 'Swap it in' : 'Install'} (40 min)</button>}
              {f.odMax > 19.045 && <button className="btn sm" title="Too tight for the housing? Ease the body with emery." onClick={() => act((d) => G.easePart(d, p.id))}>Ease with emery (10 min)</button>}
              <button className="btn sm danger" onClick={() => scrap(p.id, p.label)}>Scrap</button>
            </div>
          </div>
        );
      })}
    </>
  );
}

const turns = (n: number) => (n === 0 ? 'as found' : `${Math.abs(n) % 8 === 0 ? Math.abs(n) / 8 : `${Math.floor(Math.abs(n) / 8) || ''}${['', '⅛', '¼', '⅜', '½', '⅝', '¾', '⅞'][Math.abs(n) % 8]}`} turn ${n > 0 ? 'in' : 'out'}`);
/** R2: the cross-slide gib, set by feel. */
function GibCard() {
  const g = useGame();
  const set = gibSet(g), feel = g.lathe.gibFeel, stop = g.lathe.seized || !!g.lathe.sim?.spindleOn;
  return (
    <>
      <p className="small">A tapered strip held up to the slide by three screws. Slack at any of them and the tool rocks under a cut; tight at any and the slide binds as it passes. Rock it to find the slack, wind it through to find the tight spots, and turn the screws until it does neither.</p>
      <div className="gib">
        {GIB_SCREWS.map((name, i) => (
          <div key={name} className="gib-screw">
            <svg viewBox="-26 -26 52 52" width="52" height="52" aria-hidden><circle r="22" fill="#d6d1c4" stroke="#1b1d21" strokeWidth="2" /><path d="M-15,0 H15" stroke="#1b1d21" strokeWidth="5" transform={`rotate(${set[i] * 45})`} /></svg>
            <b className="small">{name}</b><span className="small mono">{turns(set[i])}</span>
            <div className="row tight nowrap"><button className="btn sm" aria-label={`${name} screw: ⅛ turn out`} disabled={stop} onClick={() => act((d) => turnGibScrew(d, i, -1))}>−⅛</button><button className="btn sm" aria-label={`${name} screw: ⅛ turn in`} disabled={stop} onClick={() => act((d) => turnGibScrew(d, i, 1))}>+⅛</button></div>
          </div>
        ))}
      </div>
      <div className="row tight">
        <button className="btn" disabled={stop} onClick={() => act((d) => { rockSlide(d); })}>Rock the slide (3 min)</button>
        <button className="btn" disabled={stop} onClick={() => act((d) => { windSlide(d); })}>Wind it through (3 min)</button>
      </div>
      <div className="gib-feel small mono" role="status">{feel?.rock && <p>{feel.rock}</p>}{feel?.wind && <p>{feel.wind}</p>}{!feel?.rock && !feel?.wind && <p className="muted">{g.lathe.gibAdjusted ? 'Set and locked.' : 'You haven’t felt it since you last turned a screw.'}</p>}</div>
      {g.lathe.gibAdjusted && <p className="small good"><b>Smooth, with a little drag ✓</b></p>}
      <p className="small muted">Slide stiffness now: {Math.round(100 * g.lathe.sim!.cond.gib)}%.</p>
    </>
  );
}

/** R3: a new tailstock clamp stud — the first single-point thread. */
function StudCard() {
  const g = useGame();
  const studs = g.parts.filter((p) => p.wp.thread);
  const S = CLAMP_STUD, loose = g.lathe.tailLocked && (g.lathe.tailLockQ ?? 1) < 0.9;
  return (
    <>
      <p className="small">The old stud is stripped, so the tailstock creeps when you drill. Make a new one from the ½ in bar: {S.length[0]}–{S.length[1]} mm long, the end turned to about Ø12.5 and single-pointed ½-13 for at least {S.threadLen} mm. The old clamp nut is your gauge — it should run on smoothly.</p>
      <p className="small muted">Setup: gears on 13 TPI, the 60° threading tool, top slide swung to 29½°, slow speed. Then: set the cross-slide, infeed on the top slide, drop the half-nut in on your number, open it at the end of the thread, wind out a full turn, back to the start, in again — repeat.</p>
      <p className="small">Tailstock: {!g.lathe.tailLocked ? 'creeps under the drill' : loose ? <b className="warn">locks, but shifts a little: the stud’s a loose fit</b> : <b className="good">locks solid ✓</b>} · <button className="btn sm" onClick={() => setUI({ screen: 'binder', binderPage: 'threading' })}>Binder: cutting a thread</button></p>
      {!g.lathe.tailLocked && typeof g.flags.thStep !== 'number' && <button className="btn primary" onClick={() => { act((d) => startThreadGuide(d)); setUI({ latheTab: 'setup' }); }}>Guide me through my first thread</button>}
      {(!g.lathe.tailLocked || loose) && studs.map((p) => {
        const f = tryNut(p.wp);
        return (
          <div key={p.id} className="list-item">
            <div className="grow small">{p.label}<div className="muted">{f.feel}</div></div>
            <div className="part-do">
              <button className="btn sm primary" data-coach="btn:fitstud" disabled={!f.installable} onClick={() => { const r = act((d) => G.installStud(d, p.id)); if (typeof r !== 'string') toast(r.verdict === 'loose' ? 'Fitted. It locks, though a closer thread would hold harder.' : 'Fitted. The tailstock locks solid now.', 'good'); }}>{loose ? 'Swap it in' : 'Fit it'} (15 min)</button>
              <button className="btn sm danger" onClick={() => scrap(p.id, p.label)}>Scrap</button>
            </div>
          </div>
        );
      })}
    </>
  );
}

/** The finale: a metric conversion gear. Pick the way: the true 127, or the 47/37 pair. */
function ProjectCard() {
  const g = useGame();
  return (
    <>
      <p className="small">An inch leadscrew cuts metric through a 127-tooth gear (127 = 5 × 25.4). There isn’t one in the box, and 127 is prime: the bull gear’s 60 holes can’t divide it. Make a dividing plate, a blank, a fly cutter, then the gear. Or the quick way: a 47 and a 37 — fewer teeth, smaller blanks, threads 0.021 % long.</p>
      {g.gear ? <p className="small">On it: {g.gear.route === '127' ? 'the 127' : 'the 47/37 pair'}. <button className="btn sm" onClick={() => setUI({ latheTab: 'gear' })}>Open the project →</button></p> : (
        <div className="row tight">
          <button className="btn primary" onClick={() => { act((d) => G.startGearProject(d, '127')); setUI({ latheTab: 'gear' }); }}>The true 127</button>
          <button className="btn" onClick={() => { act((d) => G.startGearProject(d, '47/37')); setUI({ latheTab: 'gear' }); }}>The 47/37 pair</button>
        </div>
      )}
    </>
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
    <>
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
    </>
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
    <>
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
    </>
  );
}

/** Restoration cards by component id (game/machine.ts lists them in order). */
const RESTORE_CARDS: Record<string, () => JSX.Element> = {
  ways: FreeCard, 'cross-nut': NutCard, gib: GibCard, 'tail-stud': StudCard, tailstock: TailstockCard, bearings: BearingsCard,
};

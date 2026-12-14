import { useState } from 'react';
import { act, setUI, toast, useGame } from '../app/store';
import * as G from '../game/state';
import { BRACKET_DRILLS, bracketFit, MINUTES, type BracketPlan } from '../game/bench';

export function Bench() {
  const g = useGame();
  const job = g.jobs.find((j) => j.kind === 'bracket' && j.status === 'active');
  const [plan, setPlan] = useState<BracketPlan>({ spacing: g.sample?.spacing ?? 50, layout: 'rule', punch: true, drillId: 'd-11-32', deburr: true, file: false, jigId: null });
  const [steps, setSteps] = useState<string[]>([]);
  const p = (patch: Partial<BracketPlan>) => setPlan((x) => ({ ...x, ...patch }));
  const flat = g.stock.find((s) => s.shape === 'flat');
  const jigMinutes = MINUTES.saw + MINUTES.file + (plan.layout === 'rule' ? MINUTES.layout : MINUTES.layoutCal) + MINUTES.punch + MINUTES.drill + MINUTES.deburr + MINUTES.jigMake;
  const est = MINUTES.saw + (plan.file ? MINUTES.file : 0) + (plan.jigId ? MINUTES.jigClamp : (plan.layout === 'rule' ? MINUTES.layout : MINUTES.layoutCal) + (plan.punch ? MINUTES.punch : 0)) + MINUTES.drill + (plan.deburr ? MINUTES.deburr : 0);

  return (
    <div className="stack">
      <h1>Bench &amp; drill press</h1>
      {!job && <div className="panel"><div className="body"><p className="muted">No bench job on the board. (Bench work for the lathe — tapping nuts — happens from the lathe’s Restore tab.)</p></div></div>}

      <div className="panel">
        <header><h2>1 · The broken sample</h2></header>
        <div className="body stack">
          <p className="small">Two fragments of a 25 × 5 mm flat bracket, each with one hole. Fit the halves together and measure between the hole centres.</p>
          <div className="row">
            <button className="btn" onClick={() => act((d) => G.doMeasureSample(d, 'rule'))}>Measure with steel rule (1 min)</button>
            <button className="btn" onClick={() => act((d) => G.doMeasureSample(d, 'calipers'))}>Measure with calipers (2 min)</button>
          </div>
          {g.sample && <p>Reading: <b className="mono">{g.sample.text}</b> <button className="btn sm" onClick={() => p({ spacing: +g.sample!.spacing.toFixed(2) })}>Use this</button></p>}
        </div>
      </div>

      <div className="panel">
        <header><h2>2 · Plan the bracket</h2><span className="grow" /><span className="mono small">≈ {est.toFixed(0)} min each</span></header>
        <div className="body stack">
          {g.jigs.length > 0 && (
            <div className="row"><span className="label">Use jig</span>
              <div className="seg"><button className={!plan.jigId ? 'on' : ''} onClick={() => p({ jigId: null })}>No — mark out</button>
                {g.jigs.map((j) => <button key={j.id} className={plan.jigId === j.id ? 'on' : ''} onClick={() => p({ jigId: j.id })}>{j.name}</button>)}</div>
            </div>
          )}
          {!plan.jigId && <>
            <div className="row"><span className="label">Hole spacing to mark</span>
              <input type="number" step="0.05" value={plan.spacing} onChange={(e) => p({ spacing: +e.target.value })} style={{ width: 110 }} /> <span className="mono">mm</span></div>
            <div className="row"><span className="label">Mark out with</span>
              <div className="seg"><button className={plan.layout === 'rule' ? 'on' : ''} onClick={() => p({ layout: 'rule' })}>Rule &amp; square</button><button className={plan.layout === 'calipers' ? 'on' : ''} onClick={() => p({ layout: 'calipers' })}>Calipers (finer, slower)</button></div></div>
            <label className="row"><input type="checkbox" checked={plan.punch} onChange={(e) => p({ punch: e.target.checked })} /> Centre-punch the marks</label>
          </>}
          <div className="row"><span className="label">Drill</span>
            <select value={plan.drillId} onChange={(e) => p({ drillId: e.target.value })}>
              {BRACKET_DRILLS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
            </select>
            <button className="btn sm" onClick={() => setUI({ screen: 'binder', binderPage: 'clearance-holes' })}>Binder: clearance holes</button>
          </div>
          <label className="row"><input type="checkbox" checked={plan.file} onChange={(e) => p({ file: e.target.checked })} /> File the sawn ends square</label>
          <label className="row"><input type="checkbox" checked={plan.deburr} onChange={(e) => p({ deburr: e.target.checked })} /> Deburr the holes</label>
          <div className="row">
            <button className="btn primary" disabled={!flat || (!plan.jigId && !g.sample)} onClick={() => {
              const r = act((d) => G.doMakeBracket(d, plan));
              if (typeof r !== 'string') { setSteps(r.steps); toast('Bracket made — it’s in the tray.', 'good'); }
            }}>Make a bracket</button>
            {g.flags.offer5 && <button className="btn" disabled={!g.sample} onClick={() => { if (!act((d) => G.doMakeJig(d, plan))) toast('Drill jig made — first tooling-ledger entry.', 'good'); }}>Make a drill jig instead (≈ {jigMinutes} min)</button>}
          </div>
          {!g.sample && !plan.jigId && <p className="small warn">Measure the sample first so you know what spacing to mark.</p>}
          {steps.length > 0 && <ol className="small">{steps.map((s, i) => <li key={i}>{s}</li>)}</ol>}
        </div>
      </div>

      <div className="panel">
        <header><h2>Bracket tray</h2><span className="grow" />{job && <button className="btn sm primary" onClick={() => setUI({ modal: { kind: 'deliver', jobId: job.id } })}>Deliver…</button>}</header>
        <div className="body">
          {g.brackets.length === 0 && <p className="muted small">Empty.</p>}
          {g.brackets.map((b, i) => {
            const fit = bracketFit(b);
            return (
              <div key={b.id} className="list-item">
                <div className="grow">Bracket {i + 1} {b.viaJig ? <span className="tag">jig</span> : null}
                  <div className="small muted">You can’t know the true spacing until it’s on the gate. Trial fit: {g.flags[`trial-${b.id}`] ? <span className={fit.fits ? 'good' : 'bad'}>{fit.note}</span> : 'not tried'}</div>
                </div>
                <button className="btn sm" onClick={() => act((d) => { d.flags[`trial-${b.id}`] = true; G.spend(d, 2); })} title="Offer it up to a pair of 5/16 bolts in the vise">Trial fit (2 min)</button>
                <button className="btn sm danger" onClick={() => act((d) => G.scrapBracket(d, b.id))}>Scrap</button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

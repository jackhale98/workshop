import { useRef, useState } from 'react';
import { promptInstall, useInstall } from '../app/install';
import { startThreadGuide } from '../game/tutorial';
import { act, envelopeOf, exportSave, importSave, newCareer, setUI, toast, useGame } from '../app/store';
import { CUSTOMERS } from '../game/jobs';
import * as G from '../game/state';

export function Ledger() {
  const g = useGame();
  const fileRef = useRef<HTMLInputElement>(null);
  const [armed, setArmed] = useState(false);
  const delivered = g.jobs.filter((j) => j.result);
  const RATE = 20;
  return (
    <div className="stack">
      <h1>Paperwork</h1>
      <div className="panel">
        <header><h2>Tooling ledger</h2><span className="grow" /><span className="small muted">the shop’s pride (D7)</span></header>
        <div className="body">
          {!g.carriageStop.made && !g.barStop.made && <p className="muted small">No shop-made tooling yet. Every stop, mandrel and fixture you make is recorded here with the time it gives back.</p>}
          {(g.carriageStop.made || g.barStop.made) && (
            <table className="paper">
              <thead><tr><th>Item</th><th>Made</th><th>Uses</th><th>Time saved</th><th>Value returned</th></tr></thead>
              <tbody>
                {g.barStop.made && <tr><td>Bar stop<div className="small muted">the bar comes out to within ±0.01 mm, not ±½ mm by eye</div></td><td className="num">—</td><td className="num">{g.barStop.uses}</td><td className="num">{g.barStop.minutesSaved.toFixed(0)} min</td><td className="num">{((g.barStop.minutesSaved / 60) * RATE).toFixed(0)} ¤</td></tr>}
                {g.carriageStop.made && <tr><td>Carriage stop<div className="small muted">feed disengages within ±0.01 mm instead of ±0.08</div></td><td className="num">—</td><td className="num">{g.carriageStop.uses}</td><td className="num">{g.carriageStop.minutesSaved.toFixed(0)} min</td><td className="num">{((g.carriageStop.minutesSaved / 60) * RATE).toFixed(0)} ¤</td></tr>}
                <tr><td><b>Total given back</b></td><td /><td className="num">{g.barStop.uses + g.carriageStop.uses}</td><td className="num"><b>{(g.barStop.minutesSaved + g.carriageStop.minutesSaved).toFixed(0)} min</b></td><td className="num"><b>{(((g.barStop.minutesSaved + g.carriageStop.minutesSaved) / 60) * RATE).toFixed(0)} ¤</b></td></tr>
              </tbody>
            </table>
          )}
        </div>
      </div>

      <div className="panel">
        <header><h2>Job cards</h2></header>
        <div className="body">
          {delivered.length === 0 && <p className="muted small">Delivered jobs appear here with their inspection reports.</p>}
          {delivered.length > 0 && (
            <table className="paper">
              <thead><tr><th>Day</th><th>Job</th><th>Customer</th><th>Outcome</th><th>Paid</th><th></th></tr></thead>
              <tbody>
                {delivered.map((j) => (
                  <tr key={j.id}><td className="num">{j.result!.day}</td><td>{j.title}</td><td>{CUSTOMERS[j.customer].who}</td><td>{j.result!.outcome}</td><td className="num">{j.result!.paid} ¤</td>
                    <td><button className="btn sm" onClick={() => setUI({ modal: { kind: 'report', jobId: j.id } })}>Report</button></td></tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="small muted">Totals — earned {g.stats.earned} ¤ · jobs {g.stats.jobsDone} · scrapped items {g.stats.scrap}</p>
        </div>
      </div>

      <div className="panel">
        <header><h2>Machine record — Southfield 9"</h2></header>
        <div className="body">
          {!g.lathe.owned ? <p className="muted small">No lathe yet.</p> : (
            <table className="paper">
              <thead><tr><th>Component</th><th>Condition</th><th>Effect</th></tr></thead>
              <tbody>
                <tr><td>Cross-slide nut</td><td>{g.lathe.nutInstalled ? 'New (shop-made)' : 'Worn'}</td><td className="mono">backlash {(g.lathe.sim!.x.b / 25.4).toFixed(4)} in</td></tr>
                <tr><td>Cross-slide gib</td><td>{g.lathe.gibAdjusted ? 'Adjusted' : 'Loose'}</td><td className="mono">tool-side stiffness {(6 + 34 * g.lathe.sim!.cond.gib).toFixed(0)} kN/mm</td></tr>
                <tr><td>Headstock alignment</td><td>Slightly out</td><td className="mono">{(g.lathe.sim!.cond.misalign * 1e3).toFixed(2)} mm/m taper (radial)</td></tr>
                <tr><td>Tailstock</td><td>{g.lathe.tailLocked ? 'Clamp stud fitted' : 'Won’t lock'}</td><td className="mono">{g.lathe.tailAligned ? 'lined up by test cut' : g.lathe.tailSetovers ? `set over ${g.lathe.tailSetovers}×` : 'alignment unknown'}</td></tr>
                <tr><td>Spindle bearings</td><td>{g.lathe.bearingsAdjusted ? 'Taken up, run in' : 'Worn loose'}</td><td className="mono">{g.lathe.bearingLift != null ? `lift ${g.lathe.bearingLift.toFixed(2)} mm (last test)` : 'not measured'}</td></tr>
                <tr><td>Three-jaw chuck</td><td>Worn scroll</td><td className="mono">≈{g.lathe.sim!.cond.chuckTir.toFixed(2)} mm TIR on re-chucking</td></tr>
                <tr><td>Motor &amp; belt</td><td>OK</td><td className="mono">{G.latheDef.motorW} W, η {G.latheDef.efficiency}</td></tr>
              </tbody>
            </table>
          )}
        </div>
      </div>

      <div className="panel">
        <header><h2>Shop log</h2></header>
        <div className="body">{g.log.slice(0, 25).map((l, i) => <div key={i} className="small"><span className="mono muted">D{l.day} {String(8 + Math.floor(l.minute / 60)).padStart(2, '0')}:{String(Math.floor(l.minute % 60)).padStart(2, '0')}</span> {l.text}</div>)}</div>
      </div>

      <InstallPanel />

      <div className="panel">
        <header><h2>Saves</h2></header>
        <div className="body row">
          <button className="btn" onClick={async () => {
            const blob = await exportSave();
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `workshop-day${g.day}.workshop`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 2000);
          }}>Export save (.workshop)</button>
          <button className="btn" onClick={() => fileRef.current?.click()}>Import save…</button>
          {(g.flags.tutStep === 'off' || g.flags.tutStep === 'done') && <button className="btn" onClick={() => act((d) => { d.flags.tutStep = 0; })}>Turn the first-job guide back on</button>}
          {(g.flags.thStep === 'off' || g.flags.thStep === 'done') && <button className="btn" onClick={() => act((d) => startThreadGuide(d))}>Restart the first-thread guide</button>}
          <input ref={fileRef} type="file" accept=".workshop,.json,application/json,application/gzip" hidden onChange={async (e) => {
            const f = e.target.files?.[0]; if (!f) return;
            try { await importSave(f); toast('Save loaded.', 'good'); } catch (err) { toast(`Couldn’t load: ${(err as Error).message}`, 'bad'); }
          }} />
          <button className="btn" onClick={async () => {
            try { await navigator.clipboard.writeText(JSON.stringify(envelopeOf())); toast('Save copied as text — paste it into a .json file to keep it.', 'good'); }
            catch { toast('Clipboard not available here — use Export instead.', 'warn'); }
          }}>Copy save as text</button>
          <button className="btn danger" onClick={() => { if (!armed) { setArmed(true); setTimeout(() => setArmed(false), 3000); return; } setArmed(false); newCareer(); }}>{armed ? 'Tap again: start over' : 'New career'}</button>
        </div>
      </div>
    </div>
  );
}

/** Put the game on the home screen: full-screen, works offline, saves stay on this device. */
function InstallPanel() {
  const st = useInstall();
  if (st === 'installed' || st === 'unavailable') return null;
  return (
    <div className="panel">
      <header><h2>Play from your home screen</h2></header>
      <div className="body">
        <p className="small">Opens full-screen like an app and works without a connection. Your career stays on this device either way.</p>
        {st === 'prompt' && <button className="btn primary" onClick={async () => { if (await promptInstall()) toast('Installed — find Workshop on your home screen.', 'good'); }}>Install Workshop</button>}
        {st === 'ios' && <p className="small">In Safari, tap <b>Share</b> (the square with an arrow), then <b>Add to Home Screen</b>.</p>}
      </div>
    </div>
  );
}

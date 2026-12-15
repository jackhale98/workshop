import { useRef, useState } from 'react';
import { promptInstall, useInstall } from '../app/install';
import { startThreadGuide } from '../game/tutorial';
import { act, envelopeOf, exportSave, importSave, newCareer, setUI, toast, useGame } from '../app/store';
import { CUSTOMERS } from '../game/jobs';
import * as G from '../game/state';
import { TOOLING, type ToolingId, type ToolingState } from '../game/tooling';
import { LATHE_COMPONENTS } from '../game/machine';

export function Ledger() {
  const g = useGame();
  const fileRef = useRef<HTMLInputElement>(null);
  const [armed, setArmed] = useState(false);
  const [seed, setSeed] = useState('');
  const delivered = g.jobs.filter((j) => j.result);
  const RATE = 20;
  const made = (Object.entries(g.tooling) as [ToolingId, ToolingState][]).filter(([, t]) => t.made);
  const saved = made.reduce((a, [, t]) => a + t.minutesSaved, 0);
  return (
    <div className="stack">
      <h1>Paperwork</h1>
      <div className="panel">
        <header><h2>Tooling ledger</h2><span className="grow" /><span className="small muted">the shop’s pride (D7)</span></header>
        <div className="body">
          {made.length === 0 && <p className="muted small">No shop-made tooling yet. Every stop, mandrel and fixture you make is recorded here with what it does and the time it gives back.</p>}
          {made.length > 0 && (
            <table className="paper">
              <thead><tr><th>Item</th><th>Made</th><th>Uses</th><th>Time saved</th><th>Value returned</th></tr></thead>
              <tbody>
                {made.map(([id, t]) => (
                  <tr key={id}><td>{TOOLING[id].name}<div className="small muted">{TOOLING[id].effect(t.q)}</div></td><td>{t.how === 'drawing' ? 'to the drawing' : 'from an offcut'}</td><td className="num">{t.uses}</td><td className="num">{t.minutesSaved.toFixed(0)} min</td><td className="num">{((t.minutesSaved / 60) * RATE).toFixed(0)} ¤</td></tr>
                ))}
                <tr><td><b>Total given back</b></td><td /><td className="num">{made.reduce((a, [, t]) => a + t.uses, 0)}</td><td className="num"><b>{saved.toFixed(0)} min</b></td><td className="num"><b>{((saved / 60) * RATE).toFixed(0)} ¤</b></td></tr>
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
                {LATHE_COMPONENTS.map((c) => { const r = c.record(g); return <tr key={c.id}><td>{c.name}{c.code ? <span className="small muted"> · {c.code}</span> : null}</td><td>{r.condition}</td><td className="mono">{r.effect}</td></tr>; })}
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
        </div>
      </div>
      <div className="panel">
        <header><h2>Career</h2><span className="grow" /><span className="mono small">seed {g.seed}</span></header>
        <div className="body stack">
          <p className="small muted" style={{ margin: 0 }}>
            Every career inherits its own Southfield — worn in its own way — and its own market prices.
            {g.variant ? ` This one: ${g.variant.worst} is the worst of it; ${g.variant.kindest} is in decent shape.` : ''}
            {' '}Give a friend the seed and they get the same shop.
          </p>
          <p className="small" style={{ margin: 0 }}>Want to try milling before you’ve earned it? <a href="?demo=mill">Open the milling demo shop</a> — a separate shop that isn’t saved; this career stays as it is.</p>
          <div className="row">
            <input className="mono" aria-label="Seed" placeholder="seed (blank: a new one)" value={seed} onChange={(e) => setSeed(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
            <button className="btn danger" onClick={() => { if (!armed) { setArmed(true); setTimeout(() => setArmed(false), 3000); return; } setArmed(false); newCareer(seed); setSeed(''); }}>{armed ? 'Tap again: start over' : 'New career'}</button>
          </div>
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

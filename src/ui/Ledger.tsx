import { promptInstall, useInstall } from '../app/install';
import { act, setUI, toast, useGame } from '../app/store';
import { Segments, useSection } from './Segments';
import { MILL_COMPONENTS } from '../game/mill';
import { CUSTOMERS } from '../game/jobs';
import { TOOLING, type ToolingId, type ToolingState } from '../game/tooling';
import { madeWords, sizeWords } from '../game/design';
import { LATHE_COMPONENTS } from '../game/machine';
import { Ladder } from './Accuracy';

export function Ledger() {
  const g = useGame();
  const delivered = g.jobs.filter((j) => j.result).sort((a, b) => b.result!.day - a.result!.day);
  const RATE = 20;
  const made = (Object.entries(g.tooling) as [ToolingId, ToolingState][]).filter(([, t]) => t.made);
  const saved = made.reduce((a, [, t]) => a + t.minutesSaved, 0);
  const unread = g.notes.filter((n) => !n.read).length;
  const own = (g.designs ?? []).filter((d) => d.status === 'made' || d.status === 'away');
  const [sec, setSec] = useSection<'accuracy' | 'post' | 'jobs' | 'tooling' | 'machines' | 'log'>('ledger', unread ? 'post' : 'jobs');
  return (
    <div className="stack">
      <h1>Paperwork</h1>
      <Segments label="Paperwork" value={sec} onChange={setSec} items={[
        ...(g.steps?.length ? [{ id: 'accuracy' as const, label: 'The shop so far' }] : []), { id: 'post', label: 'Post', count: g.notes.length, dot: unread > 0 },
        { id: 'jobs', label: 'Job cards', count: delivered.length }, { id: 'tooling', label: 'Tooling', count: made.length + own.length }, { id: 'machines', label: 'Machines' }, { id: 'log', label: 'Log' },
      ]} />
      {sec === 'accuracy' && <Ladder />}
      {sec === 'post' && <div className="panel">
        <header><h2>Notes and letters</h2><span className="grow" />{unread > 0 && <button className="btn sm" onClick={() => act((d) => { for (const n of d.notes) n.read = true; })}>Mark all read</button>}</header>
        <div className="body">
          {g.notes.length === 0 && <p className="muted small">Nothing yet.</p>}
          {g.notes.map((n) => (
            <div key={n.id} className="list-item">
              <div className="grow"><div className={n.read ? '' : 'unread'}>{n.from}</div><div className="small muted">{n.text}</div></div>
              <button className="btn sm" onClick={() => { act((d) => { const x = d.notes.find((y) => y.id === n.id); if (x) x.read = true; }); setUI({ modal: { kind: 'note', id: n.id } }); }}>{n.read ? 'Open' : 'Read'}</button>
            </div>
          ))}
        </div>
      </div>}

      {sec === 'tooling' && <div className="panel">
        <header><h2>Tooling ledger</h2><span className="grow" /><span className="small muted">what you made, and what it gave back</span></header>
        <div className="body">
          {made.length + own.length === 0 && <p className="muted small">No shop-made tooling yet. Every stop, gauge and tool you make at the <button className="linkish" onClick={() => setUI({ screen: 'bench' })}>bench</button> is recorded here, with what it does.</p>}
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
          {own.length > 0 && (
            <table className="paper">
              <thead><tr><th>Your own designs</th><th>Made</th><th>To the drawing</th><th>Uses</th></tr></thead>
              <tbody>{own.map((d) => <tr key={d.id}><td>{d.name}<div className="small muted">{sizeWords(d)}</div></td><td>day {d.made?.day ?? d.day}{d.status === 'away' ? ', put away' : ''}</td><td>{madeWords(d.made?.k ?? 1)}</td><td className="num">{d.uses}</td></tr>)}</tbody>
            </table>
          )}
        </div>
      </div>}

      {sec === 'jobs' && <div className="panel">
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
          <p className="small muted">Totals: earned {g.stats.earned} ¤ · {g.stats.jobsDone} jobs done · {g.stats.scrap} parts scrapped{g.owed > 0 ? ` · ${g.owed.toFixed(2)} ¤ on the slate` : ''}</p>
        </div>
      </div>}

      {sec === 'machines' && <><div className="panel">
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
      {g.hasMill && g.mill && <div className="panel">
        <header><h2>Machine record — Linley No. 2 mill</h2></header>
        <div className="body"><table className="paper"><thead><tr><th>Component</th><th>Effect</th><th /></tr></thead><tbody>
          {MILL_COMPONENTS.map((c) => <tr key={c.id}><td>{c.name}<span className="small muted"> · {c.code}</span></td><td className="mono small">{c.effect(g)}</td><td>{c.done(g) ? '✓' : ''}</td></tr>)}
        </tbody></table></div>
      </div>}</>}

      {sec === 'log' && <div className="panel">
        <header><h2>Shop log</h2></header>
        <div className="body">{g.log.slice(0, 60).map((l, i) => <div key={i} className="small"><span className="mono muted">D{l.day} {String(8 + Math.floor(l.minute / 60)).padStart(2, '0')}:{String(Math.floor(l.minute % 60)).padStart(2, '0')}</span> {l.text}</div>)}</div>
      </div>}

      <InstallPanel />

      <p className="small muted">Saves, backups, other careers and starting over are in Settings (⚙ at the top). <button className="btn sm" onClick={() => setUI({ screen: 'settings' })}>Settings</button></p>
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

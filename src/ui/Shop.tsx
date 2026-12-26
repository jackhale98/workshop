import { act, setUI, useGame } from '../app/store';
import { CUSTOMERS } from '../game/jobs';
import { objective } from '../game/story';
import { ShopFloor } from './ShopFloor';
import { HowClose } from './Accuracy';
import { presetSection } from './Segments';
import { dueText } from './words';


export function Shop() {
  const g = useGame();
  const active = g.jobs.filter((j) => j.status === 'active').sort((a, b) => a.deadlineDay - b.deadlineDay);
  const unread = g.notes.filter((n) => !n.read);
  const newest = unread[0];
  return (
    <div className="shop-page">
      <div className="panel diorama">
        <ShopFloor g={g} unread={unread.length} />
      </div>
      <div className="shop-side">
        <div className="panel next-panel">
          <div className="body"><span className="label">{g.free ? 'Free shop' : 'Next'}</span><p style={{ margin: '2px 0 0', fontSize: 16 }}>{objective(g)}</p></div>
        </div>
        {newest && (
          <div className="list-item note-line">
            <div className="grow"><span className="label">New note{unread.length > 1 ? ` · ${unread.length} unread` : ''}</span><div><b>{newest.from}</b></div>
              <div className="small muted">{newest.text}</div></div>
            <button className="btn sm primary" onClick={() => { act((d) => { const x = d.notes.find((y) => y.id === newest.id); if (x) x.read = true; }); setUI({ modal: { kind: 'note', id: newest.id } }); }}>Read</button>
          </div>
        )}
        <HowClose />
        {active.length > 0 && <div className="panel">
          <header><h2>In hand</h2><span className="grow" /><button className="btn sm" onClick={() => { presetSection('jobs', 'bench'); setUI({ screen: 'jobs' }); }}>All jobs</button></header>
          <div className="body">
            {active.slice(0, 4).map((j) => (
              <div key={j.id} className="list-item">
                <div className="grow"><div><b>{j.title}</b></div><div className={`small ${!g.free && j.deadlineDay - g.day <= 1 ? 'warn' : 'muted'}`}>{CUSTOMERS[j.customer].name} · {dueText(g, j)}</div></div>
                <button className="btn sm" onClick={() => setUI({ modal: { kind: 'job', jobId: j.id } })}>Open</button>
              </div>
            ))}
            {active.length > 4 && <p className="small muted" style={{ margin: '4px 0 0' }}>and {active.length - 4} more</p>}
          </div>
        </div>}
      </div>
    </div>
  );
}

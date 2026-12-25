import { act, setUI, toast, useGame, useUI } from '../app/store';
import { copyMinutes, firstOff, goodFor, makeCopy, whyNotCopy } from '../game/repeat';
import { Drawing } from './Drawing';
import { dueText, handPaper, papers } from './words';

/** What's being made: its drawing, how many are done, and what to do when they are. */
export function JobInHand() {
  const g = useGame(), ui = useUI();
  const all = papers(g), p = handPaper(g, ui.jobInHand);
  if (!p) return <p className="small muted">No job in hand. <button className="linkish" onClick={() => setUI({ modal: null, screen: 'jobs' })}>See the board</button></p>;
  const job = g.jobs.find((j) => j.id === p.id);
  const good = job ? goodFor(g, job) : 0, first = job ? firstOff(g, job) : null, no = job && first ? whyNotCopy(g, job) : null;
  const list = all.some((x) => x.id === p.id) ? all : [p, ...all];
  return (
    <div className="stack">
      {list.length > 1 && <select aria-label="Which job" value={p.id} onChange={(e) => setUI({ jobInHand: e.target.value })} style={{ width: '100%' }}>{list.map((x) => <option key={x.id} value={x.id}>{x.title}{x.customer ? '' : ' (for the shop)'}</option>)}</select>}
      <Drawing job={p} />
      {job ? <>
        <div className="row"><span className="grow small">{good >= job.qty ? <b className="good">{job.qty === 1 ? 'There’s one in the tray to the drawing.' : `All ${job.qty} in the tray, to the drawing.`}</b> : job.qty > 1 ? `${good} of ${job.qty} made` : 'Not made yet'}<span className="muted"> · {dueText(g, job)}</span></span>
          <button className={`btn sm ${good >= job.qty ? 'primary' : ''}`} onClick={() => setUI({ modal: { kind: 'deliver', jobId: job.id } })}>Deliver…</button></div>
        {first && good < job.qty && <div className="note-line row small">
          <span className="grow">The first one’s right, so the settings are too.{no ? <span className="warn"> {no}</span> : ''}</span>
          <button className="btn sm primary" disabled={!!no} onClick={() => { if (!act((d) => makeCopy(d, d.jobs.find((j) => j.id === job.id)!))) toast('Another off the same settings: it’s in the tray.', 'good'); }}>Make another like it ({copyMinutes(g, job)} min)</button>
        </div>}
      </> : <p className="small muted">For the shop. When it’s in the parts tray, <button className="linkish" onClick={() => setUI({ modal: null, screen: 'bench', bench: { ...ui.bench, sec: p.id.startsWith('own-') ? 'mine' : 'ready', open: p.id.replace(/^shop-/, '') } })}>fit it at the bench</button>.</p>}
    </div>
  );
}

import { setUI, useGame } from '../app/store';
import { customerOf } from '../game/variant';
import { jobReach } from '../game/reach';
import { ReachTag } from './Jobs';
import { presetSection } from './Segments';

const money = (v: number) => `${v < 0 ? '−' : ''}${+Math.abs(v).toFixed(2)} ¤`;

/** The day that's just shut, and the morning after: what came in and went out, and what's waiting. */
export function Morning({ onClose }: { onClose: () => void }) {
  const g = useGame();
  const d = g.lastDay;
  if (!d) return null;
  const t = d.tally;
  const lines: [string, number][] = [
    ...(t.earned ? [['Jobs', t.earned] as [string, number]] : []),
    ...(t.sold ? [['Sold and scrapped', t.sold] as [string, number]] : []),
    ...(t.bought ? [['Bought', -t.bought] as [string, number]] : []),
    ...t.bills.map(([l, v]) => [l, -v] as [string, number]),
  ];
  const offers = g.jobs.filter((j) => d.offers.includes(j.id) && j.status === 'offered');
  const bench = g.jobs.filter((j) => j.status === 'active').sort((a, b) => a.deadlineDay - b.deadlineDay);
  const go = (section: 'offers' | 'bench') => { presetSection('jobs', section); setUI({ morning: false, screen: 'jobs' }); };
  return (
    <div className="stack morning">
      {d.late && <p className="warn">Eight o’clock came round with you still at it: lights off, spindle stopped. It’s as you left it.</p>}
      <div>
        <div className="label">Day {d.day}</div>
        {t.delivered.length > 0 && <p>Delivered: {t.delivered.join(', ')}.</p>}
        {lines.length === 0 && t.delivered.length === 0 ? <p className="muted">Nothing in, nothing out.</p> : (
          <dl className="takings">
            {lines.map(([l, v], i) => <div key={i}><dt>{l}</dt><dd className={`mono ${v > 0 ? 'good' : ''}`}>{v > 0 ? '+' : ''}{money(v)}</dd></div>)}
            <div className="total"><dt>In the till</dt><dd className="mono">{money(d.cash)}</dd></div>
            {d.owed > 0 && <div><dt>Still on the slate</dt><dd className="mono warn">{money(d.owed)}</dd></div>}
          </dl>
        )}
      </div>
      {bench.length > 0 && <div>
        <div className="label">On the bench</div>
        {bench.map((j) => { const left = j.deadlineDay - g.day; return (
          <div className="list-item" key={j.id}><div className="grow">{j.title}</div>
            {!g.free && <span className={`small ${left < 0 ? 'bad' : left <= 1 ? 'warn' : 'muted'}`}>{left < 0 ? `${-left} day${left < -1 ? 's' : ''} late` : left === 0 ? 'due today' : left === 1 ? 'due tomorrow' : `due in ${left} days`}</span>}</div>); })}
      </div>}
      <div>
        <div className="label">This morning</div>
        {offers.length === 0 && <p className="muted">No new work in. {g.jobs.some((j) => j.status === 'offered') ? 'Yesterday’s offers still stand.' : 'There’ll be more.'}</p>}
        {offers.map((j) => (
          <div className="list-item" key={j.id}><div className="grow"><b>{j.title}</b><div className="small muted">{customerOf(g, j.customer).name} · {j.pay} ¤</div></div><ReachTag r={jobReach(g, j)} /></div>
        ))}
        {d.lapsed.length > 0 && <p className="small muted">Gone to someone else: {d.lapsed.join(', ')}.</p>}
      </div>
      <div className="row">
        <button className="btn primary" onClick={onClose}>Open the shop</button>
        {offers.length > 0 && <button className="btn" onClick={() => go('offers')}>See the offers</button>}
      </div>
    </div>
  );
}

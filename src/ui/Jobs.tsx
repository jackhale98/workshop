import { useState } from 'react';
import { act, setUI, toast, useGame } from '../app/store';
import * as G from '../game/state';
import { CUSTOMERS, type DeliveryResult, type Job } from '../game/jobs';
import { Drawing } from './Drawing';

export function Jobs() {
  const g = useGame();
  const groups: [string, Job[]][] = [
    ['Offers', g.jobs.filter((j) => j.status === 'offered')],
    ['Active', g.jobs.filter((j) => j.status === 'active')],
    ['Delivered', g.jobs.filter((j) => j.status === 'delivered').slice(-6).reverse()],
  ];
  return (
    <div className="stack">
      <h1>Jobs</h1>
      {groups.map(([title, list]) => (
        <div className="panel" key={title}>
          <header><h2>{title}</h2><span className="grow" /><span className="mono small">{list.length}</span></header>
          <div className="body">
            {list.length === 0 && <p className="muted small">None.</p>}
            {list.map((j) => (
              <div className="list-item" key={j.id}>
                <div className="grow">
                  <div><b>{j.title}</b> {j.key && <span className="tag" style={{ color: 'var(--blue)' }}>key</span>}</div>
                  <div className="small muted">{CUSTOMERS[j.customer].name} · qty {j.qty} · {j.pay} ¤ · due day {j.deadlineDay}{j.result ? ` · ${j.result.outcome}` : ''}</div>
                </div>
                <button className="btn sm" onClick={() => setUI({ modal: { kind: j.status === 'delivered' ? 'report' : 'job', jobId: j.id } })}>{j.status === 'delivered' ? 'Report' : 'Open'}</button>
              </div>
            ))}
          </div>
        </div>
      ))}
      <div className="panel"><header><h2>Customers</h2></header><div className="body">
        {Object.entries(CUSTOMERS).map(([id, c]) => (
          <div key={id} className="list-item"><div className="grow">{c.name}<div className="small muted">cares about: {c.priorities.join(', ')}</div></div><span className="mono">{g.rel[id as keyof typeof g.rel] >= 0 ? '+' : ''}{g.rel[id as keyof typeof g.rel]}</span></div>
        ))}
      </div></div>
    </div>
  );
}

export function JobModal({ jobId }: { jobId: string }) {
  const g = useGame();
  const j = g.jobs.find((x) => x.id === jobId);
  if (!j) return null;
  const c = CUSTOMERS[j.customer];
  return (
    <div className="stack">
      <div className="label">{c.name} · priorities: {c.priorities.join(', ')}</div>
      <h1 style={{ margin: 0 }}>{j.title}</h1>
      <p style={{ fontStyle: 'italic' }}>“{j.brief}”</p>
      <Drawing job={j} />
      <dl className="kv">
        <dt>Quantity</dt><dd>{j.qty}</dd>
        <dt>Pays</dt><dd>{j.pay} ¤ (reference plan ≈ {j.refHours} h)</dd>
        <dt>Deadline</dt><dd>day {j.deadlineDay}</dd>
        {j.kind === 'lathe' && <><dt>Instrument check</dt><dd>{ruleOfTen(j)}</dd></>}
      </dl>
      <div className="row">
        {j.status === 'offered' && <>
          <button className="btn primary" onClick={() => { act((d) => G.acceptJob(d, j.id)); setUI({ modal: null }); toast('Job accepted.', 'good'); }}>Accept</button>
          {j.key !== 'hingepin' && <button className="btn" onClick={() => { act((d) => G.declineJob(d, j.id)); setUI({ modal: null }); }}>Decline</button>}
        </>}
        {j.status === 'active' && <>
          <button className="btn primary" onClick={() => setUI({ modal: { kind: 'deliver', jobId: j.id } })}>Deliver…</button>
          <button className="btn" onClick={() => setUI({ modal: null, screen: 'lathe' })}>Go to the lathe</button>
        </>}
        {j.result && <button className="btn" onClick={() => setUI({ modal: { kind: 'report', jobId: j.id } })}>Last inspection report</button>}
      </div>
    </div>
  );
}

function ruleOfTen(j: Job) {
  const tol = Math.min(...j.features.filter((f) => f.kind === 'od').map((f) => Math.min(f.plus || 99, f.minus || 99)));
  if (!isFinite(tol)) return '—';
  const need = (2 * tol) / 10;
  return `±${tol} mm → instrument should resolve ≈ ${need.toFixed(3)} mm (${need < 0.02 ? 'micrometer' : 'calipers OK'})`;
}

export function DeliverModal({ jobId }: { jobId: string }) {
  const g = useGame();
  const j = g.jobs.find((x) => x.id === jobId)!;
  const [sel, setSel] = useState<string[]>([]);
  const items = g.parts.filter((p) => p.materialId === j.materialId).map((p) => ({ id: p.id, label: p.label }));
  const toggle = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= j.qty ? s : [...s, id]));
  return (
    <div className="stack">
      <p>Choose {j.qty} item{j.qty > 1 ? 's' : ''} to deliver for <b>{j.title}</b>. The customer inspects them against the drawing — or by fit.</p>
      {items.length === 0 && <p className="warn">You have nothing suitable in {`${j.materialId} in the parts tray`}.</p>}
      {items.map((it) => (
        <label key={it.id} className="list-item" style={{ cursor: 'pointer' }}>
          <input type="checkbox" checked={sel.includes(it.id)} onChange={() => toggle(it.id)} style={{ width: 22, height: 22 }} />
          <span className="grow">{it.label}</span>
        </label>
      ))}
      <button className="btn primary" disabled={sel.length < j.qty} onClick={() => {
        const err = act((d) => G.deliverJob(d, j.id, sel));
        if (!err) setUI({ modal: { kind: 'report', jobId: j.id } });
      }}>Deliver {sel.length}/{j.qty}</button>
    </div>
  );
}

export function ReportModal({ jobId }: { jobId: string }) {
  const g = useGame();
  const j = g.jobs.find((x) => x.id === jobId);
  if (!j?.result) return <p>No report yet.</p>;
  const r = j.result;
  return (
    <div className="stack">
      <div className="row"><div className="grow"><div className="label">{CUSTOMERS[j.customer].name} · day {r.day}</div><h1 style={{ margin: '2px 0' }}>{j.title}</h1></div>
        <span className={`tag ${r.payPct >= 1 ? 'good' : r.payPct > 0 ? 'warn' : 'bad'}`} style={{ fontSize: 13 }}>{r.payPct === 0 ? 'Rejected' : r.payPct >= 1 ? 'Accepted' : 'Accepted with deduction'}</span></div>
      {r.batch && <BatchStrip r={r} />}
      {r.reports.map((pr, i) => {
        const t = (
        <table className="paper" key={pr.partId}>
          <thead><tr><th colSpan={4}>Part {i + 1} — {pr.ok ? 'conforms' : 'non-conforming'}</th></tr><tr><th>Feature</th><th>Spec</th><th>Actual</th><th></th></tr></thead>
          <tbody>
            {pr.checks.map((c, k) => (
              <tr key={k}><td>{c.label}</td><td className="mono">{c.spec}</td><td className="mono">{c.actual}</td><td className={c.ok ? 'good' : c.marginal ? 'warn' : 'bad'}>{c.ok ? '✓' : c.marginal ? '~' : '✕'}</td></tr>
            ))}
          </tbody>
        </table>
        );
        return r.batch ? <details key={pr.partId}><summary>Part {i + 1} — {pr.ok ? 'conforms' : 'non-conforming'}</summary>{t}</details> : t;
      })}
      <dl className="kv">
        <dt>Outcome</dt><dd>{r.outcome}</dd>
        <dt>Paid</dt><dd>{r.paid} ¤ ({Math.round(r.payPct * 100)}%)</dd>
        <dt>Relationship</dt><dd>{r.relDelta >= 0 ? '+' : ''}{r.relDelta}</dd>
        {r.notes.map((n, i) => <><dt key={`n${i}`}>Note</dt><dd key={`d${i}`}>{n}</dd></>)}
      </dl>
      {r.payPct === 0 && <p className="bad">The parts are back in your tray — rework or remake before day {j.deadlineDay}.</p>}
    </div>
  );
}

/** The set at a glance: every part's length against the tolerance band, marked by how the bar was pulled. */
function BatchStrip({ r }: { r: DeliveryResult }) {
  const b = r.batch!;
  const devs = b.lengths.map((L) => L - b.nominal);
  const lo = Math.min(-b.minus * 1.5, ...devs.map((d) => d - 0.02));
  const hi = Math.max(b.plus * 1.5, ...devs.map((d) => d + 0.02));
  const W = 320, X0 = 14, X1 = W - 14;
  const xOf = (d: number) => X0 + ((d - lo) / (hi - lo)) * (X1 - X0);
  const how = (p?: 'stop' | 'rule') => (p === 'stop' ? 'to the bar stop' : p === 'rule' ? 'by eye, against a rule' : 'as chucked');
  return (
    <div className="paper" style={{ padding: 8 }}>
      <div className="label">Lengths — the set</div>
      <svg viewBox={`0 0 ${W} 70`} width="100%" role="img" aria-label={`Lengths spread ${b.spread.toFixed(3)} mm`}>
        <rect x={xOf(-b.minus)} y={14} width={xOf(b.plus) - xOf(-b.minus)} height={30} fill="#e3eedf" stroke="#4d7a43" strokeWidth={1} />
        <line x1={xOf(0)} x2={xOf(0)} y1={10} y2={48} stroke="#1b1d21" strokeDasharray="3 2" />
        <text x={xOf(-b.minus)} y={60} fontSize={9} textAnchor="middle" fontFamily="var(--mono)">−{b.minus}</text>
        <text x={xOf(0)} y={60} fontSize={9} textAnchor="middle" fontFamily="var(--mono)">{b.nominal.toFixed(2)}</text>
        <text x={xOf(b.plus)} y={60} fontSize={9} textAnchor="middle" fontFamily="var(--mono)">+{b.plus}</text>
        {devs.map((d, i) => {
          const p = r.reports[i]?.pulledBy;
          return (
            <g key={i}>
              <circle cx={xOf(d)} cy={29 + (i % 2 ? 6 : -6)} r={6} fill={p === 'stop' ? '#2a5d8a' : '#fffdf8'} stroke={p === 'stop' ? '#2a5d8a' : '#1b1d21'} strokeWidth={1.5} />
              <text x={xOf(d)} y={29 + (i % 2 ? 6 : -6) + 3} fontSize={8} textAnchor="middle" fill={p === 'stop' ? '#fff' : '#1b1d21'}>{i + 1}</text>
            </g>
          );
        })}
      </svg>
      <table className="paper">
        <thead><tr><th>Part</th><th>Length</th><th>Bar pulled out</th></tr></thead>
        <tbody>{b.lengths.map((L, i) => <tr key={i}><td>{i + 1}</td><td className="mono">{L.toFixed(3)}</td><td className="small">{how(r.reports[i]?.pulledBy)}</td></tr>)}</tbody>
      </table>
      <p className="small">Spread {b.spread.toFixed(3)} mm{b.matched ? ' — a matched set.' : '.'} Stacked: {b.stack.toFixed(2)} mm (nominal {(b.nominal * b.lengths.length).toFixed(2)}). <span className="muted">Filled = pulled to the bar stop.</span></p>
    </div>
  );
}

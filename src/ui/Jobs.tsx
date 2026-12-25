import { Fragment, useState } from 'react';
import { act, getRoot, openBench, setUI, toast, useGame } from '../app/store';
import * as G from '../game/state';
import { CUSTOMERS, type DeliveryResult, type Job } from '../game/jobs';
import { askForMore, askOdds, dropJob, oddsWords, relWords } from '../game/money';
import { material } from '../content/materials';
import { Drawing } from './Drawing';
import { PartReadings, PartsTray } from './PartsTray';
import { dueText, listed } from './words';
import { presetSection, Segments, useSection } from './Segments';
import { cardFor } from './Bench';
import { KINDS, suggest } from '../game/design';
import { clientTraits, customerOf, knownCustomers } from '../game/variant';
import { jobReach, REACH_WORDS, type FeatureReach, type JobReach, type Reach, type Upgrade, type Where } from '../game/reach';

const REACH_CLASS: Record<Reach, string> = { ok: 'good', stretch: 'warn', no: 'bad' };

/** A small tag on an offer: in reach, a stretch, out of reach. */
export function ReachTag({ r }: { r: JobReach }) {
  return <span className={`tag ${REACH_CLASS[r.status]}`}>{REACH_WORDS[r.status]}</span>;
}

const SHOWN = 20;

export function Jobs() {
  const g = useGame();
  const offers = g.jobs.filter((j) => j.status === 'offered');
  const bench = g.jobs.filter((j) => j.status === 'active').sort((a, b) => a.deadlineDay - b.deadlineDay);
  const done = g.jobs.filter((j) => j.status === 'delivered').sort((a, b) => (b.result?.day ?? 0) - (a.result?.day ?? 0));
  const put = g.jobs.filter((j) => j.status === 'declined' && j.key);
  const [sec, setSec] = useSection<'bench' | 'offers' | 'tray' | 'done' | 'customers'>('jobs', bench.length ? 'bench' : 'offers');
  const [all, setAll] = useState(false);
  const groups: [string, string, Job[]][] = [['bench', 'In hand', bench], ['offers', 'Offers', offers], ['done', 'Delivered', all ? done : done.slice(0, SHOWN)]];
  return (
    <div className="stack">
      <h1>Jobs</h1>
      <Segments label="Jobs" value={sec} onChange={setSec} items={[
        { id: 'bench', label: 'In hand', count: bench.length },
        { id: 'offers', label: 'Offers', count: offers.length, dot: offers.some((j) => j.offeredDay === g.day) },
        { id: 'tray', label: 'Tray', count: g.parts.length },
        { id: 'done', label: 'Done', count: done.length },
        { id: 'customers', label: 'Customers' },
      ]} />
      {groups.filter(([id]) => id === sec).map(([id, title, list]) => (
        <div className="panel" key={id} data-testid={`jobs-${id}`}>
          <header><h2>{title}</h2><span className="grow" /><span className="mono small">{id === 'done' ? done.length : list.length}</span></header>
          <div className="body">
            {list.length === 0 && <p className="muted small">{id === 'bench' ? 'Nothing in hand. Take one from the offers.' : id === 'offers' ? 'No offers today — new ones come in overnight.' : 'Nothing delivered yet.'}</p>}
            <div className="cols">
              {list.map((j) => (
                <div className="list-item" key={j.id}>
                  <div className="grow">
                    <div><b>{j.title}</b> {j.key && <span className="tag" style={{ color: 'var(--blue)' }} title="Part of the shop’s story: it’ll come round again if you say no">key</span>} {j.status !== 'delivered' && j.status !== 'declined' && <ReachTag r={jobReach(g, j)} />}</div>
                    <div className="small muted">{CUSTOMERS[j.customer].name}{j.qty > 1 ? ` · ${j.qty} of them` : ''} · {j.result && j.status === 'delivered' ? `paid ${j.result.paid} ¤, day ${j.result.day} · ${j.result.outcome}` : `${j.pay} ¤ · ${dueText(g, j)}${j.result ? ` · ${j.result.outcome}` : ''}`}</div>
                  </div>
                  <button className="btn sm" onClick={() => setUI({ modal: { kind: j.status === 'delivered' ? 'report' : 'job', jobId: j.id } })}>{j.status === 'delivered' ? 'Report' : 'Open'}</button>
                </div>
              ))}
            </div>
            {id === 'done' && done.length > SHOWN && !all && <button className="btn sm" onClick={() => setAll(true)}>Show all {done.length}</button>}
          </div>
        </div>
      ))}
      {sec === 'offers' && put.length > 0 && <div className="panel">
        <header><h2>Put off</h2></header>
        <div className="body">
          {put.map((j) => (
            <div className="list-item" key={j.id}>
              <div className="grow"><b>{j.title}</b><div className="small muted">{CUSTOMERS[j.customer].name} · {j.pay} ¤ · they’ll ask again around day {(j.declinedDay ?? j.offeredDay) + G.ASK_AGAIN}</div></div>
              <button className="btn sm" onClick={() => { act((d) => G.reofferJob(d, j.id)); setUI({ modal: { kind: 'job', jobId: j.id } }); }}>Ask about it</button>
            </div>
          ))}
        </div>
      </div>}
      {sec === 'tray' && <PartsTray />}
      {sec === 'customers' && <div className="panel"><header><h2>Customers</h2></header><div className="body"><div className="cols">
        {knownCustomers(g).map((id) => {
          const c = customerOf(g, id), rel = g.rel[id] ?? 0;
          const traits = g.clients ? clientTraits(c) : [];
          return (
            <div key={id} className="list-item"><div className="grow"><b>{c.name}</b><div className="small muted">Cares about {listed(c.priorities)}{traits.length ? ` · ${traits.join(', ')}` : ''}</div>
              <div className={`small ${rel >= 25 ? 'good' : rel <= -30 ? 'bad' : rel < 0 ? 'warn' : ''}`}>{relWords(g, id)}</div></div>
              <span className="mono rel" title="How they feel about the shop, −100 to +100">{rel >= 0 ? '+' : '−'}{Math.abs(rel)}</span></div>
          );
        })}
      </div></div></div>}
    </div>
  );
}

export function JobModal({ jobId }: { jobId: string }) {
  const g = useGame();
  const j = g.jobs.find((x) => x.id === jobId);
  if (!j) return null;
  const c = customerOf(g, j.customer);
  const back = { kind: 'job' as const, jobId };
  const turnDown = () => {
    const no = () => { act((d) => G.declineJob(d, j.id)); toast(j.key ? `${c.who} will ask again in a few days.` : 'Turned down.', 'info', { label: 'Undo', run: () => { act((d) => G.undecline(d, j.id)); setUI({ modal: back }); } }); };
    if (!j.key) { setUI({ modal: null }); no(); return; }
    setUI({ modal: { kind: 'confirm', title: 'Not now?', body: `${j.title} matters to the shop: what comes after it waits until it’s done. ${c.who} will ask again in about ${G.ASK_AGAIN} days, or you can ask about it yourself under Offers.`, yes: 'Not now', no: 'Go back', jobId, run: no } });
  };
  const giveBack = () => setUI({ modal: { kind: 'confirm', title: 'Give it back?', danger: true, jobId, yes: 'Give it back', no: 'Keep it',
    body: `Tell ${c.who} you won’t be doing ${j.title}. ${j.key ? 'They’ll ask again in a few days, and think a little less of the shop.' : 'They’ll take it somewhere else, and think less of the shop for it.'} Anything you’ve made stays in your tray.`,
    run: () => { if (!act((d) => dropJob(d, j.id))) toast('Given back.', 'info'); } } });
  return (
    <div className="stack">
      <div className="label">{c.name} · cares about {listed(c.priorities)}</div>
      <h1 style={{ margin: 0 }}>{j.title}</h1>
      <p style={{ fontStyle: 'italic' }}>“{j.brief}”</p>
      <Drawing job={j} />
      <dl className="kv">
        <dt>Quantity</dt><dd>{j.qty}</dd>
        <dt>Pays</dt><dd>{j.pay} ¤{j.qty > 1 ? ` (${(j.pay / j.qty).toFixed(0)} each)` : ''} · about {j.refHours} h for an old hand</dd>
        <dt>Wanted</dt><dd>{dueText(g, j)}</dd>
        {(g.rel[j.customer] ?? 0) !== 0 && <><dt>{c.who}</dt><dd>{relWords(g, j.customer)}</dd></>}
      </dl>
      {j.status !== 'delivered' && <ReachPanel job={j} />}
      {j.status === 'offered' && !j.key && <div className="row tight">
        {j.asked ? <span className="small muted">You’ve asked for more once: {j.pay} ¤ is the price.</span> : <>
          <span className="small">Ask for more:</span>
          {[10, 25].map((pct) => <button key={pct} className="btn sm" onClick={() => {
            let m = ''; act((d) => { m = askForMore(d, j.id, pct); });
            const now = getRoot().game.jobs.find((x) => x.id === j.id);
            toast(m, now?.status === 'declined' ? 'bad' : now && now.pay > j.pay ? 'good' : 'warn');
            if (now?.status === 'declined') setUI({ modal: null });
          }}>+{pct}% <span className="muted">{oddsWords(askOdds(g, j, pct))}</span></button>)}
          <span className="small muted">Once only. A big ask can lose it.</span>
        </>}
      </div>}
      <div className="row">
        {j.status === 'offered' && <>
          <button className="btn primary" onClick={() => { act((d) => G.acceptJob(d, j.id)); setUI({ modal: null }); toast('Job accepted.', 'good'); }}>Accept</button>
          {j.key !== 'hingepin' && <button className="btn" onClick={turnDown}>{j.key ? 'Not now' : 'Decline'}</button>}
        </>}
        {j.status === 'declined' && j.key && <button className="btn primary" onClick={() => act((d) => G.reofferJob(d, j.id))}>Ask about it</button>}
        {j.status === 'active' && <>
          <button className="btn primary" onClick={() => setUI({ modal: { kind: 'deliver', jobId: j.id } })}>Deliver…</button>
          {j.stock
            ? <button className="btn" onClick={() => setUI({ modal: null, screen: 'mill' })}>Go to the mill</button>
            : <button className="btn" onClick={() => setUI({ modal: null, screen: 'lathe', jobInHand: j.id })}>Go to the lathe</button>}
        </>}
        {j.result && <button className="btn" onClick={() => setUI({ modal: { kind: 'report', jobId: j.id } })}>{j.status === 'delivered' ? 'Inspection report' : 'Last inspection report'}</button>}
        {j.status === 'active' && j.key !== 'hingepin' && <button className="btn danger" onClick={giveBack}>Give it back</button>}
      </div>
    </div>
  );
}

const GO: Record<Where, { label: string; to: (u: Upgrade, job: Job) => void }> = {
  restore: { label: 'Restore', to: () => setUI({ modal: null, screen: 'lathe', latheTab: 'restore' }) },
  tooling: { label: 'Make it', to: (u) => openBench({ sec: 'ready', open: cardFor(u.id) }) },
  market: { label: 'Market', to: (u) => { presetSection('market', u.id.startsWith('mic') || ['tele-gauge', 'dti', 'dial-ind', 'thread-wires', 'carbide-rh'].includes(u.id) ? 'tools' : 'kit'); setUI({ modal: null, screen: 'market' }); } },
  project: { label: 'Gear', to: () => setUI({ modal: null, screen: 'lathe', latheTab: 'gear' }) },
  mill: { label: 'Mill', to: () => setUI({ modal: null, screen: 'mill' }) },
  // onto the drawing board, already sized for this job
  design: { label: 'Design it', to: (u, job) => openBench({ sec: 'own', draft: { kind: u.design!, p: suggest(u.design!, job.features), mat: KINDS[u.design!].mats[0], job: job.id } }) },
};

const mm = (v: number) => (v >= 0.1 ? v.toFixed(2) : v.toFixed(3));
function asks(f: FeatureReach) {
  if (f.kind === 'thread') return f.need === 1 ? 'a thread its nut runs on' : `lead within ${mm(f.need)}`;
  if (f.kind === 'tir') return `≤ ${mm(f.need)} TIR`;
  if (f.kind === 'xhole') return `±${mm(f.need / 2)} on position`;
  return `a ${mm(f.need)} band`;
}
function holds(f: FeatureReach) {
  if (!isFinite(f.can)) return 'can’t yet';
  if (f.kind === 'thread' && f.need === 1) return 'yes';
  return `≈ ${mm(f.can)}`;
}

/** Can the shop do it, and if not, what would change that. */
function ReachPanel({ job }: { job: Job }) {
  const g = useGame();
  const r = jobReach(g, job);
  const worst = r.features.filter((f) => f.status !== 'ok').sort((a, b) => b.ratio - a.ratio)[0];
  return (
    <div className="panel" data-testid="reach">
      <header><h2>Can the shop do it?</h2><span className="grow" /><ReachTag r={r} /></header>
      <div className="body stack">
        <p className="small" style={{ margin: 0 }}>
          {r.status === 'ok' ? 'Yes — everything on the drawing is inside what the shop’s machines and your instruments can hold.'
            : r.status === 'stretch' ? 'Just about, with care: spring passes, measure twice, and some luck.'
              : 'Not as the shop stands.'}
          {worst && isFinite(worst.can) && worst.top ? ` ${worst.label}: mostly ${worst.top}.` : ''}
        </p>
        <table className="small" style={{ width: '100%' }}>
          <thead><tr><th style={{ textAlign: 'left' }}>Feature</th><th>Drawing asks</th><th>Shop holds</th><th /></tr></thead>
          <tbody>
            {r.features.filter((f) => f.kind !== 'length' || f.status !== 'ok').map((f, k) => (
              <tr key={k}><td>{f.label}</td><td className="mono">{asks(f)}</td><td className="mono">{holds(f)}</td><td className={REACH_CLASS[f.status]}>{f.status === 'ok' ? '✓' : f.status === 'stretch' ? '~' : '✕'}</td></tr>
            ))}
          </tbody>
        </table>
        {r.status !== 'ok' && r.ways.length > 0 && <>
          <div className="label">Ways up</div>
          {r.ways.slice(0, 5).map((w, k) => {
            const after = w.steps.length === 1 && w.steps[0].after === 'tail-stud' && !g.lathe.tailLocked;
            const price = w.steps.reduce((a, u) => a + (u.where === 'market' ? G.itemPrice(g, u.id) : 0), 0);
            return (
              <div className="list-item" key={k}>
                <div className="grow">
                  <div className="small muted">{w.for}</div>
                  {w.steps.map((u) => u.label).join(' + ')}{after ? ' (after R3)' : ''}{price ? <span className="muted"> · {price} ¤</span> : null}
                  <div className={`small ${REACH_CLASS[w.status]}`}>then that’s {REACH_WORDS[w.status]}</div>
                </div>
                <div className="part-do">{w.steps.map((u) => <button key={u.id} className="btn sm" onClick={() => GO[u.where].to(u, job)}>{GO[u.where].label}{w.steps.length > 1 && <span className="muted"> · {u.label.replace(/^(Buy the|Buy|Make an|Make a|Make the|Make|Design and make an|Design and make a) /, '').replace(/\s*\(.*/, '')}</span>}</button>)}</div>
              </div>
            );
          })}
        </>}
      </div>
    </div>
  );
}

export function DeliverModal({ jobId }: { jobId: string }) {
  const g = useGame();
  const j = g.jobs.find((x) => x.id === jobId);
  const [sel, setSel] = useState<string[]>([]);
  if (!j) return null;
  const mat = material(j.materialId).name;
  const items = g.parts.filter((p) => p.materialId === j.materialId);
  const toggle = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= j.qty ? (j.qty === 1 ? [id] : s) : [...s, id]));
  return (
    <div className="stack">
      <p>Choose {j.qty === 1 ? 'the part' : `${j.qty} parts`} to deliver for <b>{j.title}</b>. {customerOf(g, j.customer).who} will check {j.qty === 1 ? 'it' : 'them'} against the drawing.</p>
      <details className="small"><summary>The drawing</summary><Drawing job={j} /></details>
      {items.length === 0 && <p className="warn">Nothing in the parts tray is {mat}, which is what the drawing asks for.</p>}
      {items.length > 0 && items.length < j.qty && <p className="small warn">{items.length === 1 ? 'Only one part' : `Only ${items.length} parts`} in {mat} so far: it needs {j.qty}.</p>}
      {items.map((p) => (
        <label key={p.id} className={`list-item pick ${sel.includes(p.id) ? 'on' : ''}`}>
          <input type="checkbox" checked={sel.includes(p.id)} onChange={() => toggle(p.id)} />
          <span className="grow"><span>{p.label}</span><span className="small muted" style={{ display: 'block' }}>{G.partWords(p)}</span><PartReadings id={p.id} /></span>
        </label>
      ))}
      {items.some((p) => !g.readings.some((r) => r.on === p.id)) && <p className="small muted">Measure a part before it goes: Jobs → Tray → Measure. Once they have it, their instruments decide.</p>}
      <button className="btn primary" disabled={sel.length < j.qty} onClick={() => {
        const err = act((d) => G.deliverJob(d, j.id, sel));
        if (!err) setUI({ modal: { kind: 'report', jobId: j.id } });
      }}>{sel.length < j.qty ? `Deliver (${sel.length} of ${j.qty} chosen)` : j.qty === 1 ? 'Deliver it' : `Deliver all ${j.qty}`}</button>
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
        <dt>{CUSTOMERS[j.customer].who}</dt><dd>{r.relDelta >= 0 ? '+' : '−'}{Math.abs(r.relDelta)} · {relWords(g, j.customer)}</dd>
        {r.notes.map((n, i) => <Fragment key={i}><dt>Note</dt><dd>{n}</dd></Fragment>)}
      </dl>
      {r.payPct === 0 && <p className="bad">The parts are back in your tray{g.free ? ': rework them, or make them again.' : `: rework them, or make them again, before day ${j.deadlineDay}.`}</p>}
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

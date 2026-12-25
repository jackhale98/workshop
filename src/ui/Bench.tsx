import { useMemo, useState } from 'react';
import { act, getRoot, openBench, setUI, toast, useGame, useUI, type DraftTool } from '../app/store';
import * as G from '../game/state';
import * as D from '../game/design';
import { TOOLING, type ToolingId } from '../game/tooling';
import { jobReach, reachWith, REACH_WORDS } from '../game/reach';
import type { Job } from '../game/jobs';
import { toolById } from '../sim/lathe';
import { Segments } from './Segments';
import { Drawing } from './Drawing';
import { Fold, FitFromTray, ToolingCard } from './Tooling';
import { ToolSketch } from './ToolSketch';
import { listed } from './words';

type Ready = { shop: ToolingId } | { plan: string };
/** The ready drawings, by what they do for you, in the order they're worth making. */
const GROUPS: { title: string; note: string; items: Ready[] }[] = [
  { title: 'To work closer', note: 'Each of these takes something off every size you cut or measure.', items: [{ shop: 'big-dial' }, { plan: 'post' }, { shop: 'bore-gauge' }, { shop: 'test-bar' }, { plan: 'finisher' }, { shop: 'soft-jaws' }, { shop: 'lathe-gib' }, { shop: 'table-nut' }] },
  { title: 'To make new things', note: 'Work the shop can’t do at all without them.', items: [{ plan: 'clip-blade' }, { plan: 'deep-bar' }, { plan: 'small-bar' }, { plan: 'steady' }, { shop: 'mandrel' }, { shop: 'edge-finder' }, { shop: 'dh-spindle' }, { shop: 'dh-body' }] },
  { title: 'To make them alike', note: 'For batches.', items: [{ shop: 'carriage-stop' }, { shop: 'bar-stop' }] },
];
/** Which card answers which way up on a job's reach panel (game/reach UPGRADES). */
const STEP_CARD: Record<string, string> = { edgefinder: 'edge-finder', dividinghead: 'dh-spindle' };
export const cardFor = (step: string) => STEP_CARD[step] ?? step;

/** What the jobs in sight would gain: ready card or kind of tool → the jobs it's a way up for. */
function useWanted(g: G.GameState) {
  return useMemo(() => {
    const cards = new Map<string, Job[]>(), kinds = new Map<D.DesignKind, Job[]>();
    const add = <K,>(m: Map<K, Job[]>, k: K, j: Job) => { const l = m.get(k) ?? []; if (!l.includes(j)) m.set(k, [...l, j]); };
    for (const j of g.jobs) {
      if (j.status !== 'offered' && j.status !== 'active') continue;
      for (const w of jobReach(g, j).ways) for (const u of w.steps) if (u.design) add(kinds, u.design, j); else if (u.where === 'tooling') add(cards, cardFor(u.id), j);
    }
    return { cards, kinds };
  }, [g]);
}
const wantedText = (jobs?: Job[]) => (jobs?.length ? `Wanted for: ${listed(jobs.slice(0, 2).map((j) => j.title))}${jobs.length > 2 ? ` and ${jobs.length - 2} more` : ''}` : undefined);

/** The bench: where the shop's own tools are thought up, drawn, ground, fitted and looked after. */
export function Bench() {
  const g = useGame(), ui = useUI();
  const { sec } = ui.bench;
  const own = D.designs(g), going = own.filter((d) => d.status === 'drawn' || d.status === 'grinding').length;
  return (
    <div className="stack">
      <h1>The bench</h1>
      <Segments label="The bench" value={sec} onChange={(s) => openBench({ sec: s })} items={[
        { id: 'ready', label: 'Drawings' }, { id: 'own', label: 'Design' },
        { id: 'mine', label: 'Your tools', count: own.length, dot: going > 0 }, { id: 'grinder', label: 'Grinder' },
      ]} />
      {!g.lathe.owned && <p className="note-line small">You’ll need a lathe to make most of this. Have a look round for now.</p>}
      {sec === 'ready' && <ReadyDrawings />}
      {sec === 'own' && <DesignBoard />}
      {sec === 'mine' && <YourTools />}
      {sec === 'grinder' && <Grinder />}
    </div>
  );
}

function ReadyDrawings() {
  const g = useGame(), ui = useUI();
  const { cards, kinds } = useWanted(g);
  const { open } = ui.bench, toggle = (id: string) => openBench({ open: open === id ? '' : id });
  return (
    <>
      <p className="small">Drawings that came with the shop. Make one, fit it, and the shop can hold a size it couldn’t, or do work it couldn’t. How well you make it sets how much. Or <button className="linkish" onClick={() => openBench({ sec: 'own' })}>design your own</button>.</p>
      <div className="cols-2">{GROUPS.map((gr) => (
        <div key={gr.title} className="panel">
          <header><h2>{gr.title}</h2></header>
          <div className="body">
            <p className="small muted" style={{ marginTop: 0 }}>{gr.note}</p>
            {gr.items.map((it) => 'shop' in it
              ? <ToolingCard key={it.shop} id={it.shop} open={open === it.shop} onToggle={() => toggle(it.shop)} wanted={g.tooling[it.shop].made ? undefined : wantedText(cards.get(it.shop))} />
              : <PlanCard key={it.plan} plan={D.PLANS.find((p) => p.id === it.plan)!} open={open === it.plan} onToggle={() => toggle(it.plan)} wanted={kinds.get(D.PLANS.find((p) => p.id === it.plan)!.kind)} />)}
          </div>
        </div>
      ))}</div>
    </>
  );
}

/** One of the shop's drawings for a cutting tool or fitting: take it as it is, or change the sizes. */
function PlanCard({ plan, open, onToggle, wanted }: { plan: D.Plan; open: boolean; onToggle: () => void; wanted?: Job[] }) {
  const g = useGame();
  const mine = D.designs(g).filter((d) => d.name === plan.name || d.name.startsWith(`${plan.name} (`));
  const made = mine.find((d) => d.made), on = mine.find((d) => !d.made);
  const shape = { id: 'own-plan-0', kind: plan.kind, name: plan.name, mark: 0, p: plan.p, mat: plan.mat };
  // only the jobs this one's own sizes would do
  const does = made || on ? [] : (wanted ?? []).filter((j) => { const r = reachWith(g, j, shape); return r.thenRatio < r.nowRatio * 0.97; });
  return (
    <Fold title={plan.name} open={open} onToggle={onToggle} sub={wantedText(does) ? <b className="blue">{wantedText(does)}</b> : `Opens ${plan.opens}`}
      tag={made ? 'made' : on ? 'under way' : D.KINDS[plan.kind].how === 'milled' && !g.hasMill && !g.hasVSlide ? 'needs a mill' : 'to make'} tone={made ? 'good' : on ? 'warn' : ''}>
      <p className="small">{D.KINDS[plan.kind].blurb}</p>
      <p className="small muted">{D.KINDS[plan.kind].made}: {D.sizeWords(plan)}.</p>
      <Picture d={shape} />
      <Lines lines={D.designLines(g, shape)} />
      <div className="row tight">
        {on ? <button className="btn primary" onClick={() => openBench({ sec: 'mine', open: on.id })}>Carry on with it</button>
          : <button className="btn primary" onClick={() => {
            let id = ''; act((d) => { const r = D.takePlan(d, plan.id); if (typeof r === 'string') return r; id = r.id; return undefined; });
            if (id) openBench({ sec: 'mine', open: id });
          }}>{made ? 'Make another' : 'Make this one'}</button>}
        <button className="btn" onClick={() => openBench({ sec: 'own', draft: { kind: plan.kind, p: { ...plan.p }, mat: plan.mat, job: '' } })}>Change the sizes</button>
      </div>
    </Fold>
  );
}

const Picture = ({ d }: { d: Pick<D.Design, 'id' | 'kind' | 'p' | 'mat' | 'name'> }) => { const j = D.designJob(d); return j ? <Drawing job={{ ...j, customer: undefined }} /> : <ToolSketch kind={d.kind as 'bit' | 'groover'} p={d.p} />; };

function Lines({ lines }: { lines: D.Line[] }) {
  return (
    <table className="lines small"><thead><tr><th /><th>This one</th><th>{lines.some((l) => l.now) ? 'As you are now' : ''}</th></tr></thead><tbody>
      {lines.map((l) => <tr key={l.label}><td>{l.label}{l.note && <div className="warn">{l.note}</div>}</td><td className={`mono ${l.good == null ? '' : l.good ? 'good' : 'warn'}`}>{l.value}</td><td className="muted">{l.now ?? ''}</td></tr>)}
    </tbody></table>
  );
}

/** A size you can slide, step or type. */
function Dial({ def, value, onChange }: { def: D.Param; value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const dec = Math.max(0, Math.ceil(-Math.log10(def.step) - 1e-9));
  const set = (v: number) => onChange(+Math.min(def.max, Math.max(def.min, Math.round(v / def.step) * def.step)).toFixed(dec));
  const id = `dial-${def.key}`;
  return (
    <div className="dial">
      <div className="row tight"><label htmlFor={id} className="grow"><b>{def.label}</b></label>
        <input id={id} type="number" inputMode="decimal" min={def.min} max={def.max} step={def.step} value={text ?? value.toFixed(dec)}
          onChange={(e) => { setText(e.target.value); const v = +e.target.value; if (e.target.value && v >= def.min && v <= def.max) set(v); }} onBlur={() => setText(null)} />
        <span className="mono small unit">{def.unit}</span></div>
      <div className="row tight nowrap">
        <button className="btn sm" aria-label={`${def.label}: less`} disabled={value <= def.min} onClick={() => set(value - def.step)}>−</button>
        <input type="range" aria-label={def.label} min={def.min} max={def.max} step={def.step} value={value} onChange={(e) => set(+e.target.value)} />
        <button className="btn sm" aria-label={`${def.label}: more`} disabled={value >= def.max} onClick={() => set(value + def.step)}>+</button>
      </div>
      <p className="small muted">{def.hint}</p>
    </div>
  );
}

const KIND_FOR: Record<D.DesignKind, string> = { bit: 'finish, or gentle on thin work', groover: 'circlip and O-ring grooves', bar: 'small or deep bores', rest: 'long thin spindles', block: 'stiffer: heavier and closer cuts', mandrel: 'outsides true to a bore' };

/** A tool of your own: choose the sizes, see what it would do, and which jobs it would let you take. */
function DesignBoard() {
  const g = useGame(), ui = useUI();
  const dr = ui.bench.draft, def = D.KINDS[dr.kind];
  const set = (patch: Partial<DraftTool>) => openBench({ draft: { ...dr, ...patch } });
  const forJob = g.jobs.find((j) => j.id === dr.job && (j.status === 'offered' || j.status === 'active'));
  const shape = { id: `own-${dr.kind}-0`, kind: dr.kind, name: def.name, mark: 0, p: dr.p, mat: dr.mat };
  const notes = D.designNotes(shape), stop = notes.some((n) => n.stop);
  const jobs = useMemo(() => g.jobs.filter((j) => j.status === 'offered' || j.status === 'active').map((j) => ({ j, r: reachWith(g, j, shape) })).filter((x) => x.j.id === dr.job || (x.r.now !== 'ok' && x.r.thenRatio < x.r.nowRatio * 0.97)),
    [g, dr]); // eslint-disable-line react-hooks/exhaustive-deps
  const { kinds } = useWanted(g);
  return (
    <div className="design">
      <div className="panel">
        <header><h2>What is it?</h2></header>
        <div className="body kinds" role="radiogroup" aria-label="Kind of tool">
          {D.DESIGN_KINDS.map((k) => (
            <button key={k} role="radio" aria-checked={k === dr.kind} className={`kind ${k === dr.kind ? 'on' : ''}`} onClick={() => k !== dr.kind && set({ kind: k, p: { ...D.KINDS[k].start }, mat: D.KINDS[k].mats[0], job: '' })}>
              <b>{D.KINDS[k].name}</b><span className="small">{KIND_FOR[k]}</span>{kinds.has(k) && <span className="dot" aria-label="wanted for a job on the board" />}
            </button>
          ))}
        </div>
      </div>
      <div className="design-cols">
        <div className="panel">
          <header><h2>{def.name}</h2><span className="grow" /><span className="small muted">{def.how}</span></header>
          <div className="body stack">
            <p className="small">{def.blurb}</p>
            {forJob && <div className="note-line small row"><span className="grow">For <b>{forJob.title}</b>: sized to suit it to start with.</span><button className="btn sm" onClick={() => set({ p: D.suggest(dr.kind, forJob.features) })}>Start again</button></div>}
            {def.params.map((p) => <Dial key={`${dr.kind}-${p.key}`} def={p} value={dr.p[p.key] ?? def.start[p.key]} onChange={(v) => set({ p: { ...dr.p, [p.key]: v } })} />)}
            {def.mats.length > 1 && <label className="row"><b className="grow">Made of</b><select value={dr.mat} onChange={(e) => set({ mat: e.target.value })}>{def.mats.map((m) => <option key={m} value={m}>{D.MAT_WORDS(m)}</option>)}</select></label>}
          </div>
        </div>
        <div className="panel">
          <header><h2>What it would do</h2><span className="grow" /><span className="small muted">if you make it fairly well</span></header>
          <div className="body stack">
            <Lines lines={D.designLines(g, shape)} />
            {notes.map((n) => <p key={n.text} className={`small ${n.stop ? 'bad' : 'warn'}`}>{n.text}</p>)}
            <div className="label">On the board</div>
            {jobs.length === 0 ? <p className="small muted">Nothing that needs it just now.</p> : jobs.map(({ j, r }) => (
              <div className="list-item" key={j.id}><span className="grow small">{j.title}</span><span className="small">{REACH_WORDS[r.now]} → <b className={r.then === 'ok' ? 'good' : r.then === 'stretch' ? 'warn' : 'bad'}>{REACH_WORDS[r.then]}</b></span></div>
            ))}
            <Picture d={shape} />
            <button className="btn primary" disabled={stop} onClick={() => {
              let id = ''; act((d) => { const r = D.drawUp(d, dr.kind, dr.p, dr.mat, dr.job || undefined); if (typeof r === 'string') return r; id = r.id; return undefined; });
              if (id) { openBench({ sec: 'mine', open: id }); toast('Drawn up. Now make it.', 'good'); }
            }}>Draw it up (10 min)</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- what you've drawn and made ---------------- */

function YourTools() {
  const g = useGame(), ui = useUI();
  const { open } = ui.bench, toggle = (id: string) => openBench({ open: open === id ? '' : id });
  const own = [...D.designs(g)].reverse(), order = { grinding: 0, drawn: 1, made: 2, away: 3 };
  const list = own.sort((a, b) => order[a.status] - order[b.status]);
  const shop = (Object.keys(TOOLING) as ToolingId[]).filter((id) => g.tooling[id].made);
  if (!list.length && !shop.length) return (
    <div className="panel"><div className="body stack"><p>Nothing of your own yet. Every shop that does close work made half its tools itself.</p>
      <div className="row"><button className="btn primary" onClick={() => openBench({ sec: 'ready' })}>See the ready drawings</button><button className="btn" onClick={() => openBench({ sec: 'own' })}>Design your own</button></div></div></div>
  );
  return (
    <div className="cols-2">
      {list.length > 0 && <div className="panel"><header><h2>Cutting tools and fittings</h2></header><div className="body">{list.map((d) => <DesignCard key={d.id} d={d} open={open === d.id} onToggle={() => toggle(d.id)} />)}</div></div>}
      {shop.length > 0 && <div className="panel"><header><h2>Shop tooling</h2></header><div className="body">{shop.map((id) => <ToolingCard key={id} id={id} open={open === id} onToggle={() => toggle(id)} />)}</div></div>}
    </div>
  );
}

const STATUS: Record<D.Design['status'], [string, '' | 'good' | 'warn']> = { drawn: ['to make', 'warn'], grinding: ['on the wheel', 'warn'], made: ['made', 'good'], away: ['put away', ''] };

function DesignCard({ d, open, onToggle }: { d: D.Design; open: boolean; onToggle: () => void }) {
  const [tag, tone] = STATUS[d.status];
  return (
    <Fold title={d.name} sub={d.name.startsWith(D.KINDS[d.kind].name) ? D.sizeWords(d) : `${D.KINDS[d.kind].name}: ${D.sizeWords(d)}`} tag={tag} tone={tone} open={open} onToggle={onToggle}>
      {d.made ? <Made d={d} /> : D.KINDS[d.kind].how === 'ground' ? <GrindIt d={d} /> : <MakeIt d={d} />}
    </Fold>
  );
}

/** After it's made: what it does, and back to the job it was for. */
function doneToast(id: string) {
  const g = getRoot().game, d = D.designById(g, id); if (!d?.made) return;
  const job = g.jobs.find((j) => j.id === d.for && (j.status === 'active' || j.status === 'offered'));
  toast(`${d.name} is made${g.tools.includes(id) ? ' and in the rack by the lathe' : ''}.`, 'good', job ? { label: `Back to ${job.title}`, run: () => setUI({ screen: 'jobs', modal: { kind: 'job', jobId: job.id } }) } : undefined);
}

function MakeIt({ d }: { d: D.Design }) {
  const g = useGame();
  const milled = D.KINDS[d.kind].how === 'milled', canMill = g.hasMill || g.hasVSlide;
  return (
    <>
      <p className="small">{D.KINDS[d.kind].made}. How close you get to the drawing sets how good it is.</p>
      <Picture d={d} />
      <div className="row tight">
        {milled ? <button className="btn primary" disabled={!canMill} onClick={() => setUI({ screen: 'mill' })}>{canMill ? 'Go to the mill' : 'It needs a mill, or the vertical slide'}</button>
          : <button className="btn primary" disabled={!g.lathe.owned || g.lathe.seized} onClick={() => setUI({ screen: 'lathe', latheTab: 'setup', jobInHand: d.id })}>Make it on the lathe</button>}
        <button className="btn danger" onClick={() => act((x) => D.tearUp(x, d.id))}>Tear it up</button>
      </div>
      {d.kind === 'mandrel' && <p className="small muted">Centre drill both ends, then turn the body between centres. A hair of taper helps it grip.</p>}
      <FitFromTray parts={g.parts.filter((p) => p.materialId === d.mat)} what="Finish and fit it (20 min)"
        verdict={(pid) => { const p = g.parts.find((x) => x.id === pid)!, r = D.judgeDesign(d, p.wp); return { ok: r.ok, text: r.ok ? `That one would do: ${D.designWords(g, { ...d, made: { day: g.day, k: r.k, dims: r.dims } })}.` : r.notes.join(' ') }; }}
        onFit={(pid) => { let err: string | null = null; act((x) => { err = D.fitDesign(x, d.id, pid); return err; }); if (!err) doneToast(d.id); }} />
    </>
  );
}

const HOT: [number, string, string][] = [[200, 'cool', '#8b8f96'], [300, 'straw: careful', '#c9a24a'], [430, 'brown: getting hot', '#8a5a2b'], [D.BURN, 'purple: any more will burn it', '#6b3f7a'], [Infinity, 'blue: burnt', '#2b4a9a']];
function GrindIt({ d }: { d: D.Design }) {
  const g = useGame();
  const [said, setSaid] = useState('');
  const gr = d.grind;
  if (!gr) return (
    <>
      <p className="small">{D.KINDS[d.kind].made}. Rough it on the coarse wheel, close in on the fine one, finish on the oilstone. The coarse wheel’s quick and hot: past blue, the edge is soft.</p>
      <Picture d={d} />
      <div className="row tight">
        <button className="btn primary" disabled={!g.blanks} onClick={() => act((x) => D.startGrind(x, d.id))}>Start grinding a blank</button>
        <button className="btn danger" onClick={() => act((x) => D.tearUp(x, d.id))}>Tear it up</button>
        <span className="small muted">{g.blanks ? `${g.blanks} HSS blank${g.blanks === 1 ? '' : 's'} in the drawer` : <>No HSS blanks: <button className="linkish" onClick={() => setUI({ screen: 'market' })}>the Market has them</button></>}</span>
      </div>
    </>
  );
  const want = d.kind === 'groover' ? d.p.w : d.p.nose, now = D.grindSize(d), over = d.kind === 'groover' ? now - want : want - now;
  const [, words, colour] = HOT.find(([t]) => gr.temp <= t)!;
  const go = (s: D.Stroke) => { let m: string | null = null; act((x) => { m = D.grindStroke(x, d.id, s); }); setSaid(m ?? ''); };
  return (
    <>
      <ToolSketch kind={d.kind as 'bit' | 'groover'} p={d.p} now={now} edge={colour} />
      <dl className="takings">
        <div><dt>{d.kind === 'groover' ? 'Blade width' : 'Nose radius'}</dt><dd>{now.toFixed(2)} mm, wants {want.toFixed(2)}</dd></div>
        <div><dt>{over > 0.005 ? 'Still to come off' : over < -0.005 ? 'Gone past by' : 'To size'}</dt><dd className={Math.abs(over) <= 0.05 ? 'good' : over < 0 ? 'warn' : ''}>{Math.abs(over) <= 0.005 ? '✓' : `${Math.abs(over).toFixed(2)} mm`}</dd></div>
        <div><dt>The edge</dt><dd><span className="chip" style={{ background: colour }} aria-hidden /> {gr.burnt > 0 ? 'burnt soft' : words}</dd></div>
        <div><dt>Keenness</dt><dd>{gr.keen >= 0.95 ? 'shaves hair' : gr.keen >= 0.75 ? 'keen' : gr.keen >= 0.5 ? 'fair' : 'ragged'}</dd></div>
      </dl>
      {said && <p className="small warn" role="status">{said}</p>}
      <div className="row tight">
        {(Object.keys(D.STROKES) as (keyof typeof D.STROKES)[]).map((s) => <button key={s} className="btn" onClick={() => go(s)}>{D.STROKES[s].label}<span className="small muted"> · about {D.STROKES[s].takes} mm</span></button>)}
        <button className="btn" onClick={() => go('dip')}>Dip it</button>
      </div>
      <button className="btn primary" onClick={() => { let err: string | null = null; act((x) => { err = D.finishGrind(x, d.id); return err; }); if (!err) doneToast(d.id); }}>That’ll do: into the rack</button>
    </>
  );
}

function Made({ d }: { d: D.Design }) {
  const g = useGame(), sim = g.lathe.sim;
  const [name, setName] = useState<string | null>(null);
  const mount = d.kind === 'rest' || d.kind === 'block' ? d.kind : null;
  const on = mount && sim?.[mount]?.id === d.id;
  return (
    <>
      <Lines lines={D.designLines(g, d)} />
      <p className="small muted">Made day {d.made!.day}, {D.madeWords(d.made!.k)}. {d.uses ? `Used ${d.uses} time${d.uses === 1 ? '' : 's'}.` : 'Not used yet.'}</p>
      {name != null && <form className="row tight" onSubmit={(e) => { e.preventDefault(); act((x) => D.renameDesign(x, d.id, name)); setName(null); }}>
        <input aria-label="Name for this tool" value={name} maxLength={40} autoFocus onChange={(e) => setName(e.target.value)} style={{ flex: 1, minWidth: 0 }} /><button className="btn sm primary">Save</button></form>}
      <div className="row tight">
        {d.status === 'made' && mount && <button className={`btn ${on ? 'on' : 'primary'}`} disabled={!sim || g.lathe.seized} onClick={() => act((x) => D.mountDesign(x, mount, on ? null : d.id))}>{on ? 'On the lathe: take it off' : `Fit it to the lathe (${mount === 'rest' ? 4 : 6} min)`}</button>}
        {d.status === 'made' && !mount && d.kind !== 'mandrel' && <button className="btn primary" onClick={() => setUI({ screen: 'lathe', latheTab: 'setup' })}>Use it at the lathe</button>}
        <button className="btn sm" onClick={() => setName(name == null ? d.name : null)}>Rename</button>
        <button className="btn sm" onClick={() => act((x) => D.putAway(x, d.id, d.status === 'made'))}>{d.status === 'made' ? 'Put it away' : 'Get it out'}</button>
        <button className="btn sm" onClick={() => openBench({ sec: 'own', draft: { kind: d.kind, p: { ...d.p }, mat: d.mat, job: '' } })}>Design a better one</button>
      </div>
    </>
  );
}

function Grinder() {
  const g = useGame(), sim = g.lathe.sim;
  if (!sim) return <p className="muted">Nothing to sharpen yet.</p>;
  const list = g.tools.map((id) => toolById(sim, id)).filter((t) => t.toolMaterial === 'hss');
  return (
    <div className="panel">
      <header><h2>Touch up your HSS tools</h2><span className="grow" /><span className="small muted">3 min each</span></header>
      <div className="body">
        <p className="small muted" style={{ marginTop: 0 }}>A worn edge pushes harder, leaves a rougher finish and cuts big. Carbide can’t be ground here: it gets a new tip.</p>
        <div className="cols">{list.map((t) => { const w = sim.wear[t.id] ?? 0; return (
          <div className="list-item" key={t.id}><span className="grow">{t.name.replace(' (ground)', '')}</span>
            <span className={`mono small ${w > 0.6 ? 'bad' : w > 0.3 ? 'warn' : 'muted'}`}>{w < 0.02 ? 'sharp' : `${(100 * w).toFixed(0)}% worn`}</span>
            <button className="btn sm" disabled={w < 0.005} onClick={() => act((d) => G.regrind(d, t.id))}>Touch up</button></div>); })}</div>
        <p className="small" style={{ marginTop: 10 }}>{g.blanks} HSS blank{g.blanks === 1 ? '' : 's'} in the drawer, for tools of your own. <button className="linkish" onClick={() => openBench({ sec: 'own', draft: { kind: 'bit', p: { ...D.KINDS.bit.start }, mat: 'hss', job: '' } })}>Design one</button></p>
      </div>
    </div>
  );
}

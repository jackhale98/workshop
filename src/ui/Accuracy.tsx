import { useLayoutEffect, useRef, useState } from 'react';
import { setUI, useGame } from '../app/store';
import {
  bestHelp, fig, holdDef, HOLDS, holdsNow, holdText, stepBefore, whatChanged, type HoldId, type ProofLine, type ShopStep,
} from '../game/accuracy';
import type { GameState } from '../game/state';
import type { Hold } from '../game/reach';
import { itemPrice } from '../game/state';
import { GO } from './ways';
import { presetSection, useNarrow, useSection } from './Segments';
import { listed } from './words';

const low = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const seeing = (h: Hold) => h.terms.find((t) => t.eye);
/** the machine's own errors, biggest first, without the ones that are nothing */
const making = (h: Hold) => h.terms.filter((t) => !t.eye && t.mm > 1e-4).sort((a, b) => b.mm - a.mm);
const story = () => { presetSection('ledger', 'accuracy'); setUI({ modal: null, screen: 'ledger' }); };

/* ---------------- the shop screen: how close it can work, and what's in the way ---------------- */

/**
 * Everything that's in the way, each named beside its own bar, all to one scale. The machine's errors add up; how finely
 * you can tell what you've got stands on its own. Whichever comes to more is what the shop can hold.
 */
function InTheWay({ h, piece }: { h: Hold; piece: string }) {
  const make = making(h), see = seeing(h), sum = make.reduce((a, t) => a + t.mm, 0), top = Math.max(sum, see?.mm ?? 0), worst = inTheWay(h);
  const Row = ({ label, mm, kind = '' }: { label: string; mm: number; kind?: string }) => (
    <li className={`${kind} ${label === worst ? 'worst' : ''}`}><span>{label[0].toUpperCase() + label.slice(1)}</span><b className="mono">{fig(mm)}</b><i style={{ width: `${Math.max(0.5, (100 * mm) / top)}%` }} /></li>
  );
  return (
    <div className="way">
      <ul>
        {make.map((t) => <Row key={t.label} label={t.label} mm={t.mm} />)}
        {make.length > 1 && <Row label="the machine, all together" mm={sum} kind="sum" />}
        {see && <Row label={see.label} mm={see.mm} kind="sum" />}
      </ul>
      <p className="small muted">In mm, on {piece}. {see && make.length > 0 ? `${see.mm >= sum ? 'You can’t tell closer than that, so that’s' : 'The machine comes to more than you can measure, so that’s'} the limit.` : ''}</p>
    </div>
  );
}
/** What's most in the way of working closer: the biggest of the machine's errors, or your own eyes if those are the limit. */
function inTheWay(h: Hold) {
  const make = making(h), sum = make.reduce((a, t) => a + t.mm, 0), see = seeing(h);
  return see && see.mm >= sum ? see.label : make[0]?.label ?? '';
}
function KindPick({ value, onChange, only = HOLDS }: { value: HoldId; onChange: (id: HoldId) => void; only?: typeof HOLDS }) {
  return <select className="kind-pick" aria-label="Kind of work" value={value} onChange={(e) => onChange(e.target.value as HoldId)}>{only.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>;
}

/** How close the shop can work: the figure, what's most in the way, and the one thing that would do most about it. */
export function HowClose() {
  const g = useGame();
  const [id, setId] = useSection<HoldId>('hold', 'od');
  if (!g.lathe.sim || g.lathe.seized) return null;
  const now = holdsNow(g), def = holdDef(id), h = now[id], can = isFinite(h.mm);
  const first = g.steps?.[0]?.can[id], help = bestHelp(g, id);
  const price = help?.step.where === 'market' ? itemPrice(g, help.step.id) : 0;
  return (
    <div className="panel close" data-testid="how-close">
      <div className="body">
        <div className="row"><h2 className="label grow">How close you can work</h2><button className="linkish small" onClick={story}>How it got here</button></div>
        <div className="close-top">
          <b className="close-fig mono" data-testid="hold">{holdText(def, h.mm)}</b>
          <KindPick value={id} onChange={setId} />
          <span className="small muted">{!can ? def.cant : first == null ? 'couldn’t be done, as you found it' : first > h.mm * 1.03 ? `${holdText(def, first)} as you found it` : 'as you found it'}</span>
        </div>
        {help ? (
          <div className="close-next">
            <div className="grow"><b>{help.step.label.replace(/^[RM]\d: /, '').replace(/^./, (c) => c.toUpperCase())}</b>{price > 0 && <span className="muted"> · {price} ¤</span>}
              <div className="small">{can ? 'gets it to' : 'gets you'} <b className="mono">{holdText(def, help.to)}</b>{help.job && <>, and brings “{help.job.title}” closer</>}</div></div>
            <button className="btn primary" onClick={() => GO[help.step.where].to(help.step, def.job.features)}>{GO[help.step.where].label}</button>
          </div>
        ) : can && <p className="small good" style={{ margin: '6px 0 0' }}>That’s as close as this shop knows how to work.</p>}
        {can && <><h3 className="label">What’s in the way</h3><InTheWay h={h} piece={def.piece} /></>}
      </div>
    </div>
  );
}

/* ---------------- something's been fitted: the same piece, before and after ---------------- */

const INK = '#1b1d21', BLUE = '#1f4e79', FACE = '#e3e7ec';
/** One fault of the test piece, drawn with the fault made big enough to see. `scale`: how much of the picture 1 mm of it takes. */
function Fault({ line, v, scale, ink }: { line: ProofLine; v: number | null; scale: number; ink: string }) {
  const e = Math.min(46, Math.abs(v ?? 0) * scale), p = { fill: FACE, stroke: ink, strokeWidth: 2, strokeLinejoin: 'round' as const };
  const body = (() => {
    if (v == null) return <text x="100" y="56" textAnchor="middle" fontSize="14" fill="#4a4d52">can’t be cut yet</text>;
    switch (line.key) {
      // two collars to one number: the second comes out small by the lost motion
      case 'back': return <><path d={`M20 90 V${40} H92 V90 Z`} {...p} /><path d={`M108 90 V${40 + e} H180 V90 Z`} {...p} /><path d="M12 40 H188" stroke={ink} strokeDasharray="5 4" /></>;
      // the slide giving way along the cut
      case 'slips': return <><path d={`M20 90 V44 H70 C90 44 90 ${44 - e} 110 ${44 - e} H180 V90 Z`} {...p} /><path d="M12 44 H188" stroke={ink} strokeDasharray="5 4" /></>;
      case 'taper': case 'long': return <><path d={`M20 90 V44 L180 ${44 - e} V90 Z`} {...p} /><path d="M12 44 H188" stroke={ink} strokeDasharray="5 4" />{line.key === 'long' && <path d="M196 90 L180 78 V90" fill={ink} />}</>;
      // a shoulder as deep as the cut could go before the chatter came in
      case 'sings': return <><path d={`M20 90 V34 H104 V${34 + e} H180 V90 Z`} {...p} /><path d={`M104 34 H180`} stroke={ink} strokeDasharray="5 4" /></>;
      case 'runout': return <><circle cx="100" cy="50" r="34" fill="none" stroke={ink} strokeDasharray="5 4" /><circle cx={100 + e / 2} cy={50 - e / 3} r="34" {...p} /><path d="M100 44 V56 M94 50 H106" stroke={ink} /></>;
    }
  })();
  return <svg viewBox="0 0 200 100" className="fault" aria-hidden>{line.key !== 'runout' && v != null && <path d="M8 90 H192" stroke={ink} strokeDasharray="12 4 3 4" />}{body}</svg>;
}

function BeforeAfter({ line, from, to }: { line: ProofLine; from: number | null; to: number | null }) {
  const big = Math.max(Math.abs(from ?? 0), Math.abs(to ?? 0), 1e-4), scale = 44 / big;
  return (
    <div className="before-after" data-testid="before-after">
      <figure><Fault line={line} v={from} scale={scale} ink={INK} /><figcaption><span className="label">Before</span><b className="mono">{from == null ? 'can’t yet' : line.text(from)}</b></figcaption></figure>
      <figure className="after"><Fault line={line} v={to} scale={scale} ink={BLUE} /><figcaption><span className="label">Now</span><b className="mono">{to == null ? 'can’t yet' : line.text(to)}</b></figcaption></figure>
      <p className="small muted">{line.name}: that shows up {line.of}. Drawn far bigger than life, both to the same scale.</p>
    </div>
  );
}

/** a step's thing in a word or two: “the gib”, not “Gib, set by feel” */
const thing = (label: string) => `the ${low(label.split(',')[0].replace(/ 0–1 in| \+ mic$/, ''))}`;
const leaned = (g: GameState, s: ShopStep) => s.on.map((k) => g.steps.find((x) => x.key === k)?.label).filter((x): x is string => !!x).map(thing);
/** What one step did, against the one before it. */
export function StepStory({ s }: { s: ShopStep }) {
  const g = useGame(), before = stepBefore(g, s.key);
  if (!before) return <p className="small">A worn-out lathe, a rule and a pair of calipers.</p>;
  const { proof, work } = whatChanged(before, s), [first, ...rest] = proof.filter((p) => p.gain > 1);
  const on = leaned(g, s), helped = g.steps.filter((x) => x.on.includes(s.key)).map((x) => thing(x.label)), od = holdsNow(g).od, stuck = s.key === g.steps[g.steps.length - 1].key && proof.length > 0 && !work.length;
  return (
    <div className="stack">
      {first && <BeforeAfter line={first.line} from={first.from} to={first.to} />}
      {rest.length > 0 && <table className="small terms"><tbody>{rest.map((p) => <tr key={p.line.key}><td>{p.line.name}</td><td className="num mono"><span className="muted">{p.from == null ? 'can’t yet' : p.line.text(p.from)} →</span> <b>{p.line.text(p.to!)}</b></td></tr>)}</tbody></table>}
      {work.length > 0 && <div>
        <div className="label">So the shop can hold</div>
        <table className="small terms"><tbody>{work.map((w) => <tr key={w.h.id}><td>{w.h.name}</td><td className="num mono"><span className="muted">{holdText(w.h, w.from)} →</span> <b>{holdText(w.h, w.to)}</b></td></tr>)}</tbody></table>
      </div>}
      {stuck && <p className="small">The lathe’s better. The sizes you can promise haven’t moved, because now what’s in the way is {inTheWay(od)}.</p>}
      {!proof.length && !work.length && <p className="small">It opened up work the shop couldn’t do, or saved time, rather than making it work any closer.</p>}
      {on.length > 0 && <p className="small">It leaned on {listed(on)}. Without {on.length > 1 ? 'them' : 'it'} it couldn’t have been made as well.</p>}
      {helped.length > 0 && <p className="small">Since then it’s helped make {listed(helped)}.</p>}
    </div>
  );
}

/** The card when something you've made or set right goes into service. */
export function Landed({ stepKey, back, onClose }: { stepKey: string; /** looking back at it from the ladder */ back?: boolean; onClose: () => void }) {
  const g = useGame(), i = g.steps.findIndex((x) => x.key === stepKey), s = g.steps[i];
  if (!s) return null;
  const fresh = i === g.steps.length - 1 && s.day === g.day && !back;
  return (
    <div className="stack landed" data-testid="landed">
      {fresh && <p style={{ margin: 0 }}><b>{s.label}</b>. {s.kind === 'made' ? 'It’s in' : 'That’s done'}, so here’s the same bit of bar, cut the same way as last time.</p>}
      <StepStory s={s} />
      {!back && <div className="row"><button className="btn primary" onClick={onClose}>Back to work</button>{g.steps.length > 2 && <button className="btn" onClick={story}>How the shop got here</button>}</div>}
    </div>
  );
}

/* ---------------- how the shop got here: every step, down the ladder ---------------- */

const KIND: Record<ShopStep['kind'], string> = { found: '', made: 'made here', set: 'put right', bought: 'bought' };

/**
 * Every step since you took the shop on, oldest at the top. The staircase on the right is what the shop could hold on
 * one kind of work after each; the lines on the left run from a thing to what it leaned on.
 */
export function Ladder() {
  const g = useGame();
  const [id, setId] = useSection<HoldId>('hold', 'od');
  const steps = g.steps ?? [];
  const [at, setAt] = useState(steps[steps.length - 1]?.key ?? '');
  const narrow = useNarrow(899);
  if (!steps.length) return <div className="panel"><div className="body"><p className="muted">The record starts when the lathe runs.</p></div></div>;
  const def = holdDef(id), vals = steps.map((s) => s.can[id]), known = vals.filter((v): v is number => v != null);
  const hi = Math.max(...known, 0.02) * 1.25, lo = Math.min(...known, 0.02) / 1.25;
  const x = (mm: number) => (100 * (Math.log(mm) - Math.log(lo))) / (Math.log(hi) - Math.log(lo));
  // as many marks on the scale as there's room to label
  const rules: number[] = [];
  for (const m of [0.2, 0.1, 0.05, 0.02, 0.01, 0.005]) {
    const r = def.tir ? m : m * 2;
    if (r > lo * 1.05 && r < hi * 0.95 && (!rules.length || x(rules[rules.length - 1]) - x(r) > (narrow ? 42 : 18))) rules.push(r);
  }
  // the rows are as tall as their words; the staircase and the lines are drawn to wherever they came out
  const list = useRef<HTMLOListElement>(null), [tops, setTops] = useState<number[]>([]);
  useLayoutEffect(() => {
    const el = list.current; if (!el) return;
    const look = () => { const t = [...el.children].map((c) => (c as HTMLElement).offsetTop); setTops([...t, el.offsetHeight]); };
    look();
    const ro = new ResizeObserver(look); ro.observe(el);
    return () => ro.disconnect();
  }, [steps.length]);
  const H = tops[steps.length] ?? steps.length * 60, y = (i: number) => (tops.length > i ? tops[i] + 22 : i * 60 + 22);
  // the staircase: down at the old figure, across at the step that changed it
  let path = '', prev: number | null = null;
  vals.forEach((v, i) => { if (v == null) { prev = null; return; } path += prev == null ? `M${x(v)} ${y(i)}` : ` V${y(i)} H${x(v)}`; prev = v; });
  const on = steps.findIndex((s) => s.key === at), sel = steps[on];
  const arcs = steps.flatMap((s, i) => s.on.map((k) => ({ i, j: steps.findIndex((t) => t.key === k) }))).filter((a) => a.j >= 0);
  const kinds = HOLDS.filter((h) => steps.some((s) => s.can[h.id] != null));
  return (
    <div className="cols-2 ladder-page">
      <div className="panel" data-testid="ladder">
        <header><h2>How the shop got here</h2></header>
        <div className="body">
          <div className="close-top"><KindPick value={id} onChange={setId} only={kinds} /><span className="mono"><b>{holdText(def, vals[0])}</b> → <b>{holdText(def, holdsNow(g)[id].mm)}</b></span></div>
          <p className="small muted ladder-key"><i className="made" /> made here <i /> bought, or put right. Further left is closer work. Tap one to see what it did.</p>
          <div className="ladder">
            <svg className="ladder-arcs" width="34" height={H} aria-hidden>
              {arcs.map((a, k) => { const lit = a.i === on, d = Math.min(26, 8 + Math.abs(a.i - a.j) * 3); return <path key={k} d={`M32 ${y(a.i)} C${32 - d} ${y(a.i)} ${32 - d} ${y(a.j)} 32 ${y(a.j)}`} fill="none" stroke={lit ? BLUE : '#1b1d2126'} strokeWidth={lit ? 2 : 1} />; })}
              {arcs.filter((a) => a.i === on).map((a) => <circle key={a.j} cx="31" cy={y(a.j)} r="3" fill={BLUE} />)}
            </svg>
            <div className="ladder-plot" style={{ height: H }} aria-hidden>
              {rules.map((r) => <span key={r} className="rule" style={{ left: `${x(r)}%` }}><small className="mono">{def.tir ? r : `±${r / 2}`}</small></span>)}
              <svg viewBox={`0 0 100 ${H}`} preserveAspectRatio="none"><path d={path} fill="none" stroke={BLUE} strokeWidth="2" vectorEffect="non-scaling-stroke" /></svg>
              {vals.map((v, i) => v != null && <i key={i} className={`${steps[i].kind} ${i === on ? 'on' : ''}`} style={{ left: `${x(v)}%`, top: y(i) }} />)}
            </div>
            <ol ref={list}>
              {steps.map((s, i) => {
                const moved = vals[i] != null && vals[i] !== vals[i - 1], on1 = leaned(g, s);
                return (
                  <li key={s.key}>
                    <button className={i === on ? 'on' : sel?.on.includes(s.key) ? 'under' : ''} aria-pressed={i === on} onClick={() => { setAt(s.key); if (narrow) setUI({ modal: { kind: 'landed', key: s.key, back: true } }); }}>
                      <b>{s.label}</b>
                      <span className="small">Day {s.day}{KIND[s.kind] && `, ${KIND[s.kind]}`}</span>
                      {moved && <span className="mono"><b>{holdText(def, vals[i])}</b></span>}
                      {on1.length > 0 && <span className="small muted">Leaned on {listed(on1)}</span>}
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </div>
      {sel && !narrow && <div className="panel ladder-side"><header><h2>{sel.label}</h2></header><div className="body"><StepStory s={sel} /></div></div>}
    </div>
  );
}

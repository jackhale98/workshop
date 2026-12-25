import { useState, type ReactNode } from 'react';
import { act, setUI, toast, useGame } from '../app/store';
import * as G from '../game/state';
import { TOOLING, type ToolingId } from '../game/tooling';
import { Drawing } from './Drawing';

/** A card that opens and shuts: what it is and how it stands on the front, the work inside. */
export function Fold({ title, sub, tag, tone = '', open, onToggle, children, coach }: {
  title: ReactNode; sub?: ReactNode; tag?: ReactNode; tone?: '' | 'good' | 'warn' | 'bad'; open: boolean; onToggle: () => void; children: ReactNode; coach?: string;
}) {
  return (
    <section className={`card fold ${open ? 'open' : ''}`}>
      <button className="fold-head" aria-expanded={open} onClick={onToggle} data-coach={coach}>
        <span className="fold-mark" aria-hidden>{open ? '▾' : '▸'}</span>
        <span className="grow"><span className="title">{title}</span>{sub && <span className="small muted fold-sub">{sub}</span>}</span>
        {tag && <span className={`tag ${tone}`}>{tag}</span>}
      </button>
      {open && <div className="fold-body stack">{children}</div>}
    </section>
  );
}

/** Pick what you made out of the tray, see whether it will do, and fit it. */
export function FitFromTray({ parts, verdict, onFit, what }: {
  parts: G.GameState['parts']; verdict: (id: string) => { ok: boolean; text: string }; onFit: (id: string) => void; what: string;
}) {
  const [pick, setPick] = useState('');
  const chosen = parts.find((p) => p.id === pick) ?? parts.find((p) => verdict(p.id).ok) ?? parts[parts.length - 1];
  if (!chosen) return <p className="small muted">When it’s made it lands in your parts tray, and you fit it here.</p>;
  const v = verdict(chosen.id);
  return (
    <div className="stack">
      <div className="row tight">
        <select value={chosen.id} onChange={(e) => setPick(e.target.value)} aria-label="Part to fit" style={{ flex: 1, minWidth: 0 }}>{parts.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
        <button className="btn sm primary" disabled={!v.ok} onClick={() => onFit(chosen.id)}>{what}</button>
      </div>
      <p className={`small ${v.ok ? 'good' : 'warn'}`}>{v.text}</p>
    </div>
  );
}

/** A piece of shop tooling: knock one up quickly, or make it to the drawing — how well it's made sets what it does. */
export function ToolingBody({ id }: { id: ToolingId }) {
  const g = useGame();
  const def = TOOLING[id], t = g.tooling[id];
  const [show, setShow] = useState(!t.made && !def.quick);
  const parts = g.parts.filter((p) => p.materialId === def.materialId);
  return (
    <>
      <p className="small">{def.blurb}</p>
      <p className="small">{t.made ? <><b className="good">{t.how === 'drawing' ? 'Made to the drawing ✓' : 'Knocked up from an offcut ✓'}</b> — {def.effect(t.q)}.</> : 'Not made yet.'}</p>
      <div className="row tight">
        {!t.made && def.quick && <button className="btn" disabled={g.lathe.seized} onClick={() => act((d) => G.makeToolingQuick(d, id))}>Knock one up quickly ({def.quick.minutes} min, offcut)</button>}
        <button className="btn sm" aria-expanded={show} onClick={() => setShow((v) => !v)}>{show ? 'Hide the drawing' : t.made ? 'Make a better one to the drawing' : 'Make it to the drawing'}</button>
      </div>
      {show && <>
        <Drawing job={{ title: def.name, features: def.drawing, materialId: def.materialId, qty: 1, units: 'metric', ...(def.stock ? { stock: def.stock } : {}) }} />
        <div className="row tight">
          <span className="small muted grow">Made on the {def.madeOn === 'mill' ? 'mill, or the vertical slide' : 'lathe'}{def.stock ? `, from ${def.stock.shape === 'flat' ? 'flat bar' : 'a sawn block'} straight off the rack` : ''}. How close you get to the drawing sets what it does.</span>
          {def.madeOn === 'mill'
            ? <button className="btn sm" disabled={!g.hasMill && !g.hasVSlide} onClick={() => setUI({ screen: 'mill' })}>{g.hasMill || g.hasVSlide ? 'Go to the mill' : 'No mill yet'}</button>
            : <button className="btn sm" disabled={!g.lathe.owned || g.lathe.seized} onClick={() => setUI({ screen: 'lathe', latheTab: 'setup', jobInHand: `shop-${id}` })}>Go to the lathe</button>}
        </div>
        <FitFromTray parts={parts} what="Fit it (15 min)"
          verdict={(pid) => { const r = G.judgeTooling(g, id, pid); return !r ? { ok: false, text: '' } : { ok: r.ok, text: r.ok ? `That one would do: ${def.effect(r.q)}.` : r.notes.join(' ') }; }}
          onFit={(pid) => { let err: string | null = null; act((d) => { err = G.fitTooling(d, id, pid); return err; }); if (!err) toast(`${def.name} fitted.`, 'good'); }} />
      </>}
    </>
  );
}

export function ToolingCard({ id, open, onToggle, wanted }: { id: ToolingId; open: boolean; onToggle: () => void; wanted?: string }) {
  const g = useGame();
  const def = TOOLING[id], t = g.tooling[id];
  const noMill = def.madeOn === 'mill' && !g.hasMill && !g.hasVSlide;
  return (
    <Fold title={def.name} open={open} onToggle={onToggle}
      sub={wanted ? <b className="blue">{wanted}</b> : t.made ? def.effect(t.q) : `Opens ${def.opens}`}
      tag={t.made ? (t.how === 'drawing' ? 'made' : 'rough one') : noMill ? 'needs a mill' : 'to make'} tone={t.made ? (t.how === 'drawing' ? 'good' : 'warn') : ''}>
      <ToolingBody id={id} />
    </Fold>
  );
}

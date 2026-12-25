import { useState } from 'react';
import { act, setUI, toast, useGame } from '../app/store';
import * as G from '../game/state';
import { scrapWorth } from '../game/money';
import { material } from '../content/materials';
import { readingOf, readingText, shortName } from './words';

/** Into the scrap bin, with a way back out while the day lasts. */
export function scrap(id: string, label: string) {
  act((d) => G.scrapPart(d, id));
  toast(`${label}: in the scrap bin.`, 'info', { label: 'Undo', run: () => act((d) => G.unscrapPart(d, id)) });
}

/** What you've measured on a part since it was made, newest first (the last of each thing). */
export function PartReadings({ id, most = 6 }: { id: string; most?: number }) {
  const g = useGame();
  const seen = new Set<string>();
  const list = g.readings.filter((r) => r.on === id && r.ok).filter((r) => { const k = readingOf(r); if (seen.has(k)) return false; seen.add(k); return true; });
  if (!list.length) return <span className="small muted">Not measured.</span>;
  return <span className="small mono part-readings">{list.slice(0, most).map((r, i) => <span key={i} title={shortName(r.instrumentId)}>{readingOf(r)} {readingText(r)}</span>)}</span>;
}

/** Everything you've made that hasn't gone anywhere yet. */
export function PartsTray() {
  const g = useGame();
  const [naming, setNaming] = useState<string | null>(null);
  const [name, setName] = useState('');
  const bin = g.scrapBin ?? [];
  return (
    <div className="panel" data-testid="jobs-tray">
      <header><h2>Parts tray</h2><span className="grow" /><span className="mono small">{g.parts.length}</span></header>
      <div className="body">
        {g.parts.length === 0 && <p className="muted small">Nothing in the tray. What you part off lands here.</p>}
        <div className="cols">
          {[...g.parts].reverse().map((p) => (
            <div className="list-item part" key={p.id}>
              <span className="swatch" style={{ background: material(p.materialId).colour }} aria-hidden />
              <div className="grow">
                {naming === p.id ? (
                  <form className="row tight" onSubmit={(e) => { e.preventDefault(); act((d) => G.renamePart(d, p.id, name)); setNaming(null); }}>
                    <input aria-label="Name for this part" value={name} maxLength={60} autoFocus onChange={(e) => setName(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
                    <button className="btn sm primary">Save</button>
                  </form>
                ) : <b>{p.label}</b>}
                <div className="small muted">{material(p.materialId).name}, {G.partWords(p)} · made day {p.madeDay}</div>
                <PartReadings id={p.id} />
              </div>
              <div className="part-do">
                <button className="btn sm" disabled={!g.lathe.sim} onClick={() => setUI({ screen: 'lathe', latheTab: 'measure', measurePart: p.id })}>Measure</button>
                <button className="btn sm" onClick={() => { setNaming(naming === p.id ? null : p.id); setName(p.label); }}>Rename</button>
                <button className="btn sm danger" onClick={() => scrap(p.id, p.label)}>Scrap</button>
              </div>
            </div>
          ))}
        </div>
        {bin.length > 0 && <>
          <div className="label" style={{ marginTop: 10 }}>In the scrap bin until tonight</div>
          {bin.map((p) => (
            <div className="list-item" key={p.id}><div className="grow small">{p.label}<span className="muted"> · worth {scrapWorth(g, p).toFixed(2)} ¤ as scrap</span></div>
              <button className="btn sm" onClick={() => act((d) => G.unscrapPart(d, p.id))}>Take it out</button></div>
          ))}
        </>}
      </div>
    </div>
  );
}

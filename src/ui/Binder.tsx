import { setUI, useGame, useUI } from '../app/store';
import { BINDER, BINDER_ORDER } from '../content/binder';

export function Binder() {
  const ui = useUI();
  const g = useGame();
  const page = ui.binderPage && BINDER[ui.binderPage] ? BINDER[ui.binderPage] : null;
  return (
    <div className="stack">
      <h1>The shop binder</h1>
      {page ? (
        <div className="stack">
          <button className="btn sm" onClick={() => setUI({ binderPage: null })}>← Contents</button>
          <div className="binder-page">
            <div className="label">Binder</div>
            <h1>{page.title}</h1>
            <p style={{ fontSize: 16 }}>{page.body}</p>
            {page.margin && <div className="margin">{page.margin}</div>}
            {page.sources.length > 0 && <p className="small muted">Sources: {page.sources.join('; ')}</p>}
          </div>
        </div>
      ) : (
        <div className="panel"><header><h2>Contents</h2><span className="grow" /><span className="small muted">● flagged by something that happened in the shop</span></header>
          <div className="body">
            {BINDER_ORDER.map((id) => (
              <div className="list-item" key={id}>
                <div className="grow">{BINDER[id].title} {g.binderSeen.includes(id) && <span style={{ color: 'var(--blue)' }}>●</span>}</div>
                <button className="btn sm" onClick={() => setUI({ binderPage: id })}>Read</button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

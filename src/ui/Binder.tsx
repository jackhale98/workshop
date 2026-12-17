import { setUI, useGame, useUI } from '../app/store';
import { BINDER, BINDER_CHAPTERS } from '../content/binder';
import { useSection } from './Segments';

const chapterOf = (id: string) => BINDER_CHAPTERS.find((c) => c.pages.includes(id)) ?? BINDER_CHAPTERS[0];

/** The shop binder as a book in chapters: pick a chapter, read a page, turn to the next. */
export function Binder() {
  const ui = useUI();
  const g = useGame();
  const page = ui.binderPage && BINDER[ui.binderPage] ? BINDER[ui.binderPage] : null;
  const flagged = new Set(g.binderSeen);
  // start in the chapter with something the shop flagged, else the first
  const firstFlagged = BINDER_CHAPTERS.find((c) => c.pages.some((p) => flagged.has(p)));
  const [chap, setChap] = useSection<string>('binder', firstFlagged?.id ?? 'start');

  if (page) {
    const c = chapterOf(page.id);
    const k = c.pages.indexOf(page.id);
    const prev = c.pages[k - 1], next = c.pages[k + 1];
    const open = (id: string) => { setUI({ binderPage: id }); window.scrollTo({ top: 0 }); };
    return (
      <div className="stack">
        <div className="row tight">
          <button className="btn sm" onClick={() => { setChap(c.id); setUI({ binderPage: null }); }}>← {c.title}</button>
          <span className="grow" />
          <span className="small muted mono">{k + 1} / {c.pages.length}</span>
        </div>
        <div className="binder-page">
          <div className="label">Binder · {c.title}</div>
          <h1>{page.title}</h1>
          <p style={{ fontSize: 16 }}>{page.body}</p>
          {page.margin && <div className="margin">{page.margin}</div>}
          {page.sources.length > 0 && <p className="small muted">Sources: {page.sources.join('; ')}</p>}
        </div>
        <div className="row tight">
          {prev ? <button className="btn" onClick={() => open(prev)}>← {BINDER[prev].title}</button> : <span />}
          <span className="grow" />
          {next && <button className="btn primary" onClick={() => open(next)}>{BINDER[next].title} →</button>}
        </div>
      </div>
    );
  }

  const c = BINDER_CHAPTERS.find((x) => x.id === chap) ?? BINDER_CHAPTERS[0];
  return (
    <div className="stack">
      <h1>The shop binder</h1>
      <div className="chapters" role="tablist" aria-label="Chapters">
        {BINDER_CHAPTERS.map((x) => (
          <button key={x.id} role="tab" aria-selected={x.id === c.id} className={`btn sm ${x.id === c.id ? 'primary' : ''}`} onClick={() => setChap(x.id)}>
            {x.title}{x.pages.some((p) => flagged.has(p)) && <span className="flag" aria-label="flagged"> ●</span>}
          </button>
        ))}
      </div>
      <div className="panel">
        <header><h2>{c.title}</h2><span className="grow" /><span className="small muted">● the shop flagged it</span></header>
        <div className="body">
          {c.pages.map((id) => (
            <button key={id} className="list-item binder-row" onClick={() => setUI({ binderPage: id })}>
              <span className="grow">{BINDER[id].title}{flagged.has(id) && <span className="flag"> ●</span>}</span>
              <span className="muted">›</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

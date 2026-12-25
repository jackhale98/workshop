import { useEffect, useState, useLayoutEffect } from 'react';
import { act, getRoot, setUI, useGame, useUI, type Screen, leaveDemo } from '../app/store';
import * as G from '../game/state';
import { Shop } from './Shop';
import { Jobs, JobModal, DeliverModal, ReportModal } from './Jobs';
import { Market } from './Market';
import { LatheStation } from './Lathe';
import { Binder } from './Binder';
import { Ledger } from './Ledger';
import { BINDER } from '../content/binder';
import { Coach } from './Coach';
import { MillScreen } from './Mill';
import { Settings } from './Settings';
import { NavIcon } from './Segments';
import { BrokenSaveScreen, Guard, SavingNotice } from './Recovery';

const NAV: { id: Screen; label: string; short?: string }[] = [
  { id: 'shop', label: 'Shop' },
  { id: 'jobs', label: 'Jobs' },
  { id: 'lathe', label: 'Lathe' },
  { id: 'mill', label: 'Mill' },
  { id: 'market', label: 'Market' },
  { id: 'binder', label: 'Binder' },
  { id: 'ledger', label: 'Paperwork', short: 'Papers' },
];

export function App() {
  const g = useGame();
  const ui = useUI();
  const offered = g.jobs.filter((j) => j.status === 'offered').length;
  const unread = g.notes.filter((n) => !n.read).length;
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(false), 3000); return () => clearTimeout(t); }, [armed]);

  useEffect(() => {
    if (!ui.toast) return;
    const id = ui.toast.id;
    const t = setTimeout(() => { if (getRoot().ui.toast?.id === id) setUI({ toast: null }); }, 4200);
    return () => clearTimeout(t);
  }, [ui.toast]);

  const screen = (() => {
    switch (ui.screen) {
      case 'shop': return <Shop />;
      case 'jobs': return <Jobs />;
      case 'lathe': return <LatheStation />;
      case 'mill': return <MillScreen />;
      case 'market': return <Market />;
      case 'binder': return <Binder />;
      case 'ledger': case 'log': return <Ledger />;
      case 'settings': return <Settings />;
    }
  })();

  useLayoutEffect(() => {
    const top = document.querySelector('.topbar') as HTMLElement | null, nav = document.querySelector('.nav') as HTMLElement | null;
    if (!top || !nav) return;
    const set = () => {
      document.documentElement.style.setProperty('--hdr-top', `${top.offsetHeight}px`);
      document.documentElement.style.setProperty('--hdr', `${top.offsetHeight + nav.offsetHeight}px`);
    };
    set();
    const ro = new ResizeObserver(set); ro.observe(top); ro.observe(nav);
    return () => ro.disconnect();
  }, [!!ui.broken]);
  if (ui.broken) return <>
    <BrokenSaveScreen />
    {ui.toast && <div className={`toast ${ui.toast.kind}`} role="status" onClick={() => setUI({ toast: null })}>{ui.toast.text}</div>}
  </>;
  return (
    <div className="app">
      <div className="topbar">
        <div className="brand">WORKSHOP</div>
        <div className="stat"><span className="label">Day</span><b>{g.day}</b></div>
        <div className="stat"><span className="label">Clock</span><b className={g.minute > G.DAY_MINUTES ? 'warn' : ''}>{G.clock(g)}</b></div>
        <div className="stat"><span className="label">Cash</span><b>{g.cash.toFixed(0)} ¤</b></div>
        <div className="spacer" />
        <button className={`btn sm settings-btn ${ui.screen === 'settings' ? 'on' : ''}`} aria-label="Settings" title="Settings: careers, backups, sound" onClick={() => setUI({ screen: 'settings' })}>⚙</button>
        <button className={`btn sm ${armed ? 'danger' : ''}`} style={{ margin: 8 }} onClick={() => {
          if (g.minute < 120 && !armed) { setArmed(true); return; }
          setArmed(false);
          act((d) => G.endDay(d));
        }}>{armed ? 'Tap again to end' : 'End day'}</button>
      </div>
      <nav className="nav" aria-label="Stations">
        {NAV.map((n) => (
          <button key={n.id} data-coach={`nav:${n.id}`} className={ui.screen === n.id || (n.id === 'ledger' && ui.screen === 'log') ? 'on' : ''} onClick={() => setUI({ screen: n.id })}>
            <NavIcon id={n.id} />
            <span className="nav-label">{n.short ? <><span className="long">{n.label}</span><span className="short">{n.short}</span></> : n.label}</span>
            {n.id === 'jobs' && offered > 0 && <span className="dot" aria-label={`${offered} new offers`} />}
            {n.id === 'ledger' && unread > 0 && <span className="dot" aria-label={`${unread} unread notes`} />}
            {n.id === 'lathe' && !g.lathe.owned && <span className="muted"> —</span>}
          </button>
        ))}
      </nav>
      <main>
        {ui.demo && (ui.screen === 'lathe' || ui.screen === 'mill') ? (
          <div className="demo-banner slim" role="status">
            <span><b>Demo shop</b> · not saved</span>
            <button className="btn sm" onClick={leaveDemo}>Back to my shop</button>
          </div>
        ) : ui.demo && (
          <div className="demo-banner" role="status">
            <span><b>Demo shop</b> — everything for milling, already bought. Nothing here is saved; your own career is untouched.</span>
            <button className="btn sm" onClick={leaveDemo}>Back to my shop</button>
          </div>
        )}
        <SavingNotice />
        <Guard key={ui.screen} name={`the ${NAV.find((n) => n.id === ui.screen)?.label ?? 'this'} screen`}><Coach where="screen" />{screen}</Guard>
      </main>
      <div className="footer-note">
        {ui.demo ? 'Demo shop: nothing here is saved.' : ui.saving !== 'ok' ? 'Not saving at the moment.' : 'Your shop saves itself as you go.'}
      </div>
      {ui.toast && <div className={`toast ${ui.toast.kind}`} role="status" onClick={() => setUI({ toast: null })}>{ui.toast.text}</div>}
      <Guard key={ui.modal ? JSON.stringify(ui.modal).slice(0, 80) : 'none'} name="this card"><ModalHost /></Guard>
    </div>
  );
}

function ModalHost() {
  const ui = useUI();
  const g = useGame();
  if (!ui.modal) return null;
  const close = () => setUI({ modal: null });
  let title = '', body: JSX.Element | null = null;
  const m = ui.modal;
  if (m.kind === 'note') {
    const n = g.notes.find((x) => x.id === m.id);
    if (!n) return null;
    title = n.from;
    const entry = n.binder ? BINDER[n.binder] : null;
    body = (
      <div className="stack">
        <p style={{ fontSize: 16 }}>{n.text}</p>
        {entry && <div className="binder-page"><div className="label">Binder · {entry.title}</div><p>{entry.body}</p>{entry.margin && <div className="margin">{entry.margin}</div>}</div>}
      </div>
    );
  } else if (m.kind === 'job') { title = 'Job'; body = <JobModal jobId={m.jobId} />; }
  else if (m.kind === 'deliver') { title = 'Deliver'; body = <DeliverModal jobId={m.jobId} />; }
  else if (m.kind === 'report') { title = 'Inspection report'; body = <ReportModal jobId={m.jobId} />; }
  else if (m.kind === 'text') { title = m.title; body = <p style={{ whiteSpace: 'pre-wrap' }}>{m.body}</p>; }
  return (
    <div className="modal-bg" onClick={close}>
      <div className="modal" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header><h2>{title}</h2><button className="btn sm" onClick={close}>Close</button></header>
        <div className="body">{body}</div>
      </div>
    </div>
  );
}

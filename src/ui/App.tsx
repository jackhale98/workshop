import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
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
import { Dialog } from './Dialog';
import { Bench } from './Bench';
import { JobInHand } from './JobInHand';
import { Morning } from './Morning';
import { ConfirmBody } from './Confirm';
import { Landed } from './Accuracy';
import { ItRuns } from './FreeLathe';

const NAV: { id: Screen; label: string; short?: string }[] = [
  { id: 'shop', label: 'Shop' },
  { id: 'jobs', label: 'Jobs' },
  { id: 'lathe', label: 'Lathe' },
  { id: 'mill', label: 'Mill' },
  { id: 'bench', label: 'Bench' },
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
    const t = setTimeout(() => { if (getRoot().ui.toast?.id === id) setUI({ toast: null }); }, ui.toast.action ? 9000 : Math.max(4200, ui.toast.text.length * 60));
    return () => clearTimeout(t);
  }, [ui.toast]);

  const screen = (() => {
    switch (ui.screen) {
      case 'shop': return <Shop />;
      case 'jobs': return <Jobs />;
      case 'lathe': return <LatheStation />;
      case 'mill': return <MillScreen />;
      case 'bench': return <Bench />;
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
      // on a phone held sideways the two share a row
      const row = Math.abs(nav.offsetTop - top.offsetTop) < 4;
      document.documentElement.style.setProperty('--hdr', `${row ? Math.max(top.offsetHeight, nav.offsetHeight) : top.offsetHeight + nav.offsetHeight}px`);
    };
    set();
    const ro = new ResizeObserver(set); ro.observe(top); ro.observe(nav);
    window.addEventListener('resize', set);
    return () => { ro.disconnect(); window.removeEventListener('resize', set); };
  }, [!!ui.broken]);
  if (ui.broken) return <>
    <BrokenSaveScreen />
    <Toast />
  </>;
  // the mill has its place in the row once there's something to mill on
  const stations = NAV.filter((n) => n.id !== 'mill' || g.hasMill || g.hasVSlide || ui.screen === 'mill');
  return <>
    <div className="app">
      <div className="topbar">
        <div className="brand">WORKSHOP</div>
        <div className="stat"><span className="label">Day</span><b>{g.day}</b></div>
        <div className="stat"><span className="label">Clock</span><b className={g.minute > G.DAY_MINUTES ? 'warn' : ''}>{G.clock(g)}</b></div>
        <div className="stat"><span className="label">Cash{g.owed > 0 && <span className="owed"> · owe {Math.ceil(g.owed)}</span>}</span><b className={g.cash < 0 ? 'bad' : ''}>{Math.floor(g.cash)} ¤</b></div>
        <div className="spacer" />
        <button className={`btn sm settings-btn ${ui.screen === 'settings' ? 'on' : ''}`} aria-label="Settings" title="Settings: careers, backups, sound" onClick={() => setUI({ screen: 'settings' })}>⚙</button>
        <button className={`btn sm end-day ${armed ? 'danger' : ''}`} onClick={() => {
          if (g.minute < 120 && !armed) { setArmed(true); return; }
          setArmed(false);
          act((d) => G.endDay(d));
        }}>{armed ? 'Tap again to end' : 'End day'}</button>
      </div>
      <nav className="nav" aria-label="Stations">
        {stations.map((n) => (
          <button key={n.id} data-coach={`nav:${n.id}`} className={ui.screen === n.id || (n.id === 'ledger' && ui.screen === 'log') ? 'on' : ''} aria-current={ui.screen === n.id ? 'page' : undefined} onClick={() => setUI({ screen: n.id })}>
            <NavIcon id={n.id} />
            <span className="nav-label">{n.short ? <><span className="long">{n.label}</span><span className="short">{n.short}</span></> : n.label}</span>
            {n.id === 'jobs' && offered > 0 && <span className="dot" aria-label={`${offered} new offers`} />}
            {n.id === 'bench' && (g.designs ?? []).some((d) => d.status === 'grinding') && <span className="dot" aria-label="a tool on the grinder" />}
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
    </div>
    <Guard key={ui.modal ? JSON.stringify(ui.modal).slice(0, 80) : ui.morning ? `morning-${g.day}` : 'none'} name="this card"><ModalHost /></Guard>
    <Toast />
  </>;
}

function Toast() {
  const { toast: t } = useUI();
  if (!t) return <div role="status" className="toast-slot" />;
  return (
    <div role="status" className="toast-slot">
      <div className={`toast ${t.kind}`} onClick={() => setUI({ toast: null })}>
        <span>{t.text}</span>
        {t.action && <button className="btn sm" onClick={(e) => { e.stopPropagation(); setUI({ toast: null }); t.action!.run(); }}>{t.action.label}</button>}
      </div>
    </div>
  );
}

function ModalHost() {
  const ui = useUI();
  const g = useGame();
  const m = ui.modal;
  if (!m) return ui.morning && g.lastDay && !ui.broken
    ? <Dialog id="morning" title={`Day ${g.day}`} onClose={() => setUI({ morning: false })}><Morning onClose={() => setUI({ morning: false })} /></Dialog> : null;
  const close = () => setUI({ modal: null });
  let title = '', body: ReactNode = null;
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
  else if (m.kind === 'landed') { title = m.back ? g.steps.find((x) => x.key === m.key)?.label ?? '' : 'The same test piece'; body = <Landed stepKey={m.key} back={m.back} onClose={close} />; }
  else if (m.kind === 'runs') { title = 'It runs'; body = <ItRuns onClose={close} />; }
  else if (m.kind === 'inhand') { title = 'The drawing'; body = <JobInHand />; }
  else if (m.kind === 'confirm') { title = m.title; body = <ConfirmBody m={m} />; }
  else { title = m.title; body = <p style={{ whiteSpace: 'pre-wrap' }}>{m.body}</p>; }
  return <Dialog id={`${m.kind}:${'jobId' in m ? m.jobId : 'id' in m ? m.id : title}`} title={title} onClose={close}>{body}</Dialog>;
}

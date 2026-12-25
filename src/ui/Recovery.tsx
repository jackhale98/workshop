/**
 * ui/Recovery — what the player sees when something's wrong: a save that won't open, saving that's stopped,
 * a screen that's crashed. Each says what happened, what's safe, and what to do; none of them loses a save.
 */
import { Component, useRef, type ErrorInfo, type ReactNode } from 'react';
import { exportCareer, exportSave, getRoot, importSave, keepAsNew, newCareer, setUI, switchCareer, takeLatest, toast, useCareers, useUI } from '../app/store';
import { download, fileName, when } from './files';

/** A career in storage that couldn't be opened. It stays exactly as it was, whatever's chosen here. */
export function BrokenSaveScreen() {
  const b = useUI().broken!;
  const { list } = useCareers();
  const file = useRef<HTMLInputElement>(null);
  const others = list.filter((c) => c.id !== b.id);
  return (
    <div className="recovery" role="alertdialog" aria-labelledby="broken-title">
      <div className="panel">
        <header><h2 id="broken-title">{b.name} couldn’t be opened</h2></header>
        <div className="body stack">
          <p style={{ margin: 0 }}>{b.message}</p>
          <p className="small" style={{ margin: 0 }}><b>Nothing has been changed or overwritten.</b> {b.kind === 'newer'
            ? 'Reload to get the latest version of the game, then it should open.'
            : b.kind === 'damaged' ? 'Keep a copy of it, then carry on with another career or restore an earlier backup.' : 'If you have a backup file, restore it below.'}</p>
          <div className="row tight">
            <button className="btn primary" onClick={() => location.reload()}>{b.kind === 'newer' ? 'Reload the game' : 'Try again'}</button>
            {b.kind !== 'missing' && <button className="btn" onClick={async () => download(await exportCareer(b.id), fileName(b.name, 0))}>Save a copy of it</button>}
          </div>
          {others.length > 0 && <>
            <h3 className="label" style={{ margin: 0 }}>Your other careers</h3>
            {others.map((c) => (
              <div className="list-item" key={c.id}><div className="grow"><b>{c.name}</b><div className="small muted">day {c.day} · {c.cash} ¤ · last played {when(c.savedAt)}</div></div>
                <button className="btn sm" onClick={async () => { const e = await switchCareer(c.id); if (e) toast(e, 'bad'); }}>Play</button></div>
            ))}
          </>}
          <div className="row tight">
            <button className="btn" onClick={() => file.current?.click()}>Restore a backup…</button>
            <button className="btn" onClick={() => void newCareer()}>Start a new career</button>
            <input ref={file} type="file" accept=".workshop,.json,application/json,application/gzip" aria-label="Backup file" hidden onChange={async (e) => {
              const f = e.target.files?.[0]; if (!f) return;
              try { await importSave(f); toast('Save loaded.', 'good'); } catch (err) { toast(`Couldn’t load that file. ${(err as Error).message}`, 'bad'); }
              e.target.value = '';
            }} />
          </div>
          <p className="small muted" style={{ margin: 0 }}>Either way this one stays in Settings, under “Careers on this device”.</p>
        </div>
      </div>
    </div>
  );
}

/** Saving has stopped: say so at the top of every screen until it's sorted out. */
export function SavingNotice() {
  const { saving, demo } = useUI();
  if (demo || saving === 'ok') return null;
  if (saving === 'elsewhere') return (
    <div className="save-notice" role="alert">
      <span><b>Saving has stopped here.</b> This career has been played in another tab since. Nothing there has been overwritten.</span>
      <span className="row tight">
        <button className="btn sm" onClick={async () => { const e = await takeLatest(); toast(e ?? 'Carrying on from the other tab.', e ? 'bad' : 'good'); }}>Use the other tab’s game</button>
        <button className="btn sm" onClick={() => { keepAsNew(); toast('This tab’s game is now a career of its own.', 'good'); }}>Keep both</button>
      </span>
    </div>
  );
  return (
    <div className="save-notice" role="alert">
      <span><b>Not saving.</b> {saving === 'off' ? 'This browser has storage switched off (a private window, perhaps), so the game is lost when you close it.' : 'The browser refused the last save; the device may be out of space. It tries again after every change.'}</span>
      <button className="btn sm" onClick={() => setUI({ screen: 'settings' })}>Back up to a file</button>
    </div>
  );
}

/**
 * Catches a crash while drawing. Round one screen, the rest of the shop stays usable; round the whole app it's
 * the last resort. The game in memory is still there to back up.
 */
export class Guard extends Component<{ children: ReactNode; whole?: boolean; name?: string }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  override componentDidCatch(error: Error, info: ErrorInfo) { console.error(error, info.componentStack); }
  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const { whole, name } = this.props;
    const again = () => this.setState({ error: null });
    return (
      <div className={whole ? 'recovery' : ''} role="alert">
        <div className="panel">
          <header><h2>{whole ? 'The game has stopped' : `Something went wrong on ${name ?? 'this screen'}`}</h2></header>
          <div className="body stack">
            <p style={{ margin: 0 }}>{whole ? 'It hit an error it couldn’t get past.' : 'The rest of the shop still works.'} Your career is still here. If it keeps happening, back it up and reload.</p>
            <div className="row tight">
              <button className="btn primary" onClick={() => { if (!whole) setUI({ modal: null }); again(); }}>Try again</button>
              {!whole && <button className="btn" onClick={() => { setUI({ screen: 'shop', modal: null }); again(); }}>Back to the shop</button>}
              <button className="btn" onClick={() => location.reload()}>Reload</button>
              <button className="btn" onClick={async () => { await download(await exportSave(), fileName('career', getRoot().game.day)); }}>Back up to a file</button>
            </div>
            <details><summary className="small">What went wrong</summary><pre className="small mono" style={{ whiteSpace: 'pre-wrap', margin: '6px 0 0' }}>{String(error?.message ?? error)}</pre></details>
          </div>
        </div>
      </div>
    );
  }
}

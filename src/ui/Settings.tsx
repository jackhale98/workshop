import { useRef, useState } from 'react';
import { act, deleteCareer, envelopeOf, exportCareer, importSave, newCareer, renameCareer, setMuted, setUI, startOver, switchCareer, toast, useCareers, useGame, useUI } from '../app/store';
import { startThreadGuide } from '../game/tutorial';
import { startKeywayGuide } from '../game/keywayGuide';

/** Download a backup file. */
async function download(blob: Blob | null, name: string) {
  if (!blob) { toast('That save couldn’t be read.', 'bad'); return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast('Backup saved as a file — keep it somewhere safe.', 'good');
}
const fileName = (name: string, day: number) => `workshop-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-day${day}.workshop`;
const when = (iso: string) => { const d = new Date(iso); return isNaN(+d) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); };

/** A two-tap button for anything that throws work away. */
function Confirm({ label, armedLabel, onGo, className = 'btn danger sm' }: { label: string; armedLabel: string; onGo: () => void; className?: string }) {
  const [armed, setArmed] = useState(false);
  return <button className={className} onClick={() => { if (!armed) { setArmed(true); setTimeout(() => setArmed(false), 3500); return; } setArmed(false); onGo(); }}>{armed ? armedLabel : label}</button>;
}

export function Settings() {
  const g = useGame();
  const ui = useUI();
  const { current, list } = useCareers();
  const me = list.find((c) => c.id === current);
  const [name, setName] = useState<string | null>(null);
  const [seed, setSeed] = useState('');
  const [overSeed, setOverSeed] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const others = list.filter((c) => c.id !== current || ui.demo);

  return (
    <div className="stack">
      <h1>Settings</h1>

      <div className="panel" data-testid="this-career">
        <header><h2>{ui.demo ? 'Demo shop (not saved)' : 'This career'}</h2><span className="grow" /><span className="mono small">seed {g.seed}</span></header>
        <div className="body stack">
          {!ui.demo && me && (
            <div className="row tight">
              <input aria-label="Career name" value={name ?? me.name} onChange={(e) => setName(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
              {name != null && name !== me.name && <button className="btn sm" onClick={async () => { await renameCareer(me.id, name); setName(null); }}>Rename</button>}
            </div>
          )}
          <p className="small muted" style={{ margin: 0 }}>
            Day {g.day} · {g.cash.toFixed(0)} ¤.{g.variant ? ` Worst on this lathe: ${g.variant.worst}; in decent shape: ${g.variant.kindest}.` : ''}
            {' '}Every career has its own lathe, market and customers; give someone the seed and they get the same shop.
          </p>
          {!ui.demo && <>
            <div className="row tight">
              <button className="btn" onClick={async () => download(await exportCareer(current!), fileName(me?.name ?? 'career', g.day))}>Back up to a file</button>
              <button className="btn" onClick={async () => {
                try { await navigator.clipboard.writeText(JSON.stringify(envelopeOf())); toast('Save copied as text — paste it into a .json file to keep it.', 'good'); }
                catch { toast('Clipboard not available here — use Back up instead.', 'warn'); }
              }}>Copy as text</button>
            </div>
            <div className="row tight">
              <input className="mono" aria-label="Seed to start over with" placeholder="seed (blank: a new one)" value={overSeed} onChange={(e) => setOverSeed(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
              <Confirm label="Start over" armedLabel="Tap again: throw this career away" onGo={async () => { await startOver(overSeed); setOverSeed(''); toast('A new shop, under the same name.', 'info'); }} />
            </div>
            <p className="small muted" style={{ margin: 0 }}>Start over replaces this career with a new shop. Back it up first if you might want it again — or start a new career below and keep both.</p>
          </>}
        </div>
      </div>

      <div className="panel" data-testid="careers">
        <header><h2>Careers on this device</h2></header>
        <div className="body stack">
          {others.length === 0 && <p className="small muted" style={{ margin: 0 }}>Just this one so far.</p>}
          {others.map((c) => (
            <div className="list-item" key={c.id}>
              <div className="grow"><b>{c.name}</b><div className="small muted">day {c.day} · {c.cash} ¤ · last played {when(c.savedAt)}</div></div>
              <button className="btn sm primary" onClick={async () => { const e = await switchCareer(c.id); if (e) toast(e, 'bad'); else toast(`Opened ${c.name}.`, 'good'); }}>Play</button>
              <button className="btn sm" onClick={async () => download(await exportCareer(c.id), fileName(c.name, c.day))}>Back up</button>
              {c.id !== current && <Confirm label="Delete" armedLabel="Tap again: delete" onGo={async () => { const e = await deleteCareer(c.id); if (e) toast(e, 'warn'); }} />}
            </div>
          ))}
          <div className="row tight">
            <input className="mono" aria-label="Seed" placeholder="seed (blank: a new one)" value={seed} onChange={(e) => setSeed(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
            <button className="btn" onClick={async () => { await newCareer(seed); setSeed(''); toast('A new career — the others are kept.', 'good'); }}>New career</button>
          </div>
          <div className="row tight">
            <button className="btn" onClick={() => fileRef.current?.click()}>Restore a backup…</button>
            <span className="small muted">opens it as another career</span>
            <input ref={fileRef} type="file" accept=".workshop,.json,application/json,application/gzip" hidden onChange={async (e) => {
              const f = e.target.files?.[0]; if (!f) return;
              try { await importSave(f); toast('Save loaded.', 'good'); } catch (err) { toast(`Couldn’t load: ${(err as Error).message}`, 'bad'); }
              e.target.value = '';
            }} />
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            Careers are kept in this browser{ui.persisted ? ', and it’s agreed not to clear them' : ' — it may clear them if the device runs short of space'}. A backup file is the safe copy, and moves a career to another device.
          </p>
        </div>
      </div>

      <div className="panel">
        <header><h2>Preferences</h2></header>
        <div className="body stack">
          <label className="row small"><input type="checkbox" checked={!ui.muted} onChange={(e) => setMuted(!e.target.checked)} /> Sound (the spindle, the cut, the tick of a touch-off)</label>
          <div className="row tight">
            {(g.flags.tutStep === 'off' || g.flags.tutStep === 'done') && <button className="btn sm" onClick={() => act((d) => { d.flags.tutStep = 0; })}>Turn the first-job guide back on</button>}
            {(g.flags.thStep === 'off' || g.flags.thStep === 'done') && <button className="btn sm" onClick={() => act((d) => startThreadGuide(d))}>Restart the first-thread guide</button>}
            {(g.mills?.vslide || g.hasMill) && typeof g.flags.kwStep !== 'number' && <button className="btn sm" onClick={() => act((d) => startKeywayGuide(d))}>{g.flags.kwStep === undefined ? 'Start' : 'Restart'} the first-keyway guide</button>}
          </div>
          {!ui.demo && <p className="small" style={{ margin: 0 }}>Want to try milling before you’ve earned it? <a href="?demo=mill">Open the milling demo shop</a> — a separate shop that isn’t saved.</p>}
          <button className="btn sm" style={{ alignSelf: 'start' }} onClick={() => setUI({ screen: 'ledger' })}>Paperwork: the ledger and job cards</button>
        </div>
      </div>
    </div>
  );
}

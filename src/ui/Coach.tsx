import { useEffect, useRef, useState } from 'react';
import { act, getRoot, setUI, useGame, useUI } from '../app/store';
import { activeGuide, advanceCoach, coachHints } from '../game/tutorial';

/**
 * The guides (the first job; the first thread). Shows the current step, reacts to what you're doing, and outlines the
 * control to use (any element with a matching data-coach attribute). Skippable at any time.
 */
const HOLD_MS = 4000;

export function Coach({ where }: { where: 'screen' | 'lathe' | 'machine' }) {
  const g = useGame();
  const ui = useUI();
  const a = activeGuide(g);
  const i = a?.idx ?? -1;
  const step = a ? a.guide.steps[i] : null;
  const shownFor = useRef<string | null>(null);
  const [open, setOpen] = useState(false);
  // in a machine's controls sheet the step's text is clamped to a few lines until tapped
  const [long, setLong] = useState<string | null>(null);
  // a hint stays up for a few seconds once it appears, so it doesn't flicker on and off with every frame
  const held = useRef<{ id: string; text: string; until: number } | null>(null);

  // advance as soon as a step is done (cheap predicates; runs on every live refresh)
  useEffect(() => {
    if (!a) return;
    const probe = structuredClone(getRoot().game.flags);
    const fake = { ...getRoot().game, flags: probe };
    if (advanceCoach(fake, getRoot().ui.live)) act((d) => { advanceCoach(d, getRoot().ui.live); });
  });

  // outline the control this step needs
  useEffect(() => {
    document.querySelectorAll('.coach-target').forEach((e) => e.classList.remove('coach-target'));
    if (!step?.target) return;
    const tabTarget = step.tab && ui.screen === 'lathe' && ui.latheTab !== step.tab ? `tab:${step.tab}` : null;
    const navTarget = step.screen !== ui.screen ? `nav:${step.screen}` : null;
    const id = navTarget ?? tabTarget ?? step.target;
    const els = document.querySelectorAll(`[data-coach="${id}"]`);
    els.forEach((e) => e.classList.add('coach-target'));
    // bring the control into view once per step (inside the phone's controls sheet too)
    const key = `${step.id}:${id}`;
    if (shownFor.current !== key && els[0]) {
      shownFor.current = key;
      // of a wheel, the dial itself: on a short phone there isn't room for its caption too
      (els[0].querySelector('.wheel') ?? els[0]).scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  });

  if (!step) return null;
  // on the machines the guide lives with the controls (the lathe's sheet; the mill screen places its own)
  if (where === 'screen' && (ui.screen === 'lathe' || ui.screen === 'mill')) return null;
  if (where === 'lathe' && ui.screen !== 'lathe') return null;
  if (where === 'machine' && ui.screen !== 'mill') return null;
  const now = performance.now();
  const fresh = coachHints({ g, live: ui.live })[0];
  if (fresh && (!held.current || held.current.until < now || held.current.id === fresh.id)) held.current = { ...fresh, until: now + HOLD_MS };
  const hint = held.current && held.current.until >= now ? held.current.text : null;
  const elsewhere = step.screen !== ui.screen || (step.tab && ui.screen === 'lathe' && ui.latheTab !== step.tab);
  // on another screen the guide folds to one line: where to go, not the whole step
  if (elsewhere && step.screen !== ui.screen && !open) {
    return (
      <div className={`coach ${where} folded`} role="region" aria-label={a!.guide.title}>
        <div className="coach-head">
          <div className="coach-fold-text">
            <span className="label">{a!.guide.title} · {i + 1}/{a!.guide.steps.length}</span>
            <b className="coach-fold-title">{step.title}</b>
          </div>
          <button className="btn sm" onClick={() => setOpen(true)} aria-label="Show the step">More</button>
          <button className="btn sm primary" onClick={() => setUI({ screen: step.screen, ...(step.tab ? { latheTab: step.tab } : {}) })}>Take me there</button>
          <button className="btn sm coach-x" aria-label="Skip guide" title="Turn the guide off (you can turn it back on in Settings)" onClick={() => act((d) => { d.flags[a!.guide.flag] = 'off'; })}>✕</button>
        </div>
      </div>
    );
  }
  return (
    <div className={`coach ${where}`} role="region" aria-label={a!.guide.title}>
      <div className="coach-head">
        <span className="label"><span className="coach-guide">{a!.guide.title} · </span>{i + 1}/{a!.guide.steps.length}</span>
        <b>{step.title}</b>
        <span style={{ flex: 1 }} />
        {open && step.screen !== ui.screen && <button className="btn sm" onClick={() => setOpen(false)}>Fold</button>}
        {where !== 'screen' && step.text({ g, live: ui.live }).length > 130 && <button className="btn sm coach-more" aria-expanded={long === step.id} onClick={() => setLong(long === step.id ? null : step.id)}>{long === step.id ? 'Less' : 'More'}</button>}
        {where === 'screen'
          ? <button className="btn sm" onClick={() => act((d) => { d.flags[a!.guide.flag] = 'off'; })} title="Turn the guide off (you can turn it back on in Settings)">Skip guide</button>
          : <button className="btn sm coach-x" aria-label="Skip guide" title="Turn the guide off (you can turn it back on in Settings)" onClick={() => act((d) => { d.flags[a!.guide.flag] = 'off'; })}>✕</button>}
      </div>
      {hint && <p className="coach-hint">{hint}</p>}
      {where === 'screen'
        ? <p className="coach-text">{step.text({ g, live: ui.live })}</p>
        : <p className={`coach-text ${long === step.id ? '' : 'clamp'}`} onClick={() => setLong(long === step.id ? null : step.id)} title={long === step.id ? 'Tap to shorten' : 'Tap to read it all'}>{step.text({ g, live: ui.live })}</p>}
      {elsewhere && (
        <button className="btn sm primary" onClick={() => setUI({ screen: step.screen, ...(step.tab ? { latheTab: step.tab } : {}) })}>
          Take me there
        </button>
      )}
    </div>
  );
}

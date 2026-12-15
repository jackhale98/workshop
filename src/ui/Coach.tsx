import { useEffect, useRef } from 'react';
import { act, getRoot, setUI, useGame, useUI } from '../app/store';
import { advanceCoach, coachHints, coachIndex, PIN_STEPS } from '../game/tutorial';

/**
 * The guided first job. Shows the current step, reacts to what you're doing, and outlines the
 * control to use (any element with a matching data-coach attribute). Skippable at any time.
 */
export function Coach({ where }: { where: 'screen' | 'lathe' }) {
  const g = useGame();
  const ui = useUI();
  const i = coachIndex(g);
  const step = i >= 0 ? PIN_STEPS[i] : null;
  const shownFor = useRef<string | null>(null);

  // advance as soon as a step is done (cheap predicates; runs on every live refresh)
  useEffect(() => {
    if (i < 0) return;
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
      (els[0] as HTMLElement).scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  });

  if (!step) return null;
  if (where === 'screen' && ui.screen === 'lathe') return null;
  if (where === 'lathe' && ui.screen !== 'lathe') return null;
  const hints = coachHints({ g, live: ui.live });
  const elsewhere = step.screen !== ui.screen || (step.tab && ui.screen === 'lathe' && ui.latheTab !== step.tab);
  return (
    <div className={`coach ${where}`} role="region" aria-label="Guided first job">
      <div className="coach-head">
        <span className="label">First job · {i + 1}/{PIN_STEPS.length}</span>
        <b>{step.title}</b>
        <span style={{ flex: 1 }} />
        <button className="btn sm" onClick={() => act((d) => { d.flags.tutStep = 'off'; })} title="Turn the guide off (you can turn it back on from Paperwork)">Skip guide</button>
      </div>
      {hints.slice(0, 1).map((h, k) => <p key={k} className="coach-hint">{h}</p>)}
      <p className="coach-text">{step.text({ g, live: ui.live })}</p>
      {elsewhere && (
        <button className="btn sm primary" onClick={() => setUI({ screen: step.screen, ...(step.tab ? { latheTab: step.tab } : {}) })}>
          Take me there
        </button>
      )}
    </div>
  );
}

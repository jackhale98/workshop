/**
 * app/back — the browser's Back button (and a phone's back gesture) does what it looks like it should: closes
 * the card that's open, else goes back to the last screen, and only leaves the game from the shop floor.
 *
 * One entry is kept in the page's history while there's something to go back to. Back uses it up, and if there's
 * still more behind it, another takes its place.
 */
import { getRoot, setUI, subscribe, type Screen } from './store';

const MOST = 20;
let trail: Screen[] = [];
let at: Screen = 'shop';
let guarded = false;
/** Back is being handled: the change of screen it makes isn't a new step forward */
let going = false;

const cardOpen = () => { const { modal, morning } = getRoot().ui; return !!modal || morning; };

function watch() {
  const { screen } = getRoot().ui;
  if (screen !== at) {
    if (!going) trail = screen === 'shop' ? [] : [...trail.filter((s) => s !== screen), at].slice(-MOST);
    at = screen;
  }
  if (!guarded && (cardOpen() || trail.length)) {
    guarded = true;
    try { history.pushState({ workshop: true }, ''); } catch { guarded = false; /* a sandboxed frame */ }
  }
}

function onBack() {
  if (!guarded) return;
  guarded = false;
  going = true;
  if (getRoot().ui.modal) setUI({ modal: null });
  else if (getRoot().ui.morning) setUI({ morning: false });
  else if (trail.length) { const to = trail[trail.length - 1]; trail = trail.slice(0, -1); setUI({ screen: to }); }
  going = false;
  watch();
}

export function initBack() {
  at = getRoot().ui.screen;
  // an entry left from before a reload is still there to use
  guarded = !!(history.state as { workshop?: boolean } | null)?.workshop;
  subscribe(watch);
  window.addEventListener('popstate', onBack);
}

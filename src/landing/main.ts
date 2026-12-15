/* Landing page: fonts and the two small working models (cross-slide backlash, thread dial). No framework. */
import '@fontsource/source-serif-4/latin-400.css';
import '@fontsource/source-serif-4/latin-400-italic.css';
import '@fontsource/source-serif-4/latin-600.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-sans-condensed/latin-500.css';
import '@fontsource/ibm-plex-sans-condensed/latin-600.css';
import './landing.css';

const NS = 'http://www.w3.org/2000/svg';
function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent?.appendChild(e);
  return e;
}
const bind = (root: Element, name: string) => root.querySelector<HTMLElement>(`[data-bind="${name}"]`)!;

/* ---------- cross-slide with a worn nut ---------- */
// The game's Southfield: 10 TPI screw, 100 divisions → 0.0254 mm of tool travel per division; 0.38 mm of slack in the nut.
const MM_PER_DIV = 0.0254;
const SLACK = 0.38 / MM_PER_DIV;   // ≈ 15 divisions

function backlashDemo(root: HTMLElement) {
  const wheel = root.querySelector<SVGSVGElement>('.wheel')!;
  const dial = wheel.querySelector<SVGGElement>('.wheel-dial')!;
  const tool = root.querySelector<SVGGElement>('.slide .tool')!;
  const ghost = root.querySelector<SVGGElement>('.slide .ghost')!;
  const state = bind(root, 'state'), dDial = bind(root, 'dial'), dTool = bind(root, 'tool');

  for (let i = 0; i < 100; i++) {
    const a = (i / 100) * Math.PI * 2, long = i % 5 === 0;
    const r1 = 98, r2 = i % 10 === 0 ? 82 : long ? 86 : 91;
    el('line', { x1: r1 * Math.sin(a), y1: -r1 * Math.cos(a), x2: r2 * Math.sin(a), y2: -r2 * Math.cos(a), class: long ? 'l' : '' }, dial);
    if (i % 10 === 0) {
      const t = el('text', { x: 70 * Math.sin(a), y: -70 * Math.cos(a) + 4 }, dial);
      t.textContent = String(i);
    }
  }

  let theta = 0;          // dial, in divisions (+ = in)
  let x = -SLACK;         // where the slide is, in divisions; starts just wound in
  const x0 = -SLACK;
  let lastMove = 0, moving: 'slide' | 'dead' | null = null;

  const py = (div: number) => Math.max(-56, Math.min(4, -36 + div * 0.8));
  function render() {
    dial.setAttribute('transform', `rotate(${theta * 3.6})`);
    tool.setAttribute('transform', `translate(0 ${py(x - x0)})`);
    ghost.setAttribute('transform', `translate(0 ${py(theta)})`);
    ghost.style.opacity = Math.abs(theta - (x - x0)) > 0.3 ? '1' : '0';
    const shown = Math.round(theta);
    dDial.textContent = `${shown > 0 ? '+' : ''}${shown} div`;
    dTool.textContent = `${((x - x0) * MM_PER_DIV).toFixed(3)} mm`;
    wheel.setAttribute('aria-valuetext', `${shown} divisions, tool moved ${((x - x0) * MM_PER_DIV).toFixed(2)} mm`);
    state.classList.toggle('warn', moving === 'dead');
    state.textContent = moving === 'dead' ? 'dial turning, slide not' : moving === 'slide' ? (theta > (x - x0) - 0.01 ? 'slide moving in' : 'slide moving out') : 'wind it in';
  }
  function turn(d: number) {
    const before = x;
    theta += d;
    // the slide sits somewhere in the nut's slack: between θ − slack and θ
    x = Math.min(Math.max(x, theta - SLACK), theta);
    moving = Math.abs(x - before) > 1e-6 ? 'slide' : 'dead';
    lastMove = performance.now();
    render();
  }

  let dragging = false, lastAng = 0;
  const angleOf = (e: PointerEvent) => {
    const b = wheel.getBoundingClientRect();
    return Math.atan2(e.clientY - (b.top + b.height / 2), e.clientX - (b.left + b.width / 2));
  };
  wheel.addEventListener('pointerdown', (e) => { dragging = true; lastAng = angleOf(e); wheel.setPointerCapture(e.pointerId); e.preventDefault(); });
  wheel.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const a = angleOf(e);
    let d = a - lastAng;
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    lastAng = a;
    turn((d / (Math.PI * 2)) * 100);
  });
  const end = () => { dragging = false; };
  wheel.addEventListener('pointerup', end);
  wheel.addEventListener('pointercancel', end);
  wheel.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });   // iOS ignores touch-action on SVG
  wheel.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 10 : 1;
    const d = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? step : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -step : 0;
    if (d) { e.preventDefault(); turn(d); }
  });
  setInterval(() => { if (moving && performance.now() - lastMove > 600) { moving = null; render(); } }, 250);
  render();
}

/* ---------- thread dial ---------- */
// 8 TPI leadscrew, 32-tooth dial: a tooth per leadscrew turn, a numbered line every 8 teeth (one inch of travel).
// 13 TPI at 95 rpm: the leadscrew turns 95 × 8/13 ≈ 58.5 rpm, so about a tooth a second.
const TEETH = 32;
const RATE = (95 * 8) / 13 / 60;   // teeth per second

function dialDemo(root: HTMLElement) {
  const face = root.querySelector<SVGGElement>('.tdial-face')!;
  const state = bind(root, 'state'), result = bind(root, 'result');
  const run = root.querySelector<HTMLButtonElement>('[data-act="run"]')!;
  const nut = root.querySelector<HTMLButtonElement>('[data-act="nut"]')!;

  el('circle', { r: 96, class: 'face' }, face);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2, numbered = k % 2 === 0;
    const r2 = numbered ? 66 : 80;
    el('line', { x1: 94 * Math.sin(a), y1: -94 * Math.cos(a), x2: r2 * Math.sin(a), y2: -r2 * Math.cos(a), 'stroke-width': numbered ? 6 : 3 }, face);
    if (numbered) { const t = el('text', { x: 44 * Math.sin(a), y: -44 * Math.cos(a) }, face); t.textContent = String(k / 2 + 1); }
  }

  let D = 5.3;                    // dial position in teeth
  let spinning = false, closed = false, closingAt: number | null = null;
  let last = 0, raf = 0, good = 0, tries = 0;

  const render = () => {
    face.setAttribute('transform', `rotate(${(-D / TEETH) * 360})`);
    state.textContent = closed ? 'half-nut closed · carriage moving' : spinning ? (closingAt !== null ? 'closing…' : 'leadscrew turning') : 'leadscrew stopped';
  };
  const lineName = (t: number) => {
    const m = ((t % TEETH) + TEETH) % TEETH;
    if (m % 8 === 0) return { kind: 'numbered' as const, n: m / 8 + 1 };
    if (m % 4 === 0) return { kind: 'half' as const, n: 0 };
    return { kind: 'none' as const, n: 0 };
  };
  function frame(t: number) {
    const dt = Math.min(0.1, (t - last) / 1000); last = t;
    if (spinning && !closed) {
      const next = D + RATE * dt;
      if (closingAt !== null && next >= closingAt) { D = closingAt; engage(); }
      else D = next;
    }
    render();
    if (spinning && !closed) raf = requestAnimationFrame(frame);
  }
  function engage() {
    closed = true; tries++;
    const at = lineName(closingAt!); closingAt = null;
    result.classList.remove('good', 'bad');
    if (at.kind === 'numbered') {
      good++;
      result.classList.add('good');
      result.textContent = `Caught on line ${at.n}. The tool follows the groove from the last pass. (${good} of ${tries} so far.)`;
    } else if (at.kind === 'half') {
      result.classList.add('bad');
      result.textContent = 'Caught on a half line. Fine for an even thread; on 13 TPI it puts the tool half a pitch over and splits the thread.';
    } else {
      result.classList.add('bad');
      result.textContent = 'Caught between lines. The nut drops onto the next leadscrew tooth, wherever that is, and this pass starts a new groove beside the old one.';
    }
    nut.textContent = 'Open the half-nut';
    render();
  }
  run.addEventListener('click', () => {
    spinning = !spinning;
    run.textContent = spinning ? 'Stop the spindle' : 'Start the spindle';
    nut.disabled = !spinning;
    if (!spinning) closingAt = null;
    cancelAnimationFrame(raf);
    if (spinning && !closed) { last = performance.now(); raf = requestAnimationFrame(frame); }
    render();
  });
  nut.addEventListener('click', () => {
    if (closed) {
      closed = false; nut.textContent = 'Close the half-nut';
      result.classList.remove('good', 'bad');
      result.textContent = 'Wound back to the start. Watch for a numbered line coming up to the mark.';
      if (spinning) { last = performance.now(); raf = requestAnimationFrame(frame); }
      render();
      return;
    }
    if (closingAt !== null) return;
    // the lever takes a moment to go over; the nut drops onto the next whole tooth after that
    closingAt = Math.ceil(D + 0.1);
  });
  render();
}

const b = document.getElementById('backlash-demo');
if (b) backlashDemo(b);
const d = document.getElementById('dial-demo');
if (d) dialDemo(d);

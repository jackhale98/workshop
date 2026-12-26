/* Landing page: fonts and three small working models (the lathe that's put right, cross-slide backlash, thread dial). No framework. */
import '@fontsource/source-serif-4/latin-400.css';
import '@fontsource/source-serif-4/latin-400-italic.css';
import '@fontsource/source-serif-4/latin-600.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-sans-condensed/latin-500.css';
import '@fontsource/ibm-plex-sans-condensed/latin-600.css';
import './landing.css';
import STEPS from './steps.json';

const NS = 'http://www.w3.org/2000/svg';
function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent?: Element): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent?.appendChild(e);
  return e;
}
const bind = (root: Element, name: string) => root.querySelector<HTMLElement>(`[data-bind="${name}"]`)!;

/* ---------- the worn lathe, put right a part at a time ---------- */
// The figures are the game's own (tests/landing.test.ts works them out and checks they haven't drifted).
const WORDS: Record<string, [button: string, said: string]> = {
  found: ['', 'Wind the tool back a touch and the size is anyone’s guess.'],
  nut: ['Make a cross-slide nut', 'The slack’s gone from the screw. Now it’s the calipers that can’t see any closer.'],
  mic: ['Buy a micrometer', 'You can measure what you’ve got. So now the lathe’s own errors show.'],
  gib: ['Set the gib', 'The slide’s stopped rocking. The work still comes out thicker at one end.'],
  tail: ['Make a clamp stud', 'The tailstock locks, so you can line it up and hold both ends of the work.'],
  bearings: ['Take up the bearings', 'The spindle’s stopped lifting under the cut. Now it’s how finely you can set the dial.'],
  dial: ['Make a bigger dial', 'Finer divisions. The lathe’s good enough now to make things that check the lathe.'],
  bar: ['Make a test bar', 'Turned on this lathe, and used to true it. The next one would come out better still.'],
  block: ['Mill a solid tool block', 'Seven times closer than you found it, and you made most of what did it.'],
};
const PX_PER_MM = 620, VIEW = 400;   // the band's scale, on a drawing 400 across

function fixDemo(root: HTMLElement) {
  const next = root.querySelector<HTMLButtonElement>('[data-act="next"]')!, row = next.parentElement!;
  let at = 0;
  const band = (name: string, y: number, h: number) => { const r = root.querySelector(`[data-bind="${name}"]`)!; r.setAttribute('y', y.toFixed(1)); r.setAttribute('height', h.toFixed(1)); };
  const pin = root.querySelector<SVGSVGElement>('.pin')!;
  const scale = () => { bind(root, 'times').textContent = String(Math.round((PX_PER_MM * (pin.getBoundingClientRect().width || VIEW)) / VIEW / (96 / 25.4) / 10) * 10); };
  function show() {
    const s = STEPS[at], h = s.half * PX_PER_MM;
    bind(root, 'half').textContent = `±${s.half.toFixed(s.half < 0.00995 ? 4 : 3)} mm`;
    bind(root, 'was').textContent = at ? `was ±${STEPS[0].half.toFixed(3)}` : 'as you found it';
    band('top', 30 - h, 2 * h); band('bottom', 74 - h, 2 * h);
    bind(root, 'way').textContent = s.way[0].label.replace(/ \(you\)$/, '').replace(/^./, (c) => c.toUpperCase());
    bind(root, 'say').textContent = WORDS[s.id][1];
    for (const p of root.querySelectorAll<SVGGElement>('[data-part]')) p.classList.toggle('made', STEPS.findIndex((x) => x.id === p.dataset.part) <= at);
    const n = STEPS[at + 1];
    next.textContent = n ? WORDS[n.id][0] : 'Start again';
    next.classList.toggle('ghost', !n);
    row.dataset.left = String(STEPS.length - 1 - at);
  }
  next.addEventListener('click', () => { at = (at + 1) % STEPS.length; show(); });
  addEventListener('resize', scale); scale();
  show();
}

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

  const py = (div: number) => Math.max(-32, Math.min(4, -20 + div * 0.6));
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
    state.textContent = moving === 'dead' ? 'tool not moving' : moving === 'slide' ? (theta > (x - x0) - 0.01 ? 'moving in' : 'moving out') : 'wind it in';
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
    state.textContent = closed ? 'nut closed' : spinning ? (closingAt !== null ? 'closing…' : 'turning') : 'stopped';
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
      result.textContent = `Line ${at.n}. The tool follows last pass’s groove. (${good} of ${tries})`;
    } else if (at.kind === 'half') {
      result.classList.add('bad');
      result.textContent = 'A half line. On 13 TPI that splits the thread.';
    } else {
      result.classList.add('bad');
      result.textContent = 'Between lines. That pass cuts a new groove beside the old one.';
    }
    nut.textContent = 'Open half-nut';
    render();
  }
  run.addEventListener('click', () => {
    spinning = !spinning;
    run.textContent = spinning ? 'Stop spindle' : 'Start spindle';
    nut.disabled = !spinning;
    if (!spinning) closingAt = null;
    cancelAnimationFrame(raf);
    if (spinning && !closed) { last = performance.now(); raf = requestAnimationFrame(frame); }
    render();
  });
  nut.addEventListener('click', () => {
    if (closed) {
      closed = false; nut.textContent = 'Close half-nut';
      result.classList.remove('good', 'bad');
      result.textContent = 'Back to the start. Wait for a numbered line.';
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

const f = document.getElementById('fix-demo');
if (f) fixDemo(f);
const b = document.getElementById('backlash-demo');
if (b) backlashDemo(b);
const d = document.getElementById('dial-demo');
if (d) dialDemo(d);

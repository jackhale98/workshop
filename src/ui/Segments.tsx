import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/** Which section each screen last showed, for this session (so coming back lands where you were). */
const last = new Map<string, string>();

/** One section of a long screen at a time, switched by a row of tabs. */
export function useSection<T extends string>(screen: string, initial: T): [T, (t: T) => void] {
  const [v, setV] = useState<T>(() => (last.get(screen) as T) ?? initial);
  return [v, (t: T) => { last.set(screen, t); setV(t); }];
}

export function Segments<T extends string>({ items, value, onChange, label }: {
  items: { id: T; label: string; count?: number; dot?: boolean }[]; value: T; onChange: (t: T) => void; label: string;
}) {
  return (
    <div className="segments" role="tablist" aria-label={label}>
      {items.map((it) => (
        <button key={it.id} role="tab" aria-selected={value === it.id} className={value === it.id ? 'on' : ''} onClick={() => onChange(it.id)}>
          {it.label}{it.count != null && <span className="count">{it.count}</span>}{it.dot && <span className="dot" aria-hidden />}
        </button>
      ))}
    </div>
  );
}

/** Small line icons for the stations, in the drawing's own hand. */
export function NavIcon({ id }: { id: string }) {
  const p = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const body = (() => {
    switch (id) {
      case 'shop': return <><path d="M3 10 L11 4 L19 10" {...p} /><path d="M5 9 V18 H17 V9" {...p} /><path d="M9 18 V13 H13 V18" {...p} /></>;
      case 'jobs': return <><rect x="5" y="4" width="12" height="15" {...p} /><path d="M8 4 V2.5 H14 V4" {...p} /><path d="M8 9 H14 M8 12 H14 M8 15 H12" {...p} /></>;
      case 'lathe': return <><rect x="2" y="6" width="5" height="8" {...p} /><path d="M7 10 H16" {...p} /><rect x="16" y="7.5" width="4" height="5" {...p} /><path d="M3 17 H20" {...p} /></>;
      case 'mill': return <><path d="M6 19 V4 H13 V8" {...p} /><rect x="11" y="8" width="5" height="4" {...p} /><path d="M13.5 12 V14.5" {...p} /><path d="M9 15 H19 M4 19 H19" {...p} /></>;
      case 'market': return <><path d="M4 8 L6 4 H16 L18 8" {...p} /><path d="M4 8 H18 V18 H4 Z" {...p} /><path d="M8 12 H14" {...p} /></>;
      case 'binder': return <><rect x="5" y="3" width="12" height="16" {...p} /><path d="M8 3 V19" {...p} /><path d="M11 8 H15 M11 11 H15" {...p} /></>;
      case 'bench': return <><path d="M3 8 H19 V11 H3 Z" {...p} /><path d="M5 11 V18 M17 11 V18 M5 15 H17" {...p} /><path d="M7 8 V5 H11 V8 M14 8 L16 4" {...p} /></>;
      case 'ledger': return <><path d="M6 3 H14 L17 6 V19 H6 Z" {...p} /><path d="M14 3 V6 H17" {...p} /><path d="M9 10 H14 M9 13 H14 M9 16 H12" {...p} /></>;
      default: return null;
    }
  })();
  return <svg className="nav-icon" viewBox="0 0 22 22" width="22" height="22" aria-hidden>{body}</svg>;
}

/** Open a screen on a given section (a station in the shop pointing at the right shelf). */
export function presetSection(screen: string, value: string) { last.set(screen, value); }

/** True on a phone-width screen (re-renders when that changes). */
export function useNarrow(px = 640) {
  const q = `(max-width: ${px}px)`;
  const [n, setN] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(q).matches);
  useEffect(() => {
    if (typeof matchMedia === 'undefined') return;
    const m = matchMedia(q); const f = () => setN(m.matches);
    m.addEventListener('change', f); return () => m.removeEventListener('change', f);
  }, [q]);
  return n;
}

/** the blank space at the foot of a row of readings, px: covering that much hides nothing */
const PAD = 5;

/**
 * Phone: how high the controls sheet stands when it's half up. It comes to just under the drawing and its captions, so
 * nothing's covered; if the wheels wouldn't fit in that (a small screen, or a guide showing), it takes what they need,
 * over the captions if it must but never over the drawing.
 */
export function useSheetFit(station: React.RefObject<HTMLDivElement | null>, least: number) {
  const wheels = useRef(0), set = useRef('');
  const fit = useRef(() => {});
  fit.current = () => {
    const el = station.current, vp = el?.querySelector<HTMLElement>('.viewport'), sheet = el?.querySelector<HTMLElement>('.controls');
    const body = sheet?.querySelector<HTMLElement>(':scope > .body');
    if (!el || !vp || !sheet || !body) return;
    const H = window.innerHeight, v = vp.getBoundingClientRect(), hdr = parseFloat(document.documentElement.style.getPropertyValue('--hdr')) || 0;
    const top = Math.max(v.top, hdr + 8);
    const drawn = vp.querySelector<SVGElement | HTMLCanvasElement>('svg, canvas')?.getBoundingClientRect();
    const room = H - (top + v.height) - 6;                                                  // under everything
    const most = Math.min(H * 0.62, H - (top + (drawn ? drawn.bottom - v.top : v.height)));   // under the drawing
    const wheel = (body.querySelector('.mill-wheels') ?? body.querySelector('.wheels .wheel'))?.getBoundingClientRect();   // the mill's want their Touch and Zero too
    if (wheel) wheels.current = wheel.bottom - body.getBoundingClientRect().top + body.scrollTop + 4;
    let above = 0;
    for (const c of Array.from(sheet.children) as HTMLElement[]) if (c !== body) above += c.offsetHeight;
    let up = Math.max(H * least, Math.min(H * 0.66, room), Math.min(most, above + wheels.current));
    // never half a line of readings: up to the top of whichever row it would cut across
    for (const r of Array.from(vp.children)) {
      const b = r.getBoundingClientRect(), t = top + b.top - v.top, edge = H - up;
      if (b.height && edge > t && edge < t + b.height - PAD && H - t <= most + 1) up = H - t;
    }
    const h = `${Math.round(up)}px`;
    if (h !== set.current) { set.current = h; el.style.setProperty('--sheet-half', h); }
  };
  useLayoutEffect(() => { fit.current(); });
  useEffect(() => {
    const go = () => fit.current(), vp = station.current?.querySelector('.viewport'), ro = new ResizeObserver(go);
    if (vp) ro.observe(vp);
    window.addEventListener('resize', go);
    return () => { ro.disconnect(); window.removeEventListener('resize', go); };
  }, []);
}

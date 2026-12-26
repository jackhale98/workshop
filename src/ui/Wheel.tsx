import { useEffect, useRef } from 'react';

/**
 * A continuous handwheel (D21). Grab anywhere on it and crank: every degree you turn goes straight
 * into the live loop, through the simulated leadscrew. Clockwise = the wheel's positive direction.
 * Mouse wheel and keys also turn it. `grads` draws a dial collar with that many divisions.
 */
export function Wheel({ label, angle, onTurn, size = 150, grads = 0, reading, hint, accent, coach, ownKeys = true }: {
  /** false: the arrow keys are handled for the whole machine (Lathe), not by this wheel when focused */
  ownKeys?: boolean;
  coach?: string; label: string; angle: number; onTurn: (deg: number) => void; size?: number; grads?: number;
  reading?: string; hint?: string | null; accent?: boolean;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const last = useRef<number | null>(null);
  const angleOf = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI;
  };
  const R = 56;
  // Holding a wheel must never scroll the page. `touch-action: none` alone isn't honoured on SVG by
  // every browser (iOS Safari), and when the browser starts a scroll it cancels the pointer and the
  // wheel stops. So swallow the touch and mouse-wheel gestures here, with non-passive listeners.
  const onTurnRef = useRef(onTurn);
  onTurnRef.current = onTurn;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const stop = (e: Event) => { if (e.cancelable) e.preventDefault(); };
    const wheel = (e: WheelEvent) => { e.preventDefault(); onTurnRef.current(e.deltaY > 0 ? 12 : -12); };
    el.addEventListener('touchstart', stop, { passive: false });
    el.addEventListener('touchmove', stop, { passive: false });
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('touchstart', stop);
      el.removeEventListener('touchmove', stop);
      el.removeEventListener('wheel', wheel);
    };
  }, []);
  return (
    <div className="wheelbox" data-coach={coach} style={{ width: size + 8 }}>
      <svg ref={ref} className="wheel" viewBox="-62 -62 124 124" width={size} height={size}
        onPointerDown={(e) => { try { (e.currentTarget as Element).setPointerCapture(e.pointerId); } catch { /* ignore */ } last.current = angleOf(e); e.preventDefault(); }}
        onPointerMove={(e) => {
          if (last.current == null) return;
          const a = angleOf(e);
          let d = a - last.current;
          if (d > 180) d -= 360; if (d < -180) d += 360;
          last.current = a;
          if (d !== 0) onTurn(d);
        }}
        onPointerUp={() => { last.current = null; }}
        onPointerCancel={() => { last.current = null; }}
        role="slider" aria-label={label} aria-valuetext={reading} tabIndex={0} data-ownkeys={ownKeys ? '' : undefined}
        onKeyDown={(e) => {
          if (!ownKeys) return;
          if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { onTurn(e.shiftKey ? 3.6 : 18); e.preventDefault(); }
          if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { onTurn(e.shiftKey ? -3.6 : -18); e.preventDefault(); }
        }}>
        <circle r={R + 4} fill={accent ? '#dfe7ee' : '#fffdf8'} stroke="#1b1d21" strokeWidth="2" />
        <g transform={`rotate(${angle})`}>
          {grads > 0 && Array.from({ length: grads }, (_, i) => (
            <line key={i} x1="0" y1={-R - 2} x2="0" y2={i % 10 === 0 ? -R + 8 : i % 5 === 0 ? -R + 5 : -R + 2} stroke="#1b1d21" strokeWidth={i % 10 === 0 ? 1.3 : 0.6} transform={`rotate(${(i * 360) / grads})`} />
          ))}
          {grads > 0 && Array.from({ length: 10 }, (_, i) => (
            <text key={i} x="0" y={-R + 21} fontSize="12" textAnchor="middle" transform={`rotate(${i * 36})`} fontFamily="var(--mono)">{i * 10}</text>
          ))}
          {grads === 0 && [0, 120, 240].map((a) => <line key={a} x1="0" y1="0" x2="0" y2={-R + 4} stroke="#1b1d21" strokeWidth="5" transform={`rotate(${a})`} />)}
          <circle r="16" fill="#d6d1c4" stroke="#1b1d21" />
          <circle cx="0" cy={grads > 0 ? -R + 31 : -R + 26} r={grads > 0 ? 6 : 7} fill="#1b1d21" />
        </g>
        <path d="M-4,-62 L4,-62 L0,-55 Z" fill="#b3261e" />
      </svg>
      <div className="wheelcap">
        <div className="label">{label}</div>
        {reading && <div className="mono">{reading}</div>}
        {hint !== null && <div className="small muted">{hint ?? '\u00a0'}</div>}
      </div>
    </div>
  );
}

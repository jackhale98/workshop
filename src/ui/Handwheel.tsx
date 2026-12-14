import { useRef, useState } from 'react';

/**
 * Virtual handwheel with the machine's real dial (100 divisions, D21). Drag round the rim to turn;
 * "fine" gears it down 5:1. Positive output = clockwise = feed IN. Every division still goes
 * through the simulated leadscrew and nut, so backlash applies on every device.
 */
export function Handwheel({ reading, onTurn, label }: { reading: number; onTurn: (grads: number) => void; label: string }) {
  const ref = useRef<SVGSVGElement>(null);
  const last = useRef<number | null>(null);
  const acc = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [fine, setFine] = useState(false);
  const [spin, setSpin] = useState(0);
  const angleOf = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2));
  };
  const flush = () => {
    const whole = Math.trunc(acc.current);
    if (whole !== 0) { acc.current -= whole; onTurn(whole); }
    timer.current = null;
  };
  const shown = ((reading % 100) + 100) % 100;
  const rot = shown * 3.6 + spin;
  return (
    <div className="row" style={{ alignItems: 'center' }}>
      <svg ref={ref} className="wheel" viewBox="-60 -60 120 120" width="132" height="132"
        onPointerDown={(e) => { (e.target as Element).setPointerCapture(e.pointerId); last.current = angleOf(e); }}
        onPointerMove={(e) => {
          if (last.current == null) return;
          const a = angleOf(e);
          let d = a - last.current;
          if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI;
          last.current = a;
          const grads = ((d * 180) / Math.PI / 3.6) / (fine ? 5 : 1);
          acc.current += grads;
          setSpin((x) => x + (d * 180) / Math.PI);
          if (!timer.current) timer.current = setTimeout(flush, 70);
        }}
        onPointerUp={() => { last.current = null; setSpin(0); flush(); }}
        onWheel={(e) => { onTurn(e.deltaY > 0 ? 1 : -1); }}
        role="slider" aria-label={label} aria-valuenow={Math.round(reading)} tabIndex={0}
        onKeyDown={(e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowUp') onTurn(1); if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') onTurn(-1); }}>
        <circle r="56" fill="#fffdf8" stroke="#1b1d21" strokeWidth="2" />
        <g transform={`rotate(${-rot})`}>
          {Array.from({ length: 100 }, (_, i) => (
            <line key={i} x1="0" y1={-56} x2="0" y2={i % 10 === 0 ? -46 : i % 5 === 0 ? -49 : -52} stroke="#1b1d21" strokeWidth={i % 10 === 0 ? 1.4 : 0.7} transform={`rotate(${i * 3.6})`} />
          ))}
          {Array.from({ length: 10 }, (_, i) => (
            <text key={i} x="0" y="-36" fontSize="8" textAnchor="middle" transform={`rotate(${i * 36})`} fontFamily="var(--mono)">{i * 10}</text>
          ))}
          <circle r="18" fill="#d6d1c4" stroke="#1b1d21" />
          <circle cx="0" cy="-28" r="5" fill="#1b1d21" />
        </g>
        <path d="M-4,-60 L4,-60 L0,-53 Z" fill="#b3261e" />
      </svg>
      <div className="stack">
        <div className="label">{label}</div>
        <div className="mono" style={{ fontSize: 22 }}>{reading.toFixed(0)} div</div>
        <button className={`btn sm ${fine ? 'on' : ''}`} onClick={() => setFine((f) => !f)}>Fine 5:1</button>
      </div>
    </div>
  );
}

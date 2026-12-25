import { useEffect, useRef, useState } from 'react';
import { getRoot, setUI, useGame, useUI } from '../app/store';
import { BAR_TIP_PROUD, tool, toolX, toolZ } from '../sim/lathe';
import { solidAt, zAt, FLAG_CHATTER, type Workpiece } from '../sim/workpiece';
import { material } from '../content/materials';
import { handPaper } from './words';

const W = 800, H = 340;

/** 2D technical view (M1-20): half-section profile mirrored about the axis, tool, live marker. Phone-first. */
export function ProfileView({ zoom }: { zoom: 'fit' | 'tool' }) {
  const g = useGame();
  const ui = useUI();
  const sim = g.lathe.sim!;
  const wpLive = sim.wp;
  const [now, setNow] = useState(0);
  const anim = ui.anim;

  useEffect(() => {
    if (!anim) return;
    let raf = 0;
    const tick = () => {
      const t = performance.now();
      setNow(t);
      if (t - anim.t0 < anim.dur) raf = requestAnimationFrame(tick);
      else if (getRoot().ui.anim === anim) setUI({ anim: null });
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [anim]);

  const progress = anim ? Math.min(1, (now - anim.t0) / anim.dur) : 1;
  const tz = anim && progress < 1 ? anim.zFrom + (anim.zTo - anim.zFrom) * progress : toolZ(sim);
  const tx = toolX(sim);
  const t = tool(sim);

  // view window (mm)
  const R = wpLive ? Math.max(wpLive.stockDia / 2 + 10, 18) : 25;
  const zEnd = wpLive ? wpLive.zEnd : 60;
  let z0 = -40, z1 = Math.max(zEnd + 30, 80), rTop = R;
  if (zoom === 'tool') { z0 = tz - 12; z1 = tz + 18; rTop = Math.max(6, Math.min(R, Math.abs(tx) + 4)); }
  const jz = wpLive?.jawZ ?? 0;
  if (zoom !== 'tool') { z0 += jz; }
  const gripR = wpLive ? (jz > 0 ? (wpLive.outer.r[Math.max(0, Math.floor(jz / 0.05) - 1)] || wpLive.stockDia / 2) : wpLive.stockDia / 2) : 0;
  const s = Math.min(W / (z1 - z0), (H / 2 - 8) / rTop);
  const X = (z: number) => (z - z0) * s;
  const Y = (r: number) => H / 2 - r * s;
  const svgRef = useRef<SVGSVGElement>(null);

  const profilePath = (wp: Workpiece, pick: (i: number) => boolean) => {
    let top = '', bottomInner = '';
    const step = zoom === 'tool' ? 1 : Math.max(1, Math.floor(wp.n / 700));
    const pts: [number, number, number][] = [];
    for (let i = 0; i < wp.n; i += step) {
      if (!pick(i)) continue;
      if (!solidAt(wp, i)) continue;
      pts.push([zAt(i), wp.outer.r[i], wp.inner.r[i]]);
    }
    if (!pts.length) return { top: '', inner: '' };
    const first = pts[0];
    top = ((wp.jawZ ?? 0) > 0 || wp.origin ? `M${X(0)},${Y(0)} L${X(0)},${Y(first[1])} ` : `M${X(-18)},${Y(wp.stockDia / 2)} L${X(0)},${Y(wp.stockDia / 2)} `) + pts.map(([z, r]) => `L${X(z)},${Y(r)}`).join(' ');
    const last = pts[pts.length - 1];
    top += ` L${X(last[0])},${Y(last[2])} ` + [...pts].reverse().map(([z, , ri]) => `L${X(z)},${Y(ri)}`).join(' ') + ` L${X((wp.jawZ ?? 0) > 0 || wp.origin ? 0 : -18)},${Y(0)} Z`;
    bottomInner = pts.some((p) => p[2] > 0) ? pts.map(([z, , ri], k) => `${k ? 'L' : 'M'}${X(z)},${Y(ri)}`).join(' ') : '';
    return { top, inner: bottomInner };
  };

  // Compose: during an animation, show the old profile where the tool hasn't reached yet.
  let composite: Workpiece | null = wpLive;
  if (anim && progress < 1 && wpLive) {
    const dir = anim.zTo < anim.zFrom ? -1 : 1;
    composite = { ...anim.after, outer: { ...anim.after.outer, r: anim.after.outer.r.slice() }, inner: { ...anim.after.inner, r: anim.after.inner.r.slice() } };
    for (let i = 0; i < composite.n; i++) {
      const z = zAt(i);
      const notYet = dir < 0 ? z < tz : z > tz + 1;
      if (notYet && i < anim.before.n) { composite.outer.r[i] = anim.before.outer.r[i]; composite.inner.r[i] = anim.before.inner.r[i]; }
    }
  }
  const p = composite ? profilePath(composite, () => true) : null;
  const mat = composite ? material(composite.materialId) : null;
  const turnedSegs = composite ? turnedPolylines(composite, X, Y) : [];

  const onPick = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!wpLive || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const z = z0 + ((e.clientX - rect.left) / rect.width) * W / s;
    const sFromEnd = Math.round((wpLive.zEnd - z) * 10) / 10;
    if (sFromEnd >= 0 && sFromEnd <= wpLive.zEnd) setUI({ measureS: sFromEnd });
  };

  const ms = ui.measureS;
  const toolShape = (() => {
    const P = (z: number, r: number) => `${X(z)},${Y(r)}`;
    if (t.kind === 'boring') {
      // same geometry the collision test uses: tip 0.8 mm proud of an 8 mm round bar
      const top = tx - BAR_TIP_PROUD, bot = top - (t.diameter ?? 8), out = t.own?.out ?? 60;
      return <g>
        <path d={`M${P(tz + 1.6, top)} L${P(tz + out, top)} L${P(tz + out, bot)} L${P(tz + 1.6, bot)} Z`} fill="#1f4e79" fillOpacity=".55" stroke="#1b1d21" />
        <path d={`M${P(tz, tx)} L${P(tz + 0.6, tx)} L${P(tz + 2.4, top)} L${P(tz + 1.0, top - 1.2)} Z`} fill="#1f4e79" stroke="#1b1d21" />
      </g>;
    }
    if (t.kind === 'threading') {
      // 60° point with a small flat, drawn as the form the sim cuts with
      const f = t.noseRadius, k = Math.tan(Math.PI / 6), hgt = 7;
      return <path d={`M${P(tz - f, tx)} L${P(tz + f, tx)} L${P(tz + f + hgt * k, tx + hgt)} L${P(tz + 5, tx + 30)} L${P(tz - 5, tx + 30)} L${P(tz - f - hgt * k, tx + hgt)} Z`} fill="#1f4e79" fillOpacity=".75" stroke="#1b1d21" />;
    }
    if (t.kind === 'parting') {
      const bw = t.width ?? 2, deep = t.own?.deep;
      // your own blade is short: past it there's the shank, and the shank won't go in
      return <path d={`M${P(tz, tx)} L${P(tz + bw, tx)} ${deep ? `L${P(tz + bw, tx + deep)} L${P(tz + bw + 2, tx + deep)} L${P(tz + bw + 2, tx + 30)} L${P(tz - 2, tx + 30)} L${P(tz - 2, tx + deep)} L${P(tz, tx + deep)}` : `L${P(tz + bw, tx + 30)} L${P(tz, tx + 30)}`} Z`} fill="#1f4e79" fillOpacity=".75" stroke="#1b1d21" />;
    }
    return <path d={`M${P(tz, tx + 0.4)} L${P(tz + 0.4, tx)} L${P(tz + 6, tx + 1.6)} L${P(tz + 14, tx + 7)} L${P(tz + 14, tx + 30)} L${P(tz + 2, tx + 30)} L${P(tz - 1.5, tx + 6)} Z`} fill="#1f4e79" fillOpacity=".75" stroke="#1b1d21" />;
  })();

  return (
    <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} onPointerDown={onPick} role="img" aria-label="Lathe profile view: workpiece half-section and tool">
      <defs>
        <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="#1b1d21" strokeWidth=".6" strokeOpacity=".35" /></pattern>
      </defs>
      {sim.chuckKind === 'centres' ? <>
        {/* catch plate, the spindle centre's point in the left end, and the dog clamped on it */}
        <rect x={X(-40)} y={Y(R + 30)} width={X(-26) - X(-40)} height={(R + 30) * s * 2} fill="#d6d1c4" stroke="#1b1d21" />
        <path d={`M${X(-26)},${Y(6)} L${X(-10.4)},${Y(6)} L${X(1)},${Y(0)} L${X(-10.4)},${Y(-6)} L${X(-26)},${Y(-6)} Z`} fill="#4a4d52" fillOpacity=".55" stroke="#1b1d21" />
        {wpLive && sim.dog && <rect x={X(0)} y={Y(sim.dog.r)} width={X(sim.dog.z) - X(0)} height={(sim.dog.r - gripR) * s} fill="#3d4045" fillOpacity=".7" stroke="#1b1d21" />}
      </> : <>
      {/* chuck: body behind the jaws, jaws gripping up to the jaw face */}
      <rect x={X(jz - 60)} y={Y(R + 30)} width={(X(jz - 18) - X(jz - 60))} height={(R + 30) * s * 2} fill="#d6d1c4" stroke="#1b1d21" />
      </>}
      {wpLive && sim.chuckKind !== 'centres' && <>
        <rect x={X(jz - 18)} y={Y(gripR + 9)} width={X(jz) - X(jz - 18)} height={9 * s} fill="#b9b3a3" stroke="#1b1d21" />
        <rect x={X(jz - 18)} y={Y(-gripR)} width={X(jz) - X(jz - 18)} height={9 * s} fill="#b9b3a3" stroke="#1b1d21" />
      </>}
      {/* axis */}
      <line x1={0} y1={H / 2} x2={W} y2={H / 2} stroke="#1b1d21" strokeDasharray="16 4 3 4" strokeWidth=".8" />
      {p && mat && <>
        <path d={p.top} fill={mat.colour} fillOpacity=".55" stroke="#1b1d21" strokeWidth="1.2" />
        <path d={p.top} fill="url(#hatch)" />
        <g transform={`translate(0 ${H}) scale(1 -1)`}>
          <path d={p.top} fill={mat.colour} fillOpacity=".55" stroke="#1b1d21" strokeWidth="1.2" />
          <path d={p.top} fill="url(#hatch)" />
        </g>
        {turnedSegs.map((d, i) => <path key={i} d={d.d} fill="none" stroke={d.chatter ? '#b3261e' : '#f7f3ea'} strokeWidth={2.4} />)}
      </>}
      {/* drawing overlay: the active job's target diameter and where to part off (an assist) */}
      {wpLive && (() => {
        const job = handPaper(g, ui.jobInHand);
        if (!job || job.stock || job.materialId !== wpLive.materialId) return null;
        const L = (job.features.find((f) => f.kind === 'length') as { nominal: number } | undefined)?.nominal;
        const zB = wpLive.zEnd, zA = zB - (L ?? 0);
        // every outside diameter over its own stretch, the bore, and the grooves: numbers where there's room for them
        const line = (key: string, a: number, b: number, d: number, dash = '7 4') => <g key={key}>{[1, -1].map((q) => <line key={q} x1={X(zB - b)} y1={Y((q * d) / 2)} x2={X(zB - a)} y2={Y((q * d) / 2)} stroke="#a85c00" strokeWidth="1.6" strokeDasharray={dash} />)}</g>;
        let row = 0;
        return <g pointerEvents="none">
          {job.features.map((f, i) => {
            if (f.kind !== 'od' && f.kind !== 'id' && f.kind !== 'groove') return null;
            const a = f.kind === 'groove' ? f.s : f.span?.[0] ?? (f.s0 <= 3 ? 0 : f.s0), b = f.kind === 'groove' ? f.s + f.w : f.span?.[1] ?? (L && f.s1 > 0.75 * L ? L : f.s1);
            const d = f.nominal + (f.plus - f.minus) / 2, mid = (X(zB - b) + X(zB - a)) / 2, room = X(zB - a) - X(zB - b) > 74;
            return <g key={i}>{line('l', a, b, d, f.kind === 'id' ? '3 3' : '7 4')}
              {room ? <text x={mid} y={Y(d / 2) - 5} fontSize="15" fill="#a85c00" textAnchor="middle" fontFamily="var(--mono)">Ø{d.toFixed(2)}</text>
                : <text x={W - 8} y={H - 32 - 17 * row++} fontSize="15" fill="#a85c00" textAnchor="end" fontFamily="var(--mono)">{f.kind === 'groove' ? 'groove ' : ''}Ø{d.toFixed(2)}, {a.toFixed(0)}–{b.toFixed(0)}</text>}</g>;
          })}
          {L != null && zA > 0 && <>
            <rect x={X(zA - 2)} y={Y(R)} width={Math.max(X(zA) - X(zA - 2), 1)} height={2 * R * s} fill="#c06a00" fillOpacity=".12" />
            <line x1={X(zA)} y1={Y(R)} x2={X(zA)} y2={Y(-R)} stroke="#a85c00" strokeWidth="1.6" strokeDasharray="7 4" />
            <text x={Math.max(66, X(zA - 2) - 3)} y={Y(-R) - 4} fontSize="15" fill="#a85c00" textAnchor="end">part here</text>
          </>}
        </g>;
      })()}
      {/* R3 overlay: where the stud's thread runs to and where it parts off (an assist, like the job drawing) */}
      {wpLive && !g.lathe.tailLocked && Math.abs(wpLive.stockDia - 12.7) < 0.05 && wpLive.materialId.startsWith('steel') && (typeof g.flags.thStep === 'number' || sim?.thread?.tpi === 13) && (() => {
        const zT = wpLive.zEnd - 20, zP = wpLive.zEnd - 50, rO = 12.55 / 2;
        return <g pointerEvents="none">
          <line x1={X(wpLive.zEnd - 22)} y1={Y(rO)} x2={X(wpLive.zEnd)} y2={Y(rO)} stroke="#c06a00" strokeWidth="1.4" strokeDasharray="7 4" />
          <line x1={X(zT)} y1={Y(R)} x2={X(zT)} y2={Y(-R)} stroke="#c06a00" strokeWidth="1.6" strokeDasharray="4 3" />
          <text x={X(zT) + 3} y={Y(-R) - 4} fontSize="15" fill="#a85c00">thread ends</text>
          {zP > 0 && <>
            <rect x={X(zP - 2)} y={Y(R)} width={Math.max(X(zP) - X(zP - 2), 1)} height={2 * R * s} fill="#c06a00" fillOpacity=".12" />
            <line x1={X(zP)} y1={Y(R)} x2={X(zP)} y2={Y(-R)} stroke="#c06a00" strokeWidth="1.6" strokeDasharray="7 4" />
            <text x={X(zP - 2) - 3} y={Y(-R) - 4} fontSize="15" fill="#a85c00" textAnchor="end">part here</text>
          </>}
        </g>;
      })()}
      {/* measure marker */}
      {wpLive && ms >= 0 && ms <= wpLive.zEnd && <g>
        <line x1={X(wpLive.zEnd - ms)} y1={10} x2={X(wpLive.zEnd - ms)} y2={H - 10} stroke="#9a6a00" strokeDasharray="3 3" />
        <text x={Math.min(W - 60, X(wpLive.zEnd - ms) + 4)} y={H - 34} fontSize="15" fill="#855a00" fontFamily="var(--mono)">{ms.toFixed(1)}</text>
      </g>}
      {toolShape}
      {sim.tail.drill && sim.tail.tip < z1 + 5 && (() => {
        const r = sim.tail.drill.dia / 2, tip = sim.tail.tip;
        return <path d={`M${X(tip)},${Y(0)} L${X(tip + r * 0.6)},${Y(r)} L${X(tip + 80)},${Y(r)} L${X(tip + 80)},${Y(-r)} L${X(tip + r * 0.6)},${Y(-r)} Z`} fill="#4a4d52" fillOpacity=".7" stroke="#1b1d21" />;
      })()}
      {sim.tail.centre && sim.tail.tip < z1 + 5 && (() => {
        // live centre: the 60° point, then the bearing housing
        const tip = sim.tail.tip, rp = 6, lp = rp / Math.tan(Math.PI / 6), rh = 17, zh = tip + 14;
        return <path d={`M${X(tip)},${Y(0)} L${X(tip + lp)},${Y(rp)} L${X(zh)},${Y(rp)} L${X(zh)},${Y(rh)} L${X(zh + 60)},${Y(rh)} L${X(zh + 60)},${Y(-rh)} L${X(zh)},${Y(-rh)} L${X(zh)},${Y(-rp)} L${X(tip + lp)},${Y(-rp)} Z`}
          fill={sim.tail.centre.seated ? '#1f4e79' : '#4a4d52'} fillOpacity=".55" stroke="#1b1d21" />;
      })()}
      {sim.spindleOn && <text x={8} y={H - 10} fontSize="17" fontFamily="var(--mono)">⟳ {sim.rpm} rpm</text>}
      <text x={W - 8} y={H - 10} fontSize="17" textAnchor="end" fill="#4a4d52">{zoom === 'tool' ? 'ZOOM ON TOOL' : wpLive ? 'TAP TO MEASURE' : ''}</text>
      {!wpLive && <text x={W / 2 + 60} y={H / 2 - 14} fontSize="20" textAnchor="middle" fill="#4a4d52">Nothing in the chuck</text>}
      {wpLive && sim.rest && (() => {
        // the steady's finger, behind the work and just after the tool
        const z = tz + 2, i = Math.round((z + sim.rest.d / 2) / 0.05), rr = wpLive.outer.r[i] ?? 0, on = 2 * rr >= sim.rest.lo && 2 * rr <= sim.rest.hi, at = on ? rr : sim.rest.hi / 2 + 3;
        return <path d={`M${X(z)},${Y(-at)} H${X(z + sim.rest.d)} V${Y(-at - 40)} H${X(z)} Z`} fill={on ? '#b98545' : '#8b8f96'} fillOpacity=".75" stroke="#1b1d21" />;
      })()}
    </svg>
  );
}

function turnedPolylines(wp: Workpiece, X: (z: number) => number, Y: (r: number) => number) {
  const out: { d: string; chatter: boolean }[] = [];
  let cur: string[] = [], ch = false;
  const flush = () => { if (cur.length > 1) out.push({ d: 'M' + cur.join(' L'), chatter: ch }); cur = []; };
  const step = Math.max(1, Math.floor(wp.n / 700));
  for (let i = 0; i < wp.n; i += step) {
    const turned = solidAt(wp, i) && wp.outer.pass[i] > 0;
    const c = (wp.outer.flags[i] & FLAG_CHATTER) !== 0;
    if (!turned || (cur.length && c !== ch)) flush();
    if (turned) { ch = c; cur.push(`${X(zAt(i))},${Y(wp.outer.r[i])}`); }
  }
  flush();
  return out;
}

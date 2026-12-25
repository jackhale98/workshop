/** A tool ground from an HSS blank, seen from above, to its drawing: dashed, what the drawing wants; solid, how it is now. */
export function ToolSketch({ kind, p, now, edge = '#4a4d52' }: { kind: 'bit' | 'groover'; p: Record<string, number>; now?: number; edge?: string }) {
  const ink = '#1b1d21', S = 16;                        // 16 px to the mm
  if (kind === 'groover') {
    const shape = (w: number) => `M150,${20 + p.deep * S + 18} V${20 + p.deep * S} H${190 - (w * S) / 2} V20 H${190 + (w * S) / 2} V${20 + p.deep * S} H230 V${20 + p.deep * S + 18}`;
    const w = now ?? p.w, y = 20 + p.deep * S, h = y + 44;
    return (
      <svg className="sketch" viewBox={`0 0 380 ${h}`} role="img" aria-label={`Grooving tool: blade ${w.toFixed(2)} mm wide, ${p.deep} mm deep`} fontSize="14" fill={ink}>
        <path d={shape(w)} fill="#dfe3e8" stroke={ink} strokeWidth="2" /><line x1={190 - (w * S) / 2} x2={190 + (w * S) / 2} y1="20" y2="20" stroke={edge} strokeWidth="5" />
        {now != null && <path d={shape(p.w)} fill="none" stroke="#1f4e79" strokeWidth="1.6" strokeDasharray="5 3" />}
        <text x={240} y={16}>{p.w.toFixed(2)} wide</text><text x={240} y={20 + (p.deep * S) / 2 + 12}>{p.deep} deep</text>
        <line x1={190 + (p.w * S) / 2 + 3} x2={236} y1={20} y2={12} stroke={ink} strokeWidth=".7" />
      </svg>
    );
  }
  // the corner of the tool, very large: two edges and the radius between them
  const Z = 34, tip = (r: number) => { const R = Math.max(0.02, r) * Z; return `M40,150 V${20 + R} A${R},${R} 0 0 1 ${40 + R},20 H300 V150`; };
  const r = now ?? p.nose;
  return (
    <svg className="sketch" viewBox="0 0 380 172" role="img" aria-label={`Turning tool: nose radius ${r.toFixed(2)} mm, ${p.rake} degrees of rake`} fontSize="14" fill={ink}>
      <path d={tip(r)} fill="#dfe3e8" stroke={ink} strokeWidth="2" />
      <path d={`M40,${20 + Math.max(0.02, r) * Z} A${Math.max(0.02, r) * Z},${Math.max(0.02, r) * Z} 0 0 1 ${40 + Math.max(0.02, r) * Z},20`} fill="none" stroke={edge} strokeWidth="5" />
      {now != null && <path d={tip(p.nose)} fill="none" stroke="#1f4e79" strokeWidth="1.6" strokeDasharray="5 3" />}
      <text x="120" y="70">nose R{p.nose.toFixed(1)}</text><line x1={40 + p.nose * Z * 0.35} y1={20 + p.nose * Z * 0.35} x2="114" y2="64" stroke={ink} strokeWidth=".7" />
      {/* rake, on a section through the edge */}
      <g transform="translate(222 124)"><path d={`M0,0 L70,${70 * Math.tan((p.rake * Math.PI) / 180) * 0.5} V26 H8 Z`} fill="#fffdf8" stroke={ink} strokeWidth="1.4" /><line x1="0" x2="70" y1="0" y2="0" stroke={ink} strokeDasharray="4 3" strokeWidth=".8" /><text x="0" y="-8">rake {p.rake}°</text></g>
    </svg>
  );
}

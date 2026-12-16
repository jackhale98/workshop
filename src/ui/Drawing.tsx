import type { Feature, Job } from '../game/jobs';
import { CUSTOMERS, studOf, threadName } from '../game/jobs';
import { material } from '../content/materials';

const tolText = (f: { plus: number; minus: number }) =>
  f.plus === f.minus ? `±${f.plus}` : `+${f.plus} / −${f.minus}`;

/** Engineering drawing generated from the job's features (D9 / M3-15 lite), customer's units shown alongside. */
export function Drawing({ job }: { job: Pick<Job, 'title' | 'features' | 'materialId' | 'qty' | 'units'> & { customer?: Job['customer']; stock?: Job['stock'] } }) {
  const ink = '#1b1d21';
  const od = job.features.find((f) => f.kind === 'od') as Extract<Feature, { kind: 'od' | 'id' }> | undefined;
  const id = job.features.find((f) => f.kind === 'id') as Extract<Feature, { kind: 'od' | 'id' }> | undefined;
  const len = job.features.find((f) => f.kind === 'length') as Extract<Feature, { kind: 'length' }> | undefined;
  const ecc = job.features.find((f) => f.kind === 'ecc') as Extract<Feature, { kind: 'ecc' }> | undefined;
  const steps = job.features.filter((f): f is Extract<Feature, { kind: 'od' | 'id' }> => f.kind === 'od' && !!f.span);
  const tir = job.features.find((f) => f.kind === 'tir') as Extract<Feature, { kind: 'tir' }> | undefined;
  const thr = job.features.find((f) => f.kind === 'thread') as Extract<Feature, { kind: 'thread' }> | undefined;
  const ts = thr ? studOf(thr) : null;
  const L = len?.nominal ?? 20, D = job.stock ? job.stock.w : steps.length >= 2 ? Math.max(...steps.map((f) => f.nominal)) : od?.nominal ?? (ts ? ts.major[1] : 20), d = id?.nominal ?? 0;
  const scale = Math.min(300 / L, 150 / D);
  const x0 = 120, cy = 130, w = L * scale, h = D * scale, hb = d * scale;
  const inch = (mm: number) => (mm / 25.4).toFixed(4);
  return (
    <svg viewBox="0 0 560 300" style={{ width: '100%', background: '#fffdf8', border: '1px solid #1b1d21' }} role="img" aria-label={`Drawing: ${job.title}`}>
      <defs><marker id="ar" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,2 L10,5 L0,8 z" fill={ink} /></marker></defs>
      <line x1={x0 - 20} y1={cy} x2={x0 + w + 20} y2={cy} stroke={ink} strokeDasharray="14 3 2 3" strokeWidth=".8" />
      {steps.length < 2 && <rect x={x0} y={cy - h / 2} width={w} height={h} fill="none" stroke={ink} strokeWidth="2" />}
      {steps.length >= 2 && <>
        {/* a stepped part: each diameter over its span, the end at the right */}
        {steps.map((f, k) => {
          const [a0, a1] = f.span!; const hh = f.nominal * scale;
          return <g key={k}>
            <rect x={x0 + w - a1 * scale} y={cy - hh / 2} width={(a1 - a0) * scale} height={hh} fill="none" stroke={ink} strokeWidth="2" />
            <text x={x0 + w - ((a0 + a1) / 2) * scale} y={cy - hh / 2 - 8} fontSize="12" fontFamily="var(--mono)" textAnchor="middle">Ø{f.nominal.toFixed(2)} {tolText(f)}</text>
          </g>;
        })}
      </>}
      {d > 0 && <>
        <line x1={x0} y1={cy - hb / 2} x2={x0 + w} y2={cy - hb / 2} stroke={ink} strokeDasharray="5 3" />
        <line x1={x0} y1={cy + hb / 2} x2={x0 + w} y2={cy + hb / 2} stroke={ink} strokeDasharray="5 3" />
      </>}
      {/* OD dimension */}
      <line x1={x0 - 40} y1={cy - h / 2} x2={x0 - 40} y2={cy + h / 2} stroke={ink} markerStart="url(#ar)" markerEnd="url(#ar)" />
      <line x1={x0 - 46} y1={cy - h / 2} x2={x0 - 2} y2={cy - h / 2} stroke={ink} strokeWidth=".6" />
      <line x1={x0 - 46} y1={cy + h / 2} x2={x0 - 2} y2={cy + h / 2} stroke={ink} strokeWidth=".6" />
      <text x={x0 - 48} y={cy} fontSize="13" fontFamily="var(--mono)" textAnchor="end" transform={`rotate(-90 ${x0 - 48} ${cy})`} dy="-2">{job.stock ? '' : 'Ø'}{D.toFixed(2)} {steps.length >= 2 ? '' : od ? tolText(od) : ''}{job.stock ? ' (as sawn)' : ''}</text>
      {/* length */}
      <line x1={x0} y1={cy + h / 2 + 34} x2={x0 + w} y2={cy + h / 2 + 34} stroke={ink} markerStart="url(#ar)" markerEnd="url(#ar)" />
      <line x1={x0} y1={cy + h / 2 + 4} x2={x0} y2={cy + h / 2 + 40} stroke={ink} strokeWidth=".6" />
      <line x1={x0 + w} y1={cy + h / 2 + 4} x2={x0 + w} y2={cy + h / 2 + 40} stroke={ink} strokeWidth=".6" />
      <text x={x0 + w / 2} y={cy + h / 2 + 52} fontSize="13" fontFamily="var(--mono)" textAnchor="middle">{L.toFixed(2)} {len ? tolText(len) : ''}</text>
      {d > 0 && id && <>
        <line x1={x0 + w * 0.7} y1={cy - hb / 2} x2={x0 + w + 40} y2={cy - h / 2 - 26} stroke={ink} strokeWidth=".8" />
        <text x={x0 + w + 42} y={cy - h / 2 - 28} fontSize="13" fontFamily="var(--mono)">Ø{d.toFixed(2)} {tolText(id)} THRU</text>
      </>}
      {od?.raMax != null && <text x={x0 + w / 2} y={cy - h / 2 - 10} fontSize="12" textAnchor="middle">√Ra {od.raMax}</text>}
      {job.stock && <text x={x0} y={cy + h / 2 + 62} fontSize="11" fontFamily="var(--mono)">{job.stock.shape === 'flat' ? `PLAN VIEW · FROM ${(job.stock.w / 25.4).toFixed(0)} × ¼ in FLAT BAR, SAWN` : 'FROM 1 in SQUARE BAR, SAWN'}</text>}
      {/* milled: keyway (dashed slot on the crown), flat (a chord line), cross-hole (a circle on the centreline) */}
      {job.features.map((f, k) => {
        const X = (sv: number) => x0 + w - sv * scale;
        const top = cy - h / 2;
        if (f.kind === 'keyway') return <g key={`m${k}`}>
          <rect x={X(f.s1)} y={top} width={(f.s1 - f.s0) * scale} height={Math.max(3, f.depth * scale)} fill="none" stroke={ink} strokeDasharray="4 2" />
          <text x={X((f.s0 + f.s1) / 2)} y={top - 22} fontSize="12" fontFamily="var(--mono)" textAnchor="middle">KEYWAY {f.nominal} +{f.plus}/0 × {f.depth} DP, ⌯ {f.sym}</text>
        </g>;
        if (f.kind === 'flat') { const y = top + Math.max(2, (D - f.nominal) * scale); return <g key={`m${k}`}>
          <line x1={X(f.s1)} y1={y} x2={X(f.s0)} y2={y} stroke={ink} strokeWidth="1.6" />
          <text x={X((f.s0 + f.s1) / 2)} y={top - 22} fontSize="12" fontFamily="var(--mono)" textAnchor="middle">FLAT {f.nominal} {tolText(f)} A/F</text>
        </g>; }
        if (f.kind === 'flats') return <g key={`m${k}`}>
          {f.n === 4 && !job.stock && <rect x={X(f.s1)} y={cy - h * 0.34} width={(f.s1 - f.s0) * scale} height={h * 0.68} fill="none" stroke={ink} strokeWidth="1.2" />}
          {f.n === 6 && !job.stock && <><line x1={X(f.s1)} y1={cy - h * 0.2} x2={X(f.s0)} y2={cy - h * 0.2} stroke={ink} /><line x1={X(f.s1)} y1={cy + h * 0.2} x2={X(f.s0)} y2={cy + h * 0.2} stroke={ink} /></>}
          <text x={X((f.s0 + f.s1) / 2)} y={top - 22} fontSize="12" fontFamily="var(--mono)" textAnchor="middle">
            {f.n === 4 ? `□ ${f.nominal}${f.nominal2 ? ` × ${f.nominal2}` : ''}` : f.n === 6 ? `HEX ${f.nominal}` : `OCTAGON ${f.nominal}`} ±{f.plus} A/F{job.stock ? ', ALL FOUR FACES' : ''}, FACES TRUE TO {f.ang}°
          </text>
        </g>;
        if (f.kind === 'holes') return <g key={`m${k}`}>
          {f.pts.map(([su, sv], i) => <g key={i}>
            <circle cx={X(su)} cy={cy + sv * scale} r={Math.max(2.5, (f.dia / 2) * scale)} fill="none" stroke={ink} strokeWidth="1.4" />
            <line x1={X(su)} y1={cy - h / 2 - 4} x2={X(su)} y2={cy + h / 2 + 4} stroke={ink} strokeWidth=".6" strokeDasharray="6 2 2 2" />
            <text x={X(su)} y={cy + h / 2 + 18} fontSize="11" fontFamily="var(--mono)" textAnchor="middle">{su}</text>
          </g>)}
          <text x={x0 + w / 2} y={top - 22} fontSize="12" fontFamily="var(--mono)" textAnchor="middle">{f.pts.length} × Ø{f.dia} THRU ±{f.pos} (FROM THE END{f.pts.every((q) => q[1] === 0) ? ', ON THE CENTRELINE' : ''})</text>
        </g>;
        if (f.kind === 'xhole') return <g key={`m${k}`}>
          <circle cx={X(f.s)} cy={cy} r={Math.max(2.5, (f.dia / 2) * scale)} fill="none" stroke={ink} strokeWidth="1.4" />
          <line x1={X(f.s)} y1={cy - h / 2 - 6} x2={X(f.s)} y2={cy + h / 2 + 6} stroke={ink} strokeWidth=".6" strokeDasharray="6 2 2 2" />
          <text x={X(f.s)} y={top - 22} fontSize="12" fontFamily="var(--mono)" textAnchor="middle">Ø{f.dia} THRU, {f.s} ±{f.pos} FROM END</text>
        </g>;
        return null;
      })}
      {thr && ts && <>
        {/* the thread: minor diameter dashed over its length, from the right-hand end */}
        <line x1={x0 + w - ts.threadLen * scale} y1={cy - h / 2 + 1.4 * scale * 0.5} x2={x0 + w} y2={cy - h / 2 + 1.4 * scale * 0.5} stroke={ink} strokeDasharray="4 3" />
        <line x1={x0 + w - ts.threadLen * scale} y1={cy + h / 2 - 1.4 * scale * 0.5} x2={x0 + w} y2={cy + h / 2 - 1.4 * scale * 0.5} stroke={ink} strokeDasharray="4 3" />
        <line x1={x0 + w - (ts.threadLen / 2) * scale} y1={cy - h / 2} x2={Math.min(x0 + w + 30, 400)} y2={cy - h / 2 - 30} stroke={ink} strokeWidth=".8" />
        <text x={Math.min(x0 + w + 32, 402)} y={cy - h / 2 - 32} fontSize="13" fontFamily="var(--mono)">{threadName(thr)}{ts.metric ? '-6g' : '-2A'} × {ts.threadLen}{thr.lead ? `, lead ±${thr.lead.max}/${thr.lead.over}` : ''}</text>
      </>}
      {tir && <text x={x0} y={cy + h / 2 + 72} fontSize="13" fontFamily="var(--mono)">↗ {tir.label}: runout ≤ {tir.max.toFixed(2)} TIR</text>}
      {ecc && <text x={x0} y={cy + h / 2 + 72} fontSize="13" fontFamily="var(--mono)">⌖ {od?.label ?? 'Outside'} centre {ecc.nominal.toFixed(2)} ±{ecc.plus} from the bore’s axis</text>}
      {/* title block */}
      <g fontSize="11">
        <rect x="330" y="232" width="222" height="60" fill="none" stroke={ink} />
        <line x1="330" y1="252" x2="552" y2="252" stroke={ink} /><line x1="330" y1="272" x2="552" y2="272" stroke={ink} />
        <text x="336" y="246" fontWeight="700">{job.title.toUpperCase()}</text>
        <text x="336" y="266">{job.customer ? CUSTOMERS[job.customer].name : 'Shop tooling'}</text>
        <text x="336" y="286">{material(job.materialId).name} · QTY {job.qty} · mm · NTS</text>
      </g>
      {job.units === 'imperial' && od && (
        <text x="12" y="290" fontSize="11" fill="#4a4d52">Customer’s size: Ø{inch(D)} in = Ø{D.toFixed(3)} mm</text>
      )}
    </svg>
  );
}

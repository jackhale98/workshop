import type { Feature, Job } from '../game/jobs';
import { CUSTOMERS } from '../game/jobs';
import { material } from '../content/materials';

const tolText = (f: { plus: number; minus: number }) =>
  f.plus === f.minus ? `±${f.plus}` : `+${f.plus} / −${f.minus}`;

/** Engineering drawing generated from the job's features (D9 / M3-15 lite), customer's units shown alongside. */
export function Drawing({ job }: { job: Job }) {
  const ink = '#1b1d21';
  if (job.kind === 'bracket') {
    return (
      <svg viewBox="0 0 520 230" style={{ width: '100%', background: '#fffdf8', border: '1px solid #1b1d21' }} role="img" aria-label="Sketch of the gate-latch bracket">
        <text x="12" y="20" fontSize="12" fontWeight="700" letterSpacing="1">SKETCH — FROM BROKEN SAMPLE</text>
        <rect x="80" y="70" width="320" height="64" fill="none" stroke={ink} strokeWidth="2" />
        <circle cx="160" cy="102" r="13" fill="none" stroke={ink} strokeWidth="1.6" />
        <circle cx="320" cy="102" r="13" fill="none" stroke={ink} strokeWidth="1.6" />
        <line x1="160" y1="60" x2="160" y2="150" stroke={ink} strokeDasharray="10 3 2 3" />
        <line x1="320" y1="60" x2="320" y2="150" stroke={ink} strokeDasharray="10 3 2 3" />
        <line x1="160" y1="170" x2="320" y2="170" stroke={ink} markerStart="url(#a)" markerEnd="url(#a)" />
        <text x="240" y="186" textAnchor="middle" fontSize="13" fontFamily="var(--mono)">MATCH SAMPLE</text>
        <text x="240" y="60" textAnchor="middle" fontSize="12">2 × CLEARANCE HOLES FOR 5/16 BOLTS</text>
        <text x="410" y="106" fontSize="12">25 × 5 FLAT</text>
        <text x="12" y="218" fontSize="11" fill="#4a4d52">Judged by fit: both holes must drop over the gate bolts and the bracket must sit flat.</text>
        <defs><marker id="a" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,2 L10,5 L0,8 z" fill={ink} /></marker></defs>
      </svg>
    );
  }
  const od = job.features.find((f) => f.kind === 'od') as Extract<Feature, { kind: 'od' | 'id' }> | undefined;
  const id = job.features.find((f) => f.kind === 'id') as Extract<Feature, { kind: 'od' | 'id' }> | undefined;
  const len = job.features.find((f) => f.kind === 'length') as Extract<Feature, { kind: 'length' }> | undefined;
  const L = len?.nominal ?? 20, D = od?.nominal ?? 20, d = id?.nominal ?? 0;
  const scale = Math.min(300 / L, 150 / D);
  const x0 = 120, cy = 130, w = L * scale, h = D * scale, hb = d * scale;
  const inch = (mm: number) => (mm / 25.4).toFixed(4);
  return (
    <svg viewBox="0 0 560 300" style={{ width: '100%', background: '#fffdf8', border: '1px solid #1b1d21' }} role="img" aria-label={`Drawing: ${job.title}`}>
      <defs><marker id="ar" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,2 L10,5 L0,8 z" fill={ink} /></marker></defs>
      <line x1={x0 - 20} y1={cy} x2={x0 + w + 20} y2={cy} stroke={ink} strokeDasharray="14 3 2 3" strokeWidth=".8" />
      <rect x={x0} y={cy - h / 2} width={w} height={h} fill="none" stroke={ink} strokeWidth="2" />
      {d > 0 && <>
        <line x1={x0} y1={cy - hb / 2} x2={x0 + w} y2={cy - hb / 2} stroke={ink} strokeDasharray="5 3" />
        <line x1={x0} y1={cy + hb / 2} x2={x0 + w} y2={cy + hb / 2} stroke={ink} strokeDasharray="5 3" />
      </>}
      {/* OD dimension */}
      <line x1={x0 - 40} y1={cy - h / 2} x2={x0 - 40} y2={cy + h / 2} stroke={ink} markerStart="url(#ar)" markerEnd="url(#ar)" />
      <line x1={x0 - 46} y1={cy - h / 2} x2={x0 - 2} y2={cy - h / 2} stroke={ink} strokeWidth=".6" />
      <line x1={x0 - 46} y1={cy + h / 2} x2={x0 - 2} y2={cy + h / 2} stroke={ink} strokeWidth=".6" />
      <text x={x0 - 48} y={cy} fontSize="13" fontFamily="var(--mono)" textAnchor="end" transform={`rotate(-90 ${x0 - 48} ${cy})`} dy="-2">Ø{D.toFixed(2)} {od ? tolText(od) : ''}</text>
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
      {/* title block */}
      <g fontSize="11">
        <rect x="330" y="232" width="222" height="60" fill="none" stroke={ink} />
        <line x1="330" y1="252" x2="552" y2="252" stroke={ink} /><line x1="330" y1="272" x2="552" y2="272" stroke={ink} />
        <text x="336" y="246" fontWeight="700">{job.title.toUpperCase()}</text>
        <text x="336" y="266">{CUSTOMERS[job.customer].name}</text>
        <text x="336" y="286">{material(job.materialId).name} · QTY {job.qty} · mm · NTS</text>
      </g>
      {job.units === 'imperial' && od && (
        <text x="12" y="290" fontSize="11" fill="#4a4d52">Customer works in inches: Ø{inch(D)} in, length {inch(L)} in</text>
      )}
    </svg>
  );
}

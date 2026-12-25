import type { Feature, Job } from '../game/jobs';
import { CUSTOMERS, studOf, threadName } from '../game/jobs';
import { material } from '../content/materials';
import { useNarrow } from './Segments';

const INK = '#1b1d21', THIN = '#4a4d52';
const num = (v: number) => (Number.isInteger(v) ? `${v}` : v.toFixed(3).replace(/0+$/, ''));
const size = (v: number) => (Math.abs(v * 100 - Math.round(v * 100)) < 1e-6 ? v.toFixed(2) : v.toFixed(3));
const tolText = (f: { plus: number; minus: number }) =>
  f.plus === f.minus ? `±${num(f.plus)}` : `+${num(f.plus)} / −${num(f.minus)}`;

type Turned = Extract<Feature, { kind: 'od' | 'id' }>;
export type Drawable = Pick<Job, 'title' | 'features' | 'materialId' | 'qty' | 'units'> & { customer?: Job['customer']; stock?: Job['stock'] };

/** What a callout says, in words short enough for the margin of a drawing. */
function callout(f: Feature, job: Drawable, many: boolean): string {
  const name = f.label.replace(/\s*Ø\s*/, ' ').replace(/\s+/g, ' ').replace(/\s+([,)])/g, '$1').trim();
  const where = (a: number, b: number) => `${num(a)} to ${num(b)} from the end`;
  switch (f.kind) {
    case 'od': return `Ø${size(f.nominal)} ${tolText(f)} ${name.toLowerCase()}${many && f.span ? `, ${where(f.span[0], f.span[1])}` : ''}${f.raMax != null ? `, √Ra ${f.raMax}` : ''}`;
    case 'id': return `Ø${size(f.nominal)} ${tolText(f)} THRU, ${name.toLowerCase()}${f.raMax != null ? `, √Ra ${f.raMax}` : ''}`;
    case 'length': return `${size(f.nominal)} ${tolText(f)} long`;
    case 'groove': return `GROOVE ${num(f.w)} +${num(f.wPlus)}/0 wide, Ø${size(f.nominal)} ${tolText(f)} at the bottom, ${num(f.s)} ±${num(f.pos)} from the end`;
    case 'keyway': return `KEYWAY ${num(f.nominal)} ${f.plus === f.minus ? `±${num(f.plus)}` : `+${num(f.plus)}/−${num(f.minus)}`} × ${num(f.depth)} deep, central to ${num(f.sym)}, ${where(f.s0, f.s1)}`;
    case 'flat': return `FLAT ${num(f.nominal)} ${tolText(f)} across, ${where(f.s0, f.s1)}`;
    case 'flats': return `${f.n === 4 ? `SQUARE ${num(f.nominal)}${f.nominal2 ? ` × ${num(f.nominal2)}` : ''}` : f.n === 6 ? `HEX ${num(f.nominal)}` : `OCTAGON ${num(f.nominal)}`} ${tolText(f)} A/F${job.stock ? ', all four faces' : `, ${where(f.s0, f.s1)}`}, faces true to ${num(f.ang)}°`;
    case 'holes': return `${f.pts.length} × Ø${num(f.dia)} THRU, ±${num(f.pos)}, at ${f.pts.map((p) => num(p[0]) + (p[1] ? ` (${p[1] > 0 ? '+' : '−'}${num(Math.abs(p[1]))})` : '')).join(', ')} from the end${f.pts.every((p) => p[1] === 0) ? ', on the centreline' : ''}`;
    case 'xhole': return `Ø${num(f.dia)} THRU, across, ${num(f.s)} ±${num(f.pos)} from the end`;
    case 'thread': { const t = studOf(f); return `${threadName(f)}${t.metric ? '-6g' : '-2A'} × ${num(t.threadLen)} long${f.lead ? `, lead within ${num(f.lead.max)} in ${f.lead.over}` : ''}`; }
    case 'tir': return `↗ ${f.label}: runout ${num(f.max)} at most (TIR)`;
    case 'ecc': return `⌖ ${f.label}: ${size(f.nominal)} ${tolText(f)} off centre`;
  }
}

const wrap = (s: string, n: number) => {
  const out: string[] = []; let line = '';
  for (const w of s.split(' ')) { if (line && line.length + w.length + 1 > n) { out.push(line); line = w; } else line = line ? `${line} ${w}` : w; }
  return [...out, line];
};

/**
 * Engineering drawing generated from the job's features (D9 / M3-15 lite): the part to scale, each feature lettered,
 * and the letters read out underneath, so nothing overlaps however much there is to say.
 */
export function Drawing({ job }: { job: Drawable }) {
  const narrow = useNarrow();
  const W = narrow ? 380 : 560;
  const all = job.features;
  const ods = all.filter((f): f is Turned => f.kind === 'od'), id = all.find((f): f is Turned => f.kind === 'id');
  const L = (all.find((f) => f.kind === 'length') as { nominal: number } | undefined)?.nominal ?? 20;
  const thr = all.find((f) => f.kind === 'thread') as Extract<Feature, { kind: 'thread' }> | undefined, ts = thr ? studOf(thr) : null;
  const ecc = all.find((f) => f.kind === 'ecc') as Extract<Feature, { kind: 'ecc' }> | undefined;
  const flats = all.find((f) => f.kind === 'flats') as Extract<Feature, { kind: 'flats' }> | undefined;
  const key = all.find((f) => f.kind === 'keyway') as Extract<Feature, { kind: 'keyway' }> | undefined;
  const flat = all.find((f) => f.kind === 'flat') as Extract<Feature, { kind: 'flat' }> | undefined;

  // each outside diameter over its own stretch; what no feature mentions is left at the bar's size
  const segs = ods.map((f) => ({ f, a: f.span?.[0] ?? 0, b: f.span?.[1] ?? (f.s1 > 0.75 * L ? L : f.s1 + 1.5), d: f.nominal })).sort((p, q) => p.a - q.a);
  const widest = Math.max(0, ...segs.map((s) => s.d));
  const bar = job.stock ? job.stock.w : ecc ? Math.max(25.4, widest) : ts && !segs.length ? ts.major[1] : widest || 20;
  const body: { a: number; b: number; d: number; off: number; f?: Turned }[] = [];
  let at = 0;
  for (const s of segs) { if (s.a > at + 0.05) body.push({ a: at, b: s.a, d: bar, off: 0 }); body.push({ a: s.a, b: s.b, d: s.d, off: ecc && s.b < L ? ecc.nominal : 0, f: s.f }); at = Math.max(at, s.b); }
  if (at < L - 0.05) body.push({ a: at, b: L, d: job.stock || !segs.length || ecc ? bar : segs[segs.length - 1].d, off: 0 });
  const D = Math.max(...body.map((b) => b.d + 2 * b.off));

  const stepped = body.length > 1;
  const end = !!(flats || key || flat) && !job.stock;                // worth looking at end on
  const endW = end ? 84 : 0, x0 = stepped ? 18 : 58, room = W - x0 - 26 - endW;
  const scale = Math.min(room / L, 120 / D), w = L * scale, x1 = x0 + w;
  const top = 44, cy = top + (D * scale) / 2;
  const X = (s: number) => x1 - s * scale, H2 = (d: number) => (d * scale) / 2;
  const half = (D * scale) / 2, below = cy + half;

  // letters, in the order the drawing's read: the length goes on the dimension line
  // (one plain diameter goes beside the part, tolerance and all, if the part's drawn fat enough to take it)
  const beside = !stepped && 2 * half > 96;
  const lettered = all.filter((f) => f.kind !== 'length' && !(f.kind === 'od' && beside));
  const letter = new Map(lettered.map((f, i) => [f, String.fromCharCode(65 + i)]));
  const tag = (f: Feature, x: number, y: number, tx: number, ty: number) => (
    <g key={letter.get(f)}><line x1={x} y1={y} x2={tx} y2={ty} stroke={THIN} strokeWidth=".8" /><circle cx={x} cy={y} r="9.5" fill="#fffdf8" stroke={INK} /><text x={x} y={y + 4.5} fontSize="13" fontWeight="700" textAnchor="middle">{letter.get(f)}</text></g>
  );
  // letters along the top keep clear of each other
  const taken: number[] = [];
  const clear = (x: number) => { let v = Math.min(W - 14, Math.max(14, x)); for (let i = 0; i < 12 && taken.some((t) => Math.abs(t - v) < 22); i++) v = v + 22 > W - 14 ? 14 + (i * 22) % (W - 28) : v + 22; taken.push(v); return v; };
  const above = (f: Feature, s: number, y: number) => { const x = X(s); return tag(f, clear(x), 16, x, y); };

  const edges = stepped ? [...new Set(body.map((b) => b.b))].filter((b) => b < L - 0.05) : [];
  const dimY = below + (edges.length ? 44 : 24);
  const chars = Math.floor((W - 44) / (narrow ? 7 : 6.9));
  const lines = lettered.flatMap((f) => wrap(callout(f, job, stepped), chars).map((t, i) => ({ t, l: i ? '' : letter.get(f)! })));
  const extra = job.stock ? [job.stock.shape === 'flat' ? `Plan view. From ${(job.stock.w / 25.4).toFixed(0)} × ¼ in flat bar, sawn.` : 'From 1 in square bar, sawn.'] : ecc ? ['The rest stays at bar size.'] : [];
  const listY = dimY + 40, blockY = listY + (lines.length + extra.length) * 19 + 4, H = blockY + 46;
  const od = !stepped && ods[0];
  const hatch = `h${job.title.length}${Math.round(L * 10)}`;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', background: '#fffdf8', border: `1px solid ${INK}`, display: 'block' }} role="img" aria-label={`Drawing: ${job.title}`} fontSize="14" fill={INK}>
      <defs>
        <marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0,2 L10,5 L0,8 z" fill={INK} /></marker>
        <pattern id={hatch} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="7" stroke={INK} strokeWidth=".5" strokeOpacity=".25" /></pattern>
      </defs>
      {body.map((b, i) => <rect key={i} x={X(b.b)} y={cy - b.off * scale - H2(b.d)} width={(b.b - b.a) * scale} height={2 * H2(b.d)} fill={`url(#${hatch})`} stroke={INK} strokeWidth="2" />)}
      {ecc && body.filter((b) => b.off).map((b, i) => <line key={i} x1={X(b.b) - 4} x2={X(b.a) + 14} y1={cy - b.off * scale} y2={cy - b.off * scale} stroke={INK} strokeDasharray="10 3 2 3" strokeWidth=".8" />)}
      <line x1={x0 - 10} y1={cy} x2={x1 + 14} y2={cy} stroke={INK} strokeDasharray="14 3 2 3" strokeWidth=".8" />
      {id && [-1, 1].map((q) => <line key={q} x1={x0} x2={x1} y1={cy + q * H2(id.nominal)} y2={cy + q * H2(id.nominal)} stroke={INK} strokeDasharray="5 3" />)}
      {ts && [-1, 1].map((q) => <line key={q} x1={X(ts.threadLen)} x2={x1} y1={cy + q * (H2(ts.major[1]) - 0.7 * scale)} y2={cy + q * (H2(ts.major[1]) - 0.7 * scale)} stroke={INK} strokeDasharray="4 3" />)}

      {/* one plain diameter, dimensioned at the left */}
      {!stepped && (beside || !od) && <>
        {[-1, 1].map((q) => <line key={q} x1={26} x2={x0 - 3} y1={cy + q * half} y2={cy + q * half} stroke={INK} strokeWidth=".6" />)}
        <line x1={32} x2={32} y1={cy - half} y2={cy + half} stroke={INK} markerStart="url(#ar)" markerEnd="url(#ar)" />
      </>}
      {!stepped && (beside
        ? <text x={24} y={cy} fontFamily="var(--mono)" fontSize="13" textAnchor="middle" transform={`rotate(-90 24 ${cy})`}>{job.stock ? `${size(D)}, sawn` : `Ø${size(D)}${od ? ` ${tolText(od)}` : ''}`}</text>
        : !od && <text x={6} y={below + 18} fontFamily="var(--mono)" fontSize="13">{job.stock ? `${size(D)}, sawn` : `Ø${size(D)}`}</text>)}

      {/* lengths from the end, then the whole length */}
      {edges.map((s) => <g key={s}><line x1={X(s)} x2={X(s)} y1={below - 2} y2={below + 22} stroke={INK} strokeWidth=".6" /><line x1={X(s)} x2={x1} y1={below + 16} y2={below + 16} stroke={INK} strokeWidth=".6" />
        <text x={X(s) - 4} y={below + 20} fontFamily="var(--mono)" fontSize="13" textAnchor="end">{num(s)}</text></g>)}
      {[x0, x1].map((x) => <line key={x} x1={x} x2={x} y1={below + 4} y2={dimY + 6} stroke={INK} strokeWidth=".6" />)}
      <line x1={x0} x2={x1} y1={dimY} y2={dimY} stroke={INK} markerStart="url(#ar)" markerEnd="url(#ar)" />
      {(() => { const f = all.find((x) => x.kind === 'length') as { plus: number; minus: number } | undefined; const c = Math.max(70, Math.min(W - 70, x0 + w / 2)); return <text x={c} y={dimY + 17} fontFamily="var(--mono)" textAnchor="middle">{size(L)}{f ? ` ${tolText(f)}` : ''}</text>; })()}

      {/* the features themselves, each with its letter */}
      {all.map((f, i) => {
        const topAt = (s: number) => { const b = body.find((x) => s >= x.a && s <= x.b) ?? body[0]; return cy - b.off * scale - H2(b.d); };
        if (f.kind === 'od') return !beside ? above(f, (body.find((b) => b.f === f)!.a + body.find((b) => b.f === f)!.b) / 2, topAt((f.s0 + f.s1) / 2)) : null;
        if (f.kind === 'id') return above(f, 0.22 * L, cy - H2(f.nominal));
        if (f.kind === 'thread') return above(f, (ts?.threadLen ?? L) / 2, cy - H2(ts?.major[1] ?? D));
        if (f.kind === 'ecc') return above(f, f.s, cy - f.nominal * scale);
        if (f.kind === 'tir') return above(f, (f.s0 + f.s1) / 2 + 1.5, topAt((f.s0 + f.s1) / 2));
        if (f.kind === 'groove') { const d = 2 * H2(f.nominal), y = topAt(f.s + f.w / 2), wide = Math.max(2.5, f.w * scale), x = X(f.s) - wide; return <g key={i}>
          <rect x={x} y={y - 1.2} width={wide} height={(D * scale - d) / 2 + 1.2} fill="#fffdf8" stroke={INK} strokeWidth="1.4" /><rect x={x} y={cy + d / 2} width={wide} height={(D * scale - d) / 2 + 1.2} fill="#fffdf8" stroke={INK} strokeWidth="1.4" />{above(f, f.s + f.w / 2, y + 2)}</g>; }
        if (f.kind === 'keyway') return <g key={i}><rect x={X(f.s1)} y={cy - half} width={(f.s1 - f.s0) * scale} height={Math.max(4, f.depth * scale)} fill="none" stroke={INK} strokeDasharray="4 2" strokeWidth="1.4" />{above(f, (f.s0 + f.s1) / 2, cy - half)}</g>;
        if (f.kind === 'flat') { const y = cy - half + Math.max(3, (D - f.nominal) * scale); return <g key={i}><line x1={X(f.s1)} y1={y} x2={X(f.s0)} y2={y} stroke={INK} strokeWidth="1.8" /><line x1={X(f.s1)} x2={X(f.s1)} y1={cy - half} y2={y} stroke={INK} strokeWidth="1.8" />{above(f, (f.s0 + f.s1) / 2, y)}</g>; }
        if (f.kind === 'flats') { const across = f.n === 4 ? [0.34] : f.n === 6 ? [0.2] : [0.17, 0.4]; return <g key={i}>{!job.stock && <>{across.flatMap((k) => [-1, 1].map((q) => <line key={`${k}${q}`} x1={X(f.s1)} x2={X(f.s0)} y1={cy + q * 2 * half * k} y2={cy + q * 2 * half * k} stroke={INK} strokeWidth="1.2" />))}<line x1={X(f.s1)} x2={X(f.s1)} y1={cy - half} y2={cy + half} stroke={INK} strokeWidth="1.2" /></>}{above(f, (f.s0 + f.s1) / 2, cy - half)}</g>; }
        if (f.kind === 'holes') return <g key={i}>{f.pts.map(([su, sv], k) => <g key={k}><circle cx={X(su)} cy={cy + sv * scale} r={Math.max(3, (f.dia / 2) * scale)} fill="#fffdf8" stroke={INK} strokeWidth="1.4" /><line x1={X(su)} x2={X(su)} y1={cy - half - 4} y2={cy + half + 4} stroke={INK} strokeWidth=".6" strokeDasharray="6 2 2 2" /></g>)}{above(f, f.pts[0][0], cy + f.pts[0][1] * scale - Math.max(3, (f.dia / 2) * scale))}</g>;
        if (f.kind === 'xhole') return <g key={i}><circle cx={X(f.s)} cy={cy} r={Math.max(3, (f.dia / 2) * scale)} fill="#fffdf8" stroke={INK} strokeWidth="1.4" /><line x1={X(f.s)} x2={X(f.s)} y1={cy - half - 6} y2={cy + half + 6} stroke={INK} strokeWidth=".6" strokeDasharray="6 2 2 2" />{above(f, f.s, cy - Math.max(3, (f.dia / 2) * scale))}</g>;
        return null;
      })}
      {end && <EndView cx={W - 14 - 32} cy={cy} D={bar} flats={flats} keyway={key} flat={flat} />}

      {lines.map((l, i) => <g key={i}>{l.l && <text x={14} y={listY + i * 19} fontWeight="700" textAnchor="middle">{l.l}</text>}<text x={30} y={listY + i * 19}>{l.t}</text></g>)}
      {extra.map((t, i) => <text key={t} x={30} y={listY + (lines.length + i) * 19} fill={THIN}>{t}</text>)}
      {/* title block */}
      <line x1="0" x2={W} y1={blockY} y2={blockY} stroke={INK} />
      <text x="10" y={blockY + 18} fontWeight="700">{job.title}</text>
      <text x="10" y={blockY + 36} fontSize="13" fill={THIN}>{job.customer ? CUSTOMERS[job.customer].name : 'For the shop'} · {material(job.materialId).name} · {job.qty} off · mm</text>
      {job.units === 'imperial' && ods[0] && <text x={W - 10} y={blockY + 18} fontSize="13" fill={THIN} textAnchor="end">asked for Ø{(ods[0].nominal / 25.4).toFixed(4)} in</text>}
    </svg>
  );
}

/** The part seen from its end: what a flat, a keyway or a hex looks like. */
function EndView({ cx, cy, D, flats, keyway, flat }: { cx: number; cy: number; D: number; flats?: Extract<Feature, { kind: 'flats' }>; keyway?: Extract<Feature, { kind: 'keyway' }>; flat?: Extract<Feature, { kind: 'flat' }> }) {
  const k = 60 / D, R = 30;
  const poly = flats && Array.from({ length: flats.n }, (_, i) => { const a = (2 * Math.PI * (i + 0.5)) / flats.n, r = Math.min(R, (flats.nominal * k) / 2 / Math.cos(Math.PI / flats.n)); return `${cx + r * Math.sin(a)},${cy - r * Math.cos(a)}`; }).join(' ');
  const h = flat ? R - (D - flat.nominal) * k : 0, half = flat ? Math.sqrt(Math.max(0, R * R - h * h)) : 0;
  return (
    <g fill="none" stroke={INK}>
      <circle cx={cx} cy={cy} r={R} strokeWidth={flats ? 1 : 2} />
      {poly && <polygon points={poly} strokeWidth="2" />}
      {flat && <line x1={cx - half} x2={cx + half} y1={cy - h} y2={cy - h} strokeWidth="2" />}
      {keyway && <path d={`M${cx - (keyway.nominal * k) / 2},${cy - R - 1} V${cy - R + keyway.depth * k} H${cx + (keyway.nominal * k) / 2} V${cy - R - 1}`} strokeWidth="2" fill="#fffdf8" />}
      <text x={cx} y={cy + R + 16} fontSize="12" textAnchor="middle" fill={THIN} stroke="none">end on</text>
    </g>
  );
}

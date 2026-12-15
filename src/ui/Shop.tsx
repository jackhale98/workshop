import { act, setUI, useGame } from '../app/store';
import type { GameState } from '../game/state';
import { CUSTOMERS } from '../game/jobs';

const active = (g: GameState) => g.jobs.filter((j) => j.status === 'active').length;

function objective(g: GameState): string {
  const pin = g.jobs.find((j) => j.key === 'hingepin');
  if (pin?.status === 'offered') return 'Mrs. Okafor needs a new gate hinge pin. Open Jobs and look at her drawing.';
  if (g.lathe.seized) return 'The Southfield is seized. Lathe → Restore → free it, then you can turn her pin.';
  if (pin?.status === 'active') return 'Turn the pin: Ø14.85–15.00 mm, 50 mm long. Chuck the steel bar, touch off, wind in, take passes, measure, part off.';
  if (!g.flags.nutNote) return 'Take a cut and measure it, then check the cross-slide for lost motion (Restore).';
  const sp = g.jobs.find((j) => j.key === 'spacers');
  if (sp?.status === 'active') {
    if (!g.stock.some((s) => s.materialId === 'al-6061') && !(g.lathe.sim?.wp?.materialId === 'al-6061')) return 'Four aluminium spacers: buy a 1 in aluminium bar (Market).';
    if (!g.carriageStop.made || !g.barStop.made) return 'Four identical spacers: make a carriage stop and a bar stop first (Lathe → Restore). Then you measure once, not four times.';
    return 'Spacer routine: pull the bar to the bar stop, turn Ø19, drill 13/32, part off with the carriage against the stop. Repeat.';
  }
  if (!g.lathe.nutInstalled) return g.hasTap
    ? 'Make a new cross-slide nut from the bronze slug: Ø3/4 in body, 1 in long, bore 10.3–10.6 mm, tap it, install it (Lathe → Restore → R1).'
    : 'The cross-slide nut needs a 1/2-10 Acme tap (Market, 40 ¤). Then turn the nut from the bronze slug: Lathe → Restore → R1.';
  const ecc = g.jobs.find((j) => j.key === 'eccentric');
  const bush = g.jobs.find((j) => j.key === 'bushing');
  if (bush?.status === 'active' && !g.instruments.includes('mic-0-1')) return 'Lindqvist’s bushing is ±0.01 mm — calipers can’t tell you that. A 0–1 in micrometer is in the Market.';
  if (!g.lathe.tailLocked) return 'Next restoration: a new tailstock clamp stud — your first single-point thread. Lathe → Restore → R3 (there’s a guide).';
  if (ecc && ecc.status !== 'delivered') {
    if (!g.hasFourJaw) return `Lindqvist’s oil-pump eccentric needs a four-jaw chuck (Market, 120 ¤)${g.instruments.includes('dial-ind') ? '' : ' and the 0–10 mm dial indicator (35 ¤) to set the throw'}.`;
    if (ecc.status === 'offered') return 'The four-jaw is in. Take on Lindqvist’s eccentric (Jobs): bore it in the three-jaw, then throw it 2 mm in the four-jaw.';
    return 'The eccentric: face, drill and bore Ø10 in the three-jaw, part off 16 long; four-jaw with the flange in the jaws, a swing of 4.00 on the indicator, turn the Ø18 boss.';
  }
  const axle = g.jobs.find((j) => j.key === 'axle');
  if (axle?.status === 'active') {
    if (!g.lathe.tailAligned) return 'The axle has to be parallel to 0.03 over 150 mm, so the end needs the tailstock centre — and the tailstock lined up first (Lathe → Restore → R4: test cut, measure both ends, set it over).';
    return 'The axle: centre drill the 5/8 in bar, pull it out about 170, bring the centre up, turn Ø12 end to end, back the centre off and part off at 150.';
  }
  const metric = g.lathe.sim?.cond.metricTrain;
  const mb = g.jobs.find((j) => j.key === 'mbolt'), fs = g.jobs.find((j) => j.key === 'feedscrew');
  if (fs?.status === 'active') return 'The feed screw: ½ in bar 170 out with the tailstock centre in, turned to Ø11.9, then 110 mm of M12 × 1.75. Half-nut closed the whole time — run back in reverse. The lead has to be within 0.02 in 100: only the true 127 will do it.';
  if (g.flags.metricStory && !metric) {
    const p = g.gear;
    if (!p) return 'Lindqvist’s Benelli is all metric. To cut metric you need a conversion gear: Lathe → Restore → Project.';
    if (!p.plate || p.plate.rings.some((r) => r.angles.length < r.n)) return 'The dividing plate first (Lathe → Gear): an aluminium disc, the threading gears on 40 TPI, five holes by hand off the leadscrew dial, then carry on round.';
    if (!p.cutter?.ready) return 'Grind the fly cutter to the template (Lathe → Gear).';
    if (!p.gears.length && !p.cutting) return `Turn a blank on the lathe (Ø${(p.route === '127' ? 163.83 : 62.23).toFixed(2)}, ⅝ bore, ½ in wide), buy the vertical slide, then set up to cut the teeth (Lathe → Gear).`;
    if (p.cutting) return 'Cut the first three teeth by hand: touch on, zero, in the whole depth, a pass on the vertical slide, next hole. Then carry on round.';
    return 'Mesh the new gear by hand and put it on the banjo (Lathe → Gear).';
  }
  if (mb?.status === 'active' && metric) return 'The M10 stud: metric 1.5 on the gear chart (Setup), close the half-nut once and leave it; at the end of each pass stop, wind out, run back in reverse.';
  const adj = g.jobs.find((j) => j.key === 'adjuster');
  if (adj?.status === 'active') return 'The adjuster stud: ½ in bar, gears on 20 TPI (an even thread: any line on the dial picks it up), the 60° tool, top slide at 29½°. Thread 20 from the end and try the customer’s nut (Measure → nut), then part off at 40.';
  const shaft = g.jobs.find((j) => j.key === 'shaft');
  if (shaft?.status === 'active') return 'The magneto shaft: cut a 120 mm blank, face and centre drill both ends in the chuck, then put it between centres (Setup → Centres). Journal and body with the dog on one end; turn it round for the other journal.';
  if (active(g) === 0) return 'Nothing on the bench. Take a job from the board, or end the day for new offers.';
  return 'Take on work, improve the machine, and fill the tooling ledger.';
}

export function Shop() {
  const g = useGame();
  const active = g.jobs.filter((j) => j.status === 'active');
  const lathe = !g.lathe.owned ? 'empty' : g.lathe.seized ? 'seized' : 'running';
  return (
    <div className="stack">
      <div className="panel">
        <header><h2>Next</h2></header>
        <div className="body"><p style={{ margin: 0, fontSize: 16 }}>{objective(g)}</p></div>
      </div>

      <div className="panel diorama">
        <header><h2>The shop</h2><span className="grow" /><span className="small muted">tap a station</span></header>
        <Diorama lathe={lathe} stop={g.carriageStop.made} nut={g.lathe.nutInstalled} />
      </div>

      <div className="grid2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))' }}>
        <div className="panel">
          <header><h2>Notes</h2></header>
          <div className="body">
            {g.notes.length === 0 && <p className="muted">Nothing yet.</p>}
            {g.notes.slice(0, 8).map((n) => (
              <div key={n.id} className="list-item">
                <div className="grow">
                  <div className={n.read ? '' : 'unread'}>{n.from}</div>
                  <div className="small muted" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{n.text}</div>
                </div>
                <button className="btn sm" onClick={() => { act((d) => { const x = d.notes.find((y) => y.id === n.id); if (x) x.read = true; }); setUI({ modal: { kind: 'note', id: n.id } }); }}>Read</button>
              </div>
            ))}
          </div>
        </div>
        <div className="panel">
          <header><h2>On the board</h2></header>
          <div className="body">
            {active.length === 0 && <p className="muted">No active jobs.</p>}
            {active.map((j) => (
              <div key={j.id} className="list-item">
                <div className="grow"><div><b>{j.title}</b></div><div className="small muted">{CUSTOMERS[j.customer].name} · due day {j.deadlineDay}</div></div>
                <button className="btn sm" onClick={() => setUI({ modal: { kind: 'job', jobId: j.id } })}>Open</button>
              </div>
            ))}
            <h3 className="label">Shop log</h3>
            {g.log.slice(0, 5).map((l, i) => <div key={i} className="small"><span className="mono muted">D{l.day}</span> {l.text}</div>)}
          </div>
        </div>
      </div>
    </div>
  );
}

function Hot({ x, y, w, h, label, onClick, children }: { x: number; y: number; w: number; h: number; label: string; onClick: () => void; children?: React.ReactNode }) {
  return (
    <g className="hot" role="button" tabIndex={0} aria-label={label} onClick={onClick} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onClick(); }}>
      <rect x={x} y={y} width={w} height={h} fill="transparent" stroke="#1b1d2122" strokeDasharray="4 3" />
      {children}
      <text x={x + 6} y={y + h - 6} fontSize="11" fontFamily="var(--sans)" fontWeight="700" letterSpacing="1.5">{label.toUpperCase()}</text>
    </g>
  );
}

/** Line-art elevation of the shop wall (precise stylisation, D22). Grows as machines are acquired. */
function Diorama({ lathe, stop, nut }: { lathe: 'empty' | 'seized' | 'running'; stop: boolean; nut: boolean }) {
  const ink = '#1b1d21', s = { fill: 'none', stroke: ink, strokeWidth: 1.6 } as const;
  return (
    <svg viewBox="0 0 900 330" role="img" aria-label="Workshop diorama">
      <line x1="0" y1="300" x2="900" y2="300" stroke={ink} strokeWidth="2.5" />
      {/* window */}
      <rect x="380" y="30" width="120" height="80" {...s} /><line x1="440" y1="30" x2="440" y2="110" {...s} /><line x1="380" y1="70" x2="500" y2="70" {...s} />
      {/* binder shelf */}
      <Hot x={20} y={30} w={150} h={80} label="Binder" onClick={() => setUI({ screen: 'binder' })}>
        <line x1="30" y1="90" x2="160" y2="90" {...s} />
        <rect x="40" y="50" width="16" height="40" {...s} fill="#1f4e79" fillOpacity=".15" /><rect x="58" y="54" width="12" height="36" {...s} /><rect x="72" y="46" width="22" height="44" {...s} fill="#1f4e79" fillOpacity=".35" />
      </Hot>
      {/* bench with vise, drill press and grinder */}
      <Hot x={20} y={120} w={330} h={180} label="Bench · grinder" onClick={() => setUI({ screen: 'lathe', latheTab: 'restore' })}>
        <rect x="30" y="200" width="310" height="14" {...s} />
        <line x1="45" y1="214" x2="45" y2="290" {...s} /><line x1="325" y1="214" x2="325" y2="290" {...s} />
        <rect x="45" y="182" width="40" height="18" {...s} /><rect x="50" y="170" width="30" height="12" {...s} />
        {/* drill press */}
        <rect x="150" y="186" width="60" height="14" {...s} /><rect x="172" y="125" width="10" height="62" {...s} />
        <rect x="160" y="128" width="50" height="22" {...s} /><line x1="196" y1="150" x2="196" y2="165" {...s} /><line x1="210" y1="140" x2="232" y2="150" {...s} />
        <rect x="185" y="168" width="22" height="6" {...s} />
        {/* grinder */}
        <circle cx="270" cy="182" r="14" {...s} /><circle cx="306" cy="182" r="14" {...s} /><rect x="276" y="176" width="24" height="16" {...s} />
      </Hot>
      {/* offcut rack */}
      <g>
        <line x1="360" y1="300" x2="360" y2="160" {...s} /><line x1="372" y1="300" x2="372" y2="160" {...s} />
        <line x1="356" y1="190" x2="376" y2="190" {...s} /><line x1="356" y1="230" x2="376" y2="230" {...s} />
        <text x="352" y="152" fontSize="10" letterSpacing="1">OFFCUTS</text>
      </g>
      {/* lathe */}
      <Hot x={420} y={120} w={460} h={180} label={lathe === 'empty' ? 'Space for a lathe' : lathe === 'seized' ? 'Southfield 9" · seized' : 'Southfield 9"'} onClick={() => setUI({ screen: lathe === 'empty' ? 'market' : 'lathe' })}>
        {lathe === 'empty' ? (
          <g stroke={ink} strokeDasharray="6 5" fill="none"><rect x="470" y="190" width="380" height="24" /><rect x="470" y="140" width="80" height="50" /></g>
        ) : (
          <g>
            <rect x="460" y="232" width="24" height="60" {...s} /><rect x="806" y="232" width="24" height="60" {...s} />
            <rect x="450" y="214" width="390" height="18" {...s} />
            <rect x="460" y="150" width="90" height="64" {...s} fill={lathe === 'seized' ? '#9a6a00' : 'none'} fillOpacity=".12" />
            <rect x="550" y="168" width="14" height="30" {...s} /><line x1="564" y1="183" x2="640" y2="183" stroke={ink} strokeWidth="5" />
            <rect x="640" y="190" width="70" height="24" {...s} /><rect x="660" y="176" width="26" height="14" {...s} fill={nut ? '#2f6b3a' : 'none'} fillOpacity=".25" />
            <rect x="760" y="174" width="60" height="40" {...s} /><line x1="740" y1="186" x2="760" y2="186" {...s} />
            {stop && <rect x="610" y="206" width="10" height="10" fill="#1f4e79" stroke={ink} />}
            {lathe === 'seized' && <text x="470" y="140" fontSize="12" fill="#9a6a00" fontWeight="700">SEIZED — RUST ON THE WAYS</text>}
          </g>
        )}
      </Hot>
      <Hot x={560} y={30} w={140} h={80} label="Job board" onClick={() => setUI({ screen: 'jobs' })}>
        <rect x="570" y="40" width="120" height="50" {...s} /><rect x="580" y="48" width="30" height="24" {...s} /><rect x="618" y="46" width="30" height="20" {...s} /><rect x="654" y="50" width="28" height="26" {...s} />
      </Hot>
      <Hot x={720} y={30} w={160} h={80} label="Classifieds" onClick={() => setUI({ screen: 'market' })}>
        <rect x="730" y="40" width="140" height="44" {...s} /><line x1="740" y1="52" x2="860" y2="52" {...s} /><line x1="740" y1="62" x2="830" y2="62" {...s} /><line x1="740" y1="72" x2="850" y2="72" {...s} />
      </Hot>
    </svg>
  );
}

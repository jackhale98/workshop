import type { ReactNode } from 'react';
import { setUI, type Screen } from '../app/store';
import type { GameState } from '../game/state';
import type { DesignKind } from '../game/design';
import { TOOLING, TOOLING_IDS, dividingSigma } from '../game/tooling';
import { MILL_COMPONENTS } from '../game/mill';
import { presetSection } from './Segments';

const INK = '#1b1d21', SOFT = '#efe9dc', MUTE = '#6b6f76', RED = '#b23a2a', GOOD = '#2f6b3a';

/** A station: everything inside is one big tap target, with its label under it. */
function Station({ x, y, w, h, label, sub, to, section, tab, children, alert }: {
  x: number; y: number; w: number; h: number; label: string; sub?: string; to: Screen; section?: [string, string]; /** the lathe's tab */ tab?: 'restore'; children: ReactNode; alert?: number;
}) {
  const go = () => { if (section) presetSection(section[0], section[1]); setUI({ screen: to, ...(tab && to === 'lathe' ? { latheTab: tab } : {}) }); };
  return (
    <g className="station" role="button" tabIndex={0} aria-label={`${label}${sub ? ` — ${sub}` : ''}`} data-coach={`floor:${to}`}
      onClick={go} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } }}>
      <rect className="hit" x={x} y={y} width={w} height={h} rx="4" />
      {children}
      <text x={x + 6} y={y + h - 8} className={w < 120 ? 'st-label narrow' : 'st-label'}>{label}</text>
      {/* the count goes beside the label when there's room, otherwise in the top corner */}
      {sub && (w >= 180
        ? <text x={x + w - 6} y={y + h - 8} className="st-sub" textAnchor="end">{sub}</text>
        : <text x={x + 6} y={y + 15} className="st-sub">{sub}</text>)}
      {!!alert && <g><circle cx={x + w - 12} cy={y + 12} r="10" fill={RED} /><text x={x + w - 12} y={y + 16.5} className="st-badge" textAnchor="middle">{alert}</text></g>}
    </g>
  );
}

const own = (g: GameState) => (g.designs ?? []).filter((d) => d.status === 'made');
const TOOL_SHAPE: Record<DesignKind, (x: number, y: number) => ReactNode> = {
  bit: (x, y) => <path d={`M${x - 3} ${y + 8} V${y - 5} L${x + 3} ${y - 9} V${y + 8} Z`} />,
  groover: (x, y) => <path d={`M${x - 3.5} ${y + 8} V${y - 3} H${x - 1} V${y - 9} H${x + 1} V${y - 3} H${x + 3.5} V${y + 8} Z`} />,
  bar: (x, y) => <path d={`M${x - 3} ${y + 8} V${y} H${x - 1.5} V${y - 9} H${x + 1.5} V${y} H${x + 3} V${y + 8} Z`} />,
  rest: (x, y) => <path d={`M${x - 5} ${y + 8} V${y + 3} H${x - 1.5} V${y - 9} H${x + 1.5} V${y + 3} H${x + 5} V${y + 8} Z`} />,
  mandrel: (x, y) => <path d={`M${x - 2.5} ${y + 8} L${x - 2} ${y - 9} H${x + 2} L${x + 2.5} ${y + 8} Z`} />,
  block: (x, y) => <path d={`M${x - 5} ${y + 6} V${y - 6} H${x + 5} V${y - 1} H${x} V${y + 2} H${x + 5} V${y + 6} Z`} />,
};

/** The tooling board: each item's outline painted on the board, the item hanging there once it's made. */
function ShadowBoard({ g, x, y }: { g: GameState; x: number; y: number }) {
  return (
    <g>
      <rect x={x} y={y} width={170} height={58} fill="#f6f1e4" stroke={INK} />
      {TOOLING_IDS.map((id, k) => {
        const made = g.tooling?.[id]?.made;
        const cx = x + 10 + k * 13.6, cy = y + 19;
        const shape = id === 'mandrel' || id === 'dh-spindle' ? <rect x={cx - 2.5} y={cy - 14} width="5" height="28" /> :
          id === 'lathe-gib' ? <rect x={cx - 3} y={cy - 15} width="6" height="30" /> :
            id === 'table-nut' || id === 'carriage-stop' ? <rect x={cx - 7} y={cy - 7} width="14" height="14" /> :
              id === 'dh-body' ? <rect x={cx - 8} y={cy - 8} width="16" height="16" /> :
                id === 'edge-finder' ? <path d={`M${cx} ${cy - 14} V${cy + 10} M${cx - 3} ${cy + 10} H${cx + 3} V${cy + 15} H${cx - 3} Z`} /> :
                  <path d={`M${cx - 2} ${cy - 14} H${cx + 2} V${cy + 14} H${cx - 2} Z M${cx - 6} ${cy - 14} H${cx + 6}`} />;
        return <g key={id} fill={made ? '#c9d8e6' : 'none'} stroke={made ? '#1f4e79' : MUTE} strokeWidth="1.2" strokeDasharray={made ? '' : '2.5 2'}><title>{TOOLING[id].name}{made ? '' : ' (not made yet)'}</title><g transform={`translate(${cx} ${cy}) scale(.8) translate(${-cx} ${-cy})`}>{shape}</g></g>;
      })}
      {/* below them, the ones of your own */}
      {own(g).slice(0, 11).map((d, k) => { const cx = x + 13 + k * 14.5, cy = y + 45; return <g key={d.id} fill="#1f4e79" stroke="#1f4e79" strokeWidth="1"><title>{d.name}</title>{TOOL_SHAPE[d.kind](cx, cy)}</g>; })}
      {!own(g).length && <text x={x + 85} y={y + 48} className="st-tiny" textAnchor="middle" fill={MUTE}>room for your own</text>}
    </g>
  );
}

const MADE = '#1f4e79', MADE_IN = '#c9d8e6';
/**
 * The lathe from above. It's drawn in pencil as it came; whatever you've made for it is inked in blue where it goes, so
 * the drawing turns from the maker's into yours.
 */
function LathePlan({ g, spinning }: { g: GameState; spinning: boolean }) {
  const L = g.lathe, t = g.tooling, sim = L.sim, seized = L.seized;
  const own = (id: keyof GameState['tooling']) => !!t?.[id]?.made;
  const ink = (made: boolean) => (made ? { stroke: MADE, fill: MADE_IN, strokeWidth: 1.8 } : { stroke: INK, fill: '#fffdf8', strokeWidth: 1 });
  const train = sim?.cond.metricTrain, parts: [boolean | undefined, string][] = [
    [L.nutInstalled, 'cross-slide nut'], [own('lathe-gib'), 'gib'], [L.tailLocked, 'clamp stud'], [own('big-dial'), 'big dial'], [own('soft-jaws'), 'soft jaws'],
    [!!sim?.block, 'tool block'], [!!sim?.rest, 'steady'], [own('carriage-stop'), 'carriage stop'], [own('bar-stop'), 'bar stop'], [!!train, 'conversion gear'],
  ];
  const mine = parts.filter(([m]) => m).map(([, n]) => n);
  return (
    <g stroke={INK} strokeWidth="1.2" strokeLinejoin="round">
      {mine.length > 0 && <title>{`You made its ${mine.join(', ')}.`}</title>}
      {/* the bed and its two ways */}
      <rect x={24} y={166} width={242} height={30} fill={SOFT} /><path d="M88 173 H264 M88 189 H264" strokeWidth=".7" />
      {/* headstock: the box, the belt cone, the bearing caps; the change gears off its end */}
      <rect x={30} y={142} width={62} height={56} fill={seized ? 'url(#rust)' : SOFT} />
      <path d="M44 148 H52 V192 H44 Z M54 152 H61 V188 H54 Z M63 156 H70 V184 H63 Z" fill="#fffdf8" strokeWidth=".8" />
      <g {...ink(!!L.bearingsAdjusted)}><rect x={34} y={162} width={7} height={16} /><rect x={82} y={162} width={7} height={16} /></g>
      <g {...ink(!!train)}><circle cx={22} cy={186} r={train ? 9 : 6} strokeDasharray={train ? '2 1.4' : ''} />{train && <circle cx={22} cy={186} r={2} fill={MADE} />}</g>
      {own('bar-stop') && <g {...ink(true)}><rect x={16} y={167} width={14} height={5} /></g>}
      {/* chuck, side on to us, and its jaws */}
      <rect x={92} y={148} width={12} height={44} fill="#fffdf8" />
      <g {...ink(own('soft-jaws'))}><rect x={104} y={153} width={9} height={9} /><rect x={104} y={178} width={9} height={9} /></g>
      {/* carriage: the saddle, the cross-slide on it, the nut and gib under it, the post on top, the dial at the front */}
      <path d="M138 160 H196 V172 H188 V190 H196 V202 H138 V190 H146 V172 H138 Z" fill={SOFT} />
      <rect x={152} y={138} width={30} height={64} fill="#fffdf8" />
      <g {...ink(own('lathe-gib'))}><rect x={152} y={142} width={4} height={56} /></g>
      <path d="M167 140 V206" strokeDasharray="3 2" strokeWidth=".8" />
      <g {...ink(L.nutInstalled)}><rect x={162} y={186} width={10} height={9} /></g>
      {g.mills?.vslide ? <rect x={150} y={136} width={34} height={24} fill="#fffdf8" strokeWidth="1.4" /> : <g {...ink(!!sim?.block)}><rect x={158} y={160} width={18} height={16} /><path d="M158 168 H146" stroke={INK} strokeWidth="2.4" /></g>}
      <g {...ink(own('big-dial'))}><ellipse cx={167} cy={209} rx={own('big-dial') ? 13 : 8} ry={3.6} /></g>
      {sim?.rest && <g {...ink(true)}><path d="M140 158 V148 H146 V158" /></g>}
      {own('carriage-stop') && <g {...ink(true)}><rect x={118} y={186} width={11} height={13} /></g>}
      {/* tailstock, with its clamp stud and the centre */}
      <rect x={222} y={152} width={34} height={40} fill={SOFT} /><path d="M222 167 H208 L202 170 L208 173 H222 Z" fill="#fffdf8" />
      <g {...ink(!!L.tailLocked)}><path d="M239 176 l6 3.5 v7 l-6 3.5 l-6 -3.5 v-7 Z" /></g>
      {spinning && <path d="M88 140 a20 20 0 0 1 28 0" fill="none" stroke={GOOD} strokeWidth="2" strokeDasharray="4 3" />}
      {mine.length > 0 && <text x={30} y={134} className="st-tiny" style={{ fill: MADE }} stroke="none">blue: made here</text>}
    </g>
  );
}

export function ShopFloor({ g, unread }: { g: GameState; unread: number }) {
  const lathe = !g.lathe.owned ? 'empty' : g.lathe.seized ? 'seized' : 'running';
  const spinning = !!g.lathe.sim?.spindleOn;
  const made = TOOLING_IDS.filter((id) => g.tooling?.[id]?.made).length;
  const active = g.jobs.filter((j) => j.status === 'active').length, offers = g.jobs.filter((j) => j.status === 'offered').length;
  const mRestored = g.mill ? MILL_COMPONENTS.filter((c) => c.done(g)).length : 0;
  const stock = g.stock.slice(0, 9);
  return (
    <svg className="shopfloor" viewBox="0 0 400 560" role="img" aria-label="The shop, from above">
      <defs>
        <pattern id="rust" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke={RED} strokeWidth="1.2" opacity=".55" /></pattern>
        <pattern id="floor" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0 H0 V40" fill="none" stroke="#1b1d2112" /></pattern>
      </defs>
      {/* the room: walls, a window on the top wall, the door bottom left */}
      <rect x="6" y="6" width="388" height="548" fill="url(#floor)" stroke={INK} strokeWidth="6" />
      <path d="M150 6 H250" stroke="#fffdf8" strokeWidth="6" /><path d="M150 4 H250 M150 8 H250" stroke={INK} strokeWidth="1" />
      <path d="M22 554 H92" stroke="#fffdf8" strokeWidth="7" />
      <path d="M22 554 A70 70 0 0 1 92 484" fill="none" stroke={MUTE} strokeDasharray="3 3" />

      <Station x={14} y={14} w={186} h={96} label="BENCH · TOOLS" sub={`${made + own(g).length} made`} to="bench">
        <ShadowBoard g={g} x={22} y={20} />
      </Station>

      <Station x={206} y={14} w={180} h={96} label="JOB BOARD" to="jobs" alert={offers}>
        <rect x={214} y={20} width={164} height={58} fill="#f3ead3" stroke={INK} />
        {Array.from({ length: Math.min(active + offers, 10) }, (_, k) => (
          <g key={k}><rect x={220 + (k % 5) * 31} y={26 + Math.floor(k / 5) * 26} width="26" height="20" fill={k < active ? '#fffdf8' : 'none'} stroke={INK} strokeDasharray={k < active ? '' : '3 2'} /><circle cx={233 + (k % 5) * 31} cy={28 + Math.floor(k / 5) * 26} r="2" fill={RED} /></g>
        ))}
      </Station>

      {/* the lathe, along the room */}
      <Station x={14} y={118} w={262} h={124} label={lathe === 'empty' ? 'SPACE FOR A LATHE' : 'SOUTHFIELD 9" LATHE'} sub={lathe === 'seized' ? 'seized' : spinning ? 'running' : g.mills?.vslide ? 'vertical slide on' : ''} to={lathe === 'empty' ? 'market' : 'lathe'}>
        {lathe === 'empty' ? <rect x={30} y={140} width={230} height={70} fill="none" stroke={MUTE} strokeDasharray="5 4" /> : <LathePlan g={g} spinning={spinning} />}
        {lathe === 'seized' && <text x={145} y={136} className="st-flag" textAnchor="middle">SEIZED — FREE IT FIRST</text>}
      </Station>

      {/* the mill, in the corner */}
      <Station x={282} y={118} w={104} h={124} label={g.hasMill ? 'MILL' : 'NO MILL YET'} sub={g.hasMill ? `M ${mRestored}/4` : ''} to={g.hasMill || g.hasVSlide ? 'mill' : 'market'} section={g.hasMill || g.hasVSlide ? undefined : ['market', 'kit']}>
        {g.hasMill ? <g stroke={INK} strokeWidth="1.4">
          <rect x={334} y={128} width={42} height={40} fill={SOFT} />          {/* column */}
          <rect x={292} y={172} width={84} height={30} fill="#fffdf8" />       {/* table */}
          <rect x={330} y={178} width={24} height={18} fill={SOFT} />          {/* vise */}
          {g.kit?.includes('dividinghead') && <circle cx={364} cy={187} r={7} fill="#fffdf8" />}
          {MILL_COMPONENTS.map((c, k) => <rect key={c.id} x={296 + k * 14} y={208} width="10" height="10" fill={c.done(g) ? GOOD : 'none'} stroke={INK} strokeWidth="1" />)}
        </g> : <rect x={296} y={130} width={76} height={80} fill="none" stroke={MUTE} strokeDasharray="5 4" />}
      </Station>

      {/* the bench: vise, grinder, and the parts tray */}
      <Station x={14} y={250} w={262} h={106} label="PARTS TRAY" sub={g.parts.length ? `${g.parts.length} part${g.parts.length > 1 ? 's' : ''}` : 'empty'} to="jobs" section={['jobs', 'tray']}>
        <g stroke={INK} strokeWidth="1.4">
          <rect x={22} y={258} width={246} height={60} fill={SOFT} />
          <rect x={30} y={266} width={30} height={20} fill="#fffdf8" /><path d="M34 286 V296 M56 286 V296" />   {/* vise */}
          <circle cx={244} cy={282} r={12} fill="#fffdf8" /><circle cx={244} cy={282} r={4} />          {/* grinder */}
          <rect x={76} y={264} width={140} height={46} fill="#fffdf8" strokeDasharray="3 2" />           {/* tray */}
          {g.parts.slice(0, 12).map((p, k) => <rect key={p.id} x={82 + (k % 6) * 22} y={270 + Math.floor(k / 6) * 20} width={16} height={12} fill="#cfd4da" />)}
        </g>
      </Station>

      {/* instruments: a drawer of them */}
      <Station x={282} y={250} w={104} h={106} label="INSTRUMENTS" sub={`${g.instruments.length}`} to="market" section={['market', 'tools']}>
        <g stroke={INK} strokeWidth="1.2">
          <rect x={290} y={272} width={88} height={52} fill={SOFT} />
          {g.instruments.slice(0, 6).map((id, k) => <rect key={id} x={296 + (k % 3) * 27} y={277 + Math.floor(k / 3) * 23} width={22} height={18} fill="#fffdf8" />)}
        </g>
      </Station>

      {/* the stock rack */}
      <Station x={14} y={364} w={262} h={100} label="STOCK RACK" sub={`${g.stock.length} on it`} to="market" section={['market', 'rack']}>
        <g stroke={INK} strokeWidth="1.2">
          <path d="M22 378 H268 M22 398 H268 M22 418 H268" stroke={MUTE} />
          {stock.map((st, k) => {
            const row = k % 3, len = Math.min(230, 40 + st.length * 0.8), yy = 372 + row * 20 + Math.floor(k / 3) * 3;
            return st.shape === 'square' ? <rect key={st.id} x={26 + Math.floor(k / 3) * 36} y={yy} width={14} height={12} fill={SOFT} />
              : <rect key={st.id} x={26} y={yy + (st.shape === 'flat' ? 2 : 3)} width={len} height={st.shape === 'flat' ? 8 : 5} fill={st.materialId.startsWith('al') ? '#dfe3e8' : st.materialId.startsWith('br') || st.materialId.startsWith('bronze') ? '#d8c08a' : '#b9bcc0'} />;
          })}
        </g>
      </Station>

      {/* the binder on its shelf */}
      <Station x={282} y={364} w={104} h={100} label="BINDER" to="binder">
        <g stroke={INK} strokeWidth="1.2"><rect x={298} y={376} width={16} height={46} fill={SOFT} /><rect x={316} y={380} width={14} height={42} fill="#fffdf8" /><rect x={332} y={378} width={18} height={44} fill={SOFT} /></g>
      </Station>

      {/* the door: out to the market */}
      <Station x={14} y={472} w={140} h={76} label="DOOR · MARKET" to="market">
        <path d="M110 486 h22 v26 h-22 z M114 492 h14 M114 498 h14 M114 504 h9" fill="#fffdf8" stroke={INK} strokeWidth="1.2" />
      </Station>

      {/* the desk: paperwork and the post */}
      <Station x={160} y={472} w={226} h={76} label="DESK · PAPERWORK" sub={unread ? `${unread} unread` : ''} to="ledger" alert={unread}>
        <g stroke={INK} strokeWidth="1.2"><rect x={178} y={480} width={150} height={34} fill={SOFT} /><rect x={190} y={485} width={36} height={24} fill="#fffdf8" transform="rotate(-6 208 497)" /><rect x={236} y={486} width={30} height={22} fill="#fffdf8" /></g>
      </Station>
      {dividingSigma(g.tooling ?? ({} as never)) != null && <title>The dividing head is on the mill table.</title>}
    </svg>
  );
}

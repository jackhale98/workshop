import { BinderEntrySchema, type BinderEntry } from './schemas';

/**
 * The shop binder (D16, D17): original reference writing in the voice of the previous owner,
 * keyed to simulation concepts so the error breakdown and contextual flags can link here.
 * Status: agent-drafted; engineering claims to be checked by the verification agent / machinist (Q-12).
 */
const entries: BinderEntry[] = [
  {
    id: 'welcome', title: 'To whoever has the shop now',
    body: 'The Southfield in the corner, the bench and the grinder are yours, and so is everything in the drawers. The lathe hasn’t run in a while — expect to free it before it’ll turn. The binder is how I kept track of what the machines taught me. Most of it I learned by getting it wrong first. Measure before you cut, measure after you cut, and write down what surprised you.',
    margin: 'Mrs. Okafor next door will have a job for you before the kettle boils.', sources: [],
  },
  {
    id: 'measuring', title: 'Measuring: trust, but check',
    body: 'A steel rule is good to about half a millimetre on a good day. Calipers read to a thousandth of an inch, but the jaws flex and your hand matters. A micrometer is the first tool that really earns a thousandth. Rule of thumb: your instrument should resolve about a tenth of the tolerance you are chasing. If the drawing says ±0.01 mm, calipers can’t tell you whether you made it.',
    margin: 'Measure the same thing three times. If you get three answers, the instrument is telling you its limits.', sources: ['UF EML2322L metrology notes (rule of ten)'],
  },
  {
    id: 'layout', title: 'Layout and centre punching',
    body: 'Blue the work, scribe your lines, and pop a centre punch exactly on the crossing. A drill without a punch mark walks — sometimes a lot. Scribing from a steel rule puts a line within a couple of tenths of a millimetre; set calipers or dividers and scribe from an edge and you can do better, at the cost of time.',
    sources: [],
  },
  {
    id: 'clearance-holes', title: 'Clearance holes',
    body: 'A bolt needs a hole bigger than itself. Too tight and it won’t go in if the holes are a hair out of place; too loose and the part rattles. For a 5/16 bolt, an 11/32 drill gives a sensible clearance that forgives a bit of layout error. Drilled holes also come out a few hundredths over the drill size.',
    sources: [],
  },
  {
    id: 'jigs', title: 'Stops, jigs and fixtures: pay once, use forever',
    body: 'When you have to make the same thing more than twice, make something that makes it for you. A carriage stop clamped to the bed puts the tool in the same place every time; a bar stop in the spindle bore puts the bar out the same distance every time. Set them up as carefully as you can on the first part — every part after that has their accuracy, including their mistakes. Write down every time you use one; you’ll be surprised how many hours they give back.',
    sources: [],
  },
  {
    id: 'seized', title: 'Freeing a seized lathe',
    body: 'Old lathes seize from dried oil and rust on the ways, not from anything broken. Don’t force the handwheels. Clean the ways and screws, flood them with light oil, and work everything back and forth a little more each time. Then check the oil cups and the spindle bearings before you run it.',
    sources: [],
  },
  {
    id: 'dials', title: 'Dials and touching off',
    body: 'The cross-slide dial on the Southfield reads RADIUS: one division moves the tool 0.001 in towards the centre, which takes 0.002 in off the diameter. Touch the tool to the work with the spindle running until it just marks it, then set the dial to zero. Everything after that is counting divisions from a known point. Always approach your final setting moving IN.',
    margin: 'If you go past your number, don’t just wind back. Back out half a turn and come in again.', sources: [],
  },
  {
    id: 'backlash', title: 'Backlash',
    body: 'Between a leadscrew and its nut there is always a little gap. When you reverse the handle, the dial turns but the slide doesn’t move until the gap is taken up. On a worn nut this dead zone can be fifteen thousandths. Work so you always come to your final position in the same direction and backlash costs you nothing — until you forget. A new nut makes the machine forgiving again.',
    margin: 'Cross-slide nut on this one is shot. Make a new one: bronze, 3/4 in body, tapped 1/2-10 Acme. You’ll have to make it on the same lathe.', sources: [],
  },
  {
    id: 'taper', title: 'Taper from misalignment',
    body: 'If the headstock isn’t square to the bed, the tool drifts towards or away from the work as the carriage travels, and a cut meant to be parallel comes out tapered. Turn a test bar, measure both ends, and the difference tells you how far out it is.',
    sources: [],
  },
  {
    id: 'tailstock', title: 'The tailstock centre, and lining it up',
    body: 'Past about three diameters out of the chuck, hold the end with the centre. Centre drill it first: the No. 2 drill, until the countersink is about two-thirds of the drill’s body. Wind the live centre in until it seats, snug and no more. With it in, you can’t face the end or part off. If the tailstock isn’t on the spindle’s axis, the end of the work is pushed off-centre and a parallel cut comes out tapered. To check: skim a collar near the chuck and one near the centre at the same dial setting and measure both. If the end is bigger, the tailstock is set away from you; move it towards you by half the difference. Lock it, and take another skim to see.',
    margin: 'Somebody knocked this tailstock over at some point. The witness lines on the base look level, but they’re no good to a tenth.', sources: [],
  },
  {
    id: 'centres', title: 'Turning between centres',
    body: 'Take the chuck off, put the catch plate on and a centre in the spindle. The work rides on two centres, one in each end, and a dog clamped on the left end drives it round. Whatever you turn this way runs true to the line through the two centre holes, so you can turn the work end for end and the second end comes out on the same axis as the first. A chuck can’t do that: every time it closes, the work lands somewhere new. The catch: you can’t turn under the dog, so do one end, swap it over, and do the other with a bit of shim under the dog to save the finish. Centre drill both ends in the chuck first, and get the tailstock lined up.',
    margin: 'Grease the dead centre if you use one. The live centre in the drawer doesn’t need it.', sources: [],
  },
  {
    id: 'bearings', title: 'Spindle bearings',
    body: 'The Southfield’s spindle runs in plain bronze bearings, each with a cap held down on shims. As they wear the spindle gets room to lift, and under a cut it does: the work chatters and the finish goes grey. To check, put an indicator on the chuck rim, push a bar under the chuck and lift gently. A hundredth or so is right. To take it up, ease a shim out or snug the cap nuts, a little at a time, both bearings evenly. Then run it at a good speed for twenty minutes and put your hand on the headstock: warm is fine, too hot to hold means too tight. Back it off before it scores the bronze.',
    margin: 'Oil the cups every morning. A dry plain bearing is a ruined one.', sources: [],
  },
  {
    id: 'conversion-gear', title: 'Metric on an inch lathe: the 127 gear',
    body: 'An inch is 25.4 mm, and 25.4 × 5 = 127, so a 127-tooth gear in the train turns inches into millimetres exactly. Nobody sells one for this machine; make it. A dividing plate first: a disc on the faceplate, the threading gears on, the half-nut in, and turn the leadscrew by hand — the spindle creeps round a fraction at a time. Work out how many divisions a hole is and keep the fraction: hole 1 at 3.9, hole 2 at 7.9, hole 3 at 11.8… not 4, 8, 12, or the error walks right round the plate. Then a blank, ⅝ bore, faced to ½ in, the outside to (N + 2) ÷ 20 in. A fly cutter ground to the tooth space against a template. Blank and plate on an arbor on the vertical slide, cutter in the chuck: touch on, zero, in the whole depth (0.108 in), pass, next hole. With the 127 on, metric threads are exact — but the dial can’t find them again: close the half-nut once, and run back in reverse.',
    margin: 'A 47 and a 37 will do at a pinch: 47/37 is 1.2703, near enough for a nut. Not for a leadscrew.', sources: ['ASME/AGMA 20 DP gear proportions: addendum 1/P, whole depth 2.157/P'],
  },
  {
    id: 'deflection', title: 'Stickout and deflection',
    body: 'Work held only in the chuck is a cantilever: the cutting force pushes it away from the tool, and the further from the jaws, the more it springs — it goes up with the cube of the length. The free end comes out oversize. Keep stickout short: past about three diameters it starts to show, past five you need support or very light cuts.',
    sources: ['Cooper & DeRuntz (2007), L/D and surface roughness', 'beam tables: δ = F·L³/(3EI)'],
  },
  {
    id: 'gibs', title: 'Gibs and slide play',
    body: 'The gib is the tapered strip that takes up the slack in a dovetail slide. Loose, the slide rocks under load: the tool gives, the finish goes, and chatter comes easily. Snug it until the slide moves smoothly with a little drag — no tighter.',
    sources: [],
  },
  {
    id: 'chatter', title: 'Chatter',
    body: 'That screech and the fish-scale pattern on the work is chatter: the setup is vibrating and every turn re-cuts the waves left by the last one. Less stickout, a tighter gib, a lighter cut, a sharp tool or a smaller nose radius all help. It is a stiffness problem first.',
    sources: ['Tlusty / Altintas: minimum stability limit (to verify, R-7)'],
  },
  {
    id: 'speeds-feeds', title: 'Speeds and feeds',
    body: 'Pick the surface speed for the material and tool, then work out the spindle speed: rpm = 1000 × speed ÷ (π × diameter in mm). HSS in mild steel likes about 25–38 m/min; aluminium three times that; stainless much less. Feed sets the finish: the tool nose leaves a little scallop every revolution.',
    sources: ['UF EML2322L speeds and feeds handout', 'Machinery’s Handbook (to cite edition, R-2)'],
  },
  {
    id: 'threading', title: 'Cutting a thread with a single point',
    body: 'Set the change gears for the thread from the chart, slow the spindle right down, and put the 60° tool in square to the work — use the centre gauge. Swing the top slide over 29½° so you feed in along one flank: the tool cuts on its leading edge and the trailing edge just shaves. Turn the end to the thread’s outside diameter first. Then each pass is the same: cross-slide in to your number, a few divisions on the top slide, wait for your line on the thread dial and drop the half-nut in as it comes up to the mark. Watch the end of the thread and open the half-nut there — not a turn later. Wind the cross-slide out a FULL turn (the slack eats the first part of it), crank back to the start, wind in to the same number, more top slide, and go again. Lighter passes as it gets deeper. Stop when the nut runs on.',
    margin: 'Chart on the apron: even threads — any line. Odd — any numbered line. Half threads — 1 or 3. Threads that go into 8 (8, 16, 32) — anywhere. Get it wrong once and the tool lands on a land: that’s a crossed thread and it’s scrap.',
    sources: ['South Bend “How to Run a Lathe” (threading chapter; to cite edition, R-2)', 'ASME B1.1 unified inch screw threads (to verify limits, R-10)'],
  },
  {
    id: 'four-jaw', title: 'The four-jaw: centring, and putting work off-centre',
    body: 'Every jaw has its own screw, so the four-jaw holds anything — square, odd-shaped, or round work exactly where you want it. Get it close by eye against the rings on the chuck face. Then an indicator on the work: turn the chuck by hand until jaw 1 is up and zero the bezel; turn half a turn to jaw 3 and read it. Tighten the high jaw (and slack the low one) by half the difference. Same for jaws 2 and 4. Go round again — each pair disturbs the other a little — until the needle hardly moves. To throw work off-centre on purpose, do the same but aim for a swing of twice the offset you want. Once you’ve cut, leave the jaws alone: that setting is what you made.',
    margin: 'High jaw gets tightened. Half the difference, not all of it. Never trust the first round.',
    sources: ['South Bend “How to Run a Lathe” (four-jaw chuck; to cite edition, R-2)'],
  },
  {
    id: 'interrupted-cut', title: 'Interrupted cuts',
    body: 'Turning work that’s off-centre, or has flats or holes in it, the tool is in the cut for part of each turn and hits the high side every time round. That hammers the edge: light cuts and a slower speed until the surface runs round, and an HSS tool forgives it better than a brittle one.',
    sources: [],
  },
  {
    id: 'tool-wear', title: 'Tool wear and regrinding',
    body: 'Edges wear. The finish gets duller, the cut gets louder and the work comes out a hair big as the edge recedes. Too fast and an HSS edge overheats and fails in minutes. Touch it up on the grinder before it gets that far.',
    sources: ['Taylor tool life: V·Tⁿ = C'],
  },
  {
    id: 'bue', title: 'Built-up edge',
    body: 'Soft, gummy metals — aluminium, low-carbon steel, some bronzes — weld little lumps onto the tool at low speeds. The finish tears and the size wanders. More speed, a sharp tool with good rake, and a little cutting oil.',
    sources: [],
  },
  {
    id: 'thermal', title: 'Measure it cold',
    body: 'Cutting warms the work, and warm metal is bigger. Aluminium grows about 0.023 mm per 100 mm for every degree. Size a warm part “exactly” and it shrinks undersize when it cools. Let it cool, or allow for it.',
    sources: ['thermal expansion: ΔL = α·L·ΔT'],
  },
  {
    id: 'work-hardening', title: 'Stainless and work hardening',
    body: 'Austenitic stainless hardens where the tool rubs instead of cutting. A light, timid pass glazes the surface and the next pass won’t bite. Feed positively, cut deeper than the glaze, and keep the tool sharp.',
    sources: ['Kennametal Tech Tip #60', 'Nickel Institute publication 1130'],
  },
  {
    id: 'parting', title: 'Parting off',
    body: 'The parting blade is thin and pokes out a long way, so keep the work short in the chuck, the gib snug, the blade square and on centre, and feed steadily. Don’t part off near the free end of long stickout. Every tool sits in the post differently, so a Z zero set with the turning tool doesn’t fit the blade: with the spindle stopped, bring the blade’s side up against the end of the bar, zero Z, then move in the length you want plus the blade’s width.',
    margin: '50 mm pin, 2 mm blade: zero on the end, part at −52.',
    sources: [],
  },
  {
    id: 'error-breakdown', title: 'Why it came out like that',
    body: 'Every part that’s off size is off for reasons you can name: what the dial said, what the mechanism did, how much the work and tool sprang, how warm it was. Add them up and you get the error. Guess first, then look.',
    sources: [],
  },
  { id: 'mat-mild-steel', title: 'Mild and free-machining steel', body: '1018 is the everyday steel: forgiving, a bit gummy at low speed. 12L14 has lead in it and cuts like butter with lovely chips — use it when it doesn’t need welding.', sources: [] },
  { id: 'mat-aluminium', title: 'Aluminium', body: '6061 cuts fast and easy but loves to stick to the tool when you go slow and dry. It’s also springy (a third of steel’s stiffness) and it grows a lot when warm.', sources: [] },
  { id: 'mat-brass-bronze', title: 'Brass and bronze', body: 'Brass is the nicest thing you can put in a lathe — a sharp tool with little or no rake. Bearing bronze is tougher and dear: count your passes on a bronze nut.', sources: [] },
  {
    id: 'mill', title: 'The mill, and putting it right',
    body: 'A small knee mill moves the work, not the cutter: the table along (X), the saddle in and out (Y), the knee up (Z). Four things go on an old one. The table nuts wear, so the dials lie when you change direction (M1). The gibs go slack and the table rocks under a cut, so the cutter springs out of it (M2). The head gets knocked out of square to the table — out of tram — and a wide flat comes out stepped (M3). And the vise gets bolted down crooked, so a keyway wanders across the shaft as it runs (M4). An indicator finds the last two: read it, move by what it says, read it again.',
    margin: 'Tram first, then the vise. A crooked head makes a square vise look crooked.', sources: [],
  },
  {
    id: 'milling', title: 'Touching off, and cutting a keyway',
    body: 'You find the work with the cutter itself. Bring it to the side of a round bar below centre height, where the bar is widest, with a cigarette paper between: when the paper drags, zero the dial. The cutter’s centre is then half the bar plus half the cutter from the bar’s centre — wind that much across and you’re on centre. Touch the top and zero the depth; touch the end and zero the long travel. Always come at a number from the same side, or the slack in the screw puts you off by its width. Take the depth in passes: a vertical slide springs, and a full-depth bite chatters or snaps the cutter. Finish a paper’s thickness deeper than the drawing says.',
    margin: 'An end mill in a three-jaw cuts wide by the chuck’s run-out. A collet holds it true.', sources: [],
  },
  {
    id: 'indexing', title: 'Turning the work: squares, hexes and indexing',
    body: 'A second face needs the part turned in the vise, and how well you set the new position is how true the faces come out. A quarter turn can be squared up with a try-square to a few tenths of a degree. A sixth by eye is a degree or two out, and a spanner shows it. Collet blocks — square and hex — turn a round part by exact quarters and sixths. Anything else wants a dividing head: a spindle, a plate of holes and a pin, and any number of divisions you like. Touch the top again after every turn; the dials don’t know you moved the work.',
    sources: [],
  },
  {
    id: 'cross-tooling', title: 'Machines that make machines',
    body: 'A machine can make the parts that make another machine better, and that one can return the favour. The lathe turns a bronze nut for the mill’s table and an edge finder; the mill mills a straight, flat gib for the lathe’s cross-slide. Each new part is only as good as the machine that made it, so the improvements climb in turns. Make each one to its drawing and measure it honestly: the closer it comes, the more it gives back.',
    margin: 'Every machine shop started as one machine and a lot of patience.', sources: [],
  },
  {
    id: 'own-tools', title: 'Tools of your own',
    body: 'A shop is held back by its tools long before it’s held back by whoever stands at the machine. When a job is out of reach, ask what’s short. A hole deeper than the bar is long, a bar that springs, a groove no blade fits, a slim shaft that bends away: each is one tool you haven’t made yet. The drawings in the drawer by the grinder are the ones I’d make first. After those, draw your own: start from the job, make the tool as short and as fat as the work allows, and make it to the drawing, because a tool is only as good as it was made.',
    margin: 'Every tool I made paid for itself on the third job. Except the one I dropped.', sources: [],
  },
  {
    id: 'grinding-bits', title: 'Grinding a bit',
    body: 'High-speed steel comes as a hard square blank, and the wheel makes it a tool. Rough it on the coarse wheel, and dip it often: watch the colour. Straw is a warning, purple is nearly gone, blue means the edge is soft and has to be ground back past the colour. Leave a tenth or two for the fine wheel, then a few strokes on the oilstone. A keen edge cuts cooler, pushes less and leaves a better finish. A wide nose gives a finer finish too, but it pushes harder, so it wants stiff work behind it.',
    margin: 'If it’s too hot to hold, it was too hot two strokes ago.', sources: [],
  },
  {
    id: 'working-closer', title: 'Working closer',
    body: 'A size is only as good as the worst thing behind it: the dial you set it on, the slack in the screw, how far the tool springs, how true the work runs, and the instrument you check it with. Take up the machine first. After that, make what helps you see and hold: a big dial you can split, a gauge that reads a bore directly, a test bar to line the tailstock up to, soft jaws bored in place. Each one takes something off every size you turn afterwards. The next tool is then made closer than the last, and that’s how a worn lathe ends up doing good work.',
    margin: 'Better tools make better tools. Start anywhere.', sources: [],
  },
];

export const BINDER: Record<string, BinderEntry> = Object.fromEntries(entries.map((e) => [e.id, BinderEntrySchema.parse(e)]));
export const BINDER_ORDER = entries.map((e) => e.id);

/** The binder in chapters, so it reads as a book and not a pile. */
export const BINDER_CHAPTERS: { id: string; title: string; pages: string[] }[] = [
  { id: 'start', title: 'Start here', pages: ['welcome', 'seized', 'dials', 'measuring', 'thermal', 'error-breakdown'] },
  { id: 'turning', title: 'Turning', pages: ['speeds-feeds', 'deflection', 'chatter', 'parting', 'taper', 'interrupted-cut', 'tool-wear', 'bue'] },
  { id: 'holding', title: 'Holding the work', pages: ['four-jaw', 'tailstock', 'centres', 'jigs'] },
  { id: 'threads', title: 'Threads', pages: ['threading', 'conversion-gear'] },
  { id: 'machine', title: 'Putting the lathe right', pages: ['backlash', 'gibs', 'bearings'] },
  { id: 'own', title: 'Tools of your own', pages: ['own-tools', 'grinding-bits', 'working-closer'] },
  { id: 'milling', title: 'Milling', pages: ['mill', 'milling', 'indexing', 'cross-tooling'] },
  { id: 'bench', title: 'Bench & materials', pages: ['layout', 'clearance-holes', 'mat-mild-steel', 'mat-aluminium', 'mat-brass-bronze', 'work-hardening'] },
];

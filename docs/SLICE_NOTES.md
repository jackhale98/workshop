# MVP vertical slice — review packet

**Date:** 2026-12-14 · **Build:** `npm run build:single` → `dist-single/index.html` (one file, ≈260 kB gzip)
Format follows IMPLEMENTATION_PLAN.md §1.2.

## 0. Change after first review: manual machining is the core interaction

Owner direction (2026-12-14): the main interaction is manual machining, not pressing buttons. This brings D2's "optional full continuous control", which D19 deferred, into the MVP and makes it the default. Assisted control stays available as an option.

- `src/sim/manual.ts` `step(state, hands, dt)`: every frame, the handwheels (through the backlash mechanism), the power-feed lever and the tailstock quill move the tool along whatever path the player makes. The swept envelope is removed incrementally (turning, facing by winding the cross-slide to centre, plunging, parting off with the blade, boring, drilling from the tailstock). Physics comes from the actual feed per rev and depth: forces, deflection, power with a spindle-inertia load average and stall, chatter, rubbing/dwell work hardening, heat, wear and finish. Moves are blocked when the spindle is stopped (only retracting is allowed), when the boring bar would hit solid metal, or when the parting blade is moved sideways. The carriage stop knocks off the feed.
- `src/app/live.ts`: a requestAnimationFrame loop, hand input smoothed with τ ≈ 70 ms (the wheel's inertia), proximity gearing 6:1 on the carriage wheel near the work (D21), time warp ×1/×3/×10 while the power feed runs, live parametric sound, and shop time booked as the machine runs.
- UI: the Machine tab holds the deck (carriage and cross-slide wheels, top slide, tailstock quill, spindle lever, feed lever, carriage stop), a live strip (feed, depth, load meter, chip colour, chatter/rub tags) and keyboard control. Measuring needs the spindle stopped.
- Tests: `tests/manual.test.ts` (10 cases, including T-ERR-01 on hand-made surfaces and "finish depends on your hand feed").
- New balancing constants: handwheel ratios (carriage 12 mm/rev, cross 0.100 in/rev, quill 0.100 in/rev), drill grab above 0.35 mm/rev, spindle-inertia time constant 0.15 s.

## 0b. Opening changed: the first job is a lathe part

Owner direction (2026-12-14), revising D18 and the start of D3: the Southfield is inherited and seized in the shop from minute one. The opening is: free it (R0) → Mrs. Okafor's gate hinge pin (now Ø15 mm +0/−0.15, see 0e; 50 ± 0.5 mm, 1018), turned by hand and parted off → her inspection report → measure and do the lost-motion check → the cross-slide nut becomes the first restoration. The bench bracket, the drill jig and the lathe purchase are removed (`game/bench.ts` and the Bench screen deleted). The carriage stop is now the first tooling-ledger item. Saves migrate v2 → v3. Open question: does the drill-jig "clever moment" (D7) come back later as a lathe-side fixture job?

## 0c. Guided first job and phone layout (2026-12-14)

- `src/game/tutorial.ts` + `ui/Coach.tsx`: a skippable 16-step guide for the hinge pin. It advances only when the player actually does each thing (touch-off tick, zeroing, passes, measuring with the spindle stopped, the computed finishing cut, parting, delivery, then the backlash check). It highlights the control to use and scrolls it into view. It also reacts as you go: winding back into the backlash, feeding too fast, chatter, too much stickout, too-fast surface speed. You can turn it back on from Paperwork. The tests show that following the guide gives an in-spec pin.
- Drawing overlay on the work: the active job's target diameter and the "part here" line are drawn on the 2D view, as an assist.
- Phone: the lathe controls sit in a bottom sheet (min / half / full) under a fixed view, with the coach at the top of the sheet. Toasts move to the top on phones.
- The carriage wheel slows down 6:1 only while cutting or closing in on the work, not when backing off to the right. Sliding back over a finished surface no longer counts as rubbing.

## 0e. One unit in the guided job (2026-12-14)
- The tutorial and the controls a new player touches now talk in millimetres and dial divisions only. The hinge pin itself is now a metric job (Ø15 mm +0/−0.15, owner direction): no inch figure anywhere in the first job. Inch customers (D12) start with later jobs.
- One division = 0.05 mm off the diameter; the radius/diameter idea is explained in mm, never in thou. Finishing maths is (reading − target) ÷ 0.05.
- Feeds show mm/rev (the gearbox's inch marking is a footnote in Setup); the speed box shows rpm only; caliper readings show mm first with the inch dial value beside; stock is labelled Ø25.4 × 150 mm.
- The machine and instruments stay imperial underneath (D12); only the presentation changed.
- Coach hints (chatter, feed, backlash…) are held for 4 s once shown; they were re-evaluated every frame and flickered on and off mid-cut. Pass steps now advance when the cut reaches the far end (45 mm in), not halfway along.
- Spindle stopped with the tool in the work: a move is refused only if it pushes the tool further into material (overlap area grows past a 0.01 mm skim). Winding out — including the divisions that only take up backlash — and backing off along a surface already cut always work. Before, backlash take-up was undone every frame, so the tool was stuck.
- Wheels lock the gesture: non-passive touchstart/touchmove/wheel listeners call preventDefault, because iOS Safari ignores `touch-action: none` on SVG, starts a scroll and cancels the pointer mid-turn. The mouse wheel over a handwheel no longer scrolls the page either.
- Wheels: no focus box on tap; the guide highlights a wheel with a pulsing ring on its rim instead of a box round wheel and caption.

## 0ae. Accuracy as the spine, and a 2D game (2026-12-26)

Why: DECISIONS D27. What's proposed next: LATE_GAME.md.

- **How close you can work** (`game/accuracy.ts`, `ui/Accuracy.tsx`). The Shop screen leads with it: one figure, every error in the way by name with its own bar, and the one thing that would help most. Six kinds of work to look at. All of it comes from the same sums that say whether a job's in reach (`game/reach.ts`).
- **The same cut, before and after** (`game/proof.ts`). Whenever something's fitted, bought or put right, the shop's test cuts are run through the real lathe simulation and shown beside the last ones, drawn far bigger than life.
- **How the shop got here.** Each step remembers the day, what the shop could hold and what it leaned on (`GameState.steps`, save v14). Things made here are blue, on the ladder and on the drawing of the lathe.
- **Freeing the lathe by hand** (`game/free.ts`, `ui/FreeLathe.tsx`). Oil the cups, let it soak, rock the chuck and the carriage until they give. About a dozen strokes; “Free it without me” does it for you.
- **A living drawing** (`ui/living.tsx`). Chips curl off coloured by heat, the lower half shows the surface as it's really finished, and the tool and the work are seen to spring, with the figure beside them.
- **A bug it turned up.** Live cuts judged their depth frame by frame, which reads several times too deep on work kept in slices, so light cuts were called chatter. It's now judged over the last 0.3 mm (SIMULATION §4.7, `tests/lathe.test.ts`).
- **Phones.** Tabs wrap instead of scrolling, text isn't shortened with dots, and nothing is drawn under about 10.5 px. The controls sheet stands as high as the wheels need and never covers the drawing or half a row (`useSheetFit`). The guide's text is whole except on screens under 780 px high, where a More button opens it.
- **Landing page.** Rebuilt round “Your lathe is worn out. Use it to make the parts that fix it.”, with a model you put right a part at a time. Its figures are the game's own (`src/landing/steps.json`, checked by `tests/landing.test.ts`). The four-jaw section and the older thread pictures have gone; the cross-slide and thread-dial models stay.

**Not tested:** a real phone, sound by ear, a screen reader.

## 0ad. The audit, and the shop making its own tools

An audit of bugs, interface and gameplay, and the fixes for all of it.

- **Saves:** a save that won't open is left as it is and says why, a newer version is refused, a crash leaves the rest of the shop working, saving carries on during a long feed and when the page goes, and two tabs on one career can't overwrite each other.
- **No dead ends:** a declined key job comes round again, jobs can be handed back, bills the till can't cover go on a slate, there's always a bar to be had, a poor nut or stud can be swapped. (ECONOMY.md §4–6)
- **Inspection:** sizes judged from the middle of their band; a hair out is "accepted with remarks"; finish bonuses are for turned surfaces. (SIMULATION.md §10.3)
- **The Bench** (new screen): *Drawings* (ready ones, by what they do for you), *Design* (your own, with what it would do and which jobs it opens), *Your tools*, *Grinder*. "Can the shop do it?" on a job sends you there with the tool already sized. The rules are in `game/design.ts`; PROGRESSION.md §6 lists what each opens.
- **New work on the board:** bearing seats, rollers, sleeves, valve guides, slim spindles, circlip grooves, couplings. An offer is always possible with something the shop can buy, mend or make.
- **Doing it again:** the next thread pass, and copies of a first-off that passed. (ECONOMY.md §8.1)
- **Lathe page:** repairs are cards that open one at a time, and the gib is a three-screw puzzle; the job's drawing is under the machine or a tap away; readings stay with the piece. The 3D lathe is redrawn.
- **Screens:** sideways phones, wide screens in columns, dialogs that hold the keyboard focus, contrast, drawings with lettered callouts, a parts tray with readings, names and an undo for scrap, a morning summary, a free shop.
- Saves go to **v13** (designs, HSS blanks, the slate, the gib's screws).

## 0ab. UI pass: everything findable, one section at a time, the shop as a floor plan

- **Audit** (`scripts/ui-audit.mjs`, with `vite preview` running): every screen at 390 px and 1280 px, career and demo — page height, anything wider than the screen, tap targets under 32 px, text under 10.5 px (SVG text by its rendered size), screenshots in /tmp/ui-audit. Before → after on a phone: Market 2532 → 959 px, Paperwork 1377 → 844, Shop 1123 → 908 (now with everything you own on it); no small targets or tiny text left.
- **Navigation:** all seven places stay visible on a phone, as icons with short labels (Papers for Paperwork); the brand is hidden there. The unread dot is on Papers.
- **One section at a time** (`Segments`, `useSection` remembers per screen): Jobs (Bench · Offers · Done · Customers), Market (Stock — round, square & flat, big blanks · Instruments · Machines · Rack; classifieds only when there are some), Paperwork (Post · Job cards · Tooling · Machines, the mill's record too · Log).
- **The guide folds to one line** on other screens (step title, More, Take me there, ✕ to skip).
- **The shop as a floor plan** (`ShopFloor.tsx`): a top-down drawing, portrait to fill a phone, drawn from the game — the lathe (seized hatching, running, the vertical slide, the 127 gear), the mill (or the empty corner) with its M1–M4 boxes, a shadow board of shop tooling (outlines until made), the job board's cards, the parts tray, the instruments drawer, the stock rack's bars, the binder, the door to the market and the desk with the post. Every station is a large tap target that opens its place (the right section, too).
- Shop page: Next, the newest unread note as one line, the floor plan, up to three jobs on the bench. Notes live in Paperwork → Post.
- **Binder** in chapters (Start here · Turning · Holding the work · Threads · Putting the lathe right · Milling · Bench & materials), one at a time; a page has Previous / Next within its chapter. Four new milling pages (the mill and M1–M4; touching off and a keyway; squares, hexes and indexing; machines that make machines) — notes had pointed at a "mill" page that didn't exist.
- Also: inputs 40 px tall, checkboxes 20 px; the lathe's readouts 11 px; the dev notes ("working title · MVP", "real price ratios, game pacing") gone; stock sizes by their inch names or in mm; the milling demo's Next line.

## 0ac. Machine controls on a phone: look and crank without scrolling

- **The mill works like the lathe.** The view of the work is pinned at the top with an X · Y · Z strip under it (dial divisions, mm, the cutter and ▶ when it turns); the controls are a bottom sheet with tabs — Setup · Wheels · Measure, plus Restore (the mill) and Tooling. The sheet sizes itself to the room under the view. The three wheels sit side by side, each with Touch and Zero right under it; the spindle button sits in a strip at the top of the Wheels tab that never scrolls away. The how-the-wheels-go paragraph folded into a disclosure.
- **The sheet follows the guide.** Each keyway step opens the tab it happens on; measuring waits until the spindle is stopped, because that step starts by winding clear and stopping it on the wheels. Putting a cutter in turns to the wheels.
- **The lathe gets room.** Spindle, speed and power feed moved above the wheels into a strip that stays at the top of the sheet; on a phone the carriage, cross-slide and top slide wheels are one row (112/104 px), shorter hints, keyboard help hidden. Things the guide brings into view land below the strip (scroll padding).
- **The guide in a sheet** shows the step count and title with ✕, and its text clamped to two lines — tap to read it all. The demo banner is one slim line on the machine screens.
- **The header measures itself**, so the sticky nav and the pinned views sit exactly under it however it wraps (it had been 13 px off on phones).
- **Tested by playing it**: e2e/mill-phone.spec.ts cuts the demo’s keyway on a phone through the guide with the wheels’ own keys, and at every step checks that the guide, the view and the step’s control (and the spindle while cutting) are wholly on screen and not covered. It caught three layout bugs on the way (a clipping panel stopping the strip sticking, a readout wrapping to two lines and pushing the sheet down, measuring hiding the stop button).

## 0aa. Arc 2: the machines make each other better

- **Shop tooling now spans both machines** (`game/tooling.ts`: `madeOn`, `improves`, optional quick version, optional stock). New items are judged against their drawing by the customer's own inspection (`byDrawing`): it must pass, and how close it came (k: 0 dead on, 1 just inside every tolerance) sets the number on the other machine.
  - **Edge finder** (lathe → mill): Ø10 tip to −0.02. Touch-offs sideways to ±(0.003 + 0.01k) mm.
  - **Mill table nut** (lathe → mill, bronze, drawing only; M1 done properly): table slack 0.012 + 0.05k (a worn mill rolls 0.25–0.45).
  - **Cross-slide gib** (mill → lathe, from flat bar, four faces to 22 × 5.5): the lathe's cross-slide 0.82 + 0.13(1 − k) stiff (adjusted old gib 0.78).
  - **Dividing head** (both): a spindle with two journals true to 0.02 (between centres, lathe) and a body squared on the mill. Assembled when both are fitted: on the mill a part turns by any division (¼, ⅙, ⅛, 1/12, ½) to σ 0.005 + 0.02 × mean k degrees.
- **Story** (`story.ts`): `arc2` — buying the mill or bolting on the slide brings the margin note on making each other better; `octagon` — after the first cross-machine item made to a drawing, the makerspace asks for an octagon (key job, 160 ¤) that needs the dividing head; the Next line says how. Generated octagon bosses join the board (makerspace, model engineers); Ways up name "make the dividing head".
- **UI:** Mill → Tooling lists what each machine can make for the other, and the dividing head's state; the Bench lists everything (§0ad). Save v11 fills in the new tooling.
- Checked (tests/arc2): a rough nut 0.258 → 0.052, a good one → 0.037; a gib from flat bar took the lathe 0.45 → 0.865; the dividing head at σ 0.016° cut an octagon 0.06° true. A ridge left along a wide face reads as full thickness to the calipers — the lanes have to reach both edges.

## 0z. Turning the part in the vise; blocks and flat bar straight onto the mill

- **Stamps carry an angle** ([u, v, w, r, kind, angle]; save v10 adds 0 to old records): how far the part had been turned in the vise when that cut was made. Turning (`turnWork`, Mill → "Turn it in the vise": ¼, ⅙, ½) needs the spindle stopped and the cutter clear; how well the new position is set: a round part squared with a try-square 0.3°, by eye 1.5°, in collet blocks (Market, 45 ¤) 0.03°; a block on its next face against the fixed jaw 0.1°. Touch off again after a turn.
- Faces cut at other angles come back as planes when the height map is built (a face on top limits from above; on the side, beyond it is gone), so touch-offs and the cutter's bite see earlier faces.
- **Blocks and flat bar** (sawn 1 in square × 45; 1 × ¼ in flat bar 80 and 120, steel and aluminium) clamp straight from the rack (`clampStock`): a part with `wp.block {w, t}` and no turning. Quarter turns swap width and height.
- **Features:** `flats` (n = 4 or 6: the size across each opposite pair, a second size for a block that isn't square, and how true the faces are to each other, degrees) and `holes` (drilled down through a block or plate at (s, v), each to ± pos). Drawings: □ / HEX callouts, a plan view of plate with its holes. "Across the flat" now reads against the opposite face if there is one.
- **Jobs:** square-ended shafts, hex-ended studs (by eye the faces come out ~2.6° off: the collet block is the way up), brackets from flat bar, squared blocks. Out-of-reach work is only offered with a way up of three steps or fewer.
- Demo: a square end on the spare shaft, a bracket from aluminium flat bar on the rack, a sawn block.

## 0y. The guided first keyway; machines that improve each other (plan)

- **First-keyway guide** (`game/keywayGuide.ts`, flag `kwStep`): the same coach as the first job and first thread, on the Mill screen, with its numbers from the keyed job on hand and the machine in use (division counts per axis). Steps: set up → clamp end out → the end mill → touch the near side below centre, zero → wind across Ø/2 + cutter/2 → touch the top, zero → touch the end, zero → wind to the start → passes to depth + the paper → measure under the slot → try the key → take it out. Starts the first time the slide is bolted on or the mill bought, and in the demo; restart in Settings. Touch and zero are noted as flags (`mt_*`, `mz_*`).
- Fixed: a collet chuck bought after the slide was set up didn't take effect until the next clamp; fitting a cutter now re-seats it.
- **Plan — arc 2, machines improving each other** (agreed with the designer): a part is only as good as the machine that made it, so improvements climb in turns, each changing one number on the other machine, shown in its record and in Ways up. Lathe → mill: table nuts (M1 as a made part, like R1), a turned edge finder and tramming bar, V-blocks and parallels, the dividing head's spindle. Mill → lathe: a milled cross-slide gib (stiffness from its flatness), quick-change toolpost holders (repeatable tool height, faster changes), a keyway in the 127 gear, a tailstock clamp plate (alignment holds), steady-rest jaws. Finale: a dividing head (hexes, squares, indexed holes). Before that: non-round work on the mill (blocks and plate from stock; turning the part in the vise).

## 0x. Measuring milled work; Settings with several careers

- **Milled readings go through the instruments** (`millMeasure`, `millTruth`): the sim gives the true size at a point along the part, and `measure()` reads it like the lathe's — resolution, scatter, this shop's offset on the instrument, range, warm work. What you can take: slot width (inside jaws: they read small in a narrow slot), under the slot (floor to the far side: depth = Ø − this; the micrometer's job), each slot wall to the side of the shaft (half the difference = off centre), across a flat at a chosen point (two ends differing = tram), end to a gauge pin in a cross-hole (the biggest drill shank that goes in; add half of it), and on the mill an indicator along the slot floor. Only with the spindle stopped and the cutter wound 2 mm clear. **Try the customer's key**: won't go / pushes in / slides / rocks. The old "calipers on it" read the sim's truth exactly and is gone.
- **Settings** (⚙ in the top bar): this career (rename, back up to a file, copy as text, start over from a seed, two taps), careers on this device (play, back up, delete), new career alongside the others, restore a backup as another career, sound on/off (remembered), the guides, the milling demo. Each career is saved under `career:<id>` with an index of names, days and cash; the old single `auto` save becomes Career 1 on first boot. Switching writes at once, so a reload straight after keeps it. Paperwork keeps the ledger, job cards and records.

## 0w. Milling: the vertical slide on the lathe, and a mill of its own

- **Sim** (`sim/mill.ts`): three slides through the lathe's screw-and-nut model (backlash, dials), a cutter that runs out in its holder, a machine that springs under the cut (the cutter rides up by load ÷ stiffness; load from the material's kc11, a hand-feed chip and the bite), tram (the cutter's floor tilts) and vise skew (the slot wanders across the part). The cut is recorded as stamps in the part's frame (u from the end, v across, w up) and the features are measured from them exactly; a coarse height map rebuilt from the stamps only gives the cutter its bite, for the spring, chatter and a snapped end mill. Drills skid off unless centre-drilled. Touch-offs are through a cigarette paper (0.02; 0.005 sideways with an edge finder).
- **On the lathe** (Mill → On the lathe): the vertical slide bolts on in place of the top slide (the lathe can't turn while it's there). Along = the cross-slide (its nut's backlash, so R1 helps), across = the slide's screw, depth = the leadscrew by hand. Parts up to 90 long, Ø32. The end mill in the three-jaw runs out by half the chuck's TIR, so a slot comes out that much wide: a collet chuck (Market) fixes it. Stiffness 1300–1800 N/mm: full-depth cuts chatter or snap the cutter.
- **The mill** (Market, about 420 ¤ — a worn school-workshop machine, rolled per career): up to 220 long, 9000 N/mm once its gibs are done. Restorations **M1** table nuts (take up; too far binds), **M2** gibs, **M3** tram the head and **M4** square the vise (read the indicator over 100 mm, move by the reading, read again).
- **Drawings:** keyways (width from the cutter, depth below the crown, on centre, where it runs), flats (size across), cross-holes (drill size, position from the end, through). The customer checks them from the stamps; a one-sided tolerance (+0.1/−0) measures a miss against the band.
- **Jobs:** keyed shafts, D-flat pins and clevis pins on the board; Ways up name machines, cutters, a collet chuck, an edge finder and M1–M4. Ways up now go per feature (what fixes the shaft Ø; what fixes the keyway), with the smallest set of two or three when one thing alone won't.
- Simplified: a part's milled cuts share one angular frame (re-clamping assumes the same face up); a milled part isn't re-turned on the lathe.
- **Milling demo** (`game/demo.ts`, `play/?demo=mill`): a shop with the slide, end mills, an indicator and the worn mill bought, five turned parts in the tray and four milling jobs (keyway on the slide, D-flat, clevis cross-hole, long keyway on the mill). The store never saves a demo; "Back to my shop" reloads the career untouched. Linked from the landing page, the Mill screen and Paperwork.
- Also fixed: the Market showed the vertical slide as owned once the Acme tap was bought; a mill bought but not yet used left its tab on "Setting up…".

## 0v. Every career its own shop (lathe, market, customers)

- **Run variant** (`game/variant.ts`), rolled from the career's seed: each worn part of the Southfield (cross-slide nut, gib, headstock taper, three-jaw scroll, tailstock offset, spindle bearings, spindle stiffness) is placed between kindest and worst; one part is rolled near its worst and one near its kindest. Bands keep every restoration worth doing (backlash > 0.2, tailstock > 0.06 off, bearings > 0.03). The previous owner leaves a note about the worst of it, in words, not numbers.
- **Market:** item prices ±20 % per run, bar ×0.85–1.2, and one item going cheap this month (a note on the market board). `itemPrice` / `stockPrice`; the job board's Ways up show this run's prices.
- **Seeds:** a new career rolls a new seed; Paperwork → Career shows it and starts a career from one you type, so a seed shared is the same shop. `newGame(seed)` with a fixed seed and no `varied` is the classic machine (tests, fixtures); older saves keep their machine and catalogue prices.
- **Customers per run** (`rollClients`): each regular keeps their core priority (neighbour and bike shop: cost; restorer: precision; makerspace: speed) and rolls a second, plus pay ×0.85–1.2, fussiness (their tolerance range ×0.75–1.35), how often they call, and a liking for each job shape. The Jobs screen lists them in plain words ("pays well, fussy, rarely calls"). Priorities now bite at delivery: a customer in a hurry takes twice the late penalty and is pleased by early.
- **A guest customer** turns up between days 6 and 12, one of three per run: Saltmarsh Boatyard (stainless and bronze, quick), Pendle & Daughter clocks (small brass, tight, pay well), Ashby Model Engineers (crank axles, eccentrics, studs for live steam). Each has their own materials, threads and briefs.
- Ways up now search pairs and threes of upgrades when nothing alone helps (a part where the calipers and the backlash are equally to blame).
- Checked: the arc plays through to the 127 gear on five varied lathes (career test), and the browser suite runs on varied lathes.

## 0u. The job board: jobs from features, pitched against the shop

- **Generated jobs** (`game/jobgen.ts`) replace the old template pin/spacer/bushing. Each customer has its own shapes: pins, axles, spacer sets, bushes, stepped shafts (one journal, or two that must run true — TIR), studs in 13 standard threads (`studSpec` builds the 2A/6g limits and the customer's nut from size and pitch, within 0.012 mm of the hand-entered specs), eccentrics and spigot blocks. The restorer calls once the story has introduced him; metric work appears only once the 127 gear is possible.
- **Can the shop do it?** (`game/reach.ts`) A planning estimate per feature: the band the shop can hold is the larger of what its best instrument can tell (3σ + bias) and what the setup puts in (dial, backlash, gib, bearings, headstock taper or tailstock offset, the work springing; best of chuck / tailstock centre / between centres / four-jaw). Fitted so each key job of the arc is in reach or a stretch when the story offers it [BAL].
- **Ways up:** each open upgrade (R1–R5, instruments, four-jaw, carriage stop, the 127 gear) is tried on a copy of the shop; the ones that move the job are listed, and when nothing alone gets there, the shortest chain that does (four-jaw + indicator).
- **Pitching:** tolerances are set from what the shop holds now — 60 % in reach, 28 % just past, 12 % well past — never tighter than the fully upgraded shop can hold, and inside each customer's own range. Pay rises with tightness and reach; out-of-reach offers stay 6–10 days. The board keeps three offers and always one in reach.
- Not yet: a per-run seed for the inherited machine and market (the replay half of the plan).

## 0t. Built to grow: component registry, tooling made to a drawing, story as data

- **Machine components** (`game/machine.ts`): one entry per lathe part (ways, cross-slide nut, gib, tail stud, tailstock, bearings, headstock, chucks, banjo, motor) with its record line and whether it is done. The Restore tab and the ledger's machine record are built from it; a new restoration is an entry plus a card.
- **Tooling is a made part** (`game/tooling.ts`): carriage stop, bar stop and the new **mandrel** each have a drawing. Make it the quick way (a fixed, middling result) or turn it yourself and fit the part you made: it is judged from its measured geometry, and those numbers become the machine's. A stop's repeatability follows its seat face finish (`cond.stopRepeat`, bar-stop sigma); the mandrel's diameter, taper and run-out are what a bore mounted on it gets. The R3 clamp stud's thread verdict sets how well the tailstock locks. Replace the worst piece of kit and the parts get better. Save v9 moves the old stop flags into `g.tooling`.
- **Story as data** (`game/story.ts`): `BEATS` (when → jobs + notes + flag, idempotent, so old saves catch up) and `GOALS` (the shop's Next line: the first goal whose condition holds). A new customer arc is entries in those two lists and jobs in `jobs.ts`.
- Not modelled: the conversion gear's tooth spacing does not change the lead (a spacing error averages out over a revolution; its effect is far under the job tolerance).

## 0s. The finale: metric threads and the 127 gear

- **Metric on an inch lathe.** A conversion train on the banjo (`cond.metricTrain`) puts metric pitches on the gear chart. The 127 is exact; the 47/37 pair cuts 0.021 % long (47/37 = 1.27027). A metric pitch on an 8 TPI leadscrew has no thread-dial relation, so open the half-nut and the next pass lands out of the groove: the procedure is close it once, and at the end of each pass stop, wind out, **reverse** (new motor switch), run back, stop, wind in to the number, forward. Reversing with the tool in the cut drags it on its back: the spindle stops.
- **The project** (unlocked once the magneto shaft is delivered; Lathe → Restore → Project, then its own Gear tab). Route: the true 127, or the 47/37 pair (a plate with two rings, two smaller gears).
  1. *Dividing plate*: an aluminium disc on the faceplate, threading gears on (40 TPI: 500 leadscrew divisions per spindle turn), the leadscrew turned by hand (wheel, 100 divisions), 0.6 division of lash in the train. Drill five holes by hand, then *carry on round*: if your average step is within 0.02 division of the true one you're carrying the fraction and it continues from the first hole (no drift); if you've been rounding, it carries your constant step on and the error piles up (the last space short, or the holes run right round past the first).
  2. *Blank*: turned on the lathe from a Ø170 × 25 disc: face, drill, bore ⅝ in, outside to (N+2)/20 in, part off, face the back to ½ in. Checked for bore, width, outside, and outside-to-bore runout (from the setting poses).
  3. *Fly cutter*: rough it out, then hold it to the template: each flank and the tip shows metal proud or light; grind a side by 0.01/0.03/0.06 (±⅓). Past the line you start again.
  4. *Teeth*: vertical slide (market, 95 ¤). Blank and plate on the arbor; touch the cutter on (the cross-slide reports the first mark), zero, wind in the whole depth (108 thou), two turns of the vertical slide for a pass, next hole. Three by hand, then the rest at the last depth.
  5. *Mesh test*: tooth thickness from depth (2·Δ·tan 14½°), worst spacing at the pitch line, runout and form error decide: binds / rattles / tight spot / gritty / sweet. Anything but *binds* goes on the banjo.
- **The last two jobs**: Lindqvist's M10 × 1.5 brake anchor stud (either train), and the makerspace's M12 × 1.75 feed screw, 150 long with 110 of thread, lead within 0.02 over 100 mm. The 47/37 train is 0.0213 over 100 — just out. The screw is long and thin: tailstock centre, R4.
- Balancing playthrough now ends at the feed screw: an ideal player is done on day 10 with cash to spare.

## 0r. A customer's thread

- **The adjuster stud** (Spoke & Chain, offered once R3 is done): ½-20 UNF, 20 long from the end of a 40 mm stud, inspected the way the customer would — with their nut (`tryNut` against the ½-20 2A/2B spec, `AXLE_STUD`). 20 TPI is even, so the half-nut picks up on any line; the test closes on whatever line comes round next and gets one clean thread.
- **Job features** gain `thread` (the nut test, plus the pitch Ø shown). The lathe's *Try the nut* button uses whichever nut fits the thread on the work (the clamp nut for 13, the customer's for 20).

## 0q. R5: the headstock bearings, and the arc so far

- **Bearings.** The headstock's plain bronze bearings have 0.05 mm clearance as found (`cond.bearing`). The spindle's stiffness at the tool falls with clearance beyond 0.012 (`spindleStiff`: ~26 kN/mm as found vs 60), which shows up as more deflection and an earlier chatter limit, and the finish is ~11 % rougher (`bearingRa`). The earlier arc still balances (all tests unchanged).
- **R5.** *Lift test* (needs a dial indicator; reads the clearance ±0.002, to the instrument's resolution). *Bearing caps* wheel (1 turn ≈ 0.02 mm), set them (15 min; 10 % scatter). *Run it in* (20 min at 760): the headstock's temperature after the run comes from how tight they are — over ~55 °C is too tight (back them off), over 0.025 mm still rumbles. Done when a run-in comes back right. Nothing reveals the clearance except the lift test.
- Story: once R4 is done, a margin note points at the bearings. The balancing playthrough now runs on to the magneto shaft (day 6 for an ideal player; cash never under a week's rent).
- Save v8 (loose bearings for older saves).

## 0p. Between centres, and where each setting's axis was

- **Poses.** Every setting a part is held in now records where its axis of rotation sat, in the part's own frame (`wp.poses[setup]`). A three-jaw puts the axis on whatever surface it grips, off by its runout in a random direction; the four-jaw puts it where the jaws were dialled; a pulled-out bar starts from the raw bar. Flipping a part mirrors the poses; parting gives the piece the end's record. Runout between two surfaces is twice the distance between their settings' axes — the indicator reading in the lathe and the new **TIR** inspection feature both use it.
- **Centre holes remember the axis** they were drilled on (`wp.centreAt`). Between centres the part turns about the line through them, so every mounting between centres lands on the same axis: turned end for end, the second end comes out true to the first.
- **Between centres.** Setup → *Centres* (10 min: chuck off, catch plate and spindle centre on). Only parts with a centre hole in each end go on; a dog takes the left 14 mm (or a fifth of a short part), and the tool can't go there (collision, and the feed knocks off short of it). The spindle won't start until the tailstock centre is in. The work is a pinned–pinned beam (∫m²/EI by the same prefix sums), the tailstock's set-over still tapers it, and parting is impossible (centre in).
- **The magneto shaft** (Lindqvist, after the axle): 120 long, Ø15 body, Ø10 journals 18 long at each end, journal A to run within 0.02 TIR of journal B in V-blocks. Between centres it comes out at the noise floor (0.004); done in the three-jaw, turned round on the body, it's 0.04–0.08 and fails. A dialled-in four-jaw also passes — a fair alternative. Job drawings now draw stepped parts and the runout callout.
- Tests: `tests/centres.test.ts` (loading rules, beam, the shaft both ways).

## 0o. The tailstock centre, and R4 (lining the tailstock up)

- **Centre drilling.** A No. 2 centre drill is in the drill rack (1.98 pilot × 2.4, then a 60° countersink out to the 4.76 body). Fed with the quill like any drill; it leaves a countersink. `centreHole(wp)` finds one by shape at either end: an opening between Ø1.8 and Ø12 that narrows going in (a plain drilled hole doesn't count). Because it's geometry, it survives pulling the bar out, flipping and parting without bookkeeping.
- **Live centre.** Tailstock → *Live centre* puts it in the quill; the quill wheel winds it up. It stops where its 60° point meets the countersink and then holds the end (`tail.centre.seated`). No hole: it stops on the face. No clamp stud (R3): the tailstock slides back. With it in you can't face the end, part off (the work closes on the blade) or run the tool into the point or the housing (`barCollision` now checks the centre for every tool).
- **Mechanics.** Supported work is a propped cantilever: compliance c(z) − g(z,L)²/c(L) by the unit-load method from the same prefix sums as the cantilever (variable section kept). At the end it's ~50× stiffer, mid-length ~4×. The tailstock's set-over (`cond.tailOff`, 0.11 mm towards the operator as found) moves the work's axis linearly from the jaws to the centre, so a parallel cut tapers: a new error source, *Tailstock off centre (taper)*, in the breakdown.
- **Long work.** Up to 300 mm out of the chuck (bed room). The spindle won't start on unsupported work longer than 12 diameters (it would whip); below that the physics decides (deflection, chatter).
- **R4.** Loosen the tailstock, turn the set-over screws (a wheel, 1 mm a turn), lock it (8 min). Screws move it 5 % off what they say and locking nudges it ~0.004. The witness lines only show a set-over past 0.25 mm, so the job is a test cut: skim near both ends at one dial setting, measure both, move half the difference (scaled by length over collar spacing). R4 counts as done once it's within 0.02. The machine record says "alignment unknown" until then, never the number.
- **The axle.** After the eccentric or the block: the makerspace's printer axle, Ø12 +0/−0.03 end to end over 150 mm, from 5/8 in × 250 bar (new in the market). With the tailstock as found it tapers ~0.15 on Ø and fails; after R4 it passes (`tests/axle.test.ts` does the whole thing: face, centre drill, pull out, centre in, test cut, set over, size by spring passes, centre out, part off, deliver).
- Save v7: every saved surface gains a zero `tailstock` contribution; the sim gains `tailOff`, `tailLocks` (from R3), `tail.centre`.

## 0n. Landing page; the game moves to /play/

- **Layout of the site.** `index.html` at the root is the landing page (plain HTML + `src/landing/`, no React); the game is `play/index.html`; the 3D spike stays at `spike.html`. Saves are untouched (IndexedDB is per origin, not per path).
- **Installed copies.** The manifest's `start_url` is now `./play/` (scope `./`). Home-screen icons installed before the move still open `./`: the landing page sends a standalone-mode launch straight on to `./play/`. The service worker still lives at `/sw.js` and is registered from the game with scope `../`; it precaches `./` and `./play/` and the game's assets, not the landing page's fonts or screenshots. Navigations are cached per page and fall back to the right page offline.
- **Look.** A sheet off a green engineering pad (pale green, five squares to the heavy line, the printed margin line, a double header rule), with the game's ink, drafting blue and red pencil. Source Serif 4 for text, IBM Plex Sans Condensed for lettering, IBM Plex Mono for numbers (self-hosted via @fontsource). Drawing conventions where they carry information: item balloons and a key on the hero screenshot, detail and section labels, a title block. The two demos have fixed layouts (nothing reflows while you use them; the e2e checks their height). The game's page background is now the same pad; its panels stay cream, like sheets laid on it.
- **Content.** Short on purpose: a two-line pitch, then four things that make it different (handwheels on a worn machine, threading with a thread dial, the four-jaw, inspection), one or two sentences each. It doesn't walk through the jobs or restorations — that's the game's to reveal. Real screenshots only (`public/shots/`, from `scripts/shots.mjs` on two fixture saves plus the spacer report fixture).
- **Two working models.** The cross-slide with the real 0.38 mm of slack (drag the dial, or arrow keys; the dashed outline is where the dial says the tool is), and a 32-tooth thread dial on the 8 TPI leadscrew at 13 TPI and 95 rpm: the half-nut drops on the next whole tooth after you close it, and only multiples of 8 (numbered lines) pick up an odd thread. Nothing moves until the visitor starts it.
- **Tests.** `e2e/landing.spec.ts` (images load, slack in the cross-slide, the half-nut result, the Play link opens the game); `app.spec.ts` checks the manifest's start URL resolves to `/play/`.

## 0m. Square stock in the four-jaw
- Sawn 1 in square steel blocks (45 mm) in the Market. The three-jaw refuses them. In the four-jaw a block is modelled whole (like a part for a second op, `jawZ` = what's in the jaws) and comes out to the parts tray; its history's base is the square section extruded (`PartGeom.profile`), so it's never "round": the lathe always cuts against its solid's rays, and the indicator rides the flats at the jaws to dial it in.
- Ray tables also carry the exact furthest material per slice (`rmax`, from the slice's vertices), so a square's corners (between rays) are in the swept outside and get cut, not trimmed for free.
- Calipers on a solid read its width across (not an area-equivalent diameter), so a square reads across the flats.
- Inspection checks a part both ways round and reports the better fit, as an inspector would turn it to the drawing. New `ecc` reference: `ref: 'body'` (concentric to the outside further along), for the makerspace's spigot block (Ø16 spigot on a 1 in square block, on centre within 0.10, 40 long), offered when the four-jaw arrives.
- Test: block bought → refused by the three-jaw → four-jaw, dialled in on the flats → faced, spigot roughed, measured, finished → turned round, gripped on the square, dialled in, faced to 40 → passes (Ø15.971, on centre 0.000, 39.998).

## 0l. Balancing pass: the first arc (2026-12-15)
`tests/career-arc.test.ts` plays the arc as a diligent player (machining is tested elsewhere; parts are made to the middle of each drawing and the time booked as 1.5× reference hours), on three seeds: hinge pin → R1 (tap) → spacers with stops → bushing unlocked → R3 → eccentric offered → micrometer → bushing → four-jaw + indicator.
- **Gates all open in order** and nothing dead-ends. Bushing unlocks from an in-spec ±0.05 delivery (the spacers); if those fail, template work steps tolerances down (stretch jobs at 0.6×) until it does. The eccentric unlocks from R3 or the bushing.
- **Money is comfortable, as ECONOMY §4 intends** ("overheads exist to make scrap felt, not to threaten"): cash never below a week's rent; everything the arc needs (tap, micrometer, four-jaw, indicator) is affordable by shop day 5 without grinding. Left as is; if purchases should feel heavier later, raise PACING rather than prices.
- **Changed:** the four-jaw to ECONOMY §2's 120 ¤ (was 95). The shop's “Next” line now walks the whole arc (tap → R1 → micrometer for the bushing → R3 with its guide → four-jaw and indicator for the eccentric → how to make it → otherwise “take a job or end the day”).
- **Noted, not changed:** the clock moves with real machining time and action costs, so a whole arc takes about a shop week; deadlines (3–7 days) never pinch a player who keeps going. Fine for the MVP.

## 0k. The four-jaw chuck (D-3, first off-axis work)
- **Part history** (`geom/history.ts`): a part that leaves its own axis carries `geom` = its starting half-section + a list of *settings*, each `{ machine, pose (4×4, part → machine), cut }`. Lathe settings store the radius map cut about the spindle; a mill setting will store a height map (owner note: milling later — same pattern, per-frame map in the machine's frame, one boolean per setting). The solid is rebuilt from the list (`buildSolid`, cached by content); saves store the list.
- **Four-jaw** (Market, 95 ¤; swap chucks in Setup, 15 min): work goes in centred by eye (0.15–0.6 mm out). Dial-in panel: indicator (DTI or the new 0–10 mm plunger dial indicator, 35 ¤) on the outside at a chosen height, chuck turned by hand, chuck key on each jaw pair (2 mm per turn, a little scatter and cross-talk). Within 0.03 mm it is runout (radius map as before, chuckE). Further out the lathe cuts against the spindle-frame map (outside swept to R + e, hole around the axis), with a 36-ray table giving coverage → interrupted cut (load × coverage, extra wear, caption, binder page). The first cut commits the jaws.
- **Unchucking** commits the setting to the part's history and rebuilds its own-axis map from the solid (also when a part with a history is cut in either chuck on its own axis). Calipers on such a part measure the solid; inspection has a new `ecc` feature (throw = outside centre to bore centre) and measures od/id from the solid.
- **Job:** the restorer's oil-pump eccentric (Ø18 boss thrown 2.00 ± 0.05 from a Ø10 bore, 16 long), offered after R3 or the bushing, with a note pointing at the four-jaw and the dial indicator.
- WASM loads lazily (`app/geom.ts`) when a four-jaw is owned or a part has a history; runtime-cached for offline after first load, not precached.
- **Frames.** Each setting also records `after` (machine frame → the part's frame from then on: the way it was held, own axis back on the axis) and its cut records the work's extent `z0…zEnd`, so facing and parting trim the solid. Older settings without `after` use the inverse pose.
- **Parting off-centre work / parts with a history** works: the piece takes the history up to now plus this chucking's cut from its parted face (`historyForPiece`), its own-axis map rebuilt from its solid; the bar left in the chuck commits as usual, trimmed at the parted face.
- **3D view** draws such work from its solid in the spindle frame (`spindleFrameMesh`: history posed + this chucking's cuts, rebuilt at most 4×/s while cutting), so an eccentric visibly wobbles; the four-jaw shows four jaws sitting where they hold the work.
- Not yet: square/odd stock in the four-jaw; picking up a thread in the four-jaw.
- Tests: `tests/fourjaw.test.ts` (rays/coverage geometry; dial in to < 0.01 mm; the eccentric from bar to a passing inspection, throw 2.000), `e2e/fourjaw.spec.ts`.

## 0j. 3D spike (D-3)
See docs/SPIKE_3D.md. manifold-3d works in the browser and on a throttled phone profile when booleans run per setup (chucking ~0.1–0.2 s at 4× CPU slowdown, unchucking < 15 ms); per-frame coverage must use a precomputed ray table. `src/geom/solid.ts`, `tests/spike-solid.test.ts`, and a demo at `/spike.html` (not cached offline, not loaded by the game).

## 0i. Z zero survives tool changes; each tool is touched off (owner choice, 2026-12-14)
- A tool change used to re-zero the Z readout 3 mm past the end of the bar (where the new tool is brought up), silently replacing the player's zero — the guide then said “Z ≈ −55” for a 50 mm pin. Now the readout is the carriage's: it keeps the zero, and since each tool sits differently in the post it is out by the difference after a change (the parting blade by 3.4 mm) until you touch the new tool off and zero again. Chucking new work still starts the readout at the work.
- With the spindle stopped, bringing a tool up against a face it was clear of is a Z touch-off (“The blade is up against the work. Zero Z here…”), not a crash.
- The first-job guide splits parting into: fit the blade → touch it off on the end of the bar and zero Z → part at Z −52 (50 + the 2 mm blade). The binder's parting page says the same. Info events (this one, “the half-nut is closed…”) now show as captions.

## 0h. Single-point threading (D-4, Q-6)
- **Leadscrew and thread dial.** 8 TPI leadscrew, 32-tooth thread dial (numbered lines 1–4 every inch of carriage travel, half lines between). The change gears tie leadscrew to spindle all the time; the sim counts spindle turns (its fraction is the spindle angle) and leadscrew turns. Dial reading D = leadscrew turns + 8 × carriage (in). The half-nut can only drop in where D is a whole number, so closing the lever waits for the next mesh. The chart on the apron is the classic one (even — any line; odd — numbered lines; ½ threads — 1 or 3; divisors of 8 — anywhere) and it falls out of the arithmetic rather than being coded.
- **Helix on a radius map.** Every slice of a helix is the same shape, so the work keeps the slice at spindle angle 0: while the half-nut is closed the tool's form is stamped at z ≡ phase (mod pitch) as the carriage passes. The phase of each engagement (from the carriage position and spindle angle at the mesh) is compared with the first pass; more than 0.03 mm out is a crossed thread, and the stamps really do land on the lands. The top slide's deliberate z offset (flank infeed) shifts the tool, not the phase.
- **Top slide swing.** 0° (parallel, facing) or 60.5° from the bed (29½° off the cross-slide). Swung over, top-slide travel moves the tool in and left along the trailing flank, so the trailing flank is held and the leading edge does the cutting — the sim reproduces this without special-casing.
- **60° HSS threading tool** with a 0.24 mm flat (≈ p/8 at 13 TPI). Chip load per turn is the area the form takes; chip thickness = area ÷ flank contact; chatter width = flank contact (plunging on both flanks chatters sooner).
- **Gauging.** The old clamp nut (1/2-13 2B, pitch Ø 11.46) is run on pitch by pitch: won't start / binds after N turns (taper) / snug / runs on / rocks / crossed. Three wires (0.0444 in) under the micrometer read M; PD = M − 3W + 0.866p. Pitch diameter in the sim is the median radius over whole pitches (where groove and land are equally wide), so thin crossed lands read small, as they do over wires.
- **R3 tailstock clamp stud** (story note after R1): ½ in bar in the rack, ½-13 for ≥ 18 mm, 46–54 mm long. Fitting it locks the tailstock: drilled holes run less oversize.
- Crashes: with the half-nut closed the carriage stop or the chuck jaws stop the carriage and the belt slips. Winding out less than the slack between passes drags the tool back over the crests and shaves them — a real mistake, left in.
- Tests: tests/threading.test.ts (a 13 TPI thread to 2A pitch Ø in 14 passes on the same line; numbered lines in step, a half line crosses; the leadscrew drives one pitch per turn; nut and three-wire checks), e2e/threading.spec.ts.
- **Guided first thread** (game/tutorial.ts THREAD_STEPS, 17 steps): started from the R3 card (“Guide me through my first thread”) or restarted from Paperwork. Chuck the ½ in bar → turn Ø12.55 → threading tool → 13 TPI gears → top slide 29½° → slow speed → find the surface and zero the cross-slide → back to the start → first depth on the top slide → drop the half-nut in on a number → open it at the line → out a full turn, back, in to 0 → repeat lighter → try the nut → part off → fit. The profile shows “thread ends” and “part here” marks while it runs. Live hints: crossed thread, half-nut still closed past the end, too fast, point dragging over the thread. The coach now runs any of several guides (`activeGuide`); the first job's takes precedence.
- Not yet: picking up a thread after re-chucking (always crosses), metric threads (127-tooth gear, later job), inside threads (the Acme nut still uses the bought tap), tool squaring with the centre gauge (the tool is assumed square).

## 0g. Browser playthroughs gate every deploy (M2-22)
- `npm run e2e` (Playwright, `e2e/`) plays the production build in a Pixel 7–sized and a desktop Chromium: the guided first job from the shop to the end of the first pass by dragging the wheels, then stops the spindle mid-cut and backs off both ways; a touch drag on a wheel that slides off it must not scroll; the arrow keys; the batch inspection report from a fixture save; manifest + offline reload. Any uncaught page error fails a test.
- CI runs it after the build and before deploy; on failure the report, traces and screenshots are uploaded as an artifact. Locally, `PW_CHROME=/path/to/chrome npm run e2e` uses an installed Chrome.
- Checked that the playthrough fails on the old stuck-tool bug (spindle stopped, tool in the cut).
- Found while writing it: hosts that send `Vary: Origin` made the offline cache miss module scripts (blank page offline). The worker now matches with `ignoreVary`.

## 0f. Batch inspection report and install to home screen (2026-12-14)
- Delivering a batch shows the set: every part's length against the tolerance band, filled dots for lengths pulled to the bar stop, the spread and the stacked length. All within 0.05 mm of each other is a matched set (+2 relationship when in spec). Per-part tables fold away.
- Keys follow the screen: ↓ winds the cross-slide in (the tool comes down onto the work in the profile view), ↑ winds it out. The machine's keys work the same whichever wheel has focus; only the measuring dial takes the arrows for itself.
- The site is an installable app: manifest, handwheel icons, and a service worker generated at build time (vite.config.ts) that precaches the build and drops the previous one on each deploy. The page is network-first so updates arrive when online; assets are cache-first. Paperwork offers "Install Workshop" (Chrome/Android) or the Share → Add to Home Screen steps (iPhone).

## 0d. Batch spacers: shop-made tooling pays back (2026-12-14)
- The bike-shop spacers (qty 4, length 12 ± 0.1) are now a batch job. The bar stays in the chuck: turn, drill, part off, then pull the bar out for the next one.
- **Pulling out by eye** against a rule is ±½ mm, so lengths wander and each part needs facing back. **Bar stop** (make it on the free lathe from ≥70 mm of steel, 45 min): set it once at the current stick-out, then each pull lands within ~0.01 mm and saves 2 min.
- The **carriage stop** now counts every time the carriage comes up against it (1½ min saved each). The Paperwork ledger lists both stops with uses and minutes saved.
- The tool must be wound clear before the bar is pulled out, because the bar comes out towards it.
- Save format v4 (bar stop state); older saves upgrade.

## 1. What was built

A playable vertical slice through M0–M3: the architecture from TECHNICAL_ARCHITECTURE.md with a pure, tested simulation core, and the D18 opening played end to end, through restoration R1 (cross-slide nut).

| Area | Plan tasks covered | Notes |
|---|---|---|
| Scaffold, strict TS, Vitest, boundary check | M0-01, M0-03 (script, not dependency-cruiser) | `npm run check:boundaries` |
| Units, seeded RNG, content schemas (Zod) | M0-04, M0-05, M0-08 | Branded `Mm`/`Inch` at the mechanism boundary |
| Profile engine, sweeps, queries | M1-01…M1-03 | See simplification S1 |
| Mechanism + backlash | M1-04 | T-BKL-01 exact |
| Southfield 9" definition | M1-05 | Imperial dials, 7 speeds, 6 feeds |
| Kinematics, Kienzle forces, power/stall | M1-06, M1-07 | |
| Deflection (stepped cantilever, exact integral) | M1-08 | Prefix-sum ∫(z−s)²/EI(s) ds |
| Surface finish, Taylor wear, chatter limit | M1-09…M1-11 | |
| Cook's temperature, lubrication, HSS softening, chip colour | M1-12 | |
| Lumped workpiece temperature, thermal size error | M1-13 | |
| Work hardening, BUE (threshold models) | M1-14 | |
| Three-jaw pose (seeded runout) | M1-15 | Runout readable with DTI |
| Instruments: rule, calipers, two mics, tele gauges, DTI | M1-16, M3-22 (part) | Hidden truth, bias, σ, quantisation, warm reading |
| Error breakdown with diagnose-first + interaction residual | M1-17, M1-24, M4-13 (part) | T-ERR-01 holds per sample |
| 3D station (Three.js, parametric model) | M1-18 (lite) | Vertex-coloured machined vs stock surface |
| 2D profile view, phone-first, cut animation | M1-20 | Tap to pick measuring position |
| Handwheel (drag, fine 5:1, wheel, keys) + increments | M1-21 | All input goes through the simulated nut |
| Assisted passes: feed-to, face, drill, part off; touch-off assists | M1-22, M4-06 (part) | |
| Parametric diagnostic audio + captions | M1-23 | Clean / chatter (model pitch) / squeal / labouring |
| Clock, inventory, bench + drill press bracket model | M2-01…M2-03, M2-04/05 (simplified) | Bench is a process model, not geometry |
| Drill jig, tooling ledger, fit judging | M2-06, M2-07, M2-10 | |
| Customers, jobs, inspection reports, job cards | M2-08, M2-09 | |
| Classifieds, seized lathe, freeing | M2-11, M2-12 | |
| Shop diorama (2D line-art), binder (21 entries) | M2-13 (2D), M2-14 | |
| First-30-minutes script | M2-15 | |
| IndexedDB autosave, `.workshop` gzip export/import, migration runner | M2-16 | |
| Economy v1 (price index × pacing, rent, power, pay formula) | M2-18 | |
| HSS regrind | M2-19 | |
| Restoration R0, R1 (nut: fit → backlash), R2 (gib adjust) | M3-03, M3-05, M3-07 (adjust only) | |
| Template jobs, 3 more customer key jobs, capability record | M3-18, M3-19 (part), M3-20 (part) | |
| Carriage stop | M3-21 (part) | |

## 2. Not built yet (next, in plan order)

free play (M2-20), metric threading and inside threads (M3-06 remainder), tailstock and spindle restorations (M3-08, M3-10), between-centres (M3-09), feature editor / capture (M3-14, M3-16), DFM rules (M3-17), auctions (M3-23), full binder (~60 entries), tablet layout, worker thread for the sim, art spike outcome, CI pipeline.

## 3. Engineering content (status)

All equations are in `src/sim/physics.ts`, one function each. Test tables in `tests/test-tables.test.ts` (T-KIN-01, T-RA-01/02, T-DEF-01/02, T-TAY-01, T-BKL-01, T-THM-01) and `tests/lathe.test.ts` (T-ERR-01, determinism, material-only-removed). T-DEF-01's expected value corrected to 0.00917 mm (F·L³/3EI for d = 20, L = 60, F = 200 N).

Every cutting constant in `src/content/materials.ts` (k_c1.1, m_c, Taylor C/n, BUE speed) is a **placeholder marked VERIFY** until research R-2/R-3 is done. Balancing constants are named and labelled in `src/sim/lathe.ts`:

| Constant | Value | Status |
|---|---|---|
| ζ (effective damping incl. process damping) | 0.08 | BAL/VERIFY (spec suggests 0.02–0.05; raised so typical hobby cuts don't all chatter — owner decision) |
| Tool-side stiffness | 6 + 34·gib kN/mm | BAL |
| Spindle stiffness | 60 kN/mm | BAL |
| Share of heat into work η_w | 0.15 | VERIFY |
| h_min (rubbing) | 0.02 mm | BAL |
| Edge recession at W = 1 | 0.03 mm | BAL |
| BUE edge growth | 0.02 mm (makes the part **undersize**) | BAL — see D-2 |
| Drill oversize | N(0.05, 0.02) mm | VERIFY |
| Feed knock-off error | σ 0.08 mm by eye, 0.01 with carriage stop | BAL |
| Chip-colour bands | 330 / 420 / 500 / 600 °C | BAL |
| Nut fit → backlash | 0.03 + 0.35·(bore − 10.25) + 0.8·(body clearance − 0.05) mm | BAL/VERIFY (R-6, R-10) |

## 4. Decisions needed from the owner

Answered by the owner on 2026-12-14:

- **D-1 Backlash under load — keep the slice's model.** The slide is held by gib friction and the load takes up a fraction (1 − gib/0.7) of the slack, so a careful one-direction approach on a worn nut costs nothing and the error shows when you reverse to correct an overshoot. The lost-motion check stays the diagnostic. SIMULATION.md §3.3 should be updated to match.
- **D-2 BUE sign — the part comes out undersize.** The built-up edge protrudes past the cutting edge and cuts deeper: −0.02 mm on radius, as coded.
- **D-3 Part geometry — two representations.** Work turned on centre stays a radius map sampled every 0.05 mm (S1): exact diameters, cheap on a phone. Off-centre turning (four-jaw), cross-drilling and milling are wanted, so a part converts to a true 3D solid (manifold CSG, M3-11…M3-13) the first time it leaves the spindle axis, and later cuts subtract from the solid. Inspection, drawings and the 3D view read either. Exact lines and arcs for turned profiles aren't needed. Threading will interpolate between samples where wire measurement needs it. Order: threading → four-jaw off-centre (first 3D use) → mill.
- **D-4 Threading — in the MVP.** Single-point threading on the lathe (Q-6 answered yes); the bought tap stays as the early route for R1.

## 5. Shop-practice items for the machinist reviewer

Setup and handling times (chuck 1 min, tool change 3 min, free seized lathe 2.5 h, tap nut 25 min, install 40 min, gib adjust 35 min, carriage stop 55 min); bench times (layout 9 min/part with a rule, 13 with calipers; jig 0.5 min); the Southfield's 0.38 mm worn-nut backlash and 0.08 mm chuck TIR; whether a 5/16 bolt in a 5/16 drilled hole should count as "no fit" (it does here, with a 0.12 mm minimum clearance).

## 6. Simplifications introduced (to add to SIMULATION.md §16)

- **S1** The keep profile is a radius map sampled every 0.05 mm in Z, not exact lines and arcs. Tool envelopes (nose arc + 10° trailing edge) are evaluated exactly at every sample, so diameters are exact. Only shape between samples (fillets, chamfer corners) is limited to 0.05 mm.
- **S2** Depth of cut is taken at the leading edge of the nose. Pass statistics use the 90th percentile, so a brief overshoot into a shoulder doesn't define the pass.
- **S3** Facing always goes to centre (or to the bore), and a face can't be deeper than 2.5 mm per pass.
- **S4** The parting blade separates the part instantly once fed to centre. Chatter uses the full blade width against 1.6 × b_lim.
- **S5** Runout is reported as 2e for surfaces from an earlier setup and 0.004 mm for surfaces from the current setup. It doesn't yet feed into part concentricity (that needs M3-12 CSG).
- **S6** The sim runs on the main thread, not in a worker. A cut step costs well under the 4 ms budget on desktop; this hasn't been measured on the reference phone.
- **S7** The shop diorama is 2D line art, not a 3D scene.

## 7. Performance

Single-file bundle 938 kB (260 kB gzip) including Three.js, which is well inside the 3 MB budget. The full test suite (25 tests) runs in about 1.5 s.

## 8. Contract changes

None to the documented contracts. `MachineCommand` gained `touchOff`, `jogZ`, `partOff`, `regrind` and `zero` variants, and the X slide state gained `pZero` (the zero-anchored ideal frame used by the error breakdown).

## 9. Known issues

On a phone, the controls scroll under a sticky view, which works but isn't yet the bottom sheet that GAME_DESIGN §23 asks for. The 3D model is simple boxes. Template jobs offer only spacers, bushings and pins. Parted-off parts can be re-chucked for second operations: either end out, with a chosen grip. They keep their geometry and records, the jaws become a hard stop, earlier surfaces carry the new chucking's runout, and the part returns to the tray when you unchuck it. Concentricity isn't on any drawing yet, so the runout only shows on the DTI. Chucking, and every tool change, rapids the tool to a safe start position just past the end face; the dials still need touching off.

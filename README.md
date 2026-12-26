# Workshop (working title) — MVP vertical slice

A puzzle-driven machine-shop game: buy a seized old lathe, make the parts that bring it back to life, then use it to make everything else. This repo is a playable vertical slice of the MVP defined in `docs/` (D19), built to the architecture in `docs/TECHNICAL_ARCHITECTURE.md`.

**Play:** https://jackhale98.github.io/workshop/play/ · **Landing page:** https://jackhale98.github.io/workshop/ (both deployed from `main` by `.github/workflows/pages.yml`).

## How you machine

The lathe runs in real time and you work it by hand. Crank the carriage, cross-slide and top-slide handwheels by dragging them; on a desktop you can also use the arrow keys, `[`/`]` and PgUp/PgDn, with Shift for slow moves. You throw the power-feed lever (Space) and knock it off yourself, and you feed the tailstock drill with its quill wheel. Metal comes off wherever your hands take the tool. Feed per revolution, depth, load, chatter, rubbing, chip colour and finish all come from what your hands actually did. The carriage wheel gears down 6:1 near the work (D21). Step-by-step assists and automatic passes are still there, in a collapsed "Assists" panel.

## Run

```bash
npm install
npm run dev            # http://localhost:5173 (landing page) · /play/ (the game)
npm test               # engineering test tables, determinism, career playthrough, persistence
npm run typecheck
npm run check:boundaries
npm run build          # dist/
npm run build:single   # dist-single/play/index.html — the game as one self-contained file
npm run e2e            # browser playthroughs on the build (phone + desktop); PW_CHROME=… to use your own Chrome
```

## What you can play

1. **Day 1:** you've taken over a small shop. The previous owner's **Southfield 9-inch lathe** is in the corner, seized. Free it by hand: oil it, then rock the chuck and the carriage till they turn.
2. Mrs. Okafor's first job is a **gate hinge pin**: Ø15 mm (+0/−0.15), 50 mm long, from 1 in mild steel. Turn it by hand on the wheels: touch off, zero the dial, take passes, measure (spindle stopped), and part off. Her inspection report checks it against the drawing.
3. Measure your work and check the cross-slide for lost motion. The worn nut becomes your first restoration project.
4. **Restoration R1:** turn, drill, part off and tap a bronze nut on the same worn lathe, then install it. Its fit sets the new backlash. **R2:** adjust the gib (chatter drops). Make a **carriage stop**, and a **bar stop** for batch work: each spacer is pull the bar to the stop, turn, drill, part off; the ledger counts the minutes the stops save.
5. **R3, the first thread:** single-point a ½-13 tailstock clamp stud — change gears, thread dial and half-nut, top slide at 29½°, gauge it with the old nut (or three wires).
6. Customer work from the bike shop (aluminium spacers), the restorer (a ±0.01 mm bronze bushing, which needs a micrometer by the rule of ten) and the makerspace (a slender pin, where deflection bites), plus template jobs.
7. **The four-jaw:** dial work in with an indicator, or set it off on purpose — the restorer's oil-pump eccentric, the makerspace's spigot on a square block.
8. **The tailstock:** centre drill, hold long work with the live centre, and **R4** — line the tailstock up by test cut, or long work comes out tapered (the makerspace's 150 mm printer axle needs it).
9. **Between centres:** catch plate, dog and two centres. Turned end for end, the work stays on one axis (the restorer's magneto shaft, journals true to 0.02 TIR). **R5:** take up the headstock's plain bearings — lift test, cap nuts, run it in and feel it.
10. **Threads for customers, then metric:** the bike shop's ½-20 stud (tried in their nut). Then the finale: metric threads need a 127-tooth gear the lathe doesn't have — make a dividing plate off the leadscrew dial, a blank, a fly cutter, and cut the teeth on a vertical slide (or the quicker 47/37 pair, a hair long). The last jobs: an M10 stud and an M12 feed screw whose lead has to be right.
11. **Your own tooling sets the machine's numbers:** stops and a mandrel made to a drawing are measured, and what you made is what the lathe repeats to.
12. **An open job board:** customers send jobs made from features, some past what your shop can hold. Each one says whether you can do it and what would change that — a restoration, an instrument, a chuck, tooling or a gear.
13. **Every career its own shop:** the inherited lathe is worn differently each run, the market charges its own prices, the regulars want different things, and a different new customer turns up partway through — a boatyard, a clockmaker or the model engineers. Share the seed (Paperwork → Career) and a friend gets the same shop.
14. **Milling:** keyways, flats and cross-holes — first on the lathe with a vertical slide (the end mill in the chuck), then on a worn little mill of your own with four restorations: table nuts, gibs, tram the head, square the vise. Milled work is measured with the same instruments as turned work. Turn a part in the vise for squares and hexes; mill blocks and brackets straight from stock.
15. **Arc 2 — the machines make each other better:** the lathe turns the mill a new table nut and an edge finder, the mill mills the lathe a new gib, and both make a dividing head for an octagon. How close to the drawing you make each one sets what it does.
16. **The bench — your own tools:** start from ready drawings (a big cross-slide dial, a bore gauge, a circlip blade, boring bars, a travelling steady…), then design your own. Choose the sizes, see what the tool would do and which jobs it would open, make it on your machines or grind it from a blank, and fit it. It works as well as you made it, and closer work comes in reach. That tool helps make the next one.
17. **How close you can work:** the Shop screen shows what the shop can hold, every error in the way, and what each thing you made did to it, by the same test cut before and after.
18. **Settings (⚙):** several careers on one device, backups to a file, restore, start over, and a **free shop** with everything in it and nobody waiting.

## Layout

```
src/core        units (branded mm/in), seeded RNG
src/content     Zod schemas; materials, tools, instruments, the Southfield, binder
src/sim         pure, deterministic simulation: workpiece profile engine, mechanism/backlash,
                manual.ts = real-time manual operation (step per frame),
                physics (one function per equation), lathe engine, measurement, fit, error sources
src/game        clock, economy, jobs/customers/inspection, story, restoration, tooling,
                design.ts = tools of the player's own, reach.ts = what the shop can hold,
                accuracy.ts = that as a history, proof.ts = the test cut before and after
src/persistence IndexedDB autosave, .workshop gzip export/import, migration runner
src/app         store and orchestration (the only bridge from UI to game/sim); live.ts = real-time loop
src/render      Three.js station view      src/audio  parametric diagnostic sound
src/ui          React screens (phone-first)
tests/          test tables (SIMULATION.md §15), engine properties, career script, persistence
docs/           the design set + SLICE_NOTES.md (review packet: built / not built / decisions needed)
```

See `docs/SLICE_NOTES.md` for the review packet: what's covered, what isn't, every balancing constant, and the owner decisions this slice raises.

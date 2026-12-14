# Workshop (working title) — MVP vertical slice

A puzzle-driven machine-shop game: buy a seized old lathe, make the parts that bring it back to life, then use it to make everything else. This repo is a playable vertical slice of the MVP defined in `docs/` (D19), built to the architecture in `docs/TECHNICAL_ARCHITECTURE.md`.

**Play:** https://jackhale98.github.io/workshop/ (deployed from `main` by `.github/workflows/pages.yml`).

## How you machine

The lathe runs in real time and you work it by hand. Crank the carriage, cross-slide and top-slide handwheels by dragging them; on a desktop you can also use the arrow keys, `[`/`]` and PgUp/PgDn, with Shift for slow moves. You throw the power-feed lever (Space) and knock it off yourself, and you feed the tailstock drill with its quill wheel. Metal comes off wherever your hands take the tool. Feed per revolution, depth, load, chatter, rubbing, chip colour and finish all come from what your hands actually did. The carriage wheel gears down 6:1 near the work (D21). Step-by-step assists and automatic passes are still there, in a collapsed "Assists" panel.

## Run

```bash
npm install
npm run dev            # http://localhost:5173
npm test               # engineering test tables, determinism, career playthrough, persistence
npm run typecheck
npm run check:boundaries
npm run build          # dist/
npm run build:single   # dist-single/index.html — one self-contained file
```

## What you can play

1. **Day 1:** Mrs. Okafor's snapped gate-latch bracket. You measure the fragments with a rule or calipers, mark out, punch, pick a drill, deburr, and it's judged by whether it fits her gate bolts.
2. She orders five more. The binder hints at a **drill jig**: make one and the rest go quickly and identically. That's the first tooling-ledger entry.
3. A **seized Southfield 9-inch** appears in the classifieds. Buy it and free it, then take a test cut by hand. The error breakdown and the lost-motion check reveal the worn cross-slide nut.
4. **Restoration R1:** turn, drill, part off and tap a bronze nut on the same worn lathe, then install it. Its fit sets the new backlash. **R2:** adjust the gib (chatter drops). Make a **carriage stop**.
5. Customer work from the bike shop (aluminium spacers), the restorer (a ±0.01 mm bronze bushing, which needs a micrometer by the rule of ten) and the makerspace (a slender pin, where deflection bites), plus template jobs.

## Layout

```
src/core        units (branded mm/in), seeded RNG
src/content     Zod schemas; materials, tools, instruments, the Southfield, binder
src/sim         pure, deterministic simulation: workpiece profile engine, mechanism/backlash,
                manual.ts = real-time manual operation (step per frame),
                physics (one function per equation), lathe engine, measurement, fit, error sources
src/game        clock, economy, jobs/customers/inspection, bench + drill press, story, restoration
src/persistence IndexedDB autosave, .workshop gzip export/import, migration runner
src/app         store and orchestration (the only bridge from UI to game/sim); live.ts = real-time loop
src/render      Three.js station view      src/audio  parametric diagnostic sound
src/ui          React screens (phone-first)
tests/          test tables (SIMULATION.md §15), engine properties, career script, persistence
docs/           the design set + SLICE_NOTES.md (review packet: built / not built / decisions needed)
```

See `docs/SLICE_NOTES.md` for the review packet: what's covered, what isn't, every balancing constant, and the owner decisions this slice raises.

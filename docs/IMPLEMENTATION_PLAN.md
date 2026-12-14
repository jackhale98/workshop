# Workshop — Implementation Plan

**Status:** Draft 1 (2026-12-13). Implementation starts only after the owner accepts the design set.
Related decisions: D19 (MVP boundary), D26 (review model). Architecture: TECHNICAL_ARCHITECTURE.md.

---

## 1. How this plan works

- **Large milestones, consolidated review (D26).** Each milestone ends with an **engineering review packet** and a **playable build**. The owner reviews when available. Agents may start the next milestone's low-risk tasks (marked ◇) while review is pending, but nothing that depends on unreviewed engineering.
- **Every engineering task is test-table-first.** The verification agent checks sources before implementation.
- **Tasks are small and independent.** Each has a clear objective, scope, interfaces, files, acceptance criteria, and tests. Agents do not invent architecture or modify unrelated modules (brief 7.1).
- **No calendar dates.** Milestone size is given in tasks; throughput depends on agent capacity and owner review time.

### 1.1 Task spec template (used for every task)
```
ID / Title
Objective:        one sentence
Scope:            in / out
Interfaces:       contracts used or provided (link to /docs/contracts)
Files/modules:    paths affected
Acceptance:       observable criteria
Unit tests:       list (incl. test-table IDs)
Integration tests: list
Known limitations: list
Depends on:       task IDs
Engineering:      yes/no (if yes → verification agent step required)
```

### 1.2 Milestone review packet template
```
1. What was built (bullet list, with build link)
2. Playtest question and results
3. New engineering content: every equation, constant, test table — with source, status (SRC/APPROX/BAL/VERIFY), verifier notes
4. Items flagged uncertain by the verification agent (owner decision needed)
5. Shop-practice items for the machinist reviewer
6. Simplifications introduced (must also appear in SIMULATION.md)
7. Performance budget results
8. Contract changes
9. Known issues and risks (update OPEN_QUESTIONS.md)
```

---

## 2. Milestone overview

| Milestone | Goal (question it answers) | Size | Exit criteria |
|---|---|---|---|
| **M0 Foundations** | Can agents build safely in parallel? | ~17 tasks | Repo, CI, contracts, schemas, sim skeleton, research started, art and audio approach chosen, title shortlist |
| **M1 Lathe feel prototype** | *Is cutting on the simulated lathe satisfying?* | ~25 tasks | Playtest positive on desktop and phone; physics test tables pass; machinist first look |
| **M2 First loop** | *Does the bench → jig → lathe opening work and feel good?* | ~22 tasks | First 30 minutes playable end-to-end, offline, with saves |
| **M3 MVP content** | *Is restoring and earning compelling for 2–3 hours?* | ~26 tasks | All D19 MVP features present |
| **M4 MVP release candidate** | *Is it polished, accessible and stable across devices?* | ~16 tasks | Budgets met; playtests across audiences; machinist sign-off on MVP content |
| M5+ Post-MVP | Expand (mill, marketplace, STEP, capstones) | — | Planned after MVP review |

---

## 3. M0 — Foundations

**Goal:** contracts and scaffolding so that later tasks can run in parallel without inventing architecture.

| ID | Task | Scope / acceptance | Depends | Eng. |
|---|---|---|---|---|
| M0-01 | Repository scaffold | Vite + TS strict + React + Vitest + Playwright + ESLint; `pnpm test`, `pnpm build` work; README | — | no |
| M0-02 | CI pipeline | GitHub Actions: type-check, lint, unit, browser smoke, bundle-size report; required on main | M0-01 | no |
| M0-03 | Module boundary enforcement | dependency-cruiser rules from TECHNICAL_ARCHITECTURE.md §4; CI fails on violation; a deliberate violation test | M0-01 | no |
| M0-04 | Contract: units & coordinates | `/docs/contracts/units.md`; branded unit types in `core/units`; conversions (exact 25.4); property tests for round-trips | M0-01 | yes |
| M0-05 | Contract: seeded RNG & determinism | `core/rng` (seedable, splittable, serializable); determinism test harness (state hash) | M0-01 | no |
| M0-06 | Contract: geometry types | `/docs/contracts/geometry.md`; types for stock, keep profile (lines + exact arcs), setup, pose; no algorithms yet | M0-04 | yes |
| M0-07 | Contract: sim engine API | `/docs/contracts/sim-api.md`; `MachineCommand`, `SimEvent`, `StepResult`, `SimState` types; stub engine returning no-ops; worker bridge stub | M0-06 | no |
| M0-08 | Contract: content schemas v1 | Zod schemas for material, tool, instrument, machine (components, error terms), slot, job template, customer, binder entry; example files; validation in CI | M0-04 | yes |
| M0-09 | Contract: persistence & migrations | `/docs/contracts/persistence.md`; save envelope; migration runner; fixture test pattern | M0-07 | no |
| M0-10 | Contract: error handling | Typed results, event-vs-exception policy, worker error boundary | M0-07 | no |
| M0-11 | Reference device & budgets | Pick reference low-end phone; CPU-throttle profile in Playwright; budget config file | M0-02 | no |
| M0-12 | Spike: manifold-3d in a worker | Revolve a profile, transform, intersect with a square prism; measure time and memory on the reference profile; disposal wrapper; decision note | M0-01 | no |
| M0-13 | Research kickoff (R-1…R-8) | Verification agent creates `/docs/research/` files with source lists and first sourced values for R-2 (materials) and R-5 (instruments) | — | yes |
| M0-14 | Machinist reviewer recruitment brief | One-page brief describing what we need reviewed and when (Q-13) | — | no |
| M0-15 | Spike: art pipeline (Q-16) | Build the same test subject (lathe carriage + cross-slide + handwheel) three ways: (a) parametric models generated in code from real dimensions, (b) a modelling tool (e.g. Blender) with an agent-written script, (c) a brief and quote for a freelance 3D artist. Compare: visual fidelity to a machinist's eye, triangle and texture budget on the reference phone, cost, how easily parts can be swapped when components are replaced (D3a). Output: a decision note recommending an approach, plus a glTF asset convention (scale in mm, axis orientation matching the sim, named nodes for moving parts) | M0-11 | no |
| M0-16 | Spike: audio pipeline | Prototype parametric cutting sounds (clean cut, rubbing, chatter, squeal) in Web Audio; list which sounds need recorded samples; identify licence-clean sources (own recordings, CC0 libraries) or a sound designer; decision note | M0-01 | no |
| M0-17 | Working title search (Q-15) | Check candidate titles against Steam, app stores and trademark databases; shortlist 3–5 for the owner | — | no |

**M0 review packet:** contracts, spike results, research status, art and audio pipeline recommendations, title shortlist. Owner decisions needed: art approach (and budget, if an artist), working title. Otherwise the check is light.

---

## 4. M1 — Lathe feel prototype

**Goal (D19):** one lathe station, freeform cutting, 2D profile and 3D views, instrument measurement, error breakdown. No economy.
**Playtest question:** *Is setting up, cutting, measuring and sneaking up on a dimension satisfying, on desktop and phone?*

### 4.1 Simulation core
| ID | Task | Scope / acceptance | Depends | Eng. |
|---|---|---|---|---|
| M1-01 | Profile engine: representation & validation | Closed profile in Z–R, exact arcs; validity checks; serialization | M0-06 | yes |
| M1-02 | Profile engine: tool sweep subtraction | Subtract a tool's swept region (line move with nose radius) from a keep profile; property tests: area never increases, idempotent re-cut | M1-01 | yes |
| M1-03 | Measurement queries on profiles | Diameter at Z, length between faces, shoulder positions, runout of a revolved feature given a pose | M1-01 | yes |
| M1-04 | Lathe mechanism model | Dial → slide with lead, graduations, native units, backlash dead zone; T-BKL-01 | M0-04 | yes |
| M1-05 | Lathe machine definition (Southfield 9-inch) | Content file: axes, travels, leadscrews, dials, components with condition and error terms; schema-valid | M0-08, M1-04 | yes |
| M1-06 | Kinematics & cutting passes | `dial` and `feed` commands move the tool; sweep → profile update; cutting time (T-KIN-01) | M1-02, M1-04 | yes |
| M1-07 | Cutting forces & power/stall | Kienzle force, passive/feed ratios, power check, stall events; tests from verified table | M1-06, R-2 data | yes |
| M1-08 | Deflection | Cantilever (MVP), workpiece + tool stiffness in series; diameter error per segment; T-DEF-01/02 | M1-07 | yes |
| M1-09 | Surface finish | Ra kinematic + multipliers stored per segment; T-RA-01/02 | M1-06 | yes |
| M1-10 | Tool wear | Taylor-based damage accumulation; effects on Ra, force, size; regrind/replace; T-TAY-01 | M1-07, R-3 data | yes |
| M1-11 | Chatter threshold | b_lim model; chatter events with frequency estimate; Ra multiplier | M1-08 | yes |
| M1-12 | Heat: cutting temperature & lubrication | Cook's equation; lubrication multipliers; HSS softening event; chip-colour band output | M1-07, R-8 | yes |
| M1-13 | Workpiece temperature & thermal size error | Lumped model; measured-size correction; T-THM-01 | M1-12 | yes |
| M1-14 | Work hardening & BUE | Threshold models per SIMULATION.md §6–7 | M1-10, M1-12 | yes |
| M1-15 | Three-jaw chuck pose | Runout pose from chuck condition, re-sampled per chucking (seeded) | M1-03 | yes |
| M1-16 | Instruments & readings | Calipers, micrometer, DTI; quantization, noise, bias, thermal; hidden truth | M1-03, M1-13, R-5 | yes |
| M1-17 | Error breakdown | Contribution records per segment; query API; T-ERR-01 property test | M1-08…M1-15 | yes |

### 4.2 Presentation and input
| ID | Task | Scope / acceptance | Depends | Eng. |
|---|---|---|---|---|
| M1-18 | Station 3D scene | Lathe model built with the chosen art pipeline (precise stylization, glTF conventions from M0-15), workpiece mesh from profile, tool, orbit camera, adaptive quality | M0-07, M0-15 | no |
| M1-18a | Lathe model asset | Full "Southfield 9-inch" model per the M0-15 decision; moving parts as named nodes; swappable component meshes (nut, gib, chuck); machinist reviewer checks proportions | M0-15 | no |
| M1-19 | Machined-surface shader | Per-segment finish params → visual (feed marks, chatter, BUE, heat tint) | M1-18, M1-09 | no |
| M1-20 | 2D profile view (SVG) | Stock, current, target (optional), tool, live dimensions; pinch/zoom; phone-first | M1-01 | no |
| M1-21 | Handwheel & increment input | D21: wheel with graduations, proximity gearing, fine modifier, increment buttons; desktop scroll/keys | M1-04 | no |
| M1-22 | Assisted pass UI | Specify feed-to with rate; spindle speed selection; coolant | M1-06 | no |
| M1-23 | Diagnostic audio v1 | Parametric cutting sound per the M0-16 approach: clean, rubbing, chatter (pitch from model), squeal, stall; visual captions | M1-11, M1-14, M0-16 | no |
| M1-24 | Measurement & error-breakdown UI | Place instrument, read; reveal truth; breakdown chart with links (binder stubs) | M1-16, M1-17 | no |

**M1 exit criteria**
- All M1 engineering test tables pass; verification agent sign-off on every [VERIFY] used.
- Playtest with ≥ 5 people (mix of newcomers and hobbyists) on desktop and phone; ≥ 70% report it as satisfying; top 3 frustrations recorded.
- Machinist reviewer's first look at feel and plausibility.
- Performance budgets met for cut step and frame rate on the reference phone.

---

## 5. M2 — First loop

**Goal:** the bench → drill press → jig → lathe purchase → first diagnosis arc (D18), offline with saves.
**Playtest question:** *Do the first 30 minutes teach by doing and hook the player?*

| ID | Task | Scope / acceptance | Depends | Eng. |
|---|---|---|---|---|
| M2-01 | Game state & shop clock | `game/time`: days, shop hours, action time costs from sim `timeCost` (D23) | M0-07 | no |
| M2-02 | Inventory & stock | Bar/flat stock with real dimensions; offcuts tracked; tools; instruments | M0-08 | no |
| M2-03 | Bench operations | Sawing/filing (time + tolerance model), layout (scribe/punch error), deburring | M2-02 | yes |
| M2-04 | Drill press machine | Mechanism, quill, depth stop; hole model (position, wander, oversize, burr) | M1-04 | yes |
| M2-05 | Prismatic parts (flat bar) | Minimal plate geometry for brackets: outline + holes; measurement queries | M0-06 | yes |
| M2-06 | Drill jig item | Player-made jig: records its own made error; using it sets hole positions | M2-04, M2-05 | yes |
| M2-07 | Fit evaluation v1 | Bolt-pattern fit for the bracket job; slot interface data | M2-05 | yes |
| M2-08 | Customers & jobs v1 | Job model, offers, acceptance, delivery, pay; neighbour customer; broken-sample job type | M2-01 | no |
| M2-09 | Inspection report & job card | Paperwork UI per D7 | M2-08 | no |
| M2-10 | Tooling ledger v1 | Uses, hours saved, consistency | M2-06 | no |
| M2-11 | Classifieds | Listing generation (seeded + scripted), purchase, delivery to diorama | M2-08 | no |
| M2-12 | Seized lathe state | Machine condition "seized"; freeing interaction (clean, lubricate); then running with worn components | M1-05 | yes |
| M2-13 | Shop diorama | Hub scene; tap-to-station; machines appear when acquired; diorama, bench, drill press and grinder assets via the M0-15 pipeline | M1-18, M0-15 | no |
| M2-14 | Binder framework | Markdown entries keyed to concepts; contextual flags; margin-note style; 10 starter entries | M0-08 | yes (content) |
| M2-15 | First-30-minutes script | Authored job sequence and binder notes per D18; triggers | M2-08…M2-14 | no |
| M2-16 | Persistence | IndexedDB saves, autosave, slots, export/import `.workshop`, migration runner live | M0-09 | no |
| M2-17 | PWA | Service worker, precache (incl. WASM, audio, fonts), install prompt, update flow, `storage.persist()` | M0-02 | no |
| M2-18 | Economy v1 | Starting cash, prices from index, rent, power, pay formula | M2-08 | no |
| M2-19 | HSS tool grinding (simple) | Pick profile; wheel condition; time cost; wear reset | M1-10 | yes |
| M2-20 | Free play v1 | Lathe + drill press, unlimited stock, optional rewind (Q-2) | M2-16 | no |
| M2-21 | Phone layout pass | Sequential alternatives for all M2 flows (GAME_DESIGN.md §23) | M2-15 | no |
| M2-22 | Browser workflow tests | Playwright: first 30 minutes scripted (desktop + phone emulation), offline reload, save/export/import | M2-15…M2-17 | no |

**M2 exit criteria:** first 30 minutes completable offline on desktop and phone; save/load deterministic (T-SAV-01); playtest: ≥ 70% of newcomers complete the opening without external help.

---

## 6. M3 — MVP content

**Goal:** the full MVP per D19: restoration arc, fits, editor, four-jaw, customers, templates.
**Playtest question:** *Is restoring the lathe and earning through jobs compelling for 2–3 hours?*

| ID | Task | Scope / acceptance | Depends | Eng. |
|---|---|---|---|---|
| M3-01 | Research R-1 complete (lathe) | Sourced catalogue of wear modes, symptoms, fixes, magnitudes | M0-13 | yes |
| M3-02 | Component condition → error terms | Implement all MVP lathe components per SIMULATION.md §3.2 | M3-01 | yes |
| M3-03 | Slot interfaces & fit v2 | Clearance/interference bands; functional mapping (nut → backlash, bushing → play) | M2-07, M3-02 | yes |
| M3-04 | Install/remove parts | Disassembly/assembly interaction for slots; time costs | M3-03 | no |
| M3-05 | Restoration R1: cross-slide nut | Bronze blank; buy-tap route; single-point route if Q-6 = yes | M3-03 | yes |
| M3-06 | Single-point threading | Change gears, threading dial, compound infeed; thread geometry; pitch-diameter fit (Q-6) | M1-06 | yes |
| M3-07 | Restoration R2: gib | Adjust / remake; stiffness and chatter effects | M3-02 | yes |
| M3-08 | Restoration R3: tailstock alignment | Test bar between centres or chuck + tailstock; indicator method | M3-02 | yes |
| M3-09 | Between-centres / tailstock support | Fixed–pinned deflection; tailstock offset → taper | M1-08 | yes |
| M3-10 | Restoration R4: spindle bearings | Preload adjustment; runout and finish effects | M3-02 | yes |
| M3-11 | Four-jaw chuck & dial-in | Jaw commands, pose updates, live DTI readings, eccentric work (D20) | M1-15, M0-12 | yes |
| M3-12 | CSG integration | manifold-3d worker: 3D evaluation on setup change; meshes; 3D inspection queries | M0-12, M3-11 | yes |
| M3-13 | Square/hex stock | Prism stock with revolved cuts via CSG | M3-12 | yes |
| M3-14 | Feature editor (lathe) | Diameter steps, chamfers, grooves, threads, bores, tapers, knurls with tolerances | M1-01 | no |
| M3-15 | Drawing generation | SVG drawings from features, customer units (D12), tolerance and finish symbols | M3-14 | no |
| M3-16 | Capture from freeform | Convert a cut profile to editor features (D9) | M3-14 | yes |
| M3-17 | DFM rules v1 | Bounded rules: groove narrower than any tool, bore smaller than smallest boring bar, L:D warnings, tolerance vs. instrument | M3-14 | yes |
| M3-18 | Template jobs | Parametric generators for bushings, spacers, pins, shafts; scaled to capability | M2-08 | no |
| M3-19 | Customers: bike shop, restorer, makerspace | Key-job arcs (~10 jobs across 4 customers), priorities, relationships | M2-08 | no |
| M3-20 | Capability record & specialization signals | PROGRESSION.md §9 | M3-19 | no |
| M3-21 | Carriage stop, mandrel, soft jaws, test bar | Player-made tooling items with ledger tracking | M2-10 | yes |
| M3-22 | Instruments ladder | Micrometer, DTI with base, telescoping gauges, gauge pins; rule-of-ten hints | M1-16 | yes |
| M3-23 | Auctions | Event-triggered listings (four-jaw etc.) | M2-11 | no |
| M3-24 | Binder content: MVP set | All entries linked from error sources, materials, operations used in MVP (~60 entries) | M2-14 | yes (content) |
| M3-25 | Economy v2 & balancing pass | Pay formula with reference plans; delivery outcomes; safety-net jobs; pacing tuning | M3-18, M3-19 | no |
| M3-26 | Knurling (if Q-7 = yes) | Simplified knurl model: diameter growth, pattern visual | M1-06 | yes |

**M3 exit criteria:** every D19 MVP feature present; 2–3 hour playtest by ≥ 5 players; machinist review of restoration content and setup times.

---

## 7. M4 — MVP release candidate

| ID | Task | Scope / acceptance |
|---|---|---|
| M4-01 | Accessibility pass | Redundant cues for all audio/colour signals; scalable text; reduced motion; keyboard operation; audit checklist passes |
| M4-02 | Audio v2 | Refined diagnostic sounds; ambience; mixer; captions |
| M4-03 | Visual polish | Diorama states, machine wear visuals, restored-vs-worn appearance |
| M4-04 | Tablet layouts | Split views; touch-sized panels |
| M4-05 | Phone layouts final | All flows sequential and comfortable at 380 px width |
| M4-06 | Onboarding assists | Optional speed/feed suggestions, touch-off helper, auto-hints (do not change physics) |
| M4-07 | Performance pass | All budgets met on the reference phone |
| M4-08 | Storage durability UX | Persist status, export reminders, iOS install guidance |
| M4-09 | Save migration hardening | Fixture saves from M2/M3 builds migrate cleanly |
| M4-10 | Free play v2 | Saved setups, experiment comparisons, export of parts and drawings |
| M4-11 | Balancing pass 2 | Telemetry-free local play logs (opt-in export) used for tuning |
| M4-12 | Content QA | Every job completable; every binder link valid; every material fully sourced |
| M4-13 | Error-breakdown UX polish | Diagnose-first mode; calculation view |
| M4-14 | Cross-browser matrix | Chrome, Firefox, Safari (macOS/iOS), Android Chrome; installed and in-browser |
| M4-15 | Playtest round (all audiences) | Newcomers, hobbyists, machinist(s); report |
| M4-16 | Release checklist | Licences, credits, privacy statement (no data leaves device), hosting config |

---

## 8. Post-MVP roadmap (indicative)

| Milestone | Content | Key technical work |
|---|---|---|
| M5 The mill | Knee mill restoration arc; fixtures; prismatic parts | 3D material removal (CSG or dexel model) — the largest technical step; mill feature editor |
| M6 Marketplace & products | Product design, demand, inventory | Economy simulation |
| M7 STEP import | Import, feature recognition (cylinders, planes, holes), challenge sharing | OCCT WASM worker, lazy load, memory limits on phones |
| M8 Capstones & specialization depth | Castings, scraping, master square | Scraping/flatness model |
| M9 Community packs | Import/export of jobs, parts, results; comparison histograms | Pack format, validation, sandboxing of content |
| Later | CNC conversion, 3D printing, sheet metal, hard mode, gamepad/USB handwheel | — |

---

## 9. Research tasks (verification agent)

| ID | Research | Needed by |
|---|---|---|
| R-1 | Lathe & drill press wear modes, symptoms, repairs, magnitudes | M3-01 (start M0) |
| R-2 | Material property table (SIMULATION.md §14) | M1-07 |
| R-3 | Taylor constants per tool/material | M1-10 |
| R-4 | Manual setup and handling times | M2 (machinist) |
| R-5 | Instrument specifications | M1-16 |
| R-6 | Fit classes per slot | M3-03 |
| R-7 | Chatter limit formula, typical stiffness/damping for hobby lathes | M1-11 |
| R-8 | Cook's equation and constants; lubrication effects | M1-12 |
| R-9 | Price ratios (ECONOMY.md §2) from current supplier lists | M2-18 |
| R-10 | Thread forms (Unified, metric, Acme) for threading and fits | M3-06 |

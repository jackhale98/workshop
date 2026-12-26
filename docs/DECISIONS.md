# Workshop — Decision Log

Authoritative record of design decisions. Each entry records the decision, reasoning, and alternatives considered. Decisions are not revisited unless new information warrants it.

---

## D1 — Core identity: the resourceful craftsman-engineer
**Status:** Decided (2026-12-13, revised same day)

**Decision:** The player is a resourceful craftsman-engineer bootstrapping a workshop. The core source of pride is *figuring out a clever way to make a part with limited equipment, then making it by hand*. Every tool, fixture and restored machine expands what is possible. Money and shop growth exist to unlock more interesting parts and capabilities, not as a score.

**Reasoning:**
- Existing machining games (e.g. Milling Machine Simulator and its announced sequel) centre on operating machines and writing G-code. Process planning and resourcefulness as the core puzzle is unoccupied ground.
- Inspiration: the "Inheritance Machining" style — clever setups on old manual machines, making your own tooling, restoration.
- The project's origin as a machining/DFM teaching reference is preserved as an integrated, consultable knowledge layer.

**Alternatives rejected:**
- Machinist-as-dexterity (handwheel operation as the main skill): crowded genre, weak on touch devices, rewards dexterity over judgement.
- Shop tycoon: abstracts away the manufacturing that makes the game distinctive.

**Consequences:**
- Automation is earned by building it: stops, jigs and fixtures make repeat work fast, as in a real manual shop. CNC is late-game or optional.
- Manual operation is the craft, not busywork to be automated away.

---

## D2 — Manual operation model
**Status:** Decided (2026-12-13)

**Decision:** Manual machining defaults to an *intent-level* model. The player performs the meaningful machinist decisions directly: workholding, indicating, touching off, choosing cuts, sneaking up on a dimension, measuring. Routine passes are specified (e.g. "feed X to 25.40 at this rate") and then animate. Direct handwheel control is used for finesse moments. **Optional full continuous control** is available for players who want it.

**Reasoning:** Keeps the meaningful hands-on moments, tests real craft knowledge (setup, sequence, measurement) rather than dexterity, and works on touch devices.

**Consequences:**
- Assisted and full control are two input front-ends issuing the same machine commands into one simulation. Physics stays consistent; mobile can default to assisted without being a lesser game.

**Alternatives rejected:** Continuous control only (duplicates competitors, poor on touch); fully abstracted operations (contradicts D1).

---

## D3 — Capability progression: the used-machine market and restoration
**Status:** Decided (2026-12-13)

**Decision:** The player starts small (a modest inherited/secondhand kit — bench, hand tools, drill press, basic measuring). Most new capability comes from a used-machine market (auctions, classifieds) offering machines in varied condition. Seized or worn machines are cheap; restoring them is a multi-part project that tests what the player can already make. New machines exist but are expensive and "boring" — perfect, but unearned.

**Reasoning:** Preserves the restoration fantasy and the "tools build tools" chain while allowing different progression routes. Money buys opportunities rather than finished capability. Restored machines stay valuable: the player knows their quirks and has built fixtures for them.

**Alternatives rejected:**
- Fully inherited shop of broken machines: strong hook, but linear progression and too close to the inspiration's real story.
- Empty garage, buy everything: aimless early game; collapses towards "earn money, buy machine".

### D3a — Design rule: physically grounded machine improvements
Machine upgrades are real component-level improvements with physically grounded effects, never abstract stat multipliers. Each machine is modelled as a set of components with condition; each component contributes specific error terms to parts it makes. Examples to research and validate:
- New leadscrew nut → reduced backlash.
- Scraped ways → restored straightness/geometric accuracy.
- New spindle bearings → reduced runout.
- Shop-made gib → reduced slide play.
- Trammed head → improved squareness.
- DRO fitted → eliminates dial-reading/backlash-in-reading error.

**Required research task (before SIMULATION.md):** catalogue real wear modes and upgrades for each machine type, with sources and their quantitative effects.

---

## D4 — Sources of work
**Status:** Decided (2026-12-13)

**Decision:** Three sources of interesting parts, with personal projects on equal footing with customer work:
1. **Authored key jobs** from recurring local customers. Each introduces a technique or motivates a new capability.
2. **Parametric template jobs** (bushings, brackets, shafts, flanges, etc.) providing steady income. They become easier as the player's fixtures and skill grow.
3. **Personal projects:** restorations, tooling, and things the player simply wants to make. These come from the machines and parts themselves rather than from customers.

**Reasoning:** Designed learning moments without an unbounded content burden. Templates are data, which suits AI-agent implementation and testing. A player can spend a whole session rebuilding a cross-slide with no customer waiting.

**Alternatives rejected:** Fully authored jobs only (finite, expensive); fully procedural (samey).

---

## D5 — Audience and realism
**Status:** Decided (2026-12-13)

**Decision:** Curious newcomers are the entry point, hobbyists and students are the core audience, and the authenticity bar is set by working machinists. Principle: *realistic in what it models, forgiving in how it teaches.*
- A newcomer can make a first part without knowing what "touching off" means, and learns the term by doing it.
- A machinist should never see the game do something physically wrong.
- The reference layer is available on demand for newcomers and ignorable for experienced players.

**Alternatives rejected:** Newcomer-only (shallow, slow for experts); hobbyist-only (bounces beginners); professionals as primary (small, critical audience less interested in playing their own job).

---

## D6 — Financial pressure
**Status:** Decided (2026-12-13)

**Decision:** Workshop is *mostly a puzzle game*. Financial pressure exists mainly to motivate players to engage with the other mechanics (jobs, products, upgrades, restoration), not as a threat.
- Modest overheads (rent, power, materials) make scrap and wasted time felt.
- The player can never become permanently stuck: small repair and template jobs are always available, and machines and stock can be sold.
- Reputation is tracked per customer, so a late or bad job damages that relationship rather than the whole game.
- An optional hard mode may add real bankruptcy.

**Alternatives rejected:** Cozy with no pressure (mistakes carry no lesson); real business pressure (encourages safe grinding, discourages experimentation).

---

## D7 — Recognising clever solutions
**Status:** Decided (2026-12-13; resolves previously parked question)

**Decision:** Feedback is diegetic shop paperwork rather than an abstract score:
- **Inspection report** delivered with each part: every measured dimension against tolerance, plus surface finish. Quality is measured, not just pass/fail.
- **Job card:** shop hours, material, scrap, number of setups, tooling built or reused.
- **Personal bests** per job and per template; jobs are replayable. No stars and no designer "par" solutions.
- **Tooling ledger (primary source of pride):** every fixture, jig or stop the player builds tracks the jobs it has been used on and the hours it has saved.
- **Later, optional:** import shared result files to compare approaches (offline-first; no server).
- Customers weight outcomes differently (speed, cost, finish, precision), so there is no single "best" solution, only the best for that customer.

**Alternatives rejected:** Pass/fail only (cleverness invisible, collapses into money-as-score); star ratings against par (feels like a quiz, implies one right answer).

---

## D8 — First deep machine: the manual lathe
**Status:** Decided (2026-12-13)

**Decision:** The manual lathe is the central machine of the first playable version. The drill press and bench work form the starting kit. The manual mill is the second major machine.

**Reasoning:**
- Richest craft for the least technical risk: facing, turning, boring, threading, parting, touching off, sneaking up on size; taper from tailstock misalignment; chatter from stickout.
- Classic restoration subject with many real component upgrades (cross-slide nut, gibs, tailstock alignment) and abundant shop-made tooling (mandrels, tool holders, collets).
- Turned parts are axisymmetric, so material removal is largely a 2D profile problem: cheap to compute and mobile-friendly.
- Thematic fit with "tools build tools": the lathe historically enabled the machine tools that followed.
- Early-game arc: start with drill press and bench work; the first big moment is winning a seized lathe at auction and bringing it back to life.

**Alternatives rejected:** Drill press/bench work as the core (too shallow); manual mill first (fully 3D material removal is the highest technical risk, especially on mobile).

---

## D9 — Part definition: real geometry as truth, features as intent
**Status:** Decided (2026-12-13)

**Decision:**
- **The workpiece geometry is the source of truth.** The simulation tracks the actual material on the machine. Drawings describe *intent*; they never dictate what exists.
- **Freeform cutting:** players can chuck any stock and cut whatever they like with no drawing. The result is a real object with real measured dimensions that can be kept, inspected, sold or used.
- **Feature-based part editor** for designed parts: diameter steps, chamfers, grooves, threads, bores, tapers, knurls, each with dimension and tolerance. The same model generates authentic engineering drawings for jobs, supplies the bounded DFM rules, and defines what inspection checks.
- **Capture from a freeform part:** because a turned part is a 2D profile, a freeform part can be converted into editor features to produce a drawing of what was made ("I made it, now document it").
- **Reverse-engineering repair jobs:** customers bring broken parts; the player measures them, recreates them in the editor, and chooses sensible tolerances.
- **STEP import** is a later, additional source of parts (not MVP).

**Alternatives rejected:** Authored parts only (weakens D4 and free play); STEP-first (download size, mobile memory, feature recognition is an open problem).

---

## D10 — Functional parts are judged by fit
**Status:** Decided (2026-12-13)

**Decision:** Parts the player uses (machine restoration parts, tooling, fixtures, upgrades) are judged by how they fit and work in their mating location, not against a drawing. Each functional slot defines its interface requirements (e.g. press fit, slip fit, thread engagement, bore/spindle-nose dimensions). Any part, designed or freeform, can be installed and is evaluated against that interface.
- Fit quality feeds the machine component model (D3a): a slightly loose nut still works but adds backlash; a poorly fitted backplate adds runout.
- Craftsmanship therefore shows up directly in machine performance and in the quality of future parts.

**Cost:** every functional slot needs a defined interface. This is data content suitable for AI-agent authoring and testing.

**Alternatives rejected:** Judging functional parts against a drawing (forces freeform makers back into the editor; less authentic).

---

## D11 — Measurement
**Status:** Decided (2026-12-13)

**Decision:** Instrument-based measurement. Each instrument (calipers, micrometers, dial indicators, bore gauges, etc.) has realistic resolution and uncertainty. The player sees what the instrument reads, never the true value. The truth is revealed through the customer's inspection report or through fit (D10).
- Better instruments are progression: bought, found at auction, or shop-made (gauge pins, ring gauges).
- Teaches the instrument-to-tolerance rule of thumb (roughly 10:1).
- "Was it the cut or the measurement?" becomes part of the puzzle.

**Alternatives rejected:** Exact readouts (trivialises sneaking up on size); fully manual instrument reading as the default (fiddly on touch, becomes a chore).

---

## D12 — Units: machines keep their native units
**Status:** Decided (2026-12-13)

**Decision:**
- The engine works internally in **millimetres** (SI throughout the simulation).
- Each machine keeps the units it was built with: dials, leadscrews and thread-cutting gearing are imperial or metric per machine.
- Instruments exist in both systems.
- Customer drawings arrive in the customer's units.
- The player sets a display preference for UI and readouts.

**Gameplay consequences:** cutting a metric thread on an imperial leadscrew requires appropriate change gears; a metric drawing on an imperial machine requires conversion, making a metric DRO a meaningful upgrade.

**Cost:** extra conversion content and tests, contained by a single internal unit system.

**Alternatives rejected:** Imperial-only (alienates much of the world); metric-only (loses the authenticity of the old-iron used-machine culture).

---

## D13 — Setting and era
**Status:** Decided (2026-12-13)

**Decision:** Present day. A fictional small, semi-rural town deliberately not tied to one country, so metric and imperial machines and customers both feel natural (D12).
- Used-machine market via online classifieds and estate auctions; old iron alongside cheap imported mini-lathes; DROs and 3D printers exist.
- Customers include hobbyists, farmers, bike shops, restorers, local businesses.
- **All machine and tool brands are fictional** but clearly modelled on real types (e.g. "Southfield 9-inch" rather than South Bend), avoiding trademark issues while keeping the character.
- Skills learned transfer directly to real machines available today.

**Alternatives rejected:** Mid-20th century (anachronism problems for DRO/CNC/3D printing and modern sharing); stylized timeless present (loses grounding).

---

## D14 — Simulation depth (lathe) and the "visible, diagnosable, fixable" rule
**Status:** Decided (2026-12-13)

**Governing rule:** every simulated effect must produce a symptom the player can see, diagnose and learn to fix. Physics that fails this test is not simulated. Every approximation is documented with its source in SIMULATION.md.

**Simulate properly:**
- Material removal and resulting real geometry (D9).
- Machine error from component condition: backlash, runout, misalignment (D3a).
- Deflection-driven taper and size error from workpiece/tool stickout.
- Surface finish from feed, nose radius and tool condition.

**Approximate with established models:**
- Cutting forces via specific cutting energy.
- Tool wear and tool life via Taylor's tool-life equation; wear appears as degrading finish and size drift.
- Chatter as a stability threshold (stickout, rigidity, depth of cut), not full dynamics.
- **Heat (lumped model, added at user request):**
  - Cutting-zone temperature index from cutting speed, feed, depth, workpiece material, tool material and coolant/lubrication.
  - Drives tool wear rate (coolant and tool material modify the effective Taylor constants); excessive speed softens HSS edges and causes rapid failure.
  - Work hardening in susceptible materials (e.g. austenitic stainless) from rubbing: feed too light, dwelling, dull tool. Hardened surface increases wear on the next pass.
  - Built-up edge at low speed in gummy materials, degrading finish.
  - Workpiece temperature as a lumped value rising with cutting power and decaying over time; measuring warm gives a thermal-expansion size error that disappears when the part cools.
  - Visible symptoms: chip colour (straw/blue), smoke, squeal, edge failure, finish, size drift after cooling.
  - Coolant as progression: dry → brush-on cutting oil → drip → mist/flood. Tool material choice (HSS vs carbide) interacts with heat tolerance.

**Simplify or omit:** chip formation beyond visual/audio; full thermal fields; finite-element analysis.

---

## D15 — Navigation and views
**Status:** Decided (2026-12-13)

**Decision:**
- **Shop overview:** a 3D diorama of the whole workshop acts as the hub. Tap a machine to go to it. The diorama visibly grows as machines are acquired and restored, serving as a persistent record of progress.
- **Machine stations:** each machine opens a focused view with an orbiting camera for setup and cutting.
- **2D technical views** paired with each station for precision work (e.g. the lathe profile in cross-section with toolpath and dimensions). This is the primary precision interface, especially on mobile.

**Alternatives rejected:** First-person walkable shop (expensive, poor on touch, walking is busywork); mostly-2D schematic (loses tactile appeal and visible shop growth).

---

## D16 — Educational approach: diagnosis-led learning
**Status:** Decided (2026-12-13)

**Decision:**
- **Shop binder:** the machining and DFM reference becomes an in-world binder, browsable at any time. Entries are flagged contextually (e.g. chucking 304 stainless flags the stainless entry).
- **Error breakdown:** because the simulation tracks each error source separately, any part's deviation can be broken into contributions (e.g. deflection, backlash, thermal, measurement). Players may attempt their own diagnosis before revealing it, and can inspect the underlying calculation.
- **Light contextual prompts** only on first encounters or repeated failure; never blocking.

**Important note:** the reference content **does not yet exist**. It is a content workstream, not a port of existing material. Implications:
- MVP needs only lathe-relevant entries (materials, operations, tooling, error sources, measurement).
- Entries must be keyed to simulation concepts (error sources, materials, operations) so the error breakdown and contextual flags can link to them. Its structure should be designed alongside SIMULATION.md.
- Content must be original writing with cited public sources (no reproduction of copyrighted handbooks), and engineering claims need human review (brief §7.4).

**Alternatives rejected:** Structured mandatory lessons (brief explicitly warns against; alienates experienced players); pure discovery (newcomers stall, conflicts with D5).

---

## D17 — The absent mentor
**Status:** Decided (2026-12-13)

**Decision:** The starter kit came from a machinist who is no longer present (e.g. retired and moved away, or an estate). Their presence is felt through:
- Margin notes in the shop binder, giving the reference layer (D16) a personal voice.
- Labelled drawers, shop-made tooling and the character of the kit.
- Half-finished projects that become the player's first personal projects (D4).

Present, living characters appear as recurring customers instead (e.g. a neighbour), keeping the town warm without a nagging tutor.

**Alternatives rejected:** Present mentor (nagging risk, heavy writing); no mentor (cold opening, no story).

---

## D18 — The first 30 minutes
**Status:** Decided (2026-12-13)

1. **0–2 min, arrival:** shop diorama with bench, drill press, bench grinder, hand tools, vise, calipers, steel rule; the binder with the previous owner's note.
2. **2–12 min, first job (broken part):** a neighbour brings a snapped gate-latch bracket. Measure fragments, lay out flat bar, saw, file, centre-punch, drill, deburr. Judged by fit (D10). Teaches measuring, layout, drilling with no lesson screens.
3. **12–20 min, first clever moment:** she orders five more. A binder margin note hints at a drill jig; the player makes one from scrap; the remaining parts are faster and identical. First tooling-ledger entry (D7).
4. **20–25 min, opportunity:** a seized "Southfield 9-inch" lathe appears on the classifieds; the player buys it with earnings plus starting cash; it appears in the diorama.
5. **25–30 min, hook:** free the seized carriage, take a test cut on scrap. It works badly; the error breakdown (D16) shows heavy cross-slide backlash and some taper. Binder note: "Cross-slide nut is shot. Make a new one." The first restoration project opens, and the nut must be made on the same lathe.

**Establishes:** measurement, fit-based judging, tooling as cleverness, the used-machine market, the error breakdown, and the bootstrap loop.

---

## D19 — MVP boundary
**Status:** Decided (2026-12-13)

**Milestone 1 prototype ("is cutting satisfying?"):** one lathe station, freeform cutting, 2D profile and 3D views, instrument measurement, error breakdown. No economy.

**MVP (≈ first 2–3 hours of play):**
- Bench work, drill press, one restorable lathe.
- Full first-30-minutes arc (D18) and first restoration completed: ~3–5 component projects (e.g. cross-slide nut, gibs, tailstock alignment).
- ~10 authored key jobs from 3–4 recurring customers, plus 4–5 job templates.
- Feature editor (lathe profile), inspection reports, job cards, tooling ledger.
- Small used-machine market.
- Binder entries for lathe and bench work.
- Assisted control with direct control at finesse moments (full continuous control deferred).
- Offline PWA with autosave and export/import.
- Desktop, tablet and phone layouts.

**Deferred post-MVP:** mill; product marketplace; STEP import; CNC and 3D printing; hard mode; manual instrument-reading mode; shared-result comparison; specialization paths; full continuous control.

**Reasoning:** the product marketplace is a whole economic system (demand, pricing, inventory) not needed to prove the core loop; jobs and personal projects carry the MVP.

---

## D20 — Workpiece model: stock plus posed setups (prepared for 3D)
**Status:** Decided (2026-12-13)

**MVP technique set:** coaxial work, chuck runout, and the **four-jaw chuck with dial-in** (centring with a dial indicator, using D11 instruments), enabling square/hex stock and deliberate **eccentric turning**. Faceplate/angle-plate work, offset centres and cross-bores are post-MVP.

**Decision:** The workpiece is represented as the original **stock solid** intersected with a sequence of **setups**. Each setup has a **pose** (position and orientation of the workpiece relative to the spindle axis) and a 2D **revolved keep-profile** describing what the cutting in that setup has left. Drilled holes and other operations are additional removals.
- A cut within a setup only updates a 2D profile: cheap, mobile-friendly.
- The full 3D result is evaluated (CSG) only on setup change, for rendering and for inspection where needed.
- On-axis round-stock work is the fast special case.
- The model natively supports: non-round stock (square/hex bar), chucking runout (a small pose offset — needed in the MVP for realism), four-jaw dial-in, eccentric/offset turning, offset centres, faceplate and angle-plate work, and multi-setup parts. It also provides the 3D foundation needed later for the mill.
- The feature editor stays 2D-profile for MVP; off-axis features (eccentrics, cross-bores) are added later.

**Reasoning:** prepares for advanced lathe techniques without paying the full 3D cost in the MVP, and avoids a rewrite when off-axis work or the mill arrives. Specific geometry libraries are a technical-plan decision.

---

## D21 — Direct control on touch and other inputs
**Status:** Decided (2026-12-13)

**Decision:**
- **Virtual handwheel** with the machine's real dial graduations for gross movement. Gearing scales down near the work or with a "fine" modifier.
- **Increment buttons** alongside (e.g. 0.01 / 0.05 / 0.1 mm or imperial equivalents, matched to the machine's dial) for the final approach.
- **All inputs pass through the simulated dial and leadscrew**, so backlash, dial graduation and mechanism condition apply on every device. Reversing direction requires taking up slack.
- Desktop: scroll wheel and keyboard map to the same handwheel. Gamepad analogue mapping is a later addition.

**Alternatives rejected:** Handwheel only (imprecise final approach on phones); increment buttons only (feels like a CNC pendant, not a manual machine).

---

## D22 — Visual and audio direction: precise stylization
**Status:** Decided (2026-12-13)

**Decision:**
- Machines have accurate proportions and functioning mechanisms (recognisable to a machinist), with simplified materials and lighting.
- **Machined surfaces are the visual hero:** fresh-cut metal versus dull stock; visible tool marks, chatter patterns, finish differences and blued chips. Rendering budget is spent where learning happens.
- **UI:** technical-drawing-inspired, strong typography, restrained colour, purposeful information density, minimal decoration (per brief §5.5).
- **Audio is diagnostic:** clean cutting, rubbing, chatter and squeal are distinct, so players learn to diagnose by ear (supports D14).

**Alternatives rejected:** Photorealism (asset cost, mobile performance, fragile quality); cozy cartoon (undermines authenticity required by D5).

---

## D23 — Time model: action-driven
**Status:** Decided (2026-12-13)

**Decision:** Time does not pass while the player thinks. Every action costs simulated shop time:
- Cutting time derived from the simulation (length of cut ÷ feed rate, etc.).
- Realistic setup times (chucking, dialling in, tool changes, measuring).
- Waiting (e.g. letting a part cool before final measurement) costs simulated time.
- Days end when the player chooses or when shop hours are exhausted; new jobs and classified listings arrive with the new day.
- Deadlines are expressed in days, so pressure comes from planning workload, not reaction speed.

**Reasoning:** "thinking is free, doing costs time" suits a puzzle game; makes cycle and setup time real quantities, which is what gives fixtures and good process planning their value (D7 tooling ledger).

**Alternatives rejected:** Real-time clock (punishes careful thinking); no time (loses deadlines and the value of saved hours).

---

## D24 — Pricing: realistic ratios, tuned pacing
**Status:** Decided (2026-12-13)

**Decision:**
- Relative costs follow real-world ratios (e.g. bronze expensive, aluminium cheap and fast, carbide inserts above HSS blanks, tighter tolerances costing time and scrap).
- Absolute scale is tuned for fun: jobs pay well relative to costs; used machines are cheaper relative to income than in reality.
- Neutral currency not tied to any country (consistent with D13).
- ECONOMY.md maintains a per-item price index preserving real-world ratios, plus a single global pacing factor, to simplify balancing.

**Alternatives rejected:** Real-world absolute prices (painfully slow progression; dates quickly); fully abstract (loses cost-of-tolerance and material-choice lessons).

---

## D25 — Long-term structure: capstones and emergent specialization
**Status:** Decided (2026-12-13)

**Decision:**
- **Capstone projects:** large, optional, multi-week projects demonstrating mastery that give each era of play a goal. Candidates: build a small machine from castings (e.g. a shaper or lathe); restore a rare machine to as-new accuracy; make a reference-grade instrument (scraped surface plate, master square).
- **Emergent specialization:** customers track the player's *demonstrated* capabilities (precision bores, fixtures, restorations, etc.). Paths such as precision turning, tooling and restoration emerge from play rather than being chosen from a menu. Implemented through the same per-customer reputation system as D6.

**Alternatives rejected:** Fixed machine sequence (linear, ignores specialization); fully open (players drift without goals).

---

## D26 — Review model for agent-built work
**Status:** Decided (2026-12-13)

**Review capacity:** limited. The owner prefers **larger milestones**, each verified by agents against published/online sources before hand-off, with the owner checking results when available rather than gating every task.

**Context:** The project owner is a mechanical engineer (strong on engineering theory), not a machinist, and less strong on code.

**Decision:**
- **Engineering review:** simulation behaviour is specified as readable equations, stated assumptions and **test tables** (inputs → expected outputs with tolerances and sources). A dedicated **verification agent**, separate from the implementing agent, checks every equation, constant and test table against cited published sources before implementation. The owner reviews a consolidated **milestone engineering review packet** (all new equations, assumptions, sources, and any items the verification agent flagged as uncertain) at the end of each milestone, as time allows. Code is never the primary place engineering is reviewed.
- **Shop-practice validation from outside:** practical knowledge the owner cannot verify alone (setup times, normal workholding practice, realistic speeds/feeds, tool grinding, chuck behaviour, wear/upgrade effects) must be sourced from cited references (handbooks, tooling manufacturer data, reputable machinist sources) and checked by a **machinist reviewer/playtester** at milestone gates (community recruitment or paid consultant).
- **Code quality enforced automatically:** TypeScript strict mode, linting, type checks, unit/property/regression tests, CI on every change, small single-purpose changes, plus an **independent reviewer agent** that checks each change against the architectural contracts. The owner reviews behaviour (specs, test tables, playable builds), not code style.

---

## D27 — Accuracy is the spine, and 2D is the main view
**Status:** Decided (2026-12-26). Amends D15 and D22.

**Context:** After an audit and a look at neighbouring games, the owner's direction: the game should be engaging and elegant without looking like the 3D machine-shop simulators that already exist. What sets it apart is *bootstrapping*: the shop makes the parts and tools that make it more accurate.

**Decision:**
- **Accuracy is the thing you watch grow.** The Shop screen leads with how close the shop can work, what's in the way (every error by name), and what would help. Each upgrade is shown by the same test cut before and after, run through the real simulation. The history (“how it got here”) records what each step leaned on.
- **The 2D drawing is the main view everywhere, on phones above all.** It carries the life of the cut: chips by heat, the surface as it's really finished, the tool and work springing. 3D stays as a second look, never needed to play.
- **The big moments are done by hand, in 2D**, starting with freeing the lathe. There's always a way to skip one.
- **On a phone nothing is cut off, folded away or tiny.** The drawing and the wheels are both whole at once from 360 px wide; anything the controls cover is covered by whole rows. Tested in `e2e/guided.spec.ts`.

**Alternatives rejected:** 3D first (harder to use with a thumb, costly to make convincing, and what others already do); a menu of upgrades with percentages (says nothing about why).

**Leads to:** the late game proposed in LATE_GAME.md, not yet decided.

---

## Parked / open

- **The late game and what money is for:** proposal in LATE_GAME.md, six choices for the owner (L-1 to L-6). Its section 11 lists improvements to the game as it is that are agreed in spirit but not built (E-1 to E-7).

- **Optional "read it yourself" manual instrument-reading mode** (vernier/thimble reading as a learnable skill). Proposed alongside D11; not yet confirmed.
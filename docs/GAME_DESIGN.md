# Workshop — Game Design Document

**Status:** Draft 1 (2026-12-13). Authoritative design reference.
**Title note:** "Workshop" is an internal working title only. It clashes with the existing *Workshop Simulator*; a final title is to be chosen (OPEN_QUESTIONS.md Q-15).
**Companion documents:** DECISIONS.md (why), PROGRESSION.md, ECONOMY.md, SIMULATION.md, TECHNICAL_ARCHITECTURE.md, IMPLEMENTATION_PLAN.md, OPEN_QUESTIONS.md.
Decision references such as (D7) point to entries in DECISIONS.md.

---

## 1. Game overview

Workshop is a puzzle-driven workshop game about a resourceful craftsman-engineer bootstrapping a small machine shop. The player starts with a bench, a drill press and a few inherited tools, buys worn-out machines cheaply on the used market, and brings them back to life with parts they make themselves. Every fixture, tool and restored machine expands what can be made.

The pleasure at the heart of the game is **figuring out a clever way to make a part with what you have, then making it by hand** (D1). Money and shop growth are how the player reaches more interesting parts. They are never the score.

**One-line pitch:** *Buy a seized old lathe, make the parts that bring it back to life, then use it to make everything else.*

**What makes it different:** existing machining games (e.g. *Milling Machine Simulator* and its announced sequel) centre on operating machines or writing G-code, and existing restoration games restore objects cosmetically. Workshop centres on process planning, workholding, measurement and restoring machine *accuracy* with parts the player makes, using a real, measurable simulation that explains *why* each part came out as it did. See OPEN_QUESTIONS.md §2a for the market context.

## 2. Target audience (D5)

| Group | Role | Design implication |
|---|---|---|
| Curious newcomers (watch machining videos, never used a lathe) | Entry point | Must be able to make a first part with no prior knowledge; terms are learned by doing |
| Hobbyists and engineering students | Core audience | Depth, authenticity, real terminology, room for mastery |
| Working machinists and engineers | Authenticity bar | The game must never do something physically wrong |

**Principle:** realistic in what it models, forgiving in how it teaches.

## 3. Design pillars

1. **Cleverness over grind.** Thinking is free; doing costs time and material. The best solutions use less of both (D7, D23).
2. **Tools build tools.** Capability grows by making fixtures, tooling and machine parts, not by buying finished capability (D3, D25).
3. **The material is the truth.** The workpiece is simulated geometry. Drawings describe intent; parts are measured, fitted and judged as they really are (D9, D10, D11).
4. **Visible, diagnosable, fixable.** Every simulated effect produces a symptom the player can see or hear, diagnose and learn to fix (D14).
5. **Craft in the hands.** The meaningful machinist decisions are made by the player, with direct control where finesse matters (D2, D21).

## 4. Core gameplay loops

### 4.1 Micro loop: the cut (seconds to minutes)
Set up (hold, indicate, touch off) → choose a cut (depth, feed, speed) → cut (watch, listen) → measure → adjust → repeat until the feature is done.
*Satisfaction:* sneaking up on a dimension and hitting it; a clean finish; chips curling the right colour.

### 4.2 Job loop: making a part (one session)
Choose work (customer job, template job or personal project) → read the drawing, or measure the broken sample → plan stock, setups, tooling and sequence → make the part → inspect → deliver or install → read the paperwork (inspection report, job card, tooling ledger).
*Satisfaction:* the plan working; a part that fits; a personal best.

### 4.3 Shop loop: growing capability (days and weeks of game time)
Earn money and reputation → browse the classifieds and auctions → acquire a worn machine or tool → diagnose it → restore it with parts you make → new capabilities attract new jobs and enable capstone projects.
*Satisfaction:* the shop diorama visibly filling up; a machine you rebuilt making better parts than before.

**The tool loop, inside the shop loop.** A job is out of reach → the shop says which feature is short and what would fix it → draw a tool for it (or take a ready drawing) → make it, on the machines you have → fit it → it works as well as you made it → closer work and new kinds of part come in reach → the next tool is made better than the last.
- **Ready drawings** start it off: fittings that take error out of everything (a big cross-slide dial, a bore gauge, a test bar, soft jaws, a tool block) and tools that open a kind of work (a circlip blade, small and deep boring bars, a travelling steady).
- **The drawing board** is for the player's own: a turning tool, a grooving tool, a boring bar, a steady, a tool block or a mandrel, with its sizes and material chosen. The board shows what each choice does in numbers, and which jobs on hand it would bring in reach, before any metal's cut.
- **No levels.** A tool is its measured sizes run through the same physics as the inherited ones. A longer bar really springs more.

### 4.4 Sources of work (D4)
1. **Authored key jobs** from recurring local customers. Each introduces a technique or tempts the player towards a new capability.
2. **Template jobs** generated from parametric templates (bushings, spacers, pins, brackets, shafts, flanges), providing steady income that gets easier as tooling improves.
3. **Personal projects**: restorations, tooling, capstones and anything the player wants to make. These are on equal footing with customer work.

## 5. Gameplay modes

| Mode | Description | MVP? |
|---|---|---|
| **Career** | The bootstrapped-shop game described here | Yes |
| **Free play** | All owned or unlocked machines, unlimited stock, no economy or time pressure; freeform cutting, experiments, saving setups | Yes, limited to MVP machines |
| **Hard mode** | Career with real bankruptcy (D6) | No |

## 6. Starting experience (D17, D18)

**Premise:** the player has taken over a small rented workshop in a fictional present-day town. The starting kit came from a machinist who has since left (the "absent mentor"). Their binder, labelled drawers and half-finished projects remain.

**Starting kit:** workbench with vise; hacksaw, files, scriber, centre punch, layout fluid, hammer; steel rule, combination square, vernier or dial calipers; bench drill press with drill vise and a fractional or metric drill set; bench grinder; a small rack of offcuts; the binder.

**Starting money:** enough for material plus a deposit on a cheap machine, not enough for a running lathe (see ECONOMY.md).

### The first 30 minutes
| Time | Beat | Teaches |
|---|---|---|
| 0–2 min | Arrival: shop diorama, binder, note from the previous owner | Setting, tone, the binder |
| 2–12 min | **First job:** a neighbour brings a snapped gate-latch bracket. Measure the fragments, mark out flat bar, saw, file, centre-punch, drill, deburr. Judged by whether it fits her gate | Measurement, layout, drilling, fit-based judging |
| 12–20 min | **First clever moment:** she orders five more. A margin note hints at a drill jig. The player makes one from scrap; the rest go fast and identical | Tooling as cleverness; first tooling-ledger entry |
| 20–25 min | **Opportunity:** a seized "Southfield 9-inch" lathe on the classifieds | The used-machine market |
| 25–30 min | **Hook:** free the carriage, take a test cut. It turns, badly. The error breakdown shows heavy cross-slide backlash and taper. Binder note: *"Cross-slide nut is shot. Make a new one."* | Error breakdown; the lathe restoring itself |

## 7. Progression

Summary only; detail in PROGRESSION.md.
- **Capability, not level.** Progression is the set of machines, their condition, the tooling owned and the instruments available. There is no experience-point level.
- **Used-machine market (D3).** Machines appear in varied condition at prices reflecting it. Restoration is a multi-part project.
- **Physically grounded upgrades (D3a).** Replacing or improving a component changes specific error terms (backlash, runout, straightness, squareness, slide play).
- **Gating by physics and reputation, not menus.** A job is out of reach because your machine cannot hold the tolerance or your instruments cannot verify it, not because it is locked.
- **Long-term structure (D25).** Capstone projects give each era a goal. Specialization emerges from demonstrated capability.

## 8. Manufacturing processes

| Process | Machine | Status |
|---|---|---|
| Sawing, filing, layout, deburring | Bench | MVP |
| Drilling, countersinking, reaming, tapping by hand | Drill press, bench | MVP |
| Off-hand grinding of HSS tool bits | Bench grinder | MVP (simplified) |
| Turning: facing, OD turning, boring, drilling and reaming in the lathe, grooving, parting, chamfering, taper (compound), single-point threading, knurling | Manual lathe | MVP; threading and knurling may arrive late in MVP |
| Eccentric turning, four-jaw work | Manual lathe | MVP (D20) |
| Faceplate and angle-plate work, offset centres | Manual lathe | Post-MVP |
| Manual milling | Mill | Post-MVP, second major machine |
| Surface grinding, bandsaw, shaper, sheet metal, welding, 3D printing, CNC | Various | Post-MVP, order set by PROGRESSION.md |

## 9. Machine operation (D2, D21)

### 9.1 Control model
- **Assisted (default):** the player makes the decisions (hold, indicate, touch off, choose depth, feed, speed), then specifies routine passes ("feed Z to −42.0 at 0.1 mm/rev"), which animate in simulated time.
- **Direct control at finesse moments:** touching off, sneaking up on size, dialling in the four-jaw.
- **Optional full continuous control** for players who want every move by hand (post-MVP).
- One simulation underneath: assisted and direct inputs issue the same machine commands.

### 9.2 Handwheel input
- Virtual handwheel with the machine's real dial graduations; gearing reduces near the work or with a "fine" modifier.
- Increment buttons for the final approach, matched to the dial (e.g. 0.001 in or 0.02 mm).
- **All input passes through the simulated dial and leadscrew**, so backlash, graduation and mechanism condition apply on every device.

### 9.3 Station layout (D15)
- **Shop diorama** (hub): tap a machine to go to its station.
- **Machine station:** 3D view (orbiting camera) for setup and watching the cut, plus a **2D technical view** (lathe profile cross-section with the toolpath, stock outline, target profile and live dimensions). On phones the 2D view is the main working surface.

## 10. Tools and workholding

**Lathe tooling (MVP):** HSS tool blanks ground by the player on the bench grinder (simplified grinding: choose a standard profile, quality affected by grinder condition and skill choices); a starter set of brazed carbide tools; boring bars; parting blade; centre drills; drill chuck for the tailstock.

**Workholding (MVP):** three-jaw scroll chuck (runout from wear), four-jaw independent chuck (dial-in), between centres with a drive dog (post-MVP unless needed by restoration), soft jaws (player-made), mandrels (player-made), collets (purchased or later).

**Player-made tooling examples:** drill jigs, stops (carriage stop, bed stop), mandrels, soft jaws, tool holders, test bars, gauge pins, ring gauges, knurled handles for their own tools. Every player-made item records its use and the hours saved in the **tooling ledger** (D7).

## 11. Materials (MVP set)

| Material | Role | Teaches |
|---|---|---|
| 1018 / mild steel | Default | Baseline speeds, feeds, finish |
| 12L14 free-machining steel | Easy production parts | Machinability, chip control |
| 6061 aluminium | Fast, cheap | Built-up edge, high speeds |
| 360 brass | Fittings, knobs | Free-cutting behaviour, tool rake |
| 932 bearing bronze | Restoration (nuts, bushings) | Cost, gummy behaviour |
| 304 stainless | Demanding customers | Work hardening, heat |
| Cast iron | Machine castings, gibs | Dry cutting, abrasive dust |
| 4140 pre-hardened (late MVP) | Tooling | Harder materials, tool life |

Material properties used by the simulation are listed in SIMULATION.md with sources.

## 12. Workshop management

- **Inventory:** stock (bar, flat, plate, offcuts tracked with real dimensions), tools, instruments, made parts, purchased parts.
- **Offcuts are real.** Leftover bar keeps its true geometry and can be reused.
- **Maintenance (light, MVP):** lubrication and cleaning affect wear rates; neglect shows as symptoms. No tedious chore loop.
- **Time (D23):** shop hours per day; actions cost simulated time; the player ends the day.
- **Layout:** fixed slots in the MVP diorama; free arrangement post-MVP.

## 13. Economy (D6, D24)

Summary; detail in ECONOMY.md.
- Mostly a puzzle game. Money is a gentle push towards jobs, upgrades and restoration.
- Modest overheads (rent, power, materials) make scrap and wasted hours felt.
- **Safety net:** small repair and template jobs are always available; machines and stock can be sold. The player can never get permanently stuck.
- Prices keep **real-world ratios** with one global **pacing factor**. Neutral currency.
- Reputation is **per customer** and tracks **demonstrated capabilities**.

## 14. Customer jobs

### 14.1 Job structure
Each job has: customer, description, the part (drawing, sketch or broken sample), quantity, material (specified or player's choice), deadline in days, the customer's **priorities** (speed, cost, finish, precision), and pay.

### 14.2 Job sources
- **Key jobs:** authored, attached to a customer arc, often introducing a technique or tempting a capability.
- **Template jobs:** parameterised by dimension, tolerance, material and quantity; scaled to the player's demonstrated capability.
- **Broken-sample jobs:** the customer brings a broken part. The player measures it, recreates it in the editor, and chooses tolerances (D9).

### 14.3 Quoting
No complex bidding in the MVP. Jobs arrive with an offered price. The player accepts, declines, or asks once for more (ECONOMY.md §6). Post-MVP: optional quoting on larger jobs, priced from the player's own job-card history (actual hours on similar parts), teaching estimation without forcing it.

### 14.4 Judging and delivery
- **Drawing-based jobs:** the customer's inspection report checks each toleranced feature against the true geometry.
- **Functional jobs:** judged by fit (D10).
- Late or out-of-tolerance delivery affects that customer's relationship and pay; a returned part can be reworked.

### 14.5 MVP customers (working names; see OPEN_QUESTIONS.md)
| Customer | Kind of work | Priorities |
|---|---|---|
| The neighbour (smallholding) | Repairs, broken samples, gates, implements | Speed, cost |
| The bike shop | Small batches: spacers, axle adapters, tool parts | Cost per part, consistency |
| The motorcycle restorer | One-off precision replacement parts, mixed imperial and metric | Precision, finish |
| The community makerspace | Odd jobs, tooling requests, teaching requests | Flexibility |

## 15. Marketplace (post-MVP)

Deferred (D19). The planned design: the player designs and produces products for sale with uncertain demand and inventory, using the same editor and simulation. It will not be added until the core loop is proven.

## 16. Product development (post-MVP)

Depends on the marketplace. In the MVP, the feature editor and personal projects cover creative making.

## 17. Engineering simulation

Detail in SIMULATION.md. Highlights:
- **Workpiece = stock solid ∩ sequence of posed setups**, each with a 2D revolved keep-profile (D20).
- **Machine = components with condition**, each adding specific error terms (D3a).
- **Cutting physics** in three tiers (D14): simulated properly (geometry, machine error, deflection, finish); approximated (forces, tool wear, chatter threshold, heat, work hardening, built-up edge, workpiece temperature); omitted (full thermal fields, finite elements, chip formation).
- **Error breakdown:** every deviation of every feature is attributed to its sources (D16).

## 18. STEP import (post-MVP)

Planned as an additional source of parts (D9). Imported models are converted into editor features where recognisable (cylinders, planar faces, holes), and the rest is shown for reference. Not required for any core mechanic.

## 19. Free play

- All owned machines (or all MVP machines, if unlocked), unlimited stock, no clock.
- Freeform cutting, saving setups, comparing approaches, exporting parts and drawings.
- As built: Settings → Open a free shop. A career of its own with every machine, tool and ready design, metal for nothing, no rent and no deadlines.
- Free play may allow **rewinding** cuts (to be decided; see OPEN_QUESTIONS.md). Career does not.

## 20. Educational content (D16)

- **The shop binder:** in-world reference written in the voice of the previous owner, with margin notes. Entries are flagged in context.
- **The error breakdown:** each part's deviation split by cause, with the calculation available. The player may diagnose first and then reveal.
- **Contextual prompts:** only at first encounters or after repeated failures; never blocking.
- **No mandatory lessons.** The first 30 minutes teach by doing.
- **Status:** reference content does not yet exist. It is a separate content workstream (IMPLEMENTATION_PLAN.md).

## 21. Community content (post-MVP)

Local-first: import and export of parts, setups, jobs, save files and result files (to compare approaches) as versioned files. No server in the MVP. Online sharing only if it adds meaningful value later.

## 22. User interface

- **Visual identity (D22):** technical-drawing-inspired, strong typography, restrained palette, purposeful density, no gratuitous cards or shadows.
- **Paperwork as feedback (D7):** inspection reports, job cards and the tooling ledger look like real shop paperwork.
- **Drawings:** generated from the feature model in proper engineering-drawing conventions (dimensions, tolerances, surface finish symbols), in the customer's units (D12).
- **Display units:** player preference for UI; machine dials and instruments keep native units.

## 23. Mobile and desktop interaction

| Context | Desktop | Tablet | Phone |
|---|---|---|---|
| Station layout | 3D and 2D views side by side, panels for measurement and paperwork | Split view, touch handwheel | One main view at a time (2D by default), quick toggle to 3D, bottom sheet for controls |
| Handwheel | Scroll wheel, drag, keyboard | Touch wheel + increment buttons | Touch wheel + increment buttons, larger targets |
| Measurement | Click instrument onto feature | Tap and place | Tap feature, instrument snaps to it |
| Editor | Full feature list and drawing | Same, touch-sized | Feature-by-feature, drawing preview |

A phone held sideways gets the machine on the left and the controls on the right; a wide screen gets the drawing under the machine.

Every action that needs simultaneous controls on desktop must have a sequential alternative on phones.

## 24. Accessibility

- **Redundant cues:** every diagnostic sound (chatter, squeal, rubbing) has a visual equivalent (indicator, caption). Every colour cue (chip colour, heat) has a text or shape equivalent.
- Scalable text, reduced motion option, colour-blind-safe palette.
- No time-pressured input; the action-driven clock means no reflex demands (D23).
- Full keyboard operation on desktop. Dialogs take the focus, keep it, close on Escape or Back, and give it back; while one is open the machine ignores the keys.

## 25. Audio and visual direction (D22)

- **Precise stylization:** accurate machine proportions and mechanisms, simplified materials.
- **Machined surfaces are the visual hero:** fresh-cut metal versus mill scale, tool marks, chatter patterns, finish differences, blued chips.
- **Diagnostic audio:** clean cutting, rubbing, chatter and squeal are distinct and parameter-driven, so players can learn to diagnose by ear.
- Ambient shop sound: quiet, warm, unobtrusive.

## 26. Save system

- Autosave after every meaningful action; manual save slots.
- Local only (IndexedDB), with export and import of complete, versioned save files.
- Saves are versioned independently of content and migrated forward on update.
- On iOS and Safari, the game requests persistent storage and encourages installation to the home screen plus periodic exports (see TECHNICAL_ARCHITECTURE.md).

## 27. Difficulty and balancing

- Difficulty comes from **the parts and the machines' condition**, not from hidden modifiers.
- Assist options (do not change the physics): suggested speeds and feeds, a touch-off helper, error-breakdown hints shown automatically.
- Balancing levers live in data: job tolerances, pay, machine condition distributions, pacing factor.

## 28. Failure conditions

| Failure | Consequence | Recovery |
|---|---|---|
| Part out of tolerance | Customer rejects or accepts at reduced pay; relationship effect | Rework or remake |
| Scrapped stock | Material cost, time | Offcut may still be useful |
| Broken or worn tool | Cost, time, possibly damaged part | Regrind HSS, replace insert |
| Crash (tool into chuck, etc.) | Damage to tool, possibly to a machine component (an extra restoration task) | Repair; never game-ending |
| Missed deadline | Relationship effect, reduced pay | Communicate (post-MVP), deliver late |
| Money runs low | Fewer options | Always-available small jobs; sell items |

Hard mode (post-MVP) adds bankruptcy.

## 29. Long-term progression (D25)

- **Capstones:** build a small machine from castings, restore a rare machine to as-new accuracy, scrape a reference surface plate, make a master square, convert your own lathe to CNC (candidate).
- **Emergent specialization:** customers notice what you are good at (precision bores, fixtures, restorations, small batches) and bring more of it.
- **The diorama** as a long-term record of the shop's history.

---

## Appendix A — Gameplay specification by phase

### A.1 The first 30 minutes
See section 6.

### A.2 The first 2 hours (MVP scope)
- Complete the cross-slide nut: turn a bronze blank, bore it, and either buy a tap (cost) or single-point the thread (skill). Install it; backlash drops; the error breakdown confirms it.
- Further restoration tasks: adjust or remake the gib; realign the tailstock using a shop-made test bar; adjust spindle bearings.
- Customer arcs begin: the bike shop's spacer batch (a carriage stop and a parting technique make it profitable); the restorer's first precision bushing (instrument limits: calipers cannot verify ±0.01 mm, so a micrometer purchase becomes meaningful).
- Find a four-jaw chuck at auction; first dial-in; first eccentric part.
- Tooling ledger fills: drill jig, carriage stop, mandrel, soft jaws.

### A.3 The first 10 hours (post-MVP target)
- Lathe fully restored, with known quirks.
- Specialization signals appear (e.g. the restorer recommends you to a vintage-car club).
- The mill appears on the classifieds (seized, with a worn leadscrew), starting the second restoration arc.
- First capstone options are revealed.

### A.4 Mid-game (post-MVP)
Mill restored; fixture-heavy jobs become possible; small batches; first steps into product making (if the marketplace is built); a surface plate and precision instruments.

### A.5 Late game (post-MVP)
Capstone projects; precision work to tenths; optional CNC (conversion capstone or purchase); a shop arranged to the player's taste.

### A.6 Free play
Experiments with materials, parameters and setups; replaying jobs for personal bests; designing parts in the editor and making them; exporting drawings and results.

## Appendix B — Major activities

| Activity | Objective | Actions | Game response | Success | Failure | Reward | Learning objective |
|---|---|---|---|---|---|---|---|
| Layout and drilling | Holes in the right place | Measure, scribe, punch, drill, deburr | Hole positions from layout error + drill wander; burrs | Holes within tolerance, part fits | Misplaced holes, wander | Pay, fit | Layout accuracy, centre-punching, deburring |
| Making a drill jig | Faster, repeatable holes | Design jig, drill it, use it | Subsequent holes inherit the jig's accuracy | Ledger shows hours saved and consistency | Inaccurate jig repeats its error | Ledger entry | Fixtures trade setup time for repeatability |
| Facing and turning | Diameter and length to size | Chuck, touch off, rough, finish, measure | Geometry, deflection, finish, tool wear | Dimensions and finish in spec | Taper, chatter, oversize/undersize | Pay, personal best | Speeds/feeds, deflection, sneaking up on size |
| Boring | Bore to size | Drill, bore, measure with bore gauge | Boring-bar deflection, chatter | Bore in tolerance | Bellmouth, chatter, oversize | Fit, pay | Overhang ratios, measurement of internal features |
| Four-jaw dial-in | Workpiece on (or deliberately off) centre | Adjust jaws using a dial indicator | Runout readings update live | Runout under target | Runout too high | Concentric part | Indicating, iterative adjustment |
| Restoration task | Improve a machine component | Diagnose, make part, install | Component error terms update | Measurable improvement | Poor fit adds its own error | Better machine | Machine accuracy depends on components |
| Measurement | Know the dimension | Choose instrument, measure | Reading with resolution and uncertainty | Correct decision | Wrong decision from poor instrument or warm part | Confidence | Rule of ten, thermal effects |
| Broken-sample job | Reproduce a part | Measure fragments, model in editor, choose tolerances, make | Fit-based judging | Part works | Wrong fit | Pay, relationship | Reverse engineering, tolerancing |

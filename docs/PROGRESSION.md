# Workshop — Progression Specification

**Status:** Draft 1 (2026-12-13). Values marked [BAL] are balancing assumptions.
Related decisions: D3, D3a, D4, D7, D10, D19, D20, D25.

---

## 1. Principles

1. **Progression is capability**: machines and their condition, tooling, instruments, materials, and the customers who trust you. There are no levels or skill points.
2. **No artificial locks.** Things are out of reach for physical or relational reasons: your lathe can't hold the tolerance, your calipers can't verify it, the customer doesn't yet trust you with precision work.
3. **Money buys opportunities, not finished capability** (D3). The cheapest route to a capability is usually a worn machine plus your own work.
4. **Old equipment stays useful.** A restored machine with your fixtures and known quirks is often better for its jobs than a new one.
5. **Every upgrade is a real component change** with physically grounded effects (D3a).

## 2. Starting kit (MVP)

| Item | Condition | Notes |
|---|---|---|
| Workbench with 4 in vise | Good | |
| Hacksaw, files (flat, half-round, needle), scriber, centre punch, layout fluid, hammer | Good | |
| Steel rule (300 mm / 12 in), combination square | Good | |
| Dial calipers (imperial) | Good | 0.001 in resolution |
| Bench drill press | Fair: some quill play | Depth stop works |
| Drill set (fractional imperial) and a few metric drills | Mixed | Some dull: teach sharpening later |
| Bench grinder | Fair: wheel needs dressing | Used to grind HSS tool bits |
| Offcut rack | Mixed stock | Mild steel flat, a little round bar, a bronze slug |
| The binder | — | Previous owner's notes |

## 3. MVP progression path

```
Bench + drill press ──► first job (bracket) ──► drill jig (first ledger entry)
        │
        ▼
Classifieds: seized Southfield 9-inch lathe (cheap)
        │
        ▼
Restoration arc (personal projects):
  R0 Free seized carriage (clean, lubricate)            — no parts made
  R1 Cross-slide nut  (bronze; buy tap or single-point)  — backlash ↓
  R2 Cross-slide gib  (adjust or remake)                 — stiffness ↑, chatter ↓
  R3 Tailstock alignment (shop-made test bar + indicator)— taper ↓
  R4 Spindle bearing adjustment                          — runout ↓, finish ↑
        │
        ▼
Customer arcs widen as capability is demonstrated
  Bike shop: batch spacers ──► carriage stop, parting technique
  Restorer: precision bushing ──► micrometer purchase, rule of ten
  Neighbour: broken samples ──► reverse engineering, fits
  Makerspace: mandrel, soft jaws ──► tooling requests
        │
        ▼
Auction: four-jaw chuck ──► dial-in ──► eccentric work
```

The order of R1–R4 is **not fixed**. The binder hints at R1 first because the error breakdown makes backlash the most visible problem, but a player can do them in any order. Each improves different jobs.

## 4. Machine catalogue

### 4.1 MVP
| Machine | Native units | Acquisition | Key components (section 5) |
|---|---|---|---|
| Bench drill press | Imperial | Starting kit | Quill bearings, quill play, table squareness, chuck runout, depth stop |
| "Southfield 9-inch" lathe (9 in swing, change-gear threading) | Imperial | Classifieds: seized (cheap) | See SIMULATION.md 3.2 |
| Bench grinder | — | Starting kit | Wheel condition (dressing), tool rest |

### 4.2 Post-MVP (ordered by current priority; to be refined)
| Machine | Why it matters | Restoration angle |
|---|---|---|
| Manual knee mill (second major machine) | Prismatic parts, fixtures, slots, flats | Worn leadscrew nuts, gibs, head tram |
| Horizontal bandsaw | Faster, squarer stock prep | Blade guides, tension |
| Shaper | Classic bootstrap machine; makes keyways, flats | Ram ways, clapper box |
| Surface grinder | Precision flats, tooling | Spindle, ways; very precise |
| Metric lathe (different brand) | D12 unit variety, metric threading | Different quirks |
| Small CNC conversion | Capstone path (convert your own machine) | Ballscrews, steppers: player-installed |
| FDM 3D printer | Fixtures and soft-jaw prototypes in plastic | Not a restoration subject |
| Sheet metal brake and shear | Brackets, enclosures | Blade sharpening, alignment |

## 5. Components and upgrades (research task R-1)

Each machine component has a condition and contributes error terms. Below is the **candidate list** for the lathe; magnitudes must be sourced (SIMULATION.md R-1) before use.

| Component | Wear mode | Symptom | Player fix | Upgrade path |
|---|---|---|---|---|
| Cross-slide nut | Thread wear | Backlash | New bronze nut (made) | Adjustable split nut (made) |
| Carriage handwheel/rack | Wear | Z backlash | Approach one way | Carriage stop (made), DRO (bought) |
| Gibs | Wear, poor adjustment | Chatter, poor finish | Adjust; new gib (made) | — |
| Spindle bearings | Wear, loose preload | Runout, finish | Adjust; replace (bought) | Tapered roller bearings (bought + made spacers) |
| Bed ways | Wear near chuck | Taper over length | Use the good part of the bed; scrape (capstone) | — |
| Tailstock | Misalignment, worn quill | Taper between centres; drill wander | Realign | — |
| Three-jaw chuck | Scroll and jaw wear | Runout | Soft jaws; accept | New chuck (bought) |
| Toolpost | Lantern type: slow changes | Time per tool change | — | Quick-change toolpost (bought), shop-made holders |
| Dials | Missing or slipping | Reading errors | Remake (indexing needed) | Larger dials (made), DRO (bought) |
| Drive belt / motor | Slip, low power | Stalls | New belt | Bigger motor (bought) |
| Lubrication | Dry ways | Faster wear | Oil (maintenance) | One-shot oiler (bought) |

**Design rule:** an upgrade changes only the error terms it physically affects. A DRO removes dial-reading and backlash-in-reading errors, but it does **not** remove backlash during a cut.

## 6. Player-made tooling (ledger items)

| Item | Made on | Effect | Tracked in ledger |
|---|---|---|---|
| Drill jig | Drill press | Repeatable hole positions; less layout time | Uses, hours saved, positional consistency |
| Carriage stop | Lathe / drill press | Repeatable shoulder lengths | Uses, hours saved |
| Mandrel | Lathe | Turn ODs concentric to a bore | Uses, concentricity achieved |
| Soft jaws | Lathe (bored in place) | Low runout re-chucking, no marking | Uses, runout achieved |
| Test bar | Lathe | Enables alignment checks | Alignments performed |
| Gauge pins / ring gauges | Lathe | Go/no-go checks, faster inspection | Checks, time saved |
| Tool holders | Lathe | Faster tool changes | Changes, time saved |
| Centre-punch guide / transfer punches | Lathe | Better layout accuracy | Uses |
| Knurled handles for own tools | Lathe | Cosmetic pride; small usability gains | — |

**What the shop can hold (`game/accuracy.ts`, D27).** Six kinds of work are each judged on one reference piece. For outside sizes, a script that fits everything in turn goes ±0.037 as found, ±0.033 with the nut, ±0.020 with the micrometer, ±0.017 with the gib, ±0.011 with the tailstock, ±0.0086 with the bearings, ±0.0067 with the big dial, ±0.0054 with the test bar and ±0.0049 with the tool block.

**As built (`game/tooling.ts`, `game/design.ts`).** How well a thing is made sets what it does: *k* runs from 0 (dead on the drawing) to 1 (just inside it).

| Ready drawing | Made on | What it changes | What it opens |
|---|---|---|---|
| Big cross-slide dial | Lathe | A diameter can be set to 0.0015–0.004 mm | Bearing seats, close rollers |
| Bore gauge (with a test indicator) | Lathe | Reads a bore directly, bias 0.001–0.005 mm | Running and press fits |
| Test bar | Lathe, between centres | Headstock and tailstock lined up to it | Long parallel rollers and spindles |
| Soft jaws | Mill or vertical slide | Three-jaw runs true to 0.006–0.02 TIR | Parts turned from both ends |
| Finishing tool | Grinder | Finer than Ra 1 without filing; pushes harder | Work judged on finish |
| Circlip blade | Grinder | Grooves 0.9 mm wide and up | Pins with circlip grooves |
| Small / deep boring bar | Lathe | Bores from Ø7.5; bores to 48 deep | Valve guides; sleeves and barrels |
| Travelling steady | Lathe | Holds slim work just behind the tool | Slim spindles, end to end |
| Solid tool block | Mill or vertical slide | Stiffer tool, less reach | Heavier cuts, the last hundredth |

Each of the last five rows is also a *kind* of tool the player can draw to their own sizes, as is a mandrel. A design has a mark number, can be renamed, put away, or drawn again better, and keeps a count of its uses in the ledger.

## 7. Instruments ladder

| Stage | Instruments | Enables (by the rule of ten) |
|---|---|---|
| Start | Steel rule, dial calipers | Tolerances around ±0.1 mm |
| Early | 0–1 in micrometer, dial test indicator | ±0.02 mm, four-jaw dial-in, alignment |
| MVP late | Telescoping gauges, metric micrometer, player-made gauge pins | Bores to ±0.02 mm |
| Post-MVP | Height gauge, surface plate, gauge blocks, bore gauge | Precision layout and inspection |

## 8. Unlock conditions

- **Machines and tools:** appear in the classifieds on a schedule plus random listings. Some listings are triggered by events (the four-jaw appears after the first eccentric request) so that early needs are always reachable [BAL].
- **Key jobs:** offered when the customer has seen the relevant capability demonstrated (e.g. the restorer's precision job appears after any part delivered within ±0.05 mm).
- **Template job difficulty:** drawn from a range centred on the player's demonstrated capability, with occasional stretch jobs.
- **Capstones (post-MVP):** revealed by binder notes and customers when prerequisite capabilities exist.

## 9. Specialization (D25)

Customers maintain a **capability record** for the player: counts and best results per capability (precision bores, small batches, fixtures, restorations, threading, eccentric work, materials handled). Job generation weights towards demonstrated strengths; key jobs reference them ("the bike shop told me you did their spacers in an afternoon"). No menus, no locked trees.

## 10. Capstones (post-MVP candidates)

LATE_GAME.md puts these in order, with the three-plate method first. It's a proposal.

| Capstone | Teaches | Prerequisites |
|---|---|---|
| Build a small machine (e.g. a shaper or lathe) from castings | Everything: boring, facing, fits, alignment, scraping | Lathe + mill restored |
| Restore a rare machine to as-new accuracy | Alignment, measurement, scraping | Precision instruments |
| Scrape a reference surface plate (three-plate method) | Flatness, metrology | Surface-plate set |
| Make a master square | Squareness, measurement | Surface plate |
| Convert your lathe to CNC | Ballscrews, motion control (abstracted) | Lathe fully restored |

## 11. Long-term pacing targets [BAL]

| Milestone | Approximate play time |
|---|---|
| First lathe bought | 25 min |
| First restoration complete (R1) | 45–60 min |
| Lathe broadly restored (R1–R4) | 2–3 h (MVP end) |
| Mill acquired | 6–10 h |
| First capstone available | 15–20 h |

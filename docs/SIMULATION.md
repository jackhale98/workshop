# Workshop — Simulation Specification

**Status:** Draft 1 (2026-12-13). Scope: MVP (bench, drill press, manual lathe).
**Governing rule (D14):** every simulated effect must produce a symptom the player can see or hear, diagnose and learn to fix. Effects that fail this test are not simulated.

**Verification status labels** used throughout:
- **[SRC]** sourced from a cited reference.
- **[APPROX]** an established engineering approximation, used knowingly; simplification documented.
- **[BAL]** a balancing assumption, chosen for gameplay; must not contradict physics in direction or rough magnitude.
- **[VERIFY]** value or relationship the verification agent must confirm against published sources (and, for shop practice, the machinist reviewer) before implementation (D26).

---

## 1. Conventions

| Quantity | Internal unit |
|---|---|
| Length | mm |
| Time | s (simulation); shop time shown in hours and minutes |
| Force | N |
| Power | W |
| Temperature | °C |
| Mass | kg |
| Angle | rad internally; degrees in content and UI |
| Speed | cutting speed m/min (content); internal mm/s |
| Feed | mm/rev |

- **Lathe coordinates:** Z along the spindle axis (positive away from the headstock), X radial (positive away from the axis). Diameters are shown in the UI; X stores radius internally. Origin at the spindle nose face, on the axis.
- **Imperial machines (D12):** the dial, leadscrew pitch and change gears are defined in inches. Conversion happens only at the mechanism boundary (dial graduation → slide displacement in mm). 1 in = 25.4 mm exactly.
- **Determinism:** all stochastic elements (measurement noise, initial machine condition, drill wander) use a seeded random number generator per save and per job attempt, so simulations are reproducible in tests and replays.

## 2. Workpiece model (D9, D20)

### 2.1 Representation
```
Workpiece = Stock ∩ Setup₁.keep ∩ Setup₂.keep ∩ … − DrilledHoles − OtherRemovals
Setup     = { pose: rigid transform (workpiece frame → spindle frame),
              keepProfile: 2D closed region in (Z, R) half-plane,
              holding: chuck/jaws/centres record }
```
- **Stock:** round bar (analytic cylinder), square/hex/flat bar (prism), or casting (mesh, post-MVP).
- **Keep profile:** a polyline/arc boundary in the (Z, R) half-plane. Revolved about the spindle axis it gives the region that survives cutting *in that setup*. It starts as "everything" (R = ∞) and is reduced by each cut.
- **Cut update (fast path):** a cut subtracts the tool's swept 2D region from the current setup's keep profile. Cost depends on profile complexity, not the 3D mesh. Fast on phones.
- **3D evaluation (slow path, in a worker):** on setup change, for rendering, or for inspection of non-axisymmetric features, the full solid is computed via CSG (revolve keep profiles, transform by pose, intersect with stock).
- **On-axis round stock with one setup** is the special case where the workpiece *is* the revolved profile clipped to the stock radius, with no CSG needed.

### 2.2 Setup pose sources
| Source | Pose effect | MVP |
|---|---|---|
| Three-jaw chuck | Small radial offset e and tilt β from chuck wear; re-sampled each time the part is chucked | Yes |
| Four-jaw chuck | Offset set by the player's jaw adjustments (dial-in) | Yes |
| Deliberate eccentric | Large chosen offset in four-jaw | Yes |
| Between centres | Pose from centre alignment (tailstock offset → taper) | Post-MVP unless needed |
| Faceplate / angle plate | Arbitrary pose | Post-MVP |

### 2.3 Drilled holes
- **Drill press holes:** cylinders (plus a 118° cone tip) positioned by the layout or jig model (section 9), diameter = nominal + drill oversize.
- **Lathe drilling (tailstock):** on-axis holes subtract from the keep profile directly.

### 2.4 Inspection geometry
Measurement queries operate on the analytic or profile representation where possible (diameters, lengths, runout of axisymmetric features), and on the 3D solid only for off-axis features.

## 3. Machine model (D3a)

### 3.1 Structure
A machine is a set of **components**, each with:
- **condition** ∈ [0, 1] (1 = as new), and optionally explicit **measured parameters** (e.g. backlash in mm);
- **error terms** it contributes;
- **interfaces (slots)** that accept replacement parts judged by fit (D10).

### 3.2 Lathe components and error terms (MVP)
| Component | Error terms | Symptom | Typical fix |
|---|---|---|---|
| Cross-slide leadscrew and nut | Backlash b_x (dead zone on reversal) | Size jumps when reversing the handwheel | New nut; or always approach from one direction |
| Carriage leadscrew / rack | Backlash b_z | Shoulder length errors on reversal | Approach from one direction; carriage stop |
| Cross-slide and compound gibs | Slide play → reduced tool-side stiffness k_tool; chatter susceptibility | Chatter, poor finish, size drift under load | Adjust gib; make a new gib |
| Bed ways | Wear → straightness error δ_way(z) | Taper or barrel shape over long cuts | Scrape (post-MVP capstone-level) |
| Spindle bearings | Radial runout r_sp; reduced spindle stiffness | Out-of-round, poor finish | Adjust preload; replace bearings |
| Headstock alignment | Angular misalignment θ_hs to bed | Taper on chucked work | Realign (test cut method) |
| Tailstock | Lateral offset t_off | Taper when supported by tailstock | Realign with test bar and indicator |
| Three-jaw chuck | Runout e (TIR = 2e), splay | Non-concentric features after re-chucking | Accept; soft jaws; four-jaw |
| Dials | Graduation, slip | Reading errors | Replace or remake dial |
| Motor and drive | Available power P_max | Stalling, belt slip on heavy cuts | Lighter cuts; belt/motor upgrade |

**Representative condition ranges [VERIFY][BAL]:**
- Three-jaw scroll chuck TIR: a new precision chuck may be specified around 0.003 in (≈ 0.076 mm) TIR (Precise 3-jaw chuck product specification); a hobby user reports a worn chuck showing 0.0035 in total. Game range: 0.02–0.15 mm TIR by condition.
- Cross-slide backlash on a worn hobby lathe: game range 0.05–0.5 mm; after a good new nut 0.02–0.05 mm. [VERIFY with machinist reviewer]

### 3.3 Mechanism model: handwheel → slide
```
slide_position += f(dial_delta) where:
  if direction reverses: the first b units of dial travel move no slide (dead zone)
  slide displacement = dial_delta × lead / graduations_per_rev (native units → mm)
```
- The dial always shows *dial* position, not slide position. That is the lesson.
- **Load-dependent take-up [APPROX]:** cutting force may push the slide through its backlash in the direction of the force. MVP rule: on the cross slide, the radial cutting force pushes the tool away from the work; if the slack is not taken up towards the work, the slide sits back by the remaining backlash during the cut. Documented simplification.

## 4. Cutting model

### 4.1 Kinematics [SRC]
- Spindle speed: N = 1000 · V_c / (π · D) (N in rpm, V_c in m/min, D in mm).
- Material removal rate: Q = V_c · f · a_p (consistent units).
- Cutting time for a pass: t = L / (f · N).

### 4.2 Cutting force (specific cutting force, Kienzle form) [SRC][VERIFY values]
```
F_c = k_c · a_p · f            (main/tangential force)
k_c = k_c1.1 · h^(−m_c)        (h = uncut chip thickness ≈ f · sin κ_r)
F_p ≈ r_p · F_c                (passive/radial force)       [APPROX]
F_f ≈ r_f · F_c                (feed force)                 [APPROX]
```
- k_c1.1 is the force per mm² to cut a chip of 1 mm² cross-section and 1 mm thickness, and is material dependent (Sandvik Coromant; Sirris). Values per material from tool-manufacturer tables [VERIFY].
- Rake angle correction: a more positive rake lowers k_c (Sandvik Coromant). Game: multiply by (1 − 0.01 · (γ − γ_ref)) per degree [APPROX][VERIFY].
- r_p and r_f depend on approach angle and nose radius; game defaults r_p = 0.4, r_f = 0.5 [BAL][VERIFY].

### 4.3 Power and stall
- Cutting power P_c = F_c · V_c. If P_c > η · P_max (η ≈ 0.7–0.8 [VERIFY]), the spindle slows; if well over, the belt slips or the motor stalls. Symptom: sound drops, speed drops, rough finish.

### 4.4 Deflection [SRC beam formulas][APPROX application]
Radial deflection of the workpiece at the tool, from F_p:
| Support | Deflection at the tool (load at distance L from the chuck, or mid-span) |
|---|---|
| Chuck only (cantilever) | δ = F_p · L³ / (3 · E · I) |
| Between centres (simply supported, load at mid-span) | δ = F_p · S³ / (48 · E · I) |
| Chuck + tailstock centre (fixed–pinned) | standard beam formula as a function of tool position [SRC: beam tables] |

with I = π · d⁴ / 64 for the current diameter at the cut. Diameter error ≈ 2δ (the tool cuts shallower as the work springs away). Because δ varies along Z, long unsupported cuts produce **taper**; between centres, **barrelling**.

- Tool-side and machine stiffness (k_tool, including gib condition) add in series. Boring bars use the cantilever formula with the bar diameter and overhang.
- **Rules of thumb used for hints and validation (not hard limits):** unsupported work beyond about 3:1 length-to-diameter generally needs support; about 5:1 is a practical maximum for light cuts in soft materials (Cooper & DeRuntz 2007 citing Kennametal; lathe references). The simulation must naturally reproduce these as the point where deflection and chatter become noticeable for typical hobby cuts. **Test table T-DEF-02** checks this.

### 4.5 Surface finish [SRC]
```
Ra_theoretical = f² / (32 · r_ε)        (kinematic, sharp tool)
Rz_theoretical ≈ f² / (8 · r_ε)
Ra = max(Ra_floor, Ra_theoretical) · m_wear · m_BUE · m_chatter      [APPROX][BAL multipliers]
```
- Kinematic roughness formula from the nose-radius scallop geometry; measured roughness is usually somewhat higher (the Childs et al. study; US patent 6,733,365 notes actual values within about a factor of 2 for sharp tools).
- Ra_floor depends on tool edge condition and material (e.g. 0.4 µm HSS on steel [BAL][VERIFY]).
- Visuals: feed marks spaced at f, chatter marks at the chatter frequency, a torn surface from built-up edge.

### 4.6 Tool wear and tool life [SRC model][VERIFY constants]
```
Taylor:  V_c · T^n = C            → T(V) = (C / V)^(1/n)
Wear accumulation (linear damage): ΔW = Δt_cut / T(V_eff)       [APPROX]
Tool is worn out at W = 1 (corresponds to the flank-wear criterion of C)
```
- Typical n ranges: HSS about 0.1–0.2, carbides about 0.2–0.5 (textbook ranges, e.g. Kalpakjian; Groover). C per tool/work-material pair [VERIFY].
- V_eff includes heat effects (section 5) and work hardening (section 6).
- **Symptoms of wear:** Ra rises (m_wear grows with W), cutting force rises (k_c × (1 + 0.3W) [BAL]), size creeps as the edge recedes (radial wear ∝ W [BAL]), squeal near end of life, visible flank wear on the tool close-up.
- **Regrinding:** HSS tools reset W at the bench grinder (time cost, small length loss). Carbide: replace.

### 4.7 Chatter threshold [SRC model][APPROX application]
Regenerative chatter is modelled as a single stability limit, not a time-domain vibration simulation:
```
b_lim = 2 · k_eff · ζ · (1 + ζ) / K_s        (minimum of the stability lobes, single-degree-of-freedom)
chatter if a_p > b_lim
```
- k_eff: series stiffness of workpiece (from section 4.4), tool, and machine (degraded by gib play and bearing condition) [N/mm]. ζ: damping ratio of the dominant mode (typical machine tools 0.02–0.05 [VERIFY]). K_s: cutting-force coefficient [N/mm²], related to k_c.
- **What the cut itself steadies** [BAL][APPROX]: b_lim is doubled for outside turning and × 1.6 for a parting blade, for the damping of the edge rubbing the last turn's wave at low speed (process damping). A boring bar gets none. It's set so that the Southfield as found just takes the guide's 1 mm roughing cut at 60 mm of stickout, and a restored one takes twice that.
- **Depth of cut in live play** is judged over the last 0.3 mm of travel, because the work is kept in 0.05 mm slices and one frame moves the tool less than a slice. A cut that's singing stops only once it's 12 % lighter than the one that started it.
- This is the classic minimum-stability-limit result for orthogonal cutting [VERIFY citation: Tlusty / Altintas]. Speed-dependent stability lobes are ignored (conservative). Documented simplification.
- **Symptoms:** characteristic tone (audio pitch tied to the estimated natural frequency √(k/m)/2π), chatter marks on the surface, Ra multiplier m_chatter ≈ 3–6 [BAL], accelerated tool wear.
- **Fixes the player can find:** reduce stickout, add tailstock support, tighten gibs, reduce depth, sharper tool or smaller nose radius, change speed (small effect in the MVP model).

## 5. Heat model (lumped) (D14)

### 5.1 Cutting-zone temperature [SRC model][VERIFY constants]
Cook's equation for mean tool–chip interface temperature rise:
```
ΔT_cut = 0.4 · U / (ρ · C_p) · (V · t₀ / K)^(1/3)
```
U = specific cutting energy (≈ k_c), ρC_p = volumetric heat capacity of the work material, V = cutting speed, t₀ = uncut chip thickness, K = thermal diffusivity. [Source to confirm: Groover, *Fundamentals of Modern Manufacturing*, chapter on cutting temperature.]

**Modifiers [BAL][VERIFY direction and magnitude]:**
| Lubrication | Effective temperature multiplier |
|---|---|
| Dry | 1.00 |
| Brush-on cutting oil | 0.92 |
| Drip | 0.88 |
| Mist / flood | 0.80 |

### 5.2 Effects of cutting temperature
- **Tool softening:** HSS hardness falls rapidly above about 540–600 °C (Taylor & Francis, red hardness). Game: if T_cut > T_soft(tool) (HSS 560 °C [VERIFY]), wear rate × 10 and edge failure risk rises. Carbide has a much higher limit.
- **Tool life:** V_eff for the Taylor equation is scaled by lubrication (lubricant permits higher speed for the same life) [APPROX].
- **Chip colour** (visual, steel): T_cut bands mapped to straw → bronze → blue → dark [BAL; colour bands to verify against temper-colour references].
- **Smoke** when cutting oil is applied above a temperature threshold [BAL].

### 5.3 Workpiece temperature and thermal size error [SRC expansion][APPROX heating]
```
m · c · dT_w/dt = η_w · P_c − h · A · (T_w − T_amb)
Measured size  = true size at 20 °C × (1 + α · (T_w − 20))
```
- η_w = fraction of cutting heat entering the workpiece (≈ 0.1–0.2 [VERIFY]); h·A from a lumped convection estimate [BAL]. Coolant increases h·A.
- α: steel ≈ 11–13 × 10⁻⁶ /K; aluminium ≈ 23 × 10⁻⁶ /K; brass ≈ 19 × 10⁻⁶ /K [VERIFY per alloy]. A typical-metals value of 0.000010 in/(in·°F) is quoted in teaching notes (University of Florida, EML2322L), consistent with these.
- **Lesson:** measuring a warm aluminium part and cutting to size leaves it undersize when cool. Waiting costs simulated time (D23).

## 6. Work hardening (D14) [SRC behaviour][BAL magnitudes]

- **Cause:** rubbing instead of cutting: feed too light (uncut chip thickness below a minimum h_min), dwelling with the tool in contact, or a dull tool. Stainless steels and high-temperature alloys are prone; any hesitation or dwell can harden the surface (Kennametal Tech Tip #60; Nickel Institute guide 1130 advises a steady, positive feed and never letting the tool ride the material).
- **Model:**
  - Each material has a susceptibility s_wh ∈ [0, 1] (304 ≈ 0.9; mild steel ≈ 0.15; aluminium ≈ 0.05) [BAL][VERIFY ranking].
  - A rubbing event (h < h_min, or dwell > N revolutions, or W > 0.8) creates a hardened skin on that surface segment: depth d_wh (≈ 0.05–0.2 mm for 304 [VERIFY]) and hardness factor H_wh = 1 + s_wh · 0.8 [BAL].
  - A later pass whose depth lies within the skin uses k_c × H_wh and wear rate × H_wh².
- **Symptoms:** glazed, shiny surface (Kennametal), squeal, rapid tool wear, the next pass "won't bite".
- **Fix:** a deeper cut to get under the skin, steady feed, a sharp tool.

## 7. Built-up edge (BUE) [SRC behaviour][BAL thresholds]
- Occurs in gummy materials (aluminium, low-carbon steel, some bronzes) at low cutting speed without lubricant.
- **Model:** if V_c < V_BUE(material, tool) and lubrication = dry → m_BUE = 2–4 on Ra and a size error of +0.01 to +0.05 mm on radius (the edge grows) [BAL][VERIFY].
- **Symptoms:** torn, smeared finish; material welded to the tool tip in the close-up.

## 8. Speeds and feeds data

Reference cutting speeds (HSS, turning), for content defaults and hints. Values vary by source; content uses mid-range values and the verification agent records the chosen source per material.
| Material | HSS (m/min) | Notes |
|---|---|---|
| Mild steel (1018) | 25–38 | Roughly 90–125 sfm in shop charts |
| Free-machining steel (12L14) | 80–100 | Leaded steel 275–325 sfm in one chart |
| Aluminium (6061) | 75–100 | 250–350 sfm |
| Brass | 60–90 | |
| Bronze | 30–45 | |
| 304 stainless | 12–25 | Some sources quote as low as 20 sfm |
| Cast iron (soft) | 20–30 | Dry |
[VERIFY: consolidate from Machinery's Handbook (licensed copy, cite edition), tooling manufacturer data, and university shop handouts.]

Carbide multiplier ≈ 2–3× HSS (one university handout multiplies HSS speeds by 2.5 for carbide).

## 9. Bench and drill press

### 9.1 Layout and centre punching [BAL][VERIFY]
- Scribed line position error σ_scribe depends on instrument: steel rule ≈ 0.15 mm, height gauge (post-MVP) ≈ 0.03 mm.
- Centre-punch placement σ_punch ≈ 0.1 mm (improves with a magnifier upgrade).

### 9.2 Drilling
- **Hole position** = layout position + N(0, σ_wander), σ_wander larger without a centre-drill or spot [BAL].
- **With a jig:** hole position = jig bushing position (with the jig's own made error) + bushing clearance error. Repeatability is excellent; accuracy equals the jig's accuracy.
- **Hole size:** twist-drilled holes cut slightly oversize; game: +0.02 to +0.10 mm depending on drill condition and size [VERIFY].
- **Burrs:** exit burr until deburred; affects fit (D10).
- **Drill press quill backlash/runout:** component model as for the lathe.

### 9.3 Sawing and filing
Not simulated physically: a sawn cut produces a length with ±0.5 mm error and a rough end; filing to a scribed line reaches ±0.1 mm at a time cost [BAL]. Visual only, with time costs.

## 10. Measurement (D11)

### 10.1 Instrument model
```
reading = quantize( true_value_at_T + bias_inst + N(0, σ_inst) + e_technique , resolution )
```
| Instrument | Resolution | σ_inst (repeatability) | Bias range | Notes |
|---|---|---|---|---|
| Steel rule | 0.5 mm / 1/64 in | 0.2 mm | ±0.1 | Parallax |
| Vernier / dial calipers | 0.02 mm / 0.001 in | 0.015 mm | ±0.02 | |
| Digital calipers | 0.01 mm / 0.0005 in | 0.01 mm | ±0.02 | |
| Outside micrometer (0–25 mm, 0–1 in) | 0.01 mm / 0.0001–0.001 in | 0.002 mm | ±0.002 | Ratchet stop |
| Dial test indicator | 0.01 mm / 0.0005 in | 0.002 mm | — | Comparative |
| Telescoping gauges + micrometer | as micrometer | 0.006 mm | ±0.005 | Technique-sensitive |
| Gauge pins (player-made or bought) | go/no-go | — | made error | |
All values [BAL][VERIFY against manufacturer specifications].

- **Rule of ten** (teaching and design rule): the instrument should resolve roughly one-tenth of the tolerance (University of Florida metrology notes; Mahr/Modern Machine Shop gaging articles). Inspection reports and the binder use this to explain uncertain results.
- **Thermal:** the instrument reads the warm part's size (section 5.3).
- **Hidden truth:** the true value is never displayed until the customer's inspection report or the error breakdown reveals it.

### 10.2 Indicating (four-jaw dial-in, runout)
- Dial indicator reading at angle θ: r(θ) = e · cos(θ − φ) + form error + noise; TIR = max − min.
- Jaw adjustment moves the workpiece along the jaw axis; the player iterates towards minimal TIR.
- Typical achievable values (for hint text and difficulty calibration): three-jaw about 0.001–0.003 in TIR; four-jaw with care about 0.0005–0.002 in or better [VERIFY; one secondary source; confirm with machinist reviewer].

### 10.3 Customer inspection
The customer measures with a CMM-quality reference (true value ± a tiny uncertainty) and reports each toleranced feature and Ra.

A toleranced size is judged from the middle of its band: ratio = |size − mid| ÷ half-band, in spec at ≤ 1. A one-sided tolerance is therefore as forgiving at one end as the other.

### 10.4 Tools of the player's own [APPROX][BAL magnitudes]
Nothing here is a bonus. A design's **measured** sizes go into the same equations as the inherited tools (`game/design.ts` → `sim/lathe.ts`):
- **Boring bar:** cantilever, δ = F·L³ ÷ 3EI for its neck Ø, overhang (reach + 8 mm) and material; smallest bore = neck + 1.5 mm. A bar made only just to the drawing sits less solidly.
- **Turning tool:** nose radius sets theoretical Ra (f² ÷ 32r) and how hard it pushes; rake and keenness set the cutting force; the edge's own finish is the floor.
- **Grooving tool:** cuts its width and no deeper than its blade. A thin, long blade snaps when it chatters.
- **Travelling steady:** a finger's bending stiffness, in parallel with the work's, on work between its smallest and largest Ø. It leaves its own mark on the surface, by material.
- **Tool block:** multiplies the tool side's stiffness by width² ÷ overhang^1.5, and reaches less far over the bed.
- **Mandrel:** its Ø and the bore's decide whether it goes in; its measured runout becomes the work's.
- **Grinding:** each stroke takes metal (coarse 0.4 mm, fine 0.1, oilstone 0.02, with scatter) and adds heat; a dip cools it. Past 560 °C the edge is burnt soft, and 0.15 mm must come off before it's good.

## 11. Fit model (D10)

- Each **slot** defines a mating geometry and a target fit class (e.g. a running clearance, a sliding fit, a light press fit), expressed as a clearance/interference band. ISO 286 fit tables are the reference [VERIFY: use permitted tables; ISO standard is paid, so use licensed handbook values or national equivalents].
- **Fit evaluation:** compute actual clearance (or interference) from the true geometry of the part and the slot.
- **Functional mapping [BAL][VERIFY direction]:**
  - Excess clearance in a leadscrew nut → adds to backlash: b = b_thread_clearance + k · (excess).
  - Excess clearance in a bushing → adds radial play → lowers stiffness and adds runout.
  - Interference beyond the press-fit band → cannot be installed (or cracks a thin part).
  - Too tight a running fit → seizure risk; increased friction (motor load).
- **Thread fit:** thread engagement and pitch-diameter clearance → backlash and wear rate.

## 12. Error breakdown (D16)

For every toleranced feature, the simulation records the contributions to the deviation from the commanded (or intended) geometry, by source:
```
deviation = Σ_i contribution_i      (linear superposition of small errors)   [APPROX]
sources: backlash, workpiece deflection, tool deflection, chuck runout / pose,
         way straightness, headstock or tailstock misalignment, tool wear,
         thermal (part warm when measured or cut), built-up edge, work hardening,
         operator error (wrong dial count, wrong direction), measurement
```
- Contributions are computed at cut time by evaluating each effect separately and storing it with the profile segment.
- The UI shows percentages and absolute values, links each source to its binder entry, and can show the calculation with the actual numbers used.
- **Validation:** the sum of contributions must equal the true deviation within 1% or 0.001 mm (test T-ERR-01). If a non-linear interaction makes superposition inaccurate, the residual is shown as "interaction".

## 13. Simulated time (D23)

| Action | Time cost |
|---|---|
| Cutting pass | L / (f · N) + approach and retract |
| Chucking (three-jaw) | 1 min [BAL][VERIFY realistic] |
| Four-jaw dial-in | 2 min base + 0.5 min per adjustment cycle [BAL] |
| Tool change (lantern toolpost) | 3 min; quick-change toolpost 0.5 min (an upgrade) [BAL] |
| Measurement | 0.2–1 min per reading by instrument [BAL] |
| Grinding an HSS tool | 10 min new profile; 3 min touch-up [BAL] |
| Waiting to cool | Simulated per section 5.3 |
| Layout (per hole) | 2 min; with jig 0.2 min [BAL] |

Setup-time values are shop-practice data: **[VERIFY with machinist reviewer]**.

## 14. Material data (MVP)

| Material | E (GPa) | ρ (kg/m³) | α (10⁻⁶/K) | k_c1.1 (N/mm²) | m_c | s_wh | Taylor n (HSS) | Taylor C (HSS, m/min) |
|---|---|---|---|---|---|---|---|---|
| 1018 steel | ~200 | ~7870 | ~12 | [VERIFY] ~1500–1800 | [VERIFY] ~0.25 | 0.15 | [VERIFY] | [VERIFY] |
| 12L14 | ~200 | ~7870 | ~12 | [VERIFY] | | 0.1 | | |
| 6061-T6 | ~69 | ~2700 | ~23 | [VERIFY] ~700 | | 0.05 | | |
| 360 brass | ~97 | ~8500 | ~20 | [VERIFY] ~700 | | 0.05 | | |
| 932 bronze | ~100 | ~8900 | ~18 | [VERIFY] | | 0.2 | | |
| 304 stainless | ~193 | ~8000 | ~17 | [VERIFY] ~2000+ | | 0.9 | | |
| Gray cast iron | ~100–130 | ~7200 | ~11 | [VERIFY] ~1100 | | 0.05 | | |

Every [VERIFY] cell must be filled with a cited value (source, table, edition) before the material is enabled in content. Approximate values shown are placeholders for orientation only.

## 15. Test tables

Each engineering behaviour ships with a deterministic test table reviewed by the verification agent. Format:

| ID | Inputs | Expected | Tolerance | Source |
|---|---|---|---|---|

**Examples (to be completed by the verification agent):**
| ID | Inputs | Expected | Tolerance | Source |
|---|---|---|---|---|
| T-KIN-01 | D = 25 mm, V_c = 30 m/min | N = 382 rpm | ±1 rpm | N = 1000V/(πD) |
| T-RA-01 | f = 0.1 mm/rev, r_ε = 0.4 mm | Ra_theo = 0.78 µm | ±0.01 µm | f²/(32r) |
| T-RA-02 | f = 0.2 mm/rev, r_ε = 0.8 mm | Ra_theo = 1.56 µm | ±0.01 µm | f²/(32r) |
| T-DEF-01 | Steel bar d = 20 mm, L = 60 mm, F_p = 200 N, cantilever | δ = F L³/(3EI) computed | ±1% | Beam formula |
| T-DEF-02 | Mild steel, d = 25 mm, typical finishing cut, stickout 3·d vs 5·d | Diameter error at 5·d at least ~4× that at 3·d (∝ L³) and perceptible (> 0.01 mm) at typical hobby forces | Qualitative + ratio ±5% | Beam scaling; L:D rules of thumb |
| T-TAY-01 | n = 0.125, C = 70 m/min, V = 35 m/min | T = (70/35)^(8) = 256 min | ±0.5% | Taylor |
| T-BKL-01 | Backlash 0.2 mm, dial +1.00, −0.50 | Slide moves +1.00 then −0.30 | exact | Mechanism model |
| T-THM-01 | Al part Ø50 mm, measured at 45 °C | Reads +0.029 mm vs 20 °C | ±0.002 | α = 23e-6 |
| T-ERR-01 | Any seeded cut scenario | Σ contributions = true deviation | ≤1% or 0.001 mm | Section 12 |
| T-SAV-01 | Save → load → continue cutting | Identical state hash | exact | Persistence contract |

## 16. Explicit simplifications (summary)

1. Chatter: minimum stability limit only, no lobes, no time-domain vibration.
2. Forces: Kienzle with fixed passive/feed ratios.
3. Heat: Cook's equation for the interface and a lumped workpiece temperature; no temperature fields.
4. Tool wear: linear damage accumulation over Taylor life; flank-wear proxy only.
5. Work hardening and BUE: threshold models with tuned magnitudes.
6. Errors combine by linear superposition.
7. Sawing and filing are not geometrically simulated.
8. Chip formation is visual and audio only.
9. Machine structure is lumped stiffness per component, not a structural model.

## 17. Open research tasks (feed into IMPLEMENTATION_PLAN.md)

- **R-1 (D3a):** catalogue of real lathe and drill-press wear modes, symptoms, repairs and upgrade effects with sources and magnitudes.
- **R-2:** material table (section 14) fully sourced.
- **R-3:** Taylor constants for HSS and carbide against each MVP material.
- **R-4:** setup and handling times for manual work (machinist reviewer).
- **R-5:** instrument specifications from manufacturer data.
- **R-6:** fit classes for each MVP slot.
- **R-7:** confirm the chatter-limit formula and typical damping/stiffness for hobby lathes (Altintas, *Manufacturing Automation*; Tlusty).
- **R-8:** confirm Cook's equation form and constants (Groover).

## Sources consulted for this draft

- Sandvik Coromant, "Specific cutting force" (kc1 definition, rake-angle effect).
- Sirris, "Key to model-based machining: specific cutting force" and "Kienzle's cutting force formula".
- Childs et al., "Surface finishes from turning and facing with round nosed tools", CIRP Annals (kinematic roughness).
- US Patent 6,733,365 (Ra = f²/32r and practical deviation).
- Taylor tool-life material from King Saud University lecture notes (Kalpakjian Table 21.3) and Kalpakjian-quoted ranges.
- Taylor & Francis, "Red hardness" (HSS softening at about 540–600 °C).
- Kennametal Tech Tip #60, "Work hardening during machining"; Nickel Institute publication 1130.
- Cooper & DeRuntz (2007), "The relationship between the workpiece extension length/diameter ratio and surface roughness in turning", Journal of Technology, Management and Applied Engineering; lathe support references (3:1 and 5:1 rules).
- University of Florida EML2322L metrology notes (rule of ten, expansion coefficient); Modern Machine Shop gaging columns (10:1 rule).
- University of Florida EML2322L speeds-and-feeds handout (HSS surface speeds, carbide multiplier); assorted shop cutting-speed charts.
- Precise 3-jaw chuck specification (0.003 in TIR); Model Engineer forum chuck accuracy discussion.

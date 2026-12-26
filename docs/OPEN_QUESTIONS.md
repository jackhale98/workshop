# Workshop — Open Questions and Risks

**Status:** Draft 1 (2026-12-13). Items move to DECISIONS.md when resolved.

---

## 1. Open design questions

| ID | Question | Why it matters | Needed by | Current lean |
|---|---|---|---|---|
| Q-1 | Optional "read it yourself" manual instrument-reading mode (vernier/thimble) | Teaching value vs. UI cost (D11) | M4 | Include as optional mode post-MVP |
| Q-2 | Can free play rewind cuts? | Experimentation vs. consequence | M2 | Yes in free play, never in career |
| Q-3 | Town name, previous owner's identity and backstory | Tone, binder voice | M2 (binder writing) | Fictional, understated |
| Q-4 | Customer names and personalities (four MVP customers) | Key-job writing | M3 | Working roles in GAME_DESIGN.md 14.5 |
| Q-5 | Currency name and symbol | UI | M2 | Neutral symbol |
| Q-6 | Does threading (single-point) land in the MVP, or only the "buy a tap" route for R1? | Scope vs. iconic skill | M3 | Include single-point threading if M1 proves the model |
| Q-7 | Knurling in the MVP? | Satisfying, simple to simulate visually | M3 | Nice-to-have |
| Q-8 | How the HSS tool-grinding interaction works | Could become busywork | M2 | Pick a profile, quick interaction, wheel condition matters |
| Q-9 | Gamepad support and physical USB handwheel support | Enthusiast appeal | Post-MVP | Later |
| Q-10 | Localization | Audience reach | Post-MVP | Design text for translation from the start (no text in images) |
| Q-11 | Business model: free, paid, open source? | Affects licensing (OCCT LGPL), hosting, content | Before public release | Undecided |
| Q-12 | Who writes the binder content, and in whose voice? | Large content workstream | M2 | Agent-drafted, verified against sources, edited for voice |
| Q-13 | How is the machinist reviewer recruited (community volunteer, paid consultant)? | Shop-practice credibility (D26) | M1 exit | Recruit before M1 exit review |
| Q-14 | Workshop layout freedom (fixed slots vs. arrangement) | Diorama scope | Post-MVP | Fixed slots in MVP |
| Q-15 | Final title. "Workshop" clashes with *Workshop Simulator* (Intermarum, 2022, on Steam, GOG, PlayStation and VR) | Discoverability, confusion, possible trademark issues | Before any public page, repo name or domain | Shortlist from M0-17; "Workshop" stays an internal working title only |
| Q-16 | Art pipeline: parametric code-built models, agent-scripted modelling tool, freelance artist, or a hybrid | AI agents are much weaker at convincing 3D models than at code; machines must look right to machinists (D5, D22) | M0 exit | Decide from the M0-15 spike; likely parametric/scripted for machines (accuracy, swappable parts) with an artist for the diorama and materials if budget allows |
| Q-17 | Audio sourcing: synthesis only, own recordings, CC0 libraries or a sound designer | Diagnostic audio is a core teaching tool (D22) | M0 exit | Decide from the M0-16 spike |
| Q-18 | Distribution beyond the web: package the same build for Steam (desktop wrapper) later? | Discoverability; the main competitors sell on Steam | Before public release | Keep the architecture wrapper-friendly; decide after the MVP |
| Q-19 | The late game: what it's about, how it ends, what money buys | After about five days' work there's nothing left to buy or improve | Next | Proposal and six choices in LATE_GAME.md |

## 2. Risk register

| ID | Risk | Likelihood | Impact | Mitigation | Owner/milestone |
|---|---|---|---|---|---|
| RK-1 | Assisted cutting does not feel satisfying | Medium | Critical | M1 is a pure feel test with playtesters before any economy work; iterate on feedback, audio and the 2D view | M1 |
| RK-2 | Machinists find the physics or practice wrong | Medium | High | Verification agent + cited sources + machinist reviewer at each milestone gate (D26) | All |
| RK-3 | Agent-implemented engineering is subtly wrong | High | High | Test tables written and verified before code; independent verification agent; review packets | All |
| RK-4 | Touch precision is frustrating on phones | Medium | High | D21 hybrid input; early phone playtests in M1 | M1 |
| RK-5 | 3D CSG too slow or memory-hungry on phones | Medium | Medium | 2D fast path for most work; CSG only on setup change, in a worker; budget tests on a reference low-end phone | M1–M3 |
| RK-6 | iOS/Safari evicts saved data | Medium | High | Request persistent storage; encourage home-screen install; periodic export reminders; export always available | M2 |
| RK-7 | Reference (binder) content volume overwhelms schedule | High | Medium | MVP-only scope (lathe, bench); entries keyed to simulation concepts; templates | M2–M4 |
| RK-8 | Scope creep into mill/marketplace before the core is proven | Medium | High | D19 boundary; milestone exit criteria | All |
| RK-9 | Diagnostic audio not distinct enough to learn from | Medium | Medium | Parametric synthesis; visual equivalents (accessibility) | M1, M4 |
| RK-10 | WASM memory leaks (manifold objects require manual delete) | Medium | Medium | Wrapper with explicit ownership and disposal tests; leak test in CI | M1 |
| RK-11 | Error breakdown superposition inaccurate in edge cases | Low | Medium | Residual "interaction" term; test T-ERR-01 | M1 |
| RK-12 | Limited owner review time delays milestones | High | Medium | Large milestones with consolidated review packets; work continues on the next milestone's low-risk tasks during review (D26) | All |
| RK-13 | Licensing (OCCT is LGPL-2.1) for STEP import | Low (post-MVP) | Medium | Load as separate dynamically loaded module; legal check before release | Post-MVP |
| RK-14 | 3D art falls short: agent-made models look generic or wrong to machinists | High | High | M0-15 spike before any art production; accurate-dimension parametric models; machinist reviewer checks proportions; budget for an artist if needed | M0–M1 |
| RK-15 | *Milling Machine Simulator 2* (planned Q1 2027) adds a career mode in an overlapping niche | High (it is announced) | Medium | Lean into the differentiators: process-planning puzzles, restoration with self-made parts, error breakdown, mobile/offline. Review its career mode on release and record lessons | Ongoing |
| RK-16 | Title confusion with *Workshop Simulator* | High if unchanged | Medium | Q-15: choose a distinct title before any public presence | M0 |

## 2a. Market context (checked 2026-12-13)

| Neighbour | What it does | How Workshop differs |
|---|---|---|
| *Milling Machine Simulator* (+ lathe and CNC DLC) and its sequel *Milling Machine Simulator 2* (planned Q1 2027) | Operating manual and CNC machines, G-code, real-time material removal; the sequel adds a career mode | Workshop's core is planning and resourcefulness, restoration of the machines themselves, fit-based judging and the error breakdown |
| First-person night-shift lathe game (announced on Steam) | Operating a lathe to drawings, completing orders | Same as above |
| *Workshop Simulator*, *The Repair House* | Cosmetic restoration of objects (cleaning, sanding, painting) | Workshop restores machine *accuracy* with parts the player machines |
| VR and academic lathe trainers | Training procedures, no game loop | Workshop is a game first, with teaching built in |

No product found that combines all of Workshop's pillars. Small or unannounced projects may exist; re-check before public launch.

## 3. Research backlog

See SIMULATION.md section 17 (R-1 to R-8) and IMPLEMENTATION_PLAN.md research tasks.

# Workshop — Technical Architecture

**Status:** Draft 1 (2026-12-13). Validates and refines the brief's initial technical preferences (brief Part 6). Choices marked **[CONFIRM IN M0]** should be checked by a spike before being locked.
Related decisions: D2, D9, D12, D15, D20, D21, D23, D26.

---

## 1. Architectural principles

1. **Deterministic, pure simulation core.** Geometry, machines, cutting physics and measurement are pure TypeScript with no DOM, no rendering and no I/O. Same inputs + same seed = same outputs. This is what makes AI-agent development testable.
2. **Commands in, state and events out.** All player input (assisted or direct, any device) becomes machine commands (D2, D21). The simulation never knows which device produced them.
3. **The 2D fast path is the default; 3D is derived** (D20).
4. **Content is data.** Machines, materials, tools, instruments, jobs, customers, slots and binder entries are versioned JSON or Markdown, validated by schemas.
5. **Offline-first, local-first.** No server; everything works after first load.
6. **Every dependency is justified** (table in section 3).
7. **Boundaries are enforced by tooling**, not by convention.

## 2. System overview

```
┌──────────────────────────── UI thread ─────────────────────────────┐
│  ui/ (React)  ──►  input/ (handwheel, gestures, keys)              │
│      │                    │ machine commands                       │
│      ▼                    ▼                                        │
│  render/ (Three.js) ◄── app/ (store, orchestration, autosave)       │
│  audio/ (Web Audio)       │                                        │
└───────────────────────────┼────────────────────────────────────────┘
                            │ messages (typed)
┌───────────────────────────▼──────────── Worker(s) ─────────────────┐
│  sim/ : geometry · machines · cutting · thermal · measurement ·    │
│         fit · error-breakdown            (pure, deterministic)     │
│  csg/ : 3D evaluation via manifold-3d (lazy-loaded WASM)           │
└────────────────────────────────────────────────────────────────────┘
           │                                  ▲
           ▼                                  │
   persistence/ (IndexedDB, export/import)   content/ (JSON + schemas)
           ▲
   game/ : workshop · business · progression · jobs · time (pure)
```

## 3. Technology choices

| Area | Choice | Justification | Alternatives considered |
|---|---|---|---|
| Language | TypeScript, `strict` | Types are the main contract between agent-built modules | — |
| Build | Vite | Fast, standard, first-class worker and WASM handling, PWA plugin | — |
| UI | React | The framework AI agents produce most reliably; UI is a thin layer over the store | Preact (smaller), Solid; revisit only if bundle budget is breached |
| State | Small store (Zustand) or hand-rolled observable store **[CONFIRM IN M0]** | Simple, framework-agnostic subscription from non-React code (render, audio) | Redux (heavier) |
| 3D | Three.js | Mature, well known, good mobile support | Babylon.js |
| 2D technical views | SVG for drawings and profile view (canvas fallback if needed) | Crisp, scalable, accessible, easy to test | Canvas only |
| 2D geometry | In-house profile engine (polylines + arcs in the Z–R half-plane) | Small, specialised, fully testable; it's the hot path | Clipper2 via manifold's CrossSection |
| 3D CSG | manifold-3d (WASM) in a worker, lazy-loaded | Guaranteed-manifold mesh booleans; a ~625 kB npm package; has a 2D CrossSection type and revolve | OpenCascade (far larger), custom dexel model |
| CAD import (post-MVP) | OpenCascade WASM (occt-import-js or a custom OCCT build) in a worker, lazy-loaded | Only viable STEP path in the browser; the full opencascade.js WASM is ~49 MB, smaller import-only builds ~4.5–7 MB | — |
| Validation | Zod schemas for content and saves **[CONFIRM IN M0]** | Runtime validation + generated TypeScript types from one source | JSON Schema + Ajv |
| Persistence | IndexedDB via `idb` (tiny promise wrapper) | IndexedDB is required (brief 6.4); `idb` removes callback boilerplate | Hand-rolled wrapper |
| Worker messaging | Comlink **[CONFIRM IN M0]** or typed postMessage | Typed RPC to workers with little code | Hand-rolled |
| PWA | vite-plugin-pwa (Workbox) | Standard precache and update flow; note: WASM, fonts, audio and models must be added to precache patterns explicitly | Hand-written service worker |
| Audio | Web Audio API, parametric synthesis + small samples | Diagnostic sounds must vary continuously with cutting parameters (D22) | Sample-only |
| Unit tests | Vitest | Fast, Vite-native | Jest |
| Property tests | fast-check | Invariants for geometry and mechanisms | — |
| Browser tests | Playwright (desktop + mobile emulation, offline mode) | Cross-browser including WebKit | Cypress |
| Lint/boundaries | ESLint + dependency-cruiser (or eslint-plugin-boundaries) | Enforce module rules automatically | — |
| Hosting | Cloudflare Pages (preferred) or GitHub Pages | Static; Cloudflare allows custom headers (CSP, caching, COOP/COEP if WASM threads are ever needed); GitHub Pages cannot set custom headers | — |
| CI | GitHub Actions | Runs type-check, lint, tests, bundle-size and performance budgets on every change | — |

**No Rust/WASM in the MVP.** Revisit only if profiling shows the 2D profile engine or thermal stepping cannot meet budgets in TypeScript.

## 4. Module boundaries

| Module | Responsibility | May depend on |
|---|---|---|
| `core/units`, `core/math`, `core/rng`, `core/types` | Units (mm, s, N, °C), vectors, transforms, seeded RNG, shared IDs | nothing |
| `sim/geometry` | Stock, keep profiles, setups and poses, profile booleans, measurement queries | core |
| `sim/machines` | Machine definitions, components, mechanisms (dial → slide, backlash), kinematics, work envelopes | core, sim/geometry |
| `sim/cutting` | Forces, power, deflection, finish, wear, chatter, BUE, work hardening | core, sim/geometry, sim/machines, content types |
| `sim/thermal` | Cutting temperature, workpiece temperature | core |
| `sim/measurement` | Instruments, readings, indicating | core, sim/geometry |
| `sim/fit` | Slot interfaces, fit evaluation, functional mapping | core, sim/geometry, sim/machines |
| `sim/errors` | Error-contribution records and breakdown queries | core |
| `sim/engine` | Command processing, stepping, event emission (the only public sim API) | all sim/* |
| `csg` | 3D evaluation, meshes for rendering and 3D inspection | core, sim/geometry types, manifold-3d |
| `game/workshop` | Inventory, ownership, offcuts, maintenance | core, content |
| `game/business` | Customers, jobs, pay, reputation, capability record | core, content |
| `game/progression` | Listings, unlock triggers, tooling ledger | core, content, game/* |
| `game/time` | Shop clock, days, action time costs | core |
| `content` | Schemas, loaders, validated data | core |
| `persistence` | Save/load, versioning, migrations, export/import | core, content, game, sim types |
| `app` | Store, orchestration, autosave, worker bridge | everything above |
| `render` | Three.js scenes: diorama, stations, workpiece meshes, chips | app (read-only), csg |
| `audio` | Cutting sounds, shop ambience | app (read-only) |
| `input` | Handwheel, increments, gestures, keyboard → commands | app |
| `ui` | React components, layouts per device class | app, input |

**Rules (enforced in CI):** `sim/*`, `game/*`, `core/*`, `content` must not import DOM types, React, Three.js, or `app`. `render`, `audio` and `ui` must not mutate state except through `app` actions.

## 5. Key contracts (to be written as code + docs in M0)

### 5.1 Units and coordinates
- Internal SI-mm units per SIMULATION.md section 1. Branded TypeScript types (e.g. `Mm`, `Seconds`, `Newtons`) prevent unit mix-ups at compile time.
- Imperial conversion only at mechanism boundaries and display.

### 5.2 Simulation engine API (sketch)
```ts
interface SimEngine {
  init(scenario: Scenario, seed: Seed): SimState;
  apply(state: SimState, cmd: MachineCommand): StepResult;   // pure
}
type MachineCommand =
  | { kind: 'dial'; axis: AxisId; delta: DialUnits }           // handwheel/increments
  | { kind: 'feed'; axis: AxisId; to: Mm; rate: MmPerRev }      // assisted pass
  | { kind: 'spindle'; rpm: Rpm | 0 }
  | { kind: 'tool'; toolId: ToolId }
  | { kind: 'chuck'; workpieceId: WorkpieceId; holding: HoldingSpec }
  | { kind: 'jaw'; jaw: JawId; delta: Mm }                      // four-jaw
  | { kind: 'coolant'; mode: CoolantMode }
  | { kind: 'wait'; duration: Seconds }
  | { kind: 'measure'; instrumentId: InstrumentId; target: FeatureRef };
interface StepResult {
  state: SimState;
  events: SimEvent[];      // CutEvent, ChatterEvent, StallEvent, CrashEvent, Reading, ...
  timeCost: Seconds;       // simulated shop time (D23)
}
```
- `SimState` is serializable (structured-clone safe) and versioned.
- Every `CutEvent` carries error contributions (SIMULATION.md section 12) and audio/visual cue parameters.

### 5.3 Geometry contract
- Keep profiles are closed, non-self-intersecting, in the Z–R half-plane, with arcs represented exactly (centre, radius, angles).
- Tolerances: geometric comparison epsilon 1e-6 mm; measurement queries return values in mm with no rounding (rounding is the instrument's job).

### 5.4 Content contract
- Every content file has `schemaVersion` and `id`. IDs are stable forever.
- Content packs (core and, later, community) are versioned independently from saves.

### 5.5 Persistence contract
- Save = `{ saveVersion, contentVersions, gameState, simStates, rngStates, actionLog? }`.
- Forward migrations only, one function per version step, each with fixture tests (old save in → new save out).
- **Command log per job attempt:** enables replays (personal bests, D7), bug reproduction and regression tests.
- Export format: a single file (`.workshop`) = gzip-compressed JSON (CompressionStream API, no dependency), with a manifest.

### 5.6 Error handling
- The sim returns typed results; it never throws for game-level failures (crash, stall) — these are events.
- Programming errors throw and are caught at the worker boundary, logged, and shown as a recoverable error with an automatic save rollback to the last good state.

## 6. Rendering architecture

- **Art pipeline:** chosen in the M0-15 spike (Q-16). Whatever the approach, assets follow one glTF convention: millimetre scale, axes matching the simulation's coordinates, named nodes for every moving part (slides, handwheels, jaws, quill), and swappable meshes for replaceable components (D3a), so a restored part can visibly change.
- **Diorama:** one scene with low-poly machine models (precise stylization, D22), baked lighting where possible, tap targets per machine.
- **Station:** a focused scene per machine. Workpiece mesh regenerated from the keep profile (lathe-revolve, cheap) for on-axis work, or from CSG output for off-axis work.
- **Surface appearance:** a shader parameterised by local finish data (Ra, feed-mark spacing, chatter amplitude, BUE tearing, heat tint) per profile segment. This is how the "machined surface is the hero" requirement is met cheaply.
- **Chips:** pooled particles whose shape and colour follow feed, material and cutting temperature.
- **Adaptive quality:** device tier detection → shadow quality, pixel ratio cap, particle counts.
- **2D views:** SVG profile view with the stock, current profile, target profile, tool and dimensions; drawings rendered to SVG from the feature model.

## 7. PWA and offline behaviour

- Precache the app shell, core content, fonts, audio and the manifold WASM (needed for four-jaw work in the MVP). Lazy-load-and-cache optional modules (STEP import, post-MVP).
- **Updates:** a new service worker waits; the player is prompted at a safe moment (not mid-cut). Saves are migrated on first load of a new version, after an automatic backup.
- **Storage durability:** call `navigator.storage.persist()`; display storage status; encourage home-screen installation on iOS (Safari applies a seven-day cap on script-writable storage for sites in the browser, but home-screen web apps keep their own usage-based counter); remind the player to export a backup periodically.
- **Manifest:** `display: standalone` (installed apps opened in minimal-ui mode have reportedly been subject to Safari's storage limits).

## 8. Performance targets (provisional; measured in CI where possible)

| Metric | Target |
|---|---|
| Initial download (app shell + core sim + first scene, compressed) | ≤ 3 MB, excluding optional modules |
| First interactive (mid-range phone, 4G, cold) | ≤ 4 s |
| Warm start (offline, installed) | ≤ 1.5 s |
| Frame rate in station view | 60 fps desktop; ≥ 30 fps on the reference low-end phone |
| Cut step (2D profile update + physics) | ≤ 4 ms per command on desktop; ≤ 12 ms on the reference phone (in worker) |
| CSG on setup change | ≤ 250 ms in worker on the reference phone, for MVP-complexity parts |
| Memory | ≤ 300 MB on phones |
| Autosave | ≤ 50 ms main-thread time |

A **reference low-end phone** is chosen in M0 and used for all budget checks (emulated CPU throttling in CI plus periodic real-device runs).

## 9. Testing strategy

| Layer | What | Tool |
|---|---|---|
| Engineering unit tests | Every equation in SIMULATION.md, driven by the verified test tables | Vitest |
| Property tests | Profile booleans (material only ever removed; volume never increases), backlash invariants, unit round-trips, determinism (same seed → same hash) | fast-check |
| Golden regression | Scenario scripts (command logs) → final state hashes and profile snapshots | Vitest snapshots |
| Error breakdown | Σ contributions = deviation (T-ERR-01) across generated scenarios | fast-check |
| Save compatibility | Fixture saves from every released version load and migrate | Vitest |
| Browser workflows | First 30 minutes scripted; offline load; install; save/export/import; phone layout | Playwright |
| Performance | Bundle size, cut-step microbenchmarks, CSG timing, frame time in a scripted scene | CI budgets |
| Memory | WASM object disposal (manifold `delete()` accounting) | Custom leak test |

## 10. Agent delegation strategy (D26)

### 10.1 Roles
| Role | Responsibility |
|---|---|
| **Implementer agent** | Implements one task to its acceptance criteria; may not change contracts |
| **Verification agent** | Checks equations, constants and test tables against published sources *before* implementation; flags uncertain items; compiles the milestone engineering review packet |
| **Reviewer agent** | Reviews each change against contracts, boundaries, tests and the task spec; independent of the implementer |
| **Integrator agent** | Merges, resolves conflicts, keeps CI green, updates docs |
| **Owner (human)** | Reviews milestone packets and playable builds when available; final say on design |
| **Machinist reviewer (human, external)** | Reviews shop-practice items at milestone gates |

### 10.2 Workflow per task
1. Task spec (from IMPLEMENTATION_PLAN.md) → 2. test table / tests written → 3. verification agent checks sources (engineering tasks only) → 4. implementation → 5. CI → 6. reviewer agent → 7. merge.

### 10.3 Contract changes
Only via an explicit "contract change" task, reviewed by the reviewer agent and recorded in DECISIONS.md (technical entries) and the relevant contract doc.

### 10.4 Repository documents
`/docs` holds the design documents (this set) plus `/docs/contracts/` (units, coordinates, geometry, sim API, content schemas, persistence, error handling) and `/docs/review-packets/` (one per milestone).

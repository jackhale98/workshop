# Spike: true 3D parts for off-centre work (D-3)

2026-12-14. Question: can parts that leave the spindle axis (four-jaw, cross-drilling, later the mill)
become real solids with the `manifold` library, without making the lathe slow on a phone?

**Answer: yes, if booleans happen per setup, not per frame.** Recommended for the four-jaw work.

## The approach tested

Cutting stays on the radius map. Within one setup, every cut the lathe makes is a surface of
revolution about the *spindle* axis, so the radius map is the right model of what the tool does,
whatever the part looks like. A part needs a solid only when it is chucked off its own axis:

1. **Radius map → solid.** The half-section (r, z) is simplified (a turned diameter collapses to two
   points; the test part's 1,200 samples became 25 points) and revolved. Volume matches the radius
   map to 0.07 %.
2. **Chuck off-centre** = move the solid into the spindle frame (translate by e; a tilt would be a rotate).
3. **What the tool sees.** Slice the solid along z (every 0.5 mm): the furthest material from the
   spindle axis gives the radius map the tool cuts against. How much of each turn the tool is actually
   in the cut (interrupted cut, hammering the edge) is a per-frame query at the z under the tool.
4. **End of the setup.** Everything cut in that setup is one radius map in the spindle frame. It goes
   back onto the solid as one intersect (outside) and one subtract (bore).
5. **Inspect** by slicing: e.g. the bore's centre and diameter at a height (area centroid), so the
   offset between a bore and an eccentric outside is measurable. **Render** from the mesh (5k triangles).

Code: `src/geom/solid.ts` (pure apart from the WASM module), `tests/spike-solid.test.ts`
(checks volume, envelope, a 2 mm offset, skim, bore position), `spike.html` + `src/spike/main.ts`
(runs it in the browser with timings; deployed beside the game at `/spike.html`).

## Numbers

Median of 5 runs, the test part (Ø25.4 bar, Ø19.9 body 38 mm long, 10.3 drilled bore, 60 mm long),
re-chucked 2 mm off-centre and skimmed to Ø20 over 15 mm. Headless Chrome at a phone viewport; CPU
throttling 4× ≈ a mid-range phone, 6× ≈ an older one.

| step | Node | Chrome 1× | 4× | 6× | when |
|---|---|---|---|---|---|
| WASM load + init | 8 ms | 27 ms | 83 ms | 124 ms | once, lazily |
| radius map → solid | 16 ms | 3 ms | 10 ms | 16 ms | per off-centre chucking |
| envelope, 121 slices | 25 ms | 31 ms | 105 ms | 155 ms | per chucking |
| coverage at one z (180 point tests) | — | 1.4 ms | 6.8 ms | 9.8 ms | per frame ✗ — see below |
| apply a setup's cuts (intersect + subtract) | 3.5 ms | 1.9 ms | 8.4 ms | 13 ms | per unchucking |
| inspect a bore (slice + centroid) | 0.8 ms | 16 ms | 60 ms | 103 ms | per measurement |
| mesh for three.js | 0.6 ms | 0.2 ms | 0.5 ms | 1.3 ms | per change |

Download: the library is 20 KB of JS + 602 KB of WASM (**227 KB gzipped**), loaded only when a part
first goes off-centre. The game itself is 279 KB gzipped today. It caches for offline like the rest.

## What it means

- **Everything that happens at a setup boundary is fast enough**: chucking off-centre costs about
  0.1–0.2 s on a mid-range phone, unchucking under 15 ms. Nobody notices that inside a 1-minute chuck action.
- **Per-frame work must stay off the solid.** Coverage at 7–10 ms a call is too slow for the 120 Hz
  physics. Fix for production: at chucking, also record for each slice the outside's radius along
  72 rays from the spindle axis (an eccentric round part is star-shaped about the axis while e < r);
  coverage is then "fraction of rays longer than the tool's radius", O(72) per frame.
- **Inspection by slicing is fine** (60–100 ms on a phone, once per reading; readings already cost game minutes).
- **Rendering** off-centre parts from the mesh is cheap; the profile view would draw the slice at the
  tool's z or the envelope.
- Determinism: manifold is deterministic for the same input; saves would store the solid as the list
  of setups (chucking pose + that setup's radius map), not as a mesh, and rebuild it on load.

## Proposed build for the four-jaw (next)

1. Four-jaw chuck: each jaw wound in/out; the pose (offset e, angle) follows from the jaw positions
   and the part's diameter. Dial it in with the dial test indicator (runout = 2e, already in the
   instruments) — or set it off-centre on purpose.
2. On chucking a part off its axis: build/keep its solid, compute the spindle-frame envelope + ray
   table, and cut against that envelope on the radius map as now. Interrupted cut → impact on the edge
   (chipping risk, noise, chatter), scaled by coverage.
3. On unchucking: apply the setup's cuts to the solid with one boolean.
4. Inspection reads solids (bore/OD centres, eccentricity, wall thickness); the drawing gains a
   position tolerance. A customer job: an eccentric (cam) for the restorer.
5. Saves: setups list, rebuilt on load; old saves unaffected (round parts never become solids).

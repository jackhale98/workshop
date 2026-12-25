/**
 * content/schemas — Zod schemas v1 (contract M0-08). Every content record has schemaVersion + stable id.
 * `status` follows SIMULATION.md labels: SRC | APPROX | BAL | VERIFY.
 */
import { z } from 'zod';

export const Status = z.enum(['SRC', 'APPROX', 'BAL', 'VERIFY']);

export const MaterialSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string(),
  name: z.string(),
  colour: z.string(),
  E_GPa: z.number().positive(),
  density: z.number().positive(),           // kg/m³
  specificHeat: z.number().positive(),      // J/(kg·K)
  conductivity: z.number().positive(),      // W/(m·K)
  alpha: z.number().positive(),             // 1/K
  kc11: z.number().positive(),              // N/mm²
  mc: z.number().min(0).max(1),
  workHardening: z.number().min(0).max(1),  // s_wh
  vBue: z.number().min(0),                  // m/min, BUE below this when dry (0 = none)
  hssSpeed: z.tuple([z.number(), z.number()]), // recommended HSS turning m/min
  taylor: z.object({ hss: z.object({ n: z.number(), C: z.number() }), carbide: z.object({ n: z.number(), C: z.number() }) }),
  priceIndexPerKg: z.number().positive(),
  status: z.record(z.string(), Status),
  binder: z.string(),
});
export type Material = z.infer<typeof MaterialSchema>;

export const ToolSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string(),
  name: z.string(),
  kind: z.enum(['turning', 'boring', 'parting', 'drill', 'tap', 'threading']),
  toolMaterial: z.enum(['hss', 'carbide']),
  noseRadius: z.number().min(0),            // mm
  rakeDeg: z.number(),
  width: z.number().optional(),             // parting blade width, mm
  diameter: z.number().optional(),          // drill or bar diameter, mm
  minBore: z.number().optional(),           // boring bar: smallest bore it enters, mm
  includedDeg: z.number().optional(),       // threading tool: included angle of the form, degrees
  priceIndex: z.number(),
  /** one the player designed and made (game/design): what its own shape and making do to the cut */
  own: z.object({
    /** boring bar: it stands this far out of the holder whatever the bore's depth, mm; stiffness of what it's made of, N/mm²; how well its shank sits (≥ 1) */
    out: z.number().optional(), E: z.number().optional(), rock: z.number().optional(),
    /** grooving blade: how deep it goes before its shoulder meets the work, mm */
    deep: z.number().optional(),
    /** cutting force, and how hard it pushes back from the work, against the standard tool */
    kc: z.number(), push: z.number(),
    /** the finest finish the edge leaves, µm Ra; its life against a standard HSS edge */
    edge: z.number(), life: z.number(),
    /** where the tip sits in the post */
    off: z.object({ x: z.number(), z: z.number() }),
  }).optional(),
});
export type Tool = z.infer<typeof ToolSchema>;

export const InstrumentSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string(),
  name: z.string(),
  units: z.enum(['metric', 'imperial']),
  resolution: z.number().positive(),        // in its own units
  sigmaMm: z.number().min(0),
  biasRangeMm: z.number().min(0),
  range: z.tuple([z.number(), z.number()]), // mm
  measures: z.array(z.enum(['od', 'id', 'length', 'runout', 'pd'])),
  timeMin: z.number().positive(),
  price: z.number(),
  status: Status,
});
export type Instrument = z.infer<typeof InstrumentSchema>;

export const LatheDefSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string(),
  name: z.string(),
  units: z.enum(['metric', 'imperial']),
  crossSlide: z.object({ leadIn: z.number(), grads: z.number() }),
  topSlide: z.object({ leadIn: z.number(), grads: z.number() }),
  speeds: z.array(z.number()),              // rpm
  feedsIn: z.array(z.number()),             // in/rev
  motorW: z.number(),
  efficiency: z.number(),
  maxStickout: z.number(),
  /** threading: leadscrew pitch, thread-dial worm wheel teeth, and the inch threads the change gears give */
  leadscrewTpi: z.number(),
  threadDialTeeth: z.number(),
  threadsTpi: z.array(z.number()),
  gearChangeMin: z.number(),
  components: z.object({
    crossNutBacklashMm: z.number(),
    gibCondition: z.number().min(0).max(1),
    headstockMisalignRad: z.number(),
    chuckTirMm: z.number(),
    spindleStiffness: z.number(),           // N/mm
    tailstockOffsetMm: z.number(),          // set-over of the tailstock centre off the spindle axis, + towards the operator
    spindleBearingClearanceMm: z.number(),  // diametral clearance in the headstock's plain bearings
  }),
});
export type LatheDef = z.infer<typeof LatheDefSchema>;

export const BinderEntrySchema = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string(),
  margin: z.string().optional(),
  sources: z.array(z.string()).default([]),
});
export type BinderEntry = z.infer<typeof BinderEntrySchema>;

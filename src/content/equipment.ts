import { InstrumentSchema, LatheDefSchema, ToolSchema, type Instrument, type LatheDef, type Tool } from './schemas';

/** Lathe tooling (GAME_DESIGN §10). Prices are index × pacing in game/economy. */
const tools: Tool[] = [
  { schemaVersion: 1, id: 'hss-rh', name: 'HSS right-hand tool (ground)', kind: 'turning', toolMaterial: 'hss', noseRadius: 0.4, rakeDeg: 12, priceIndex: 1 },
  { schemaVersion: 1, id: 'carbide-rh', name: 'Brazed carbide right-hand tool', kind: 'turning', toolMaterial: 'carbide', noseRadius: 0.4, rakeDeg: 6, priceIndex: 2 },
  { schemaVersion: 1, id: 'hss-boring', name: 'HSS boring bar 8 mm', kind: 'boring', toolMaterial: 'hss', noseRadius: 0.2, rakeDeg: 10, diameter: 8, minBore: 9.5, priceIndex: 2 },
  { schemaVersion: 1, id: 'parting', name: 'Parting blade 2.0 mm', kind: 'parting', toolMaterial: 'hss', noseRadius: 0.05, rakeDeg: 5, width: 2.0, priceIndex: 2 },
  // ground to a 60° point with a centre gauge; the tip flat is about p/8 for coarse inch threads [VERIFY]
  { schemaVersion: 1, id: 'hss-thread60', name: 'HSS threading tool 60°', kind: 'threading', toolMaterial: 'hss', noseRadius: 0.12, rakeDeg: 0, includedDeg: 60, priceIndex: 1 },
];
export const TOOLS: Record<string, Tool> = Object.fromEntries(tools.map((t) => [t.id, ToolSchema.parse(t)]));

/** Twist drills in the inherited set (fractional imperial + a few metric), and a centre drill. */
export interface Drill { id: string; label: string; dia: number; centre?: CentreDrill }
/** A combination centre drill: a short pilot, then a 60° countersink out to the body. mm */
export interface CentreDrill { body: number; pilotLen: number }
const fr = (n: number, d: number) => ({ id: `drill-${n}-${d}`, label: `${n}/${d} in`, dia: (n / d) * 25.4 });
export const DRILLS: Drill[] = [
  fr(1, 4), fr(5, 16), fr(21, 64), fr(11, 32), fr(3, 8), fr(13, 32), fr(7, 16), fr(1, 2),
  { id: 'drill-10.2', label: '10.2 mm', dia: 10.2 },
  { id: 'drill-6', label: '6.0 mm', dia: 6.0 },
  { id: 'drill-3', label: '3.0 mm', dia: 3.0 },
  { id: 'drill-4', label: '4.0 mm', dia: 4.0 },
  { id: 'drill-5', label: '5.0 mm', dia: 5.0 },
  // No. 2: 5/64 in pilot, 3/16 in body [VERIFY]
  { id: 'centre-2', label: 'Centre drill No. 2', dia: 1.98, centre: { body: 4.76, pilotLen: 2.4 } },
].sort((a, b) => a.dia - b.dia);

/** Instruments (SIMULATION.md §10.1). All values BAL/VERIFY against manufacturer specs (R-5). */
const instruments: Instrument[] = [
  { schemaVersion: 1, id: 'rule', name: 'Steel rule 300 mm / 12 in', units: 'metric', resolution: 0.5, sigmaMm: 0.2, biasRangeMm: 0.1, range: [0, 300], measures: ['od', 'length'], timeMin: 0.2, price: 0, status: 'VERIFY' },
  { schemaVersion: 1, id: 'calipers', name: 'Dial calipers (0.001 in)', units: 'imperial', resolution: 0.001, sigmaMm: 0.015, biasRangeMm: 0.02, range: [0, 150], measures: ['od', 'id', 'length'], timeMin: 0.3, price: 40, status: 'VERIFY' },
  { schemaVersion: 1, id: 'mic-0-1', name: 'Micrometer 0–1 in (0.0001 in vernier)', units: 'imperial', resolution: 0.0001, sigmaMm: 0.002, biasRangeMm: 0.002, range: [0, 25.4], measures: ['od'], timeMin: 0.6, price: 60, status: 'VERIFY' },
  { schemaVersion: 1, id: 'mic-25-50', name: 'Micrometer 25–50 mm (0.002 mm)', units: 'metric', resolution: 0.002, sigmaMm: 0.002, biasRangeMm: 0.002, range: [25, 50], measures: ['od'], timeMin: 0.6, price: 70, status: 'VERIFY' },
  { schemaVersion: 1, id: 'tele-gauge', name: 'Telescoping gauges + mic', units: 'imperial', resolution: 0.0001, sigmaMm: 0.006, biasRangeMm: 0.005, range: [8, 25.4], measures: ['id'], timeMin: 1.0, price: 30, status: 'VERIFY' },
  // made in the shop (game/tooling 'bore-gauge'): the test indicator in a turned body, set from the micrometer
  { schemaVersion: 1, id: 'bore-gauge', name: 'Bore gauge (your own, 0.002 mm)', units: 'metric', resolution: 0.002, sigmaMm: 0.0025, biasRangeMm: 0.004, range: [7, 25.4], measures: ['id'], timeMin: 1.0, price: 0, status: 'VERIFY' },
  // three wires of 0.0444 in (best size for 13 TPI) under the 0–1 in micrometer; reads the measurement over wires M [VERIFY]
  { schemaVersion: 1, id: 'thread-wires', name: 'Thread wires 0.0444 in + micrometer', units: 'imperial', resolution: 0.0001, sigmaMm: 0.004, biasRangeMm: 0.003, range: [0, 25.4], measures: ['pd'], timeMin: 1.5, price: 25, status: 'VERIFY' },
  // a plunger dial indicator: coarser than the test indicator but 10 mm of travel — for setting work off-centre
  { schemaVersion: 1, id: 'dial-ind', name: 'Dial indicator 0–10 mm (0.01 mm) + mag base', units: 'metric', resolution: 0.01, sigmaMm: 0.005, biasRangeMm: 0, range: [0, 10], measures: ['runout'], timeMin: 0.8, price: 35, status: 'VERIFY' },
  { schemaVersion: 1, id: 'dti', name: 'Dial test indicator + mag base', units: 'imperial', resolution: 0.0005, sigmaMm: 0.002, biasRangeMm: 0, range: [0, 1], measures: ['runout'], timeMin: 0.8, price: 70, status: 'VERIFY' },
];
export const INSTRUMENTS: Record<string, Instrument> = Object.fromEntries(instruments.map((i) => [i.id, InstrumentSchema.parse(i)]));

/**
 * The "Southfield 9-inch" (fictional, modelled on a classic 9 in change-gear lathe; D13).
 * Imperial: cross-slide 10 TPI screw, 100-division dial → 0.001 in radial per division.
 * Worn condition values are BAL; ranges per SIMULATION.md §3.2 [VERIFY with machinist].
 */
export const SOUTHFIELD_9: LatheDef = LatheDefSchema.parse({
  schemaVersion: 1,
  id: 'southfield-9',
  name: 'Southfield 9-inch',
  units: 'imperial',
  crossSlide: { leadIn: 0.1, grads: 100 },
  topSlide: { leadIn: 0.1, grads: 100 },
  speeds: [55, 95, 160, 270, 450, 760, 1280],
  feedsIn: [0.002, 0.003, 0.004, 0.006, 0.008, 0.010],
  motorW: 370,
  efficiency: 0.75,
  maxStickout: 120,
  // 8 TPI leadscrew; a 32-tooth thread dial: numbered lines every inch of carriage travel, half lines between
  leadscrewTpi: 8,
  threadDialTeeth: 32,
  threadsTpi: [8, 9, 10, 11, 11.5, 12, 13, 14, 16, 18, 20, 24, 28, 32, 40],
  gearChangeMin: 10,
  components: {
    crossNutBacklashMm: 0.38,
    gibCondition: 0.45,
    headstockMisalignRad: 1.2e-4,
    chuckTirMm: 0.08,
    spindleStiffness: 60000,
    tailstockOffsetMm: 0.11,
    spindleBearingClearanceMm: 0.05,
  },
});

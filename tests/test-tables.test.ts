/**
 * Engineering test tables from SIMULATION.md §15. Each row: ID, inputs, expected, tolerance, source.
 */
import { describe, expect, it } from 'vitest';
import { material } from '../src/content/materials';
import { makeSlide, turnDial } from '../src/sim/mechanism';
import {
  cantileverDeflection, chatterLimit, cookTemperatureRise, raTheoretical, secondMoment, sizeAtTemp, spindleRpm, taylorLife,
} from '../src/sim/physics';

describe('SIMULATION.md §15 test tables', () => {
  it('T-KIN-01: D = 25 mm, Vc = 30 m/min → N = 382 rpm ±1', () => {
    expect(Math.abs(spindleRpm(30, 25) - 382)).toBeLessThanOrEqual(1);
  });

  it('T-RA-01: f = 0.1, rε = 0.4 → Ra = 0.78 µm ±0.01', () => {
    expect(Math.abs(raTheoretical(0.1, 0.4) - 0.78)).toBeLessThanOrEqual(0.01);
  });

  it('T-RA-02: f = 0.2, rε = 0.8 → Ra = 1.56 µm ±0.01', () => {
    expect(Math.abs(raTheoretical(0.2, 0.8) - 1.5625)).toBeLessThanOrEqual(0.01);
  });

  it('T-DEF-01: steel d = 20, L = 60, Fp = 200 N cantilever → F·L³/(3EI) ±1%', () => {
    const I = secondMoment(20);
    const expected = (200 * 60 ** 3) / (3 * 200000 * ((Math.PI * 20 ** 4) / 64));
    expect(Math.abs(cantileverDeflection(200, 60, 200000, I) - expected) / expected).toBeLessThan(0.01);
    expect(expected).toBeCloseTo(0.00917, 4);
  });

  it('T-DEF-02: stickout 5d vs 3d → deflection ratio (5/3)³ ≈ 4.63 (≥ 4×) and perceptible', () => {
    const I = secondMoment(25);
    const d3 = cantileverDeflection(150, 75, 200000, I);
    const d5 = cantileverDeflection(150, 125, 200000, I);
    expect(d5 / d3).toBeCloseTo(125 ** 3 / 75 ** 3, 2);
    expect(d5 / d3).toBeGreaterThan(4);
    expect(2 * d5).toBeGreaterThan(0.01); // diameter error > 0.01 mm at a typical hobby force
  });

  it('T-TAY-01: n = 0.125, C = 70, V = 35 → T = 256 min ±0.5%', () => {
    expect(Math.abs(taylorLife(35, 0.125, 70) - 256) / 256).toBeLessThan(0.005);
  });

  it('T-BKL-01: backlash 0.2, dial +1.00 then −0.50 → slide +1.00 then −0.30 (exact)', () => {
    let sl = makeSlide({ s: 0, b: 0.2, mmPerGrad: 0.01, takenUp: 'pos' });
    const a = turnDial(sl, 100); sl = a.state;
    const b = turnDial(sl, -50);
    expect(a.moved).toBeCloseTo(1.0, 12);
    expect(b.moved).toBeCloseTo(-0.3, 12);
  });

  it('T-THM-01: Al Ø50 measured at 45 °C reads +0.029 mm ±0.002', () => {
    const al = material('al-6061');
    const alpha = 23e-6; // table uses α = 23e-6
    expect(Math.abs(sizeAtTemp(50, alpha, 45) - 50 - 0.029)).toBeLessThanOrEqual(0.002);
    expect(Math.abs(sizeAtTemp(50, al.alpha, 45) - 50 - 0.0295)).toBeLessThanOrEqual(0.002);
  });

  it('Chatter limit: stiffer setup → higher limit (monotone), and plausible magnitude', () => {
    const lo = chatterLimit(6000, 0.08, 3000);
    const hi = chatterLimit(15000, 0.08, 3000);
    expect(hi).toBeGreaterThan(lo);
    expect(hi).toBeGreaterThan(0.3);
    expect(hi).toBeLessThan(3);
  });

  it('Cook temperature: faster → hotter (cube-root), steel at HSS speeds in 300–600 °C band', () => {
    const steel = material('steel-1018');
    const t30 = 20 + cookTemperatureRise(steel, 3000, 30, 0.1);
    const t60 = 20 + cookTemperatureRise(steel, 3000, 60, 0.1);
    expect(t60).toBeGreaterThan(t30);
    expect((t60 - 20) / (t30 - 20)).toBeCloseTo(Math.cbrt(2), 5);
    expect(t30).toBeGreaterThan(300);
    expect(t30).toBeLessThan(600);
  });
});

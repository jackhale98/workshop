/**
 * audio — parametric diagnostic sound (D22, M1-23 v1). Clean cut, chatter (pitch from the model),
 * rubbing/squeal and a labouring motor are distinct; every sound also has a visual caption (accessibility).
 */
import type { CutSummary } from '../sim/lathe';
import type { FrameReport } from '../sim/manual';

class CuttingAudio {
  private ctx: AudioContext | null = null;
  private motor: { osc: OscillatorNode; gain: GainNode } | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private liveNodes: { bp: BiquadFilterNode; cut: GainNode; chat: OscillatorNode; chatG: GainNode; sq: OscillatorNode; sqG: GainNode } | null = null;

  /** Continuous, parameter-driven cutting sound for real-time manual work. */
  live(r: FrameReport, spindleOn: boolean) {
    const ctx = this.ensure(); if (!ctx || !this.noiseBuf) return;
    if (!this.liveNodes) {
      const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.9;
      const cut = ctx.createGain(); cut.gain.value = 0;
      src.connect(bp).connect(cut).connect(ctx.destination); src.start();
      const chat = ctx.createOscillator(); chat.type = 'square';
      const chatG = ctx.createGain(); chatG.gain.value = 0;
      chat.connect(chatG).connect(ctx.destination); chat.start();
      const sq = ctx.createOscillator(); sq.type = 'sine'; sq.frequency.value = 3400;
      const sqG = ctx.createGain(); sqG.gain.value = 0;
      sq.connect(sqG).connect(ctx.destination); sq.start();
      this.liveNodes = { bp, cut, chat, chatG, sq, sqG };
    }
    const n = this.liveNodes, t = ctx.currentTime;
    const cutting = spindleOn && r.engaged && r.removed > 0;
    n.bp.frequency.setTargetAtTime(900 + Math.min(r.vc, 150) * 18, t, 0.03);
    n.cut.gain.setTargetAtTime(cutting ? Math.min(0.2, 0.04 + r.powerW / 1400) : 0, t, 0.04);
    n.chat.frequency.setTargetAtTime(Math.min(Math.max(r.chatterHz, 280), 2600), t, 0.05);
    n.chatG.gain.setTargetAtTime(spindleOn && r.chatter ? 0.05 : 0, t, 0.05);
    n.sqG.gain.setTargetAtTime(spindleOn && (r.rub || r.soften) ? 0.022 : 0, t, 0.05);
    if (this.motor) {
      if (!spindleOn) this.motorOff();
      else this.motor.osc.frequency.setTargetAtTime(50 + r.rpmActual / 30, t, 0.1);
    }
  }

  liveStop() {
    if (!this.liveNodes || !this.ctx) return;
    const t = this.ctx.currentTime;
    for (const g of [this.liveNodes.cut, this.liveNodes.chatG, this.liveNodes.sqG]) g.gain.setTargetAtTime(0, t, 0.05);
  }

  /** Everything off: sound switched off, or the lathe left behind. */
  silence() { this.liveStop(); this.motorOff(); }

  private ensure(): AudioContext | null {
    try {
      if (!this.ctx) {
        const C = (window.AudioContext || (window as any).webkitAudioContext) as typeof AudioContext | undefined;
        if (!C) return null;
        this.ctx = new C();
        const len = this.ctx.sampleRate * 2;
        this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return this.ctx;
    } catch { return null; }
  }

  motorOn(rpm: number) {
    const ctx = this.ensure(); if (!ctx) return;
    this.motorOff();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 400;
    osc.type = 'sawtooth';
    osc.frequency.value = 50 + rpm / 30;
    gain.gain.value = 0;
    gain.gain.linearRampToValueAtTime(0.035, ctx.currentTime + 0.6);
    osc.connect(lp).connect(gain).connect(ctx.destination);
    osc.start();
    this.motor = { osc, gain };
  }

  motorOff() {
    if (!this.motor || !this.ctx) return;
    const { osc, gain } = this.motor;
    gain.gain.linearRampToValueAtTime(0, this.ctx.currentTime + 0.4);
    osc.stop(this.ctx.currentTime + 0.5);
    this.motor = null;
  }

  /** a short knock: the tool kissing the work, or (lower, longer) something stiff letting go */
  tick(hz = 2400, s = 0.08) {
    const ctx = this.ensure(); if (!ctx) return;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = hz; o.type = 'triangle';
    g.gain.setValueAtTime(0.08, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + s);
    o.connect(g).connect(ctx.destination);
    o.start(); o.stop(ctx.currentTime + s + 0.02);
  }

  cut(s: CutSummary, durMs: number) {
    const ctx = this.ensure(); if (!ctx || !this.noiseBuf) return;
    const t0 = ctx.currentTime, dur = durMs / 1000;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf; src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 900 + Math.min(s.vc, 150) * 18;
    bp.Q.value = 0.9;
    const g = ctx.createGain();
    const level = Math.min(0.18, 0.04 + s.powerW / 1500);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(level, t0 + 0.08);
    g.gain.setValueAtTime(level, t0 + dur - 0.1);
    g.gain.linearRampToValueAtTime(0, t0 + dur);
    src.connect(bp).connect(g).connect(ctx.destination);
    src.start(t0); src.stop(t0 + dur + 0.05);
    if (s.chatter) this.tone(Math.min(Math.max(s.chatterHz, 280), 2600), 0.06, t0, dur, 'square', 23);
    if (s.rub || s.soften || s.workHardened) this.tone(3400, 0.025, t0, dur, 'sine', 0);
    if (s.stall && this.motor) this.motor.osc.frequency.linearRampToValueAtTime(this.motor.osc.frequency.value * 0.7, t0 + dur);
  }

  private tone(f: number, level: number, t0: number, dur: number, type: OscillatorType, tremHz: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(level, t0 + 0.05);
    g.gain.setValueAtTime(level, t0 + dur - 0.1);
    g.gain.linearRampToValueAtTime(0, t0 + dur);
    if (tremHz > 0) {
      const lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.frequency.value = tremHz; lg.gain.value = level * 0.8;
      lfo.connect(lg).connect(g.gain); lfo.start(t0); lfo.stop(t0 + dur);
    }
    o.connect(g).connect(ctx.destination);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }
}

export const audio = new CuttingAudio();

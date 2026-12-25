/** Engine, tyre, rain and signal sounds made on the fly, plus speech where the browser has a voice. */
export class Sound {
  private ctx?: AudioContext;
  private osc: OscillatorNode[] = []; private engine!: GainNode; private filter!: BiquadFilterNode; private road!: GainNode; private rain!: GainNode;

  /** Must be called from a tap, click or trigger pull. */
  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    try {
      const a = (this.ctx = new AudioContext());
      this.filter = a.createBiquadFilter(); this.filter.type = 'lowpass';
      this.engine = a.createGain(); this.engine.gain.value = 0; this.filter.connect(this.engine).connect(a.destination);
      this.osc = [1, 2.01].map((_, i) => { const o = a.createOscillator(); o.type = i ? 'triangle' : 'sawtooth'; o.connect(this.filter); o.start(); return o; });
      const buf = a.createBuffer(1, a.sampleRate * 2, a.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const noise = (type: BiquadFilterType, f: number) => {
        const s = a.createBufferSource(), q = a.createBiquadFilter(), g = a.createGain(); s.buffer = buf; s.loop = true; q.type = type; q.frequency.value = f; g.gain.value = 0;
        s.connect(q).connect(g).connect(a.destination); s.start(); return g;
      };
      this.road = noise('lowpass', 420); this.rain = noise('highpass', 2600);
    } catch { this.ctx = undefined; }
  }
  update(speed: number, throttle: number, driving: boolean, rain: boolean) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, gear = speed < 5 ? 0 : speed < 10 ? 5 : 10, hz = 38 + (speed - gear) * 5.5 + throttle * 14;
    this.osc.forEach((o, i) => o.frequency.setTargetAtTime(hz * (i ? 2.01 : 1), t, 0.09));
    this.filter.frequency.setTargetAtTime(170 + throttle * 420, t, 0.1);
    this.engine.gain.setTargetAtTime(driving ? 0.05 + throttle * 0.05 : 0, t, 0.12);
    this.road.gain.setTargetAtTime(driving ? Math.min(speed / 60, 0.3) : 0, t, 0.2);
    this.rain.gain.setTargetAtTime(driving && rain ? 0.05 : 0, t, 0.3);
  }
  tick(high: boolean) {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain(), t = this.ctx.currentTime;
    o.type = 'square'; o.frequency.value = high ? 1500 : 1150; g.gain.setValueAtTime(0.05, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
    o.connect(g).connect(this.ctx.destination); o.start(); o.stop(t + 0.04);
  }
  thud() {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain(), t = this.ctx.currentTime; o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.2);
    g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25); o.connect(g).connect(this.ctx.destination); o.start(); o.stop(t + 0.26);
  }
  say(text: string) {
    const s = window.speechSynthesis;
    if (!s || !text) return;
    s.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = 'en-US'; s.speak(u);
  }
  quiet() { window.speechSynthesis?.cancel(); }
}

// Alle Geräusche werden synthetisiert, es werden keine Dateien geladen.
export class Sound {
  constructor() { this.on = true; }
  start() {
    if (this.c) { if (this.c.state === 'suspended') this.c.resume().catch(() => {}); return; }
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return; const c = this.c = new A(); c.resume?.().catch?.(() => {});
    this.out = c.createGain(); this.out.gain.value = .7; this.out.connect(c.destination);
    const n = this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const s = c.createBufferSource(); s.buffer = n; s.loop = true; this.pf = c.createBiquadFilter(); this.pf.type = 'bandpass'; this.pf.frequency.value = 900; this.pf.Q.value = .8; this.pg = c.createGain(); this.pg.gain.value = 0; s.connect(this.pf).connect(this.pg).connect(this.out); s.start(); this.last = 0;
  }
  mute(m) { this.on = !m; if (this.out) this.out.gain.value = m ? 0 : .7; }
  tone(f, g, t, at = 0, f2) { const c = this.c, o = c.createOscillator(), a = c.createGain(), n = c.currentTime + at; o.frequency.setValueAtTime(f, n); if (f2) o.frequency.exponentialRampToValueAtTime(f2, n + t); a.gain.setValueAtTime(0, n); a.gain.linearRampToValueAtTime(g, n + .002); a.gain.exponentialRampToValueAtTime(1e-4, n + t); o.connect(a).connect(this.out); o.start(n); o.stop(n + t + .02); }
  hiss(type, f, g, t, at = 0) { const c = this.c, s = c.createBufferSource(), b = c.createBiquadFilter(), a = c.createGain(), n = c.currentTime + at; s.buffer = this.noise; b.type = type; b.frequency.value = f; a.gain.setValueAtTime(g, n); a.gain.exponentialRampToValueAtTime(1e-4, n + t); s.connect(b).connect(a).connect(this.out); s.start(n, Math.random()); s.stop(n + t + .02); }
  play(e, fill) {
    if (!this.c || !this.on) return; const now = this.c.currentTime, v = e.v || 0;
    if (e.type === 'clink') { if (v < 2 || now - this.last < .045) return; this.last = now; const g = Math.min(.3, v * .012), k = 1 - fill * .25; [[1480, .5], [2630, .8], [4120, .5], [5900, .25]].forEach(([f, a]) => this.tone(f * k * (.98 + Math.random() * .04), g * a, .09 + .22 * (1 - fill) + Math.random() * .06)); this.hiss('lowpass', 300, g * 1.6, .07); }
    else if (e.type === 'shatter') { this.hiss('highpass', 2400, .7, .35); this.hiss('lowpass', 420, .9, .18); this.hiss('bandpass', 900, .5, .7, .03); for (let i = 0; i < 26; i++) this.tone(2200 + Math.random() * 6500, .03 + Math.random() * .07, .05 + Math.random() * .25, Math.random() ** 2 * .7); }
    else if (e.type === 'shard') { if (now - this.last < .03) return; this.last = now; this.tone(3200 + Math.random() * 5000, Math.min(.06, v * .004), .05 + Math.random() * .1); }
    else if (e.type === 'lid') { if (v < 2) return; this.tone(1900 + Math.random() * 300, Math.min(.12, v * .01), .06); this.tone(3350, Math.min(.06, v * .006), .09); }
    else if (e.type === 'twist') for (let i = 0; i < 5; i++) this.hiss('bandpass', 2600 + i * 120, .1, .05, i * .1);
    else if (e.type === 'pop') { this.tone(420, .35, .07, 0, 900); this.hiss('bandpass', 1400, .2, .05); }
    else if (e.type === 'glug') this.tone(170 + 190 * (1 - fill), .4 * v, .13, 0, 300 + 260 * (1 - fill));
  }
  flow(q, splash) { if (!this.c) return; const t = this.c.currentTime; this.pg.gain.setTargetAtTime(Math.min(.3, q * .9 + splash * 14), t, .05); this.pf.frequency.setTargetAtTime(700 + q * 2200, t, .08); }
}

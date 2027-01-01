// Verbindet Flasche, Deckel, Hand, Milch und Scherben.
import { Body, G, FLOOR, TABLE, rot, unrot, cross, dot, len, qmul, axisAngle, overTable } from './rigid.js';
import { Slosh, Drops, outerR, samples, H, MOUTH, CAP } from './milk.js';

const GLASS = .42, FILL = .72, BREAK = 230; // kg, Liter, Bruchenergie (kg·dm²/s², 100 = 1 J)
const LID_Y = 2.3;
const mix = (a, b, t) => a + (b - a) * t;
export class Sim {
  constructor() {
    this.slosh = new Slosh(FILL); this.drops = new Drops(); this.events = []; this.shards = []; this.acc = 0; this.time = 0;
    const ys = [0, .05, .1, .35, .7, 1, 1.3, 1.45, 1.6, 1.75, 1.9, 2.1, 2.3, 2.42];
    this.bottle = new Body({ rings: ys.map(y => [y, outerR(y)]), mass: 1, com: [0, 1, 0], inertia: [1, 1, 1], rest: .32, mu: .38, radius: 1.55 });
    this.bottle.onHit = h => this.impact(h);
    this.lid = new Body({ rings: [[-.08, .25], [.07, .25]], mass: .012, inertia: [.0003, .0005, .0003], rest: .35, mu: .4, radius: .27 });
    this.lid.onHit = h => this.events.push({ type: 'lid', v: h.speed });
    this.reset();
  }
  reset() {
    const b = this.bottle; b.p = [0, 0.001, 0]; b.q = [0, 0, 0, 1]; b.v = [0, 0, 0]; b.w = [0, 0, 0]; b.wake();
    this.slosh.reset(FILL); this.drops.clear(); this.shards = []; this.broken = false; this.hand = null; this.drag = null; this.tilt = 0; this.twist = 0; this.pour = false; this.script = null;
    this.lidState = 'on'; this.lidT = 0; this.carry = 0; this.axis = [0, 0, -1]; this.slosh.qb = b.q; this.slosh.pose(b.q); this.mass(true);
  }
  mass(init) {
    const m = this.slosh.vol, M = GLASS + m, c = this.slosh.com, gy = 1.02, com = [c[0] * m / M, (c[1] * m + gy * GLASS) / M, c[2] * m / M];
    const hm = Math.max(.1, this.slosh.frac * 2.1), dy = c[1] - gy, red = GLASS * m / M;
    const ix = GLASS * .66 + m * (.045 + hm * hm / 14) + red * (dy * dy + c[0] * c[0] + c[2] * c[2]), iy = GLASS * .19 + m * .03 + red * (c[0] * c[0] + c[2] * c[2]);
    if (init) { this.bottle.mass = M; this.bottle.com = com; this.bottle.inertia = [ix, iy, ix]; } else this.bottle.setMass(M, com, [ix, iy, ix]);
  }
  center() { return this.broken ? this.breakAt : this.bottle.world([0, 1.1, 0]); }
  get open() { return this.lidState === 'free' || this.lidState === 'closing' && this.lidT < .5; }
  toggleLid(side = [-1, 0, .25]) {
    if (this.broken) return; this.side = side;
    if (this.lidState === 'on') { this.lidState = 'opening'; this.lidT = 0; this.events.push({ type: 'twist' }); }
    else if (this.lidState === 'free') { this.lidState = 'closing'; this.lidT = 0; this.from = { p: [...this.lid.p], q: [...this.lid.q] }; }
  }
  // Hand: script/drag/Kippregler teilen sich dasselbe Ziel
  grab(off) { if (this.broken) return; this.drag = { off, target: this.center() }; this.script = null; this.bottle.wake(); }
  release() { this.drag = null; this.twist = 0; }
  dropIt() {
    if (this.broken || this.script) return; const c = this.center(), sx = c[0] < -.8 ? -1 : 1; this.drag = null;
    this.script = { t: 0, to: [sx * (TABLE.x + 1.15), 2.3, Math.max(-1.5, Math.min(1.5, c[2]))], from: c }; this.bottle.wake();
  }
  handTarget(dt) {
    if (this.script) {
      const s = this.script; s.t += dt; const y = Math.max(s.to[1], 1.7);
      if (s.t < .35) return [s.from[0], mix(s.from[1], Math.max(y, s.from[1]), s.t / .35), s.from[2]];
      const k = Math.min(1, (s.t - .35) / .9), e = k * k * (3 - 2 * k);
      if (s.t > 1.55) { this.script = null; this.hand = null; this.bottle.w[2] -= Math.sign(s.to[0]) * 1.1; this.bottle.w[0] += .5; this.events.push({ type: 'release' }); return null; }
      return [mix(s.from[0], s.to[0], e), y, mix(s.from[2], s.to[2], e)];
    }
    if (this.drag) return this.drag.target;
    if (this.pour || this.tilt > .03) { // Kippregler: anheben, gießen, danach wieder abstellen
      if (!this.lift) { const c = this.center(); this.lift = [c[0], c[1], c[2]]; }
      const g = overTable(this.lift[0], this.lift[2], .3) ? 0 : FLOOR; const want = g + 1.1 + 1.5 * Math.min(1, this.tilt * 1.6 + (this.pour ? .25 : 0));
      this.lift[1] += (want - this.lift[1]) * Math.min(1, dt * 7); return this.lift;
    }
    if (this.lift) { // sanft absetzen
      const g = overTable(this.lift[0], this.lift[2], .3) ? 0 : FLOOR; this.lift[1] -= dt * 3; if (this.lift[1] < g + 1.1) { this.lift = null; return null; } return this.lift;
    }
    return null;
  }
  control(dt) {
    const t = this.handTarget(dt), b = this.bottle; if (!t) { this.hand = null; if (!this.pour && !this.drag) this.lift = null; return [null, null]; }
    if (this.drag) this.lift = (this.pour || this.tilt > .03) ? [...t] : null;
    b.wake(); const c = this.center(), vc = b.velAt(c), M = b.mass;
    if (!this.hand) this.hand = [...c];
    let d = t.map((x, i) => x - this.hand[i]), l = len(d), mx = 38 * dt; this.hand = this.hand.map((x, i) => x + d[i] * Math.min(1, l > 1e-6 ? mx / l : 0, 1));
    let a = this.hand.map((x, i) => (x - c[i]) * 620 - vc[i] * 42); const al = len(a); if (al > 420) a = a.map(x => x * 420 / al); a[1] += G;
    const ang = this.tilt + this.twist, q = axisAngle(this.axis, ang), up = rot(q, [0, 1, 0]), cur = rot(b.q, [0, 1, 0]);
    let ax = cross(cur, up), s = len(ax), th = Math.atan2(s, dot(cur, up)); if (s < 1e-4) ax = th > 1 ? [...this.axis] : [0, 0, 0]; else ax = ax.map(x => x / s);
    const I = b.inertia[0], k = Math.min(th, 1.2) * 260; let tq = ax.map((x, i) => I * (x * k - b.w[i] * 30));
    // Kraft greift am Griffpunkt an, nicht am Schwerpunkt
    const cm = b.comW(), F = a.map(x => x * M), r = c.map((x, i) => x - cm[i]); tq = tq.map((x, i) => x + cross(r, F)[i] * .35);
    return [F, tq];
  }
  impact(h) {
    this.events.push({ type: 'clink', v: h.speed, e: h.energy }); this.slosh.kick(Math.min(4, h.speed * .22));
    if (h.energy > BREAK && !this.broken) this.pending = h;
  }
  shatter(h) {
    const b = this.bottle; this.breakAt = this.center(); this.breakY = h.p[1] < -1 ? FLOOR : 0; this.broken = true; this.hand = this.drag = this.script = this.lift = null; this.pour = false; this.tilt = 0;
    this.pending = null; this.events.push({ type: 'shatter' });
    if (this.lidState !== 'free') { this.freeLid([b.v[0] * .4, 9, b.v[2] * .4 + 2]); }
    const v = h.pre ?? b.v, at = h.p, S = this.slosh, D = this.drops, inside = samples.filter(p => dot(p, S.ul) < S.d);
    // Der Großteil klatscht als Lache auf, der Rest spritzt als viele feine und wenige große Tropfen
    const film = at[1] < -1 ? D.floor : D.table, N = Math.min(2100, inside.length), sz = Array.from({ length: N }, () => .12 + 2.6 * Math.random() ** 5), sum = sz.reduce((a, x) => a + x, 0), air = S.vol * .34;
    let rest = S.vol - air; for (let i = 0; i < 90; i++) {
      const p = b.world(inside[Math.random() * inside.length | 0]), a = Math.random() * 6.283, r = Math.random() * Math.random() * 1.5, q = S.vol * .66 / 90;
      if (film.add(p[0] + Math.cos(a) * r, p[2] + Math.sin(a) * r, q, .22 + .3 * Math.random())) rest -= q;
    }
    for (let i = 0; i < N; i++) {
      const p = b.world(inside[Math.floor((i + Math.random()) * inside.length / N)]), d = p.map((x, j) => x - at[j]), l = Math.hypot(d[0], d[2]) + .15, hgt = Math.max(0, d[1]), fine = 1.35 - .4 * Math.min(1, sz[i]);
      const out = (5 + 20 * Math.random() * Math.random()) * Math.min(1, 1.3 - hgt * .35) * fine;
      D.spawn(p[0], Math.max(p[1], film.y + .03), p[2], v[0] * .35 + d[0] / l * out + (Math.random() - .5) * 4, Math.random() ** 3 * 24 * fine * (1.1 - hgt * .3) - hgt * 6, v[2] * .35 + d[2] / l * out + (Math.random() - .5) * 4, air * sz[i] / sum, .85);
    }
    if (rest > 1e-9) D.spawn(at[0], film.y + .1, at[2], 0, 0, 0, rest);
    S.vol = 0;
    this.shards = this.shardDefs.map(def => {
      const s = new Body({ points: def.points, mass: def.mass, inertia: def.inertia, rest: .22, mu: .45 });
      s.def = def; s.q = [...b.q]; s.p = b.world(def.c); const d = s.p.map((x, j) => x - at[j]), l = len(d) + .2, k = (5 + Math.random() * 13) / (.6 + l);
      const vb = b.velAt(s.p); s.v = [vb[0] * .4 + d[0] / l * k, Math.abs(vb[1]) * .12 * Math.random() + d[1] / l * k * .4 - l * 3, vb[2] * .4 + d[2] / l * k];
      s.w = [0, 1, 2].map(() => (Math.random() - .5) * 26); s.onHit = e => e.speed > 4 && this.events.push({ type: 'shard', v: e.speed }); return s;
    });
  }
  freeLid(v) { const l = this.lid; l.v = v; l.w = [3 + Math.random() * 3, 2, -6]; l.wake(); this.lidState = 'free'; }
  lidStep(dt) {
    const l = this.lid, b = this.bottle, seat = (y, a) => { l.p = b.world([0, LID_Y + y, 0]); l.q = qmul(b.q, axisAngle([0, 1, 0], a)); };
    if (this.lidState === 'on') return seat(.045, 0);
    if (this.lidState === 'opening') {
      this.lidT += dt / .65; const t = Math.min(1, this.lidT), e = t * t * (3 - 2 * t); seat(.045 + e * .13 + Math.max(0, t - .8) * .5, e * 5);
      if (t >= 1) { const v = b.velAt(l.p), s = this.side; this.freeLid([v[0] + s[0] * 6.5, v[1] + 8, v[2] + s[2] * 6.5]); this.events.push({ type: 'pop' }); } return;
    }
    if (this.lidState === 'closing') {
      this.lidT += dt / 1.1; const t = Math.min(1, this.lidT), f = this.from;
      if (t < .55) {
        const k = t / .55, e = k * k * (3 - 2 * k), g = b.world([0, LID_Y + .35, 0]), q2 = dot4(f.q, b.q) < 0 ? b.q.map(x => -x) : b.q;
        l.p = f.p.map((x, i) => mix(x, g[i], e) + (i === 1 ? Math.sin(k * Math.PI) * .9 : 0)); const q = f.q.map((x, i) => mix(x, q2[i], e)), n = Math.hypot(...q) || 1; l.q = q.map(x => x / n);
      } else { const k = (t - .55) / .45; seat(.045 + (1 - k) ** 2 * .3, -5 * (1 - k)); if (!this.tw) { this.tw = 1; this.events.push({ type: 'twist' }); } }
      if (t >= 1) { this.lidState = 'on'; this.tw = 0; } return;
    }
    l.step(dt);
  }
  pourOut(dt) {
    const S = this.slosh, dv = S.outflow(dt, this.open); if (S.glugged) { this.events.push({ type: 'glug', v: S.glugged }); S.glugged = 0; } if (!dv) return;
    this.carry += dv; const o = S.out, b = this.bottle, unit = 1.7e-4; if (this.carry < unit && S.vol > 0) return;
    const n = Math.max(1, Math.floor(this.carry / unit)), each = this.carry / n; this.carry = 0;
    const ax = rot(b.q, [0, 1, 0]), lat = [o.dir[2], 0, -o.dir[0]];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, w = Math.sqrt(Math.random()) * MOUTH * .55 * Math.sqrt(o.fill), off = MOUTH * (1 - o.fill) * .9;
      const l = [o.dir[0] * (off + Math.cos(a) * w * .6) + lat[0] * Math.sin(a) * w, H + .01, o.dir[2] * (off + Math.cos(a) * w * .6) + lat[2] * Math.sin(a) * w];
      const p = b.world(l), v = b.velAt(p), D = rot(b.q, o.dir), j = Math.random() * dt, sp = o.speed * (.96 + .08 * Math.random()), down = Math.max(.12, 1 - o.s * .5) * .35;
      const vx = v[0] + (ax[0] * sp + D[0] * sp * down), vy = v[1] + (ax[1] * sp + D[1] * sp * down), vz = v[2] + (ax[2] * sp + D[2] * sp * down);
      this.drops.spawn(p[0] + vx * j, p[1] + vy * j, p[2] + vz * j, vx, vy, vz, each, 1.55);
    }
  }
  tick(dt) {
    this.time += dt;
    if (!this.broken) {
      const b = this.bottle, [f, t] = this.control(dt), pre = [...b.v]; b.step(dt, f, t); this.slosh.qb = b.q;
      if (this.pending) { this.pending.pre = pre; this.shatter(this.pending); }
      else {
        this.slosh.step(dt, b); if (!b.asleep) this.mass(); this.pourOut(dt);
        if (b.p[1] < FLOOR - 3 || Math.abs(b.p[0]) > 30 || Math.abs(b.p[2]) > 30) this.reset();
      }
    } else for (const s of this.shards) s.step(dt);
    this.lidStep(dt); this.drops.step(dt);
    this.alt ^= 1; if (this.alt) { this.drops.table.step(); this.drops.floor.step(); }
  }
  advance(t) { this.acc += Math.min(t, .05); const h = 1 / 240; while (this.acc >= h) { this.tick(h); this.acc -= h; } }
  get total() { return this.slosh.vol + this.carry + this.drops.volume; }
}
const dot4 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
export { FILL, CAP, LID_Y };

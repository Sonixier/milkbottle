// Kleiner Starrkörper-Löser (sequentielle Impulse). Einheiten: dm, kg, s.
// 1 dm³ ist damit genau 1 Liter und g = 98.1 dm/s².
export const G = 98.1;
export const FLOOR = -7.5;
export const TABLE = { x: 3.3, z: 2.5, th: 0.35 }; // halbe Breite, halbe Tiefe, Plattendicke; Oberseite y=0

export const rot = (q, v, o = [0, 0, 0]) => {
  const [x, y, z, w] = q, [a, b, c] = v;
  const tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a);
  o[0] = a + w * tx + y * tz - z * ty;
  o[1] = b + w * ty + z * tx - x * tz;
  o[2] = c + w * tz + x * ty - y * tx;
  return o;
};
export const unrot = (q, v, o) => rot([-q[0], -q[1], -q[2], q[3]], v, o);
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len = a => Math.hypot(a[0], a[1], a[2]);
export const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
export const axisAngle = (ax, a) => { const s = Math.sin(a / 2); return [ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(a / 2)]; };
const norm = q => { const l = Math.hypot(...q) || 1; for (let i = 0; i < 4; i++) q[i] /= l; return q; };

export const overTable = (x, z, m = 0) => Math.abs(x) < TABLE.x + m && Math.abs(z) < TABLE.z + m;

// p: Weltpunkt → Kontakt {n, pen} oder null
function hit(p, onlyTop) {
  if (p[1] < FLOOR) return { n: [0, 1, 0], pen: FLOOR - p[1], floor: true };
  if (p[1] < 0 && p[1] > -TABLE.th) {
    const dx = TABLE.x - Math.abs(p[0]), dz = TABLE.z - Math.abs(p[2]);
    if (dx > 0 && dz > 0) {
      const dt = -p[1], db = p[1] + TABLE.th, m = Math.min(dt, dx, dz, db);
      if (m === dt || onlyTop) return { n: [0, 1, 0], pen: dt };
      if (m === dx) return { n: [Math.sign(p[0]), 0, 0], pen: dx };
      if (m === dz) return { n: [0, 0, Math.sign(p[2])], pen: dz };
      return { n: [0, -1, 0], pen: db };
    }
  }
  return null;
}

export class Body {
  // rings: [[y, r], …] für Rotationskörper, oder points: [[x,y,z], …]
  constructor({ rings, points, mass, com = [0, 0, 0], inertia, rest = 0.3, mu = 0.4, radius }) {
    Object.assign(this, { rings, points, mass, com: [...com], inertia, rest, mu });
    this.radius = radius ?? Math.max(...(rings ? rings.map(([y, r]) => Math.hypot(y, r)) : points.map(len)));
    this.p = [0, 0, 0]; this.q = [0, 0, 0, 1]; this.v = [0, 0, 0]; this.w = [0, 0, 0];
    this.still = 0; this.asleep = false; this.onHit = null; this.touching = false; this.contacts = 0;
  }
  // Massenverteilung ändern (die Milch wandert), ohne Ursprung oder Impuls springen zu lassen
  setMass(mass, com, inertia) {
    const d = rot(this.q, [com[0] - this.com[0], com[1] - this.com[1], com[2] - this.com[2]]);
    const dv = cross(this.w, d);
    for (let i = 0; i < 3; i++) this.v[i] += dv[i];
    this.mass = mass; this.com = [...com]; this.inertia = inertia;
  }
  world(l, o) { o = rot(this.q, l, o); o[0] += this.p[0]; o[1] += this.p[1]; o[2] += this.p[2]; return o; }
  comW() { return this.world(this.com); }
  velAt(pw) {
    const c = this.comW(), w = cross(this.w, [pw[0] - c[0], pw[1] - c[1], pw[2] - c[2]]);
    return [this.v[0] + w[0], this.v[1] + w[1], this.v[2] + w[2]];
  }
  invI(t) {
    const l = unrot(this.q, t);
    return rot(this.q, [l[0] / this.inertia[0], l[1] / this.inertia[1], l[2] / this.inertia[2]]);
  }
  impulse(j, r) {
    for (let i = 0; i < 3; i++) this.v[i] += j[i] / this.mass;
    const dw = this.invI(cross(r, j));
    for (let i = 0; i < 3; i++) this.w[i] += dw[i];
  }
  wake() { this.asleep = false; this.still = 0; }

  collect() {
    const out = [], c = this.comW();
    const add = (p, top) => { const h = hit(p, top); if (h) { h.r = [p[0] - c[0], p[1] - c[1], p[2] - c[2]]; h.p = p; out.push(h); } };
    const near = c[1] - 2 * this.radius < FLOOR || (c[1] + 2 * this.radius > -TABLE.th && c[1] - 2 * this.radius < 0 && overTable(c[0], c[2], 2 * this.radius));
    if (!near) return out;
    if (this.points) { for (const l of this.points) add(this.world(l)); return out; }
    const a = rot(this.q, [0, 1, 0]);
    // tiefste Richtung jedes Rings, analytisch – dadurch rollt die Flasche rund statt eckig
    let d = [a[0] * a[1], a[1] * a[1] - 1, a[2] * a[1]], l = len(d);
    if (l < 1e-4) { const q = rot(this.q, [1, 0, 0]); d = q; l = 1; }
    d = d.map(x => x / l);
    const e = cross(a, d), R = this.radius;
    const edge = (TABLE.x - Math.abs(c[0]) < R || TABLE.z - Math.abs(c[2]) < R) && c[1] + R > -TABLE.th;
    const ends = this.rings.length - 1;
    this.rings.forEach(([y, r], i) => {
      const n = edge ? 16 : (i === 0 || i === ends) ? 8 : 1;
      for (let k = 0; k < n; k++) {
        const s = k * 2 * Math.PI / n, cs = Math.cos(s) * r, sn = Math.sin(s) * r;
        add([0, 1, 2].map(j => this.p[j] + a[j] * y + d[j] * cs + e[j] * sn), !edge);
      }
    });
    if (out.length > 24) { out.sort((x, y) => y.pen - x.pen); out.length = 24; }
    return out;
  }

  step(dt, force, torque) {
    if (this.asleep) return;
    this.v[1] -= G * dt;
    if (force) for (let i = 0; i < 3; i++) this.v[i] += force[i] * dt / this.mass;
    if (torque) { const t = this.invI(torque); for (let i = 0; i < 3; i++) this.w[i] += t[i] * dt; }
    const cs = this.collect();
    this.touching = cs.length > 0; this.contacts = cs.length;
    for (const k of cs) {
      const a = Math.abs(k.n[1]) > 0.5 ? [1, 0, 0] : [0, 1, 0];
      k.t1 = a; k.t2 = cross(k.n, a);
      const eff = t => 1 / (1 / this.mass + dot(cross(this.invI(cross(k.r, t)), k.r), t));
      k.mn = eff(k.n); k.m1 = eff(k.t1); k.m2 = eff(k.t2);
      k.j = k.j1 = k.j2 = 0;
      const w = cross(this.w, k.r), vn = dot(this.v, k.n) + dot(w, k.n);
      k.vn = vn; k.b = vn < -2.5 ? -vn * this.rest : 0;
    }
    for (let it = 0; cs.length && it < 12; it++) for (const k of cs) {
      const rel = t => dot(this.v, t) + dot(cross(this.w, k.r), t);
      const app = (t, s) => this.impulse([t[0] * s, t[1] * s, t[2] * s], k.r);
      let o = k.j; k.j = Math.max(0, o + (k.b - rel(k.n)) * k.mn); app(k.n, k.j - o);
      const lim = this.mu * k.j, cl = x => Math.max(-lim, Math.min(lim, x));
      o = k.j1; k.j1 = cl(o - rel(k.t1) * k.m1); app(k.t1, k.j1 - o);
      o = k.j2; k.j2 = cl(o - rel(k.t2) * k.m2); app(k.t2, k.j2 - o);
    }
    if (this.onHit && cs.length) {
      let J = 0, best = null; for (const k of cs) if (k.vn < -1.5) { J += k.j; if (!best || k.j > best.j) best = k; }
      if (best) this.onHit({ energy: 0.5 * J * -best.vn / (1 + this.rest), speed: -best.vn, p: best.p, n: best.n, floor: !!best.floor });
    }
    // integrieren um den Schwerpunkt
    const c = this.comW();
    let push = null; for (const k of cs) if (!push || k.pen > push.pen) push = k;
    for (let i = 0; i < 3; i++) c[i] += this.v[i] * dt + (push ? push.n[i] * Math.max(0, push.pen - 0.004) * 0.3 : 0);
    const a = len(this.w);
    if (a > 1e-6) this.q = norm(qmul(axisAngle(this.w.map(x => x / a), a * dt), this.q));
    const o = rot(this.q, this.com);
    for (let i = 0; i < 3; i++) this.p[i] = c[i] - o[i];
    const damp = Math.exp(-dt * (cs.length ? 1.3 : 0.05));
    for (let i = 0; i < 3; i++) this.w[i] *= damp;
    const e = Math.max(len(this.v), a * this.radius * 0.5);
    this.still = cs.length && e < 0.5 ? this.still + dt : 0;
    if (this.still > 0.4) { this.asleep = true; this.v.fill(0); this.w.fill(0); }
  }
}

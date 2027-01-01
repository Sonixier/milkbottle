// Milch: Schwappen in der Flasche, Ausfluss, Tropfen in der Luft, Pfützen. Das Volumen bleibt überall erhalten.
import { G, FLOOR, TABLE, rot, unrot, dot, len, cross } from './rigid.js';

export const H = 2.42;            // Mündungshöhe (dm)
export const MOUTH = 0.175;       // Innenradius der Mündung
const PTS = [[0, .44], [.05, .46], [.1, .465], [1.3, .465], [1.45, .455], [1.6, .415], [1.75, .345], [1.9, .275], [2.02, .235], [2.15, .22], [2.26, .22], [2.3, .245], [2.38, .245], [2.42, .225]];
export function outerR(y) {       // Catmull-Rom-artig geglättetes Profil
  if (y <= 0) return PTS[0][1];
  for (let i = 1; i < PTS.length; i++) if (y <= PTS[i][0]) {
    const [x0, a] = PTS[i - 1], [x1, b] = PTS[i], h = x1 - x0, t = (y - x0) / h;
    const sl = j => j <= 0 || j >= PTS.length - 1 ? 0 : (PTS[j + 1][1] - PTS[j - 1][1]) / (PTS[j + 1][0] - PTS[j - 1][0]);
    const m0 = sl(i - 1) * h, m1 = sl(i) * h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * a + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * b + (t3 - t2) * m1;
  }
  return PTS.at(-1)[1];
}
export const BOT = 0.07;
export function innerR(y) {
  if (y < BOT || y > H) return 0;
  const r = y > 2.2 ? MOUTH : outerR(y) - 0.034;
  const c = Math.min(1, (y - BOT) / 0.07);
  return Math.min(r, 0.44) * (0.84 + 0.16 * Math.sqrt(1 - (1 - c) ** 2));
}

// ---- Tabellen: Füllvolumen → Lage der Oberfläche für jede Neigung ----
const NT = 49, NF = 65;
const tabD = new Float32Array(NT * NF), tabY = new Float32Array(NT * NF), tabX = new Float32Array(NT * NF);
export let CAP = 0;
export const samples = [];
{
  const S = 400; for (let i = 0; i < S; i++) CAP += Math.PI * innerR((i + .5) * H / S) ** 2 * H / S;
  const N = 9000, fr = x => x - Math.floor(x);
  for (let i = 0; samples.length < N; i++) {
    const x = fr(i * .8191725134) * .9 - .45, y = fr(i * .6710436067) * H, z = fr(i * .5497004779) * .9 - .45;
    if (x * x + z * z < innerR(y) ** 2) samples.push([x, y, z]);
  }
  for (let a = 0; a < NT; a++) {
    const t = a * Math.PI / (NT - 1), s = Math.sin(t), c = Math.cos(t);
    const o = samples.map(p => [p[0] * s + p[1] * c, p[0], p[1]]).sort((p, q) => p[0] - q[0]);
    let sx = 0, sy = 0, k = 0;
    for (let f = 0; f < NF; f++) {
      const n = Math.round(f / (NF - 1) * N);
      while (k < n) { sx += o[k][1]; sy += o[k][2]; k++; }
      const i = a * NF + f;
      tabD[i] = o[Math.min(N - 1, Math.max(0, n - 1))][0];
      tabX[i] = k ? sx / k : o[0][1]; tabY[i] = k ? sy / k : o[0][2];
    }
  }
}
function look(t, ang, frac) {
  const a = Math.min(NT - 1.001, Math.max(0, ang / Math.PI * (NT - 1))), f = Math.min(NF - 1.001, Math.max(0, frac * (NF - 1)));
  const i = a | 0, j = f | 0, x = a - i, y = f - j, k = i * NF + j;
  return (t[k] * (1 - y) + t[k + 1] * y) * (1 - x) + (t[k + NF] * (1 - y) + t[k + NF + 1] * y) * x;
}

export const WN = 48;
export class Slosh {
  constructor(vol = .7) { this.h = new Float32Array(WN * WN); this.vh = new Float32Array(WN * WN); this.mask = new Uint8Array(WN * WN); this.reset(vol); }
  reset(vol) {
    this.vol = vol; this.u = [0, 1, 0]; this.du = [0, 0, 0]; this.t1 = [1, 0, 0]; this.h.fill(0); this.vh.fill(0);
    this.pv = null; this.acc = [0, 0, 0]; this.d = 0; this.ul = [0, 1, 0]; this.energy = 0; this.glug = 0; this.L = .5; this.flow = 0;
    this.com = [0, .6, 0]; this.wet = false;
  }
  get frac() { return this.vol / CAP; }
  // Lage der Oberfläche im Flaschensystem aus u (Welt) bestimmen
  pose(q) {
    const ul = this.ul = unrot(q, this.u), s = Math.hypot(ul[0], ul[2]), ang = Math.acos(Math.max(-1, Math.min(1, ul[1])));
    this.d = look(tabD, ang, this.frac);
    const x = look(tabX, ang, this.frac), y = look(tabY, ang, this.frac), k = s > 1e-5 ? x / s : 0;
    this.com = [ul[0] * k, y, ul[2] * k]; this.ang = ang;
  }
  step(dt, body) {
    const q = body.q, mid = body.world([0, 1, 0]), v = body.velAt(mid);
    if (this.pv) for (let i = 0; i < 3; i++) {
      const a = Math.max(-500, Math.min(500, (v[i] - this.pv[i]) / dt));
      this.acc[i] += (a - this.acc[i]) * Math.min(1, dt * 90);
    }
    this.pv = v;
    const e = [-this.acc[0], -G - this.acc[1], -this.acc[2]].map(x => -x), g = len(e), u = this.u;
    // Schwappen als äquivalentes Pendel: Eigenfrequenz der ersten Mode eines runden Behälters
    const tilt = Math.sin(this.ang ?? 0), R = .43 + .55 * tilt * tilt, depth = Math.max(.05, this.frac * (2 - 1.3 * tilt));
    const k = 1.84 / R * Math.tanh(1.84 * depth / R), ue = dot(u, e), mis = 1 - Math.max(-1, Math.min(1, ue / (g || 1)));
    const c = 2 * Math.sqrt(k * G) * (.045 + .2 * Math.min(1, mis));
    for (let i = 0; i < 3; i++) this.du[i] += (k * (e[i] - u[i] * ue) - c * this.du[i]) * dt;
    const sp = len(this.du); if (sp > 28) this.du = this.du.map(x => x * 28 / sp);
    let n = u.map((x, i) => x + this.du[i] * dt); const l = len(n); n = n.map(x => x / l);
    const r = dot(this.du, n); this.du = this.du.map((x, i) => x - r * n[i]); this.u = n;
    this.pose(q);
    // Wellenrahmen parallel mitführen (Flaschensystem)
    const t = this.t1, tt = dot(t, this.ul); let m = t.map((x, i) => x - tt * this.ul[i]); let ml = len(m);
    if (ml < 1e-3) { m = cross(this.ul, [0, 0, 1]); ml = len(m); } this.t1 = m.map(x => x / ml); this.t2 = cross(this.ul, this.t1);
    this.energy += (Math.min(1, sp / 12) - this.energy) * dt * 4;
    this.waves(dt, sp, e, g);
  }
  kick(a) { // Stoß: Oberfläche kräuselt sich
    for (let n = 0; n < 7; n++) {
      const cx = Math.random() * WN, cy = Math.random() * WN, s = (Math.random() - .5) * a, w = 3 + Math.random() * 5;
      for (let j = 0; j < WN; j++) for (let i = 0; i < WN; i++) this.vh[j * WN + i] += s * Math.exp(-((i - cx) ** 2 + (j - cy) ** 2) / (w * w));
    }
  }
  waves(dt, sp, e, g) {
    const { h, vh, mask, ul, t1, t2 } = this, L = this.L = .5 + .9 * Math.sin(this.ang), dx = 2 * L / WN;
    const ua = ul[1] - this.d, c0 = [-ul[0] * ua, 1 - ul[1] * ua, -ul[2] * ua]; this.c = c0;
    const du = unrot1(this.du, this.qb), f1 = du ? dot(du, t1) : 0, f2 = du ? dot(du, t2) : 0;
    for (let j = 0; j < WN; j++) for (let i = 0; i < WN; i++) {
      const a = (i + .5) * dx - L, b = (j + .5) * dx - L;
      const x = c0[0] + a * t1[0] + b * t2[0], y = c0[1] + a * t1[1] + b * t2[1], z = c0[2] + a * t1[2] + b * t2[2], r = innerR(y);
      mask[j * WN + i] = x * x + z * z < r * r ? 1 : 0;
    }
    // c² dt²/dx² begrenzen (CFL)
    const c2 = Math.min(Math.min(g, 2 * G) * .22 / (dx * dx), .22 / (dt * dt)), damp = Math.exp(-dt * 2.2), chop = sp * sp * .05 * dt;
    let sum = 0, cnt = 0;
    for (let j = 1; j < WN - 1; j++) for (let i = 1; i < WN - 1; i++) {
      const k = j * WN + i; if (!mask[k]) { h[k] *= .9; vh[k] = 0; continue; }
      const c = h[k], n = (m, v) => m ? v - c : 0;
      const lap = n(mask[k - 1], h[k - 1]) + n(mask[k + 1], h[k + 1]) + n(mask[k - WN], h[k - WN]) + n(mask[k + WN], h[k + WN]);
      vh[k] = (vh[k] + c2 * lap * dt) * damp;
      // am Rand läuft die schwappende Milch hoch
      const wall = 4 - mask[k - 1] - mask[k + 1] - mask[k - WN] - mask[k + WN];
      if (wall && chop > 1e-4) vh[k] += chop * 30 * (Math.random() - .35);
      sum += c; cnt++;
    }
    const mean = cnt ? sum / cnt : 0, lim = .11;
    for (let k = 0; k < h.length; k++) if (mask[k]) { h[k] = Math.max(-lim, Math.min(lim, h[k] + vh[k] * dt - mean)); }
  }
  // Ausfluss über die Lippe; liefert Volumenstrom (l/s), Ort und Geschwindigkeit in Flaschenkoordinaten
  outflow(dt, open) {
    const ul = this.ul, s = Math.hypot(ul[0], ul[2]), lip = ul[1] * H - MOUTH * s;
    const head = this.d - lip;
    if (!open || head <= 0.002 || this.vol <= 0) { this.flow *= Math.exp(-dt * 12); this.out = null; return 0; }
    const span = Math.max(.02, 2 * MOUTH * s), fill = Math.min(1, head / span), down = Math.max(0, -ul[1]);
    const area = Math.PI * MOUTH * MOUTH * (fill ** 1.35), speed = Math.sqrt(2 * G * Math.min(head, 1.6)) * .62;
    // Gluckern: ist die Mündung voll, muss Luft stoßweise nachströmen
    let gl = 1; const full = Math.min(1, Math.max(0, (head / span - .8) * 2.5) + down);
    if (full > 0) { const o = this.glug; this.glug += dt * 3.4 * 2 * Math.PI * (.85 + .3 * Math.random()); gl = 1 - full * .62 * (.5 + .5 * Math.sin(this.glug)); if (Math.floor(o / 6.283) !== Math.floor(this.glug / 6.283)) { this.kick(1.6 * full); this.glugged = full; } }
    let Q = Math.min(.38, .5 * area * speed * gl); Q = Math.min(Q, this.vol / dt);
    this.flow += (Q - this.flow) * Math.min(1, dt * 25);
    Q = Math.min(this.flow, this.vol / dt); this.vol -= Q * dt; if (this.vol < 2e-4) this.vol = 0;
    const d = s > 1e-4 ? [-ul[0] / s, 0, -ul[2] / s] : [1, 0, 0];
    this.out = { dir: d, fill, speed: Math.max(1.5, speed * .75), s };
    return Q * dt;
  }
}
const unrot1 = (v, q) => q ? unrot(q, v) : null;

// ---- Pfütze als dünner Film auf einem Höhenfeld ----
export class Film {
  constructor(hx, hz, nx, nz, y, spill) {
    Object.assign(this, { hx, hz, nx, nz, y, spill, dx: 2 * hx / nx, dz: 2 * hz / nz });
    this.h = new Float32Array(nx * nz); this.f = new Float32Array(nx * nz); this.lim = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) this.lim[j * nx + i] = .022 + .008 * Math.sin(i * .7 + 2 * Math.sin(j * .31)) * Math.sin(j * .53 + 1.3 * Math.sin(i * .23)) + .004 * Math.random();
    this.clear();
  }
  clear() { this.h.fill(0); this.b = [this.nx, this.nz, 0, 0]; this.dirty = true; this.active = 0; }
  get volume() { let s = 0; for (const x of this.h) s += x; return s * this.dx * this.dz; }
  add(x, z, vol, r) {
    const { nx, nz } = this, fi = (x + this.hx) / this.dx - .5, fj = (z + this.hz) / this.dz - .5, R = Math.max(1, r / this.dx), R2 = R * R;
    let w = 0; const i0 = Math.max(0, Math.ceil(fi - R)), i1 = Math.min(nx - 1, Math.floor(fi + R)), j0 = Math.max(0, Math.ceil(fj - R)), j1 = Math.min(nz - 1, Math.floor(fj + R));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) w += Math.max(0, 1 - ((i - fi) ** 2 + (j - fj) ** 2) / R2);
    if (w <= 0) return false; const k = vol / (w * this.dx * this.dz);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.h[j * nx + i] += k * Math.max(0, 1 - ((i - fi) ** 2 + (j - fj) ** 2) / R2);
    const b = this.b; b[0] = Math.min(b[0], i0); b[1] = Math.min(b[1], j0); b[2] = Math.max(b[2], i1); b[3] = Math.max(b[3], j1);
    this.active = 1.5; this.dirty = true; return true;
  }
  step() {
    if (this.active <= 0) return; 
    const { h, f, nx, nz, b, lim } = this, i0 = Math.max(0, b[0] - 1), j0 = Math.max(0, b[1] - 1), i1 = Math.min(nx - 1, b[2] + 1), j1 = Math.min(nz - 1, b[3] + 1);
    let moved = 0;
    for (let j = j0; j <= j1; j++) f.fill(0, j * nx + i0, j * nx + i1 + 1);
    const flux = (a, c) => {
      let d = h[a] - h[c]; if (d === 0) return; if (d < 0) { const t = a; a = c; c = t; d = -d; }
      if (h[c] < .004 && h[a] < lim[a]) return;          // Kontaktlinie hält (Oberflächenspannung)
      if (h[a] < .006) return;                            // dünner Rest haftet
      const q = Math.min(d * .22, h[a] * .2) * Math.min(1, h[a] / .02); f[a] -= q; f[c] += q; moved += q;
    };
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * nx + i; if (i < i1) flux(k, k + 1); if (j < j1) flux(k, k + nx); }
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * nx + i; h[k] += f[k];
      if (this.spill && (i === 0 || j === 0 || i === nx - 1 || j === nz - 1) && h[k] > .015) { // über die Tischkante
        const q = (h[k] - .012) * .25; h[k] -= q; this.spill((i + .5) * this.dx - this.hx, (j + .5) * this.dz - this.hz, q * this.dx * this.dz, i === 0 ? -1 : i === nx - 1 ? 1 : 0, j === 0 ? -1 : j === nz - 1 ? 1 : 0);
        moved += q;
      }
      if (h[k] > .003) { if (i < b[0]) b[0] = i; if (i > b[2]) b[2] = i; if (j < b[1]) b[1] = j; if (j > b[3]) b[3] = j; }
    }
    this.dirty = true; if (moved < 2e-4) this.active -= 1 / 120;
  }
}

// ---- Tropfen und Strahl ----
export const MAXP = 3200;
export class Drops {
  constructor() {
    this.n = 0; this.pos = new Float32Array(MAXP * 3); this.vel = new Float32Array(MAXP * 3); this.r = new Float32Array(MAXP); this.vol = new Float32Array(MAXP);
    this.lost = 0; this.edge = new Map();
    this.table = new Film(TABLE.x, TABLE.z, 110, 84, 0, (x, z, v, sx, sz) => this.edgeDrip(x, z, v, sx, sz));
    this.floor = new Film(11, 9, 220, 180, FLOOR, null);
  }
  clear() { this.n = 0; this.lost = 0; this.edge.clear(); this.table.clear(); this.floor.clear(); }
  get volume() { let s = this.lost; for (let i = 0; i < this.n; i++) s += this.vol[i]; for (const e of this.edge.values()) s += e.v; return s + this.table.volume + this.floor.volume; }
  spawn(x, y, z, vx, vy, vz, vol, look = 1) { // look: nur sichtbare Größe
    if (vol <= 0) return;
    if (this.n >= MAXP) { const k = Math.random() * this.n | 0; this.vol[k] += vol; return; }
    const i = this.n++, k = i * 3; this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z; this.vel[k] = vx; this.vel[k + 1] = vy; this.vel[k + 2] = vz;
    this.vol[i] = vol; this.r[i] = Math.cbrt(vol * .2387) * look;
  }
  edgeDrip(x, z, v, sx, sz) { // sammelt sich an der Kante, bis ein Tropfen schwer genug ist
    const key = Math.round(x * 2.5) + ',' + Math.round(z * 2.5); let e = this.edge.get(key); if (!e) this.edge.set(key, e = { v: 0, x, z });
    e.v += v; if (e.v > 2.2e-4) { this.spawn(e.x + sx * .06, -.03, e.z + sz * .06, sx * .6, -.5, sz * .6, e.v); e.v = 0; e.x = x; e.z = z; }
  }
  kill(i) { const j = --this.n; if (i !== j) { this.pos.copyWithin(i * 3, j * 3, j * 3 + 3); this.vel.copyWithin(i * 3, j * 3, j * 3 + 3); this.r[i] = this.r[j]; this.vol[i] = this.vol[j]; } }
  step(dt) {
    const { pos, vel } = this; this.landed = 0;
    for (let i = this.n - 1; i >= 0; i--) {
      const k = i * 3, y0 = pos[k + 1]; vel[k + 1] -= G * dt;
      pos[k] += vel[k] * dt; pos[k + 1] += vel[k + 1] * dt; pos[k + 2] += vel[k + 2] * dt;
      const x = pos[k], y = pos[k + 1], z = pos[k + 2]; let film = null;
      if (y0 >= 0 && y < 0 && Math.abs(x) < TABLE.x && Math.abs(z) < TABLE.z) film = this.table; else if (y < FLOOR) film = this.floor;
      if (!film) continue;
      const v = this.vol[i], sp = Math.hypot(vel[k], vel[k + 1], vel[k + 2]), r = this.r[i]; let keep = v;
      this.landed += v * sp;
      if (sp > 9 && v > 4e-5) { // Aufprall: ein Teil spritzt als Krone weg
        const n = sp > 25 && v > 1.5e-4 ? 2 : Math.random() < .55 ? 1 : 0, share = .07 + .1 * Math.random();
        for (let m = 0; m < n; m++) { const a = Math.random() * 6.283, s = sp * (.12 + .25 * Math.random()); keep -= v * share; this.spawn(x, film.y + .02, z, vel[k] * .25 + Math.cos(a) * s, sp * (.1 + .25 * Math.random()), vel[k + 2] * .25 + Math.sin(a) * s, v * share); }
      }
      if (!film.add(x, z, keep, r * (1.3 + Math.min(1.5, sp * .04)))) this.lost += keep;
      this.kill(i);
    }
  }
}

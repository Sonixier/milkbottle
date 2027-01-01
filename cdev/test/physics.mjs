import assert from 'node:assert';
import { Sim, CAP, FILL } from '../src/sim.js';
import { rot } from '../src/rigid.js';
const mk = () => { const s = new Sim(); s.shardDefs = Array.from({ length: 30 }, (_, i) => ({ c: [Math.cos(i) * .4, .05 + i * .07, Math.sin(i) * .4], points: [[-.1, 0, 0], [.1, 0, 0], [0, .12, .03], [0, -.12, -.03]], mass: .014, inertia: [1e-4, 1e-4, 1e-4] })); return s; };
const run = (s, t, f) => { const n = Math.round(t * 60); for (let i = 0; i < n; i++) { f?.(i / 60); s.advance(1 / 60 + 1e-9); } };
const up = s => rot(s.bottle.q, [0, 1, 0])[1], okVol = (s, m) => assert(Math.abs(s.total - FILL) < 2e-3, `${m}: Volumen ${s.total}`);
console.log('Fassungsvermögen', CAP.toFixed(3));
{ const s = mk(); run(s, 3); assert(s.bottle.asleep && up(s) > .999 && Math.abs(s.bottle.p[1]) < .02, 'steht ruhig'); console.log('steht ok'); }
{ const s = mk(); run(s, .5); s.grab(); const c = s.center(); let m = 0; run(s, 2, t => { s.drag.target = [c[0] + Math.sin(t * 9), c[1] + .5, c[2]]; m = Math.max(m, Math.hypot(s.slosh.u[0], s.slosh.u[2])); }); assert(m > .2 && !s.broken, 'schwappt ' + m); okVol(s, 'schwappen'); assert(s.slosh.vol === FILL); console.log('schwappt, max', m.toFixed(2));
  s.drag.target = [c[0], 1.12, 0]; run(s, 1); s.release(); run(s, 3); assert(up(s) > .99, 'steht nach Abstellen'); const r = Math.hypot(s.slosh.u[0], s.slosh.u[2]); assert(r < .03, 'beruhigt ' + r); }
{ const s = mk(); s.toggleLid(); run(s, 2); assert.equal(s.lidState, 'free'); assert(s.lid.p[1] < .3, 'Deckel liegt'); s.pour = true; run(s, 3.5, t => s.tilt = Math.min(2, t)); console.log('nach Gießen', s.slosh.vol.toFixed(3), 'Tropfen', s.drops.n, 'up', up(s).toFixed(2)); assert(s.slosh.vol < .35); okVol(s, 'gießen'); s.pour = false; run(s, 1, () => s.tilt *= .85); s.tilt = 0; run(s, 4); okVol(s, 'danach'); assert(up(s) > .99, 'zurückgestellt ' + up(s)); s.toggleLid(); run(s, 2); assert.equal(s.lidState, 'on'); console.log('gießen ok, Boden', s.drops.floor.volume.toFixed(3), 'Tisch', s.drops.table.volume.toFixed(3)); }
{ const s = mk(); s.dropIt(); run(s, 6); assert(s.broken, 'zerbricht'); okVol(s, 'Bruch'); console.log('Bruch ok; wach', s.shards.filter(x => !x.asleep).length, 'max h', Math.max(...s.drops.floor.h).toFixed(3), 'max y', Math.max(...s.shards.map(x => x.p[1])).toFixed(2)); }
{ const s = mk(); s.bottle.q = [0, 0, Math.sin(.3), Math.cos(.3)]; s.bottle.p = [.4, .3, 0]; s.bottle.wake(); let mx = 0; const o = s.bottle.onHit; s.bottle.onHit = h => { mx = Math.max(mx, h.energy); o(h); }; run(s, 6); console.log('umgekippt up', up(s).toFixed(2), 'E', mx.toFixed(0), 'bruch', s.broken, 'p', s.bottle.p.map(x => x.toFixed(2)), 'wach', !s.bottle.asleep); okVol(s, 'kippen'); }
{ const s = mk(); s.bottle.p = [0, 1, 0]; s.bottle.wake(); run(s, 4); assert(!s.broken, '10cm überlebt'); console.log('10 cm ok, up', up(s).toFixed(2)); }
{ const s = mk(); const t = performance.now(); run(s, 5); console.log('ms/Frame', ((performance.now() - t) / 300).toFixed(2)); }
console.log('alle Tests ok');

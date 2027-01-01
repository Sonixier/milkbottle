import * as T from 'three';
import { Sim } from './sim.js';
import { View } from './view.js';
import { Sound } from './audio.js';

const $ = i => document.getElementById(i), sim = new Sim(), snd = new Sound();
let view; try { view = new View($('c'), sim); } catch (e) { console.error(e); $('err').hidden = false; }
if (view) {
  const cv = $('c'), ray = new T.Raycaster(), ptr = new Map(); let grab = null, orbit = null, twist = null, hinted = false;
  const nd = (x, y) => new T.Vector2(x / view.w * 2 - 1, 1 - y / view.h * 2);
  const plane = new T.Plane(), hitP = new T.Vector3();
  const toward = () => new T.Vector3(Math.sin(view.yaw), 0, Math.cos(view.yaw));
  const at = (x, y) => { ray.setFromCamera(nd(x, y), view.cam); return ray.ray.intersectPlane(plane, hitP); };
  const axis = () => { const f = toward(); sim.axis = [-f.x, 0, -f.z]; };      // kippt auf dem Schirm nach rechts
  const two = () => { const [a, b] = [...ptr.values()]; return { a: Math.atan2(b.y - a.y, b.x - a.x), d: Math.hypot(b.x - a.x, b.y - a.y) }; };
  const hint = () => { if (!hinted) { hinted = true; $('hint').classList.add('off'); } };

  cv.addEventListener('pointerdown', e => {
    snd.start(); try { cv.setPointerCapture(e.pointerId); } catch {} ptr.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptr.size === 1) {
      ray.setFromCamera(nd(e.clientX, e.clientY), view.cam);
      const h = !sim.broken && !sim.script && ray.intersectObject(view.pick)[0];
      if (h) { const c = new T.Vector3(...sim.center()); plane.setFromNormalAndCoplanarPoint(toward(), c); const p = at(e.clientX, e.clientY); axis(); sim.grab(p ? [c.x - p.x, c.y - p.y, c.z - p.z] : [0, 0, 0]); grab = e.pointerId; hint(); }
      else orbit = e.pointerId;
    } else if (ptr.size === 2) { twist = { ...two(), base: sim.twist, dist: view.dist }; }
  });
  cv.addEventListener('pointermove', e => {
    const p = ptr.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    if (ptr.size >= 2 && twist) { const n = two(); if (grab !== null) { let d = n.a - twist.a; d = Math.atan2(Math.sin(d), Math.cos(d)); sim.twist += d; twist.a = n.a; } else view.dist = Math.max(4.5, Math.min(15, twist.dist * twist.d / Math.max(20, n.d))); return; }
    if (orbit === e.pointerId) { view.yaw -= dx * .006; view.pitch = Math.max(.05, Math.min(1.25, view.pitch + dy * .005)); }
  });
  const end = e => { if (!ptr.delete(e.pointerId)) return; twist = null; if (e.pointerId === grab) { grab = null; sim.release(); } if (e.pointerId === orbit) orbit = null; };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  cv.addEventListener('wheel', e => { e.preventDefault(); if (grab !== null) sim.twist += e.deltaY * .0025; else view.dist = Math.max(4.5, Math.min(15, view.dist * (1 + e.deltaY * .001))); }, { passive: false });
  for (const t of ['gesturestart', 'contextmenu']) document.addEventListener(t, e => e.preventDefault());

  // Kippregler: federt beim Loslassen zurück
  const tl = $('tilt'); let held = false;
  const press = () => { snd.start(); if (sim.broken || sim.script) return; held = true; if (!sim.drag) axis(); sim.pour = true; hint(); };
  tl.addEventListener('pointerdown', press); tl.addEventListener('input', () => { if (!held) press(); });
  const let0 = () => { held = false; sim.pour = false; }; for (const t of ['pointerup', 'pointercancel', 'change', 'blur']) tl.addEventListener(t, let0);

  $('lid').onclick = () => { snd.start(); const r = new T.Vector3(Math.cos(view.yaw), 0, -Math.sin(view.yaw)), f = toward(); sim.toggleLid([-r.x * .95 + f.x * .3, 0, -r.z * .95 + f.z * .3]); };
  $('drop').onclick = () => { snd.start(); hint(); axis(); sim.dropIt(); };
  $('new').onclick = () => { snd.start(); sim.reset(); view.clearWet(); grab = null; let0(); tl.value = 0; view.pitch = .3; };
  $('snd').onclick = () => { const m = snd.on; snd.mute(m); $('snd').setAttribute('aria-pressed', String(!m)); $('snd').textContent = m ? 'Ton aus' : 'Ton an'; };
  addEventListener('resize', () => view.resize());

  let ui = '';
  const hud = () => {
    const ls = sim.lidState, ml = Math.round(sim.slosh.vol * 1000 / 5) * 5, k = [ls, ml, sim.broken, !!sim.script].join(); if (k === ui) return; ui = k;
    $('ml').textContent = sim.broken ? 'Zerbrochen' : ml + ' ml'; $('lid').textContent = ls === 'on' || ls === 'closing' ? 'Öffnen' : 'Zudrehen';
    $('lid').disabled = sim.broken || ls === 'opening' || ls === 'closing'; $('drop').disabled = sim.broken || !!sim.script; tl.disabled = sim.broken || !!sim.script; $('new').classList.toggle('cta', sim.broken || ml === 0);
  };
  let last = performance.now(), slow = 0, n = 0;
  const frame = (dt) => {
    if (grab !== null && sim.drag) {
      const p = ptr.get(grab), h = p && at(p.x, p.y), o = sim.drag.off; if (h) sim.drag.target = [Math.max(-8, Math.min(8, h.x + o[0])), Math.max(-7.5, Math.min(7, h.y + o[1])), Math.max(-6, Math.min(6, h.z + o[2]))];
    } else if (grab !== null) { grab = null; }
    if (held) sim.tilt += (tl.value / 100 * 2.6 - sim.tilt) * Math.min(1, dt * 9); else { tl.value *= Math.exp(-dt * 9); sim.tilt *= Math.exp(-dt * 6); if (sim.tilt < .004) sim.tilt = 0; }
    sim.advance(dt); if (sim.broken) held = false; for (const e of sim.events) snd.play(e, sim.slosh.frac); sim.events.length = 0; snd.flow(sim.broken ? 0 : sim.slosh.flow, sim.drops.landed || 0);
    view.camera(dt); view.render(dt); hud();
  };
  const loop = t => {
    requestAnimationFrame(loop); const raw = (t - last) / 1000; last = t; if (raw <= 0) return; if (!window.__manual) frame(Math.min(raw, .05));
    if (raw < .2 && !window.__manual) { slow += raw; if (++n === 90) { if (slow / n > .0225 && view.dpr > 1) { view.dpr = Math.max(1, view.dpr - .25); view.resize(); } n = slow = 0; } }
  };
  view.camera(0, true); requestAnimationFrame(loop); window.__milk = { sim, view, frame }; $('load').remove();
}

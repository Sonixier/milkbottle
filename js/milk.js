import * as THREE from 'three';
import { BOTTLE } from './bottle.js';

// ─── Milch-Konstanten ───
const MILK_COLOR = 0xfaf6ee;
const SURFACE_SEGMENTS = 40;
const MAX_POUR_PARTICLES = 300;
const GRAVITY = 9.81;

/**
 * Simuliert die Milch in der Flasche:
 *  - Volumen-Mesh das der Flaschenbewegung folgt
 *  - Verformbare Oberfläche mit Feder-Dämpfer-Schwappphysik
 *  - Partikelsystem zum Ausgießen bei geöffneter, geneigter Flasche
 */
export class MilkSimulation {
  constructor(scene, bottle) {
    this.scene = scene;
    this.bottle = bottle;

    // Füllstand (0..1 des Flaschenkörpers)
    this.fillRatio = 0.72;
    this.currentFill = this.fillRatio; // reduziert sich beim Ausgießen

    // Schwapp-Zustand: Neigung der Milch-Oberfläche (im Flaschen-lokalen Raum)
    this.sloshX = 0;       // Neigung um X-Achse
    this.sloshZ = 0;       // Neigung um Z-Achse
    this.sloshVelX = 0;
    this.sloshVelZ = 0;

    // Ripple-Wellen für Details
    this.ripples = [];

    // Letzte Flasche-Beschleunigung (für Trägheitskräfte)
    this.lastBottleVel = new THREE.Vector3();
    this.bottleAccel = new THREE.Vector3();

    this._buildMilkMesh();
    this._buildSurfaceMesh();
    this._buildPourParticles();
  }

  // ───────────────── Milch-Volumen ─────────────────
  _buildMilkMesh() {
    const w = BOTTLE.wallThickness + 0.008;
    this.innerRadius = BOTTLE.bodyRadius - w;
    this.innerBottomY = w + 0.02;

    // Milchkörper: Zylinder der in der Flasche sitzt
    const geo = new THREE.CylinderGeometry(
      this.innerRadius, this.innerRadius * 0.96, 1, 32, 1, false
    );
    geo.translate(0, 0.5, 0); // Pivot an die Unterkante

    const mat = new THREE.MeshPhysicalMaterial({
      color: MILK_COLOR,
      roughness: 0.25,
      metalness: 0,
      clearcoat: 0.3,
      clearcoatRoughness: 0.4,
      sheen: 0.5,
      sheenColor: new THREE.Color(0xffffff),
      transmission: 0.15,
      thickness: 0.5,
    });

    this.milkMesh = new THREE.Mesh(geo, mat);
    this.milkMesh.castShadow = true;
    this.milkMesh.receiveShadow = true;
    this.bottle.group.add(this.milkMesh);

    this._updateMilkScale();
  }

  _updateMilkScale() {
    const maxFillY = BOTTLE.bodyHeight * 0.95;
    const fillH = Math.max(0.001, (BOTTLE.bodyHeight - this.innerBottomY) * this.currentFill);
    this.milkMesh.scale.y = fillH;
    this.milkMesh.position.y = this.innerBottomY;
    this.surfaceBaseY = this.innerBottomY + fillH;
  }

  // ───────────────── Milch-Oberfläche (verformbar) ─────────────────
  _buildSurfaceMesh() {
    // Kreisförmiges Gitter für die Milch-Oberfläche
    const geo = new THREE.CircleGeometry(this.innerRadius, SURFACE_SEGMENTS, 0, Math.PI * 2);
    geo.rotateX(-Math.PI / 2);

    // Additional vertices für bessere Verformung: wir nutzen ein Ring-Schema
    // CircleGeometry hat bereits genug Segmente am Rand
    const posAttr = geo.attributes.position;
    this.surfaceOriginalPositions = new Float32Array(posAttr.array);

    const mat = new THREE.MeshPhysicalMaterial({
      color: MILK_COLOR,
      roughness: 0.15,
      metalness: 0,
      clearcoat: 0.6,
      clearcoatRoughness: 0.2,
      side: THREE.DoubleSide,
    });

    this.surfaceMesh = new THREE.Mesh(geo, mat);
    this.surfaceMesh.receiveShadow = true;
    this.bottle.group.add(this.surfaceMesh);
    this.surfaceMesh.position.y = this.surfaceBaseY;
  }

  // ───────────────── Ausgieß-Partikel ─────────────────
  _buildPourParticles() {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(MAX_POUR_PARTICLES * 3);
    const sizes = new Float32Array(MAX_POUR_PARTICLES);
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
    geo.setDrawRange(0, 0);

    const mat = new THREE.PointsMaterial({
      color: MILK_COLOR,
      size: 0.06,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });

    this.pourParticles = new THREE.Points(geo, mat);
    this.pourParticles.frustumCulled = false;
    this.scene.add(this.pourParticles);

    // Partikel-Zustandsarray
    this.particles = [];
    for (let i = 0; i < MAX_POUR_PARTICLES; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
        size: 0.05,
      });
    }
    this.pourAccumulator = 0;
  }

  splash() {
    const amount = Math.floor(100 * this.currentFill);
    const origin = new THREE.Vector3(0, BOTTLE.bodyHeight * 0.45, 0)
      .applyQuaternion(this.bottle.group.quaternion)
      .add(this.bottle.group.position);
    const bodyVelocity = this.bottle.body.velocity;

    for (const p of this.particles) p.active = false;
    for (let i = 0; i < amount; i++) {
      const p = this.particles[i];
      p.active = true;
      p.pos.set(
        origin.x + (Math.random() - 0.5) * 0.55,
        origin.y + (Math.random() - 0.5) * 0.7,
        origin.z + (Math.random() - 0.5) * 0.55
      );
      p.vel.set(
        bodyVelocity.x * 0.15 + (Math.random() - 0.5) * 3.2,
        0.5 + Math.random() * 2.8,
        bodyVelocity.z * 0.15 + (Math.random() - 0.5) * 3.2
      );
      p.maxLife = 1.5 + Math.random() * 1.5;
      p.life = p.maxLife;
      p.size = 0.035 + Math.random() * 0.045;
    }

    this.currentFill = 0;
    this.pourAccumulator = 0;
    this.milkMesh.visible = false;
    this.surfaceMesh.visible = false;
  }

  // ───────────────── Schwapp-Physik ─────────────────
  _updateSlosh(dt) {
    const body = this.bottle.body;

    // Flaschen-Beschleunigung in Weltkoordinaten berechnen
    const vel = body.velocity;
    this.bottleAccel.set(
      (vel.x - this.lastBottleVel.x) / Math.max(dt, 0.001),
      (vel.y - this.lastBottleVel.y) / Math.max(dt, 0.001),
      (vel.z - this.lastBottleVel.z) / Math.max(dt, 0.001)
    );
    // Begrenzen um Ausreißer zu vermeiden
    const maxA = 50;
    this.bottleAccel.x = THREE.MathUtils.clamp(this.bottleAccel.x, -maxA, maxA);
    this.bottleAccel.y = THREE.MathUtils.clamp(this.bottleAccel.y, -maxA, maxA);
    this.bottleAccel.z = THREE.MathUtils.clamp(this.bottleAccel.z, -maxA, maxA);
    this.lastBottleVel.copy(vel);

    // Beschleunigung in das lokale Flaschen-Koordinatensystem transformieren
    const invQuat = this.bottle.group.quaternion.clone().invert();
    const localAccel = this.bottleAccel.clone().applyQuaternion(invQuat);
    const localGravity = new THREE.Vector3(0, -GRAVITY, 0).applyQuaternion(invQuat);

    // Effektive Schwerkraft = Gravitation - Beschleunigung (Trägheit)
    const effGravX = localGravity.x - localAccel.x;
    const effGravZ = localGravity.z - localAccel.z;
    const effGravY = Math.min(localGravity.y - localAccel.y, -0.1);

    // Ziel-Neigung: Oberfläche steht senkrecht zur effektiven Schwerkraft
    // tan(Winkel) = horizontale Komponente / vertikale Komponente
    const targetSloshX = Math.atan2(effGravZ, -effGravY) * 0.5;
    const targetSloshZ = Math.atan2(-effGravX, -effGravY) * 0.5;

    // Feder-Dämpfer-System für realistisches Schwappen
    const springK = 60;   // Federkonstante
    const damperC = 7;    // Dämpfung

    const forceX = (targetSloshX - this.sloshX) * springK - this.sloshVelX * damperC;
    const forceZ = (targetSloshZ - this.sloshZ) * springK - this.sloshVelZ * damperC;

    this.sloshVelX += forceX * dt;
    this.sloshVelZ += forceZ * dt;
    this.sloshX += this.sloshVelX * dt;
    this.sloshZ += this.sloshVelZ * dt;

    // Begrenzen
    const maxSlosh = 0.6;
    this.sloshX = THREE.MathUtils.clamp(this.sloshX, -maxSlosh, maxSlosh);
    this.sloshZ = THREE.MathUtils.clamp(this.sloshZ, -maxSlosh, maxSlosh);

    // Ripples bei starken Beschleunigungen spawnen
    const accelMag = Math.hypot(localAccel.x, localAccel.z);
    if (accelMag > 3 && Math.random() < dt * 8) {
      this.ripples.push({
        x: (Math.random() - 0.5) * this.innerRadius * 1.5,
        z: (Math.random() - 0.5) * this.innerRadius * 1.5,
        amp: Math.min(accelMag * 0.008, 0.04),
        age: 0,
        speed: 1.5 + Math.random(),
      });
    }

    // Ripples altern
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      this.ripples[i].age += dt;
      if (this.ripples[i].age > 1.5) this.ripples.splice(i, 1);
    }
  }

  _updateSurfaceMesh(dt, time) {
    const posAttr = this.surfaceMesh.geometry.attributes.position;
    const arr = posAttr.array;
    const orig = this.surfaceOriginalPositions;
    const r = this.innerRadius;

    for (let i = 0; i < posAttr.count; i++) {
      const ox = orig[i * 3];
      const oz = orig[i * 3 + 2];

      // Basis-Neigung durch Schwappen (lineare Neigung über den Radius)
      let y = this.sloshZ * ox - this.sloshX * oz;

      // Ripple-Wellen
      for (const ripple of this.ripples) {
        const dx = ox - ripple.x;
        const dz = oz - ripple.z;
        const dist = Math.hypot(dx, dz);
        const waveFront = ripple.age * ripple.speed;
        const waveWidth = 0.15;
        const envelope = Math.exp(-Math.pow((dist - waveFront) / waveWidth, 2));
        const decay = Math.exp(-ripple.age * 2.5);
        y += Math.sin((dist - waveFront) * 40) * ripple.amp * envelope * decay;
      }

      // Sanfte Eigenwellen für Lebendigkeit
      y += Math.sin(ox * 8 + time * 2.1) * Math.cos(oz * 8 + time * 1.7) * 0.003
         * Math.min(1, Math.hypot(this.sloshVelX, this.sloshVelZ) * 3);

      // Am Rand abschwächen damit die Milch nicht durch die Glaswand ragt
      const distFromCenter = Math.hypot(ox, oz);
      const edgeFade = 1 - THREE.MathUtils.smoothstep(distFromCenter, r * 0.85, r);
      y *= edgeFade;

      arr[i * 3 + 1] = y;
    }

    posAttr.needsUpdate = true;
    this.surfaceMesh.geometry.computeVertexNormals();
    this.surfaceMesh.position.y = this.surfaceBaseY;

    // Oberflächen-Mesh ausblenden wenn fast leer
    this.surfaceMesh.visible = this.currentFill > 0.02;
  }

  // ───────────────── Ausgießen ─────────────────
  _updatePouring(dt) {
    if (this.currentFill <= 0.01) return;

    const bottleUp = this.bottle.getUpVector(new THREE.Vector3());
    // Wie stark ist die Flasche geneigt? (1 = kopfüber, 0 = aufrecht)
    const tilt = 1 - bottleUp.y; // 0 aufrecht, 2 kopfüber

    // Ausgießen nur wenn Deckel offen und Flasche genug geneigt
    if (!this.bottle.capOpen || tilt < 0.5) {
      this.pourAccumulator = 0;
      return;
    }

    // Ausgießrate abhängig von Neigung
    const pourRate = THREE.MathUtils.clamp((tilt - 0.5) * 30, 0, 60); // Partikel/Sekunde
    this.pourAccumulator += pourRate * dt;

    const mouthPos = this.bottle.getMouthWorldPosition(new THREE.Vector3());
    const bodyVel = this.bottle.body.velocity;

    while (this.pourAccumulator >= 1) {
      this.pourAccumulator -= 1;
      const p = this.particles.find(p => !p.active);
      if (!p) break;

      p.active = true;
      p.pos.copy(mouthPos);
      // Startgeschwindigkeit: Flaschengeschwindigkeit + Ausgießrichtung
      const pourDir = bottleUp.clone().negate(); // nach unten aus der Öffnung
      p.vel.set(
        bodyVel.x + pourDir.x * 0.5 + (Math.random() - 0.5) * 0.2,
        bodyVel.y + pourDir.y * 0.5,
        bodyVel.z + pourDir.z * 0.5 + (Math.random() - 0.5) * 0.2
      );
      p.maxLife = 2.5;
      p.life = p.maxLife;
      p.size = 0.04 + Math.random() * 0.03;

      // Füllstand reduzieren
      this.currentFill = Math.max(0, this.currentFill - 0.0008);
    }

    this._updateMilkScale();
  }

  _updateParticles(dt) {
    const positions = this.pourParticles.geometry.attributes.position.array;
    const sizes = this.pourParticles.geometry.attributes.size.array;
    let count = 0;

    for (const p of this.particles) {
      if (!p.active) continue;

      p.life -= dt;
      if (p.life <= 0 || p.pos.y < -0.5) {
        p.active = false;
        continue;
      }

      // Schwerkraft
      p.vel.y -= GRAVITY * dt * 0.5; // etwas reduziert für ästhetik
      p.pos.x += p.vel.x * dt;
      p.pos.y += p.vel.y * dt;
      p.pos.z += p.vel.z * dt;

      // Am Boden auftreffen → spreizen und ausblenden
      if (p.pos.y < 0.02) {
        p.pos.y = 0.02;
        p.vel.y *= -0.1;
        p.vel.x *= 0.7;
        p.vel.z *= 0.7;
        p.life = Math.min(p.life, 0.3);
      }

      positions[count * 3] = p.pos.x;
      positions[count * 3 + 1] = p.pos.y;
      positions[count * 3 + 2] = p.pos.z;
      sizes[count] = p.size * Math.min(1, p.life * 3);
      count++;
    }

    this.pourParticles.geometry.setDrawRange(0, count);
    this.pourParticles.geometry.attributes.position.needsUpdate = true;
    this.pourParticles.geometry.attributes.size.needsUpdate = true;
  }

  // ───────────────── Haupt-Update ─────────────────
  update(dt, time) {
    if (this.bottle.broken) {
      this._updateParticles(dt);
      return;
    }
    this._updateSlosh(dt);
    this._updateSurfaceMesh(dt, time);
    this._updatePouring(dt);
    this._updateParticles(dt);
  }

  reset() {
    this.currentFill = this.fillRatio;
    this.sloshX = 0;
    this.sloshZ = 0;
    this.sloshVelX = 0;
    this.sloshVelZ = 0;
    this.ripples = [];
    this.lastBottleVel.set(0, 0, 0);
    this.bottleAccel.set(0, 0, 0);
    this.pourAccumulator = 0;
    for (const p of this.particles) p.active = false;
    this.milkMesh.visible = true;
    this.surfaceMesh.visible = true;
    this._updateMilkScale();
    this.surfaceMesh.position.y = this.surfaceBaseY;
  }
}

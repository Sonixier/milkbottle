import * as THREE from 'three';
import * as CANNON from 'cannon-es';

// ─── Flaschen-Dimensionen (in Szenen-Einheiten, 1 ≈ 10cm) ───
const BREAK_IMPACT_SPEED = 4.5;

export const BOTTLE = {
  bodyRadius: 0.42,
  bodyHeight: 1.3,
  shoulderHeight: 0.35,
  neckRadius: 0.17,
  neckHeight: 0.45,
  lipRadius: 0.21,
  lipHeight: 0.08,
  wallThickness: 0.03,
  get totalHeight() {
    return this.bodyHeight + this.shoulderHeight + this.neckHeight + this.lipHeight;
  },
  get mouthY() {
    return this.totalHeight;
  },
};

/**
 * Erzeugt das Lathe-Profil einer klassischen Milchflasche.
 * Geht außen hoch, über die Lippe und innen wieder runter (hohl).
 */
function createBottleProfile() {
  const B = BOTTLE;
  const pts = [];
  const w = B.wallThickness;

  // ── Außenwand: von unten nach oben ──
  pts.push(new THREE.Vector2(0.001, 0));                       // Boden-Mitte
  pts.push(new THREE.Vector2(B.bodyRadius - 0.08, 0));          // Boden außen
  pts.push(new THREE.Vector2(B.bodyRadius, 0.08));              // Boden-Rundung
  pts.push(new THREE.Vector2(B.bodyRadius, B.bodyHeight));      // Körper
  // Schulter (Kurve nach innen)
  const shoulderSteps = 8;
  for (let i = 1; i <= shoulderSteps; i++) {
    const t = i / shoulderSteps;
    const ease = t * t * (3 - 2 * t); // smoothstep
    const r = B.bodyRadius + (B.neckRadius - B.bodyRadius) * ease;
    const y = B.bodyHeight + B.shoulderHeight * t;
    pts.push(new THREE.Vector2(r, y));
  }
  // Hals
  pts.push(new THREE.Vector2(B.neckRadius, B.bodyHeight + B.shoulderHeight + B.neckHeight * 0.5));
  pts.push(new THREE.Vector2(B.neckRadius, B.bodyHeight + B.shoulderHeight + B.neckHeight));
  // Lippe (nach außen gewölbt)
  const lipBaseY = B.bodyHeight + B.shoulderHeight + B.neckHeight;
  pts.push(new THREE.Vector2(B.lipRadius, lipBaseY + B.lipHeight * 0.3));
  pts.push(new THREE.Vector2(B.lipRadius, lipBaseY + B.lipHeight * 0.8));
  pts.push(new THREE.Vector2(B.neckRadius + 0.01, lipBaseY + B.lipHeight));

  // ── Innenwand: von oben nach unten ──
  const innerNeckR = B.neckRadius - w;
  const innerBodyR = B.bodyRadius - w;
  pts.push(new THREE.Vector2(innerNeckR, lipBaseY + B.lipHeight - 0.02));
  pts.push(new THREE.Vector2(innerNeckR, lipBaseY));
  pts.push(new THREE.Vector2(innerNeckR, B.bodyHeight + B.shoulderHeight + B.neckHeight * 0.5));
  // Innere Schulter
  for (let i = shoulderSteps; i >= 1; i--) {
    const t = i / shoulderSteps;
    const ease = t * t * (3 - 2 * t);
    const r = innerBodyR + (innerNeckR - innerBodyR) * ease;
    const y = B.bodyHeight + B.shoulderHeight * t;
    pts.push(new THREE.Vector2(r, y));
  }
  pts.push(new THREE.Vector2(innerBodyR, B.bodyHeight));
  pts.push(new THREE.Vector2(innerBodyR, 0.08 + w));
  pts.push(new THREE.Vector2(innerBodyR - 0.06, w + 0.02));
  pts.push(new THREE.Vector2(0.001, w + 0.02));                 // Innenboden-Mitte

  return pts;
}

/**
 * Erzeugt das Profil der Milch im Inneren der Flasche (bis Füllhöhe).
 */
function createMilkProfile(fillRatio = 0.72) {
  const B = BOTTLE;
  const w = B.wallThickness + 0.005; // kleiner Spalt zur Glaswand
  const innerBodyR = B.bodyRadius - w;
  const innerNeckR = B.neckRadius - w;
  const innerBottomY = w + 0.02;
  const maxFillY = B.bodyHeight * fillRatio;

  const pts = [];
  pts.push(new THREE.Vector2(0.001, innerBottomY));
  pts.push(new THREE.Vector2(innerBodyR - 0.04, innerBottomY));
  pts.push(new THREE.Vector2(innerBodyR, innerBottomY + 0.06));
  pts.push(new THREE.Vector2(innerBodyR, maxFillY));
  pts.push(new THREE.Vector2(0.001, maxFillY));
  return { points: pts, surfaceY: maxFillY, radius: innerBodyR };
}

export class MilkBottle {
  constructor(scene, world, physicsMaterial) {
    this.scene = scene;
    this.world = world;
    this.group = new THREE.Group();
    this.capOpen = false;
    this.capAnimT = 0; // 0 = zu, 1 = offen
    this.broken = false;
    this.breakRequested = false;
    this.shards = [];
    this.shardGeometry = null;
    this.shardMaterial = null;
    this.centerOfMassY = 0;
    this.visualOffset = new THREE.Vector3();
    this.visualOffsetWorld = new THREE.Vector3();

    this._buildGlassMesh();
    this._buildCapMesh();
    this._buildPhysicsBody(physicsMaterial);

    scene.add(this.group);
  }

  // ───────────────────────── Glas-Mesh ─────────────────────────
  _buildGlassMesh() {
    const profile = createBottleProfile();
    const geo = new THREE.LatheGeometry(profile, 48);
    geo.computeVertexNormals();

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      metalness: 0,
      roughness: 0.08,
      transmission: 0.95,
      thickness: 0.5,
      ior: 1.5,
      transparent: true,
      opacity: 1,
      side: THREE.DoubleSide,
      envMapIntensity: 1.2,
      clearcoat: 1,
      clearcoatRoughness: 0.1,
      attenuationColor: new THREE.Color(0xcceeff),
      attenuationDistance: 2,
    });

    this.glassMesh = new THREE.Mesh(geo, glassMat);
    this.glassMesh.castShadow = true;
    this.glassMesh.receiveShadow = true;
    this.group.add(this.glassMesh);
  }

  // ───────────────────────── Deckel-Mesh ─────────────────────────
  _buildCapMesh() {
    const B = BOTTLE;
    this.capGroup = new THREE.Group();
    const capY = B.mouthY;

    // Kronkorken-artiger Deckel
    const capGeo = new THREE.CylinderGeometry(
      B.lipRadius + 0.03, B.lipRadius + 0.03, 0.12, 32, 1, false
    );
    const capMat = new THREE.MeshStandardMaterial({
      color: 0xd43a2f,
      metalness: 0.6,
      roughness: 0.35,
    });
    const cap = new THREE.Mesh(capGeo, capMat);
    cap.position.y = capY + 0.04;
    cap.castShadow = true;
    this.capGroup.add(cap);

    // Wellrand (Zacken) am Deckelrand
    const ridgeGeo = new THREE.TorusGeometry(B.lipRadius + 0.03, 0.015, 6, 32);
    const ridge = new THREE.Mesh(ridgeGeo, capMat);
    ridge.rotation.x = Math.PI / 2;
    ridge.position.y = capY - 0.01;
    this.capGroup.add(ridge);

    // Weißer Innenring (Dichtung)
    const sealGeo = new THREE.CylinderGeometry(B.neckRadius - 0.01, B.neckRadius - 0.01, 0.03, 24);
    const sealMat = new THREE.MeshStandardMaterial({ color: 0xf5f5f5, roughness: 0.9 });
    const seal = new THREE.Mesh(sealGeo, sealMat);
    seal.position.y = capY - 0.03;
    this.capGroup.add(seal);

    this.capRestY = 0;
    this.group.add(this.capGroup);
  }

  // ───────────────────────── Physik-Körper ─────────────────────────
  _buildPhysicsBody(physicsMaterial) {
    const B = BOTTLE;
    const body = new CANNON.Body({
      mass: 1.2, // kg (Flasche + Milch)
      material: physicsMaterial,
      linearDamping: 0.15,
      angularDamping: 0.25,
      allowSleep: true,
      sleepSpeedLimit: 0.08,
      sleepTimeLimit: 0.5,
    });

    const parts = [
      {
        shape: new CANNON.Cylinder(B.bodyRadius, B.bodyRadius, B.bodyHeight, 12),
        y: B.bodyHeight / 2,
        volume: Math.PI * B.bodyRadius ** 2 * B.bodyHeight,
      },
      {
        shape: new CANNON.Cylinder(B.neckRadius, B.bodyRadius, B.shoulderHeight, 12),
        y: B.bodyHeight + B.shoulderHeight / 2,
        volume: Math.PI * B.shoulderHeight / 3 * (
          B.neckRadius ** 2 + B.neckRadius * B.bodyRadius + B.bodyRadius ** 2
        ),
      },
      {
        shape: new CANNON.Cylinder(B.neckRadius, B.neckRadius, B.neckHeight + B.lipHeight, 10),
        y: B.bodyHeight + B.shoulderHeight + (B.neckHeight + B.lipHeight) / 2,
        volume: Math.PI * B.neckRadius ** 2 * (B.neckHeight + B.lipHeight),
      },
    ];
    const totalVolume = parts.reduce((sum, part) => sum + part.volume, 0);
    this.centerOfMassY = parts.reduce((sum, part) => sum + part.y * part.volume, 0) / totalVolume;
    this.visualOffset.set(0, -this.centerOfMassY, 0);

    for (const part of parts) {
      body.addShape(part.shape, new CANNON.Vec3(0, part.y - this.centerOfMassY, 0));
    }

    // Startposition: aufrecht auf dem Boden
    body.position.set(0, this.centerOfMassY + 0.01, 0);

    this.body = body;
    this.world.addBody(body);

    body.addEventListener('collide', (event) => {
      if (this.broken || !event.contact) return;
      const impact = Math.abs(event.contact.getImpactVelocityAlongNormal());
      if (impact >= BREAK_IMPACT_SPEED) this.breakRequested = true;
    });

    this.syncPhysicsPose();
  }

  _syncVisualTransform() {
    this.group.quaternion.copy(this.body.quaternion);
    this.visualOffsetWorld.copy(this.visualOffset).applyQuaternion(this.group.quaternion);
    this.group.position.copy(this.body.position).add(this.visualOffsetWorld);
  }

  syncPhysicsPose() {
    this.body.previousPosition.copy(this.body.position);
    this.body.previousQuaternion.copy(this.body.quaternion);
    this.body.interpolatedPosition.copy(this.body.position);
    this.body.interpolatedQuaternion.copy(this.body.quaternion);
    this.body.aabbNeedsUpdate = true;
    this.body.wakeUp();
    this._syncVisualTransform();
  }

  shatter() {
    if (this.broken) return;
    this.broken = true;
    this.breakRequested = false;
    this.body.collisionFilterMask = -1;
    this._syncVisualTransform();
    this.group.visible = false;
    this.world.removeBody(this.body);
    this._createShards();
  }

  _createShards() {
    const count = 18;
    this.shardGeometry = new THREE.TetrahedronGeometry(0.075, 0);
    this.shardMaterial = new THREE.MeshStandardMaterial({
      color: 0xcceeff,
      roughness: 0.08,
      metalness: 0.05,
      transparent: true,
      opacity: 0.68,
      side: THREE.DoubleSide,
      flatShading: true,
    });

    const baseVelocity = new THREE.Vector3(
      this.body.velocity.x,
      this.body.velocity.y,
      this.body.velocity.z
    );

    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const radius = BOTTLE.bodyRadius * (0.25 + Math.random() * 0.75);
      const localPosition = new THREE.Vector3(
        Math.cos(angle) * radius,
        Math.random() * BOTTLE.totalHeight,
        Math.sin(angle) * radius
      );
      const position = localPosition.clone()
        .applyQuaternion(this.group.quaternion)
        .add(this.group.position);
      const mesh = new THREE.Mesh(this.shardGeometry, this.shardMaterial);
      mesh.position.copy(position);
      mesh.quaternion.copy(this.group.quaternion);
      mesh.scale.set(
        0.45 + Math.random() * 1.1,
        0.35 + Math.random() * 1.4,
        0.45 + Math.random() * 1.1
      );
      mesh.castShadow = true;
      this.scene.add(mesh);

      const radial = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
      const velocity = baseVelocity.clone().multiplyScalar(0.18)
        .addScaledVector(radial, 0.8 + Math.random() * 2.2);
      velocity.y = Math.max(0.4, baseVelocity.y * 0.12) + Math.random() * 2.4;
      this.shards.push({
        mesh,
        velocity,
        angularVelocity: new THREE.Vector3(
          (Math.random() - 0.5) * 8,
          (Math.random() - 0.5) * 8,
          (Math.random() - 0.5) * 8
        ),
        resting: false,
      });
    }
  }

  _updateShards(dt) {
    for (const shard of this.shards) {
      if (shard.resting) continue;
      shard.velocity.y -= 9.81 * dt;
      shard.mesh.position.addScaledVector(shard.velocity, dt);
      shard.mesh.rotation.x += shard.angularVelocity.x * dt;
      shard.mesh.rotation.y += shard.angularVelocity.y * dt;
      shard.mesh.rotation.z += shard.angularVelocity.z * dt;

      if (shard.mesh.position.y <= 0.025) {
        shard.mesh.position.y = 0.025;
        if (Math.abs(shard.velocity.y) > 0.35) {
          shard.velocity.y *= -0.12;
        } else {
          shard.velocity.y = 0;
        }
        shard.velocity.x *= 0.68;
        shard.velocity.z *= 0.68;
        shard.angularVelocity.multiplyScalar(0.72);
        if (shard.velocity.lengthSq() < 0.002) {
          shard.velocity.set(0, 0, 0);
          shard.angularVelocity.set(0, 0, 0);
          shard.resting = true;
        }
      }

      const limit = 4.7;
      if (Math.abs(shard.mesh.position.x) > limit) {
        shard.mesh.position.x = THREE.MathUtils.clamp(shard.mesh.position.x, -limit, limit);
        shard.velocity.x *= -0.18;
      }
      if (Math.abs(shard.mesh.position.z) > limit) {
        shard.mesh.position.z = THREE.MathUtils.clamp(shard.mesh.position.z, -limit, limit);
        shard.velocity.z *= -0.18;
      }
    }
  }

  _clearShards() {
    for (const shard of this.shards) this.scene.remove(shard.mesh);
    this.shards.length = 0;
    if (this.shardGeometry) {
      this.shardGeometry.dispose();
      this.shardGeometry = null;
    }
    if (this.shardMaterial) {
      this.shardMaterial.dispose();
      this.shardMaterial = null;
    }
  }

  setDragging(dragging) {
    this.body.collisionFilterMask = dragging ? 0 : -1;
    this.body.wakeUp();
    if (dragging) this.body.angularVelocity.setZero();
  }

  // ───────────────────────── Deckel umschalten ─────────────────────────
  toggleCap() {
    this.capOpen = !this.capOpen;
    return this.capOpen;
  }

  setCap(open) {
    this.capOpen = open;
  }

  // ───────────────────────── Update ─────────────────────────
  update(dt) {
    let brokeNow = false;
    if (this.breakRequested && !this.broken) {
      this.shatter();
      brokeNow = true;
    }

    if (this.broken) {
      this._updateShards(dt);
      return brokeNow;
    }

    // Mesh an Physik-Körper koppeln
    this._syncVisualTransform();

    // Deckel-Animation
    const target = this.capOpen ? 1 : 0;
    this.capAnimT += (target - this.capAnimT) * Math.min(1, dt * 8);
    // Deckel hebt ab und kippt zur Seite wenn offen
    this.capGroup.position.y = this.capAnimT * 0.5;
    this.capGroup.position.x = this.capAnimT * 0.35;
    this.capGroup.rotation.z = this.capAnimT * 0.8;
    this.capGroup.visible = this.capAnimT < 0.98;
    return false;
  }

  /** Weltposition der Flaschenöffnung */
  getMouthWorldPosition(target = new THREE.Vector3()) {
    const local = new THREE.Vector3(0, BOTTLE.mouthY, 0);
    return this.group.localToWorld(local);
  }

  /** Lokale Y-Achse der Flasche in Weltkoordinaten (für Ausgieß-Richtung) */
  getUpVector(target = new THREE.Vector3()) {
    return target.set(0, 1, 0).applyQuaternion(this.group.quaternion);
  }

  reset() {
    this._clearShards();
    if (this.broken) this.world.addBody(this.body);
    this.broken = false;
    this.breakRequested = false;
    this.body.collisionFilterMask = -1;
    this.group.visible = true;
    this.body.position.set(0, this.centerOfMassY + 0.01, 0);
    this.body.quaternion.set(0, 0, 0, 1);
    this.body.velocity.setZero();
    this.body.angularVelocity.setZero();
    this.body.force.setZero();
    this.body.torque.setZero();
    this.setCap(false);
    this.capAnimT = 0;
    this.capGroup.position.set(0, 0, 0);
    this.capGroup.rotation.set(0, 0, 0);
    this.capGroup.visible = true;
    this.syncPhysicsPose();
  }
}

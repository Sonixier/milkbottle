import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as CANNON from 'cannon-es';
import { MilkBottle, BOTTLE } from './bottle.js';
import { MilkSimulation } from './milk.js';

// ───────────────────────── Renderer ─────────────────────────
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
document.body.appendChild(renderer.domElement);

// ───────────────────────── Scene ─────────────────────────
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a1a2e);
scene.fog = new THREE.Fog(0x1a1a2e, 8, 20);

// Environment für realistische Glas-Reflexionen
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

// ───────────────────────── Kamera ─────────────────────────
const camera = new THREE.PerspectiveCamera(
  45, window.innerWidth / window.innerHeight, 0.1, 100
);
camera.position.set(0, 2.2, 4.5);
camera.lookAt(0, 1.0, 0);

// ───────────────────────── Licht ─────────────────────────
const ambient = new THREE.AmbientLight(0xffffff, 0.4);
scene.add(ambient);

const keyLight = new THREE.DirectionalLight(0xfff4e6, 2.5);
keyLight.position.set(3, 6, 4);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(1024, 1024);
keyLight.shadow.camera.near = 1;
keyLight.shadow.camera.far = 15;
keyLight.shadow.camera.left = -4;
keyLight.shadow.camera.right = 4;
keyLight.shadow.camera.top = 4;
keyLight.shadow.camera.bottom = -4;
keyLight.shadow.bias = -0.0005;
scene.add(keyLight);

const rimLight = new THREE.DirectionalLight(0x88aaff, 0.8);
rimLight.position.set(-3, 3, -4);
scene.add(rimLight);

const fillLight = new THREE.PointLight(0xffe8d0, 0.5, 10);
fillLight.position.set(-2, 2, 3);
scene.add(fillLight);

// ───────────────────────── Boden ─────────────────────────
const groundGeo = new THREE.CircleGeometry(8, 48);
const groundMat = new THREE.MeshStandardMaterial({
  color: 0x2a2a3e,
  roughness: 0.6,
  metalness: 0.1,
});
const ground = new THREE.Mesh(groundGeo, groundMat);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

// Subtiles Grid für Tiefenwahrnehmung
const grid = new THREE.GridHelper(16, 32, 0x3a3a5e, 0x2a2a3e);
grid.position.y = 0.001;
grid.material.transparent = true;
grid.material.opacity = 0.4;
scene.add(grid);

// ───────────────────────── Physik-Welt ─────────────────────────
const world = new CANNON.World({
  gravity: new CANNON.Vec3(0, -9.81, 0),
});
world.broadphase = new CANNON.SAPBroadphase(world);
world.allowSleep = true;

// Materialien mit Reibung/Restitution
const bottlePhysMat = new CANNON.Material('bottle');
const groundPhysMat = new CANNON.Material('ground');

world.addContactMaterial(new CANNON.ContactMaterial(bottlePhysMat, groundPhysMat, {
  friction: 0.62,
  restitution: 0,
}));
world.defaultContactMaterial.friction = 0.55;
world.defaultContactMaterial.restitution = 0;

// Boden-Körper
const groundBody = new CANNON.Body({
  mass: 0,
  shape: new CANNON.Plane(),
  material: groundPhysMat,
});
groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
world.addBody(groundBody);

// Unsichtbare Wände damit die Flasche nicht aus dem Bild fällt
const wallMat = new CANNON.Material('wall');
const wallDistance = 5;
const walls = [
  { pos: [wallDistance, 0, 0], rot: [0, -Math.PI / 2, 0] },
  { pos: [-wallDistance, 0, 0], rot: [0, Math.PI / 2, 0] },
  { pos: [0, 0, wallDistance], rot: [0, Math.PI, 0] },
  { pos: [0, 0, -wallDistance], rot: [0, 0, 0] },
];
for (const w of walls) {
  const wallBody = new CANNON.Body({ mass: 0, shape: new CANNON.Plane(), material: wallMat });
  wallBody.position.set(...w.pos);
  wallBody.quaternion.setFromEuler(...w.rot);
  world.addBody(wallBody);
}

// ───────────────────────── Flasche + Milch ─────────────────────────
const bottle = new MilkBottle(scene, world, bottlePhysMat);
const milk = new MilkSimulation(scene, bottle);

// ───────────────────────── Touch-Steuerung ─────────────────────────
const raycaster = new THREE.Raycaster();
const touchNDC = new THREE.Vector2();
const dragPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
const dragTarget = new THREE.Vector3();
const dragOffset = new THREE.Vector3();
const tempVec = new THREE.Vector3();
const dragLimit = wallDistance - BOTTLE.bodyRadius - 0.2;

let isDragging = false;
let dragStartTime = 0;

function setTouchNDC(clientX, clientY) {
  touchNDC.x = (clientX / window.innerWidth) * 2 - 1;
  touchNDC.y = -(clientY / window.innerHeight) * 2 + 1;
}

/** projiziert Touch auf eine Ebene parallel zur Kamera durch die Flasche */
function screenToDragPlane(clientX, clientY, out) {
  setTouchNDC(clientX, clientY);
  raycaster.setFromCamera(touchNDC, camera);
  // Ebene durch die Flaschenposition, zur Kamera ausgerichtet
  const camDir = camera.getWorldDirection(tempVec);
  dragPlane.setFromNormalAndCoplanarPoint(camDir, bottle.group.position);
  return raycaster.ray.intersectPlane(dragPlane, out);
}

function onPointerDown(e) {
  if (bottle.broken) return;
  setTouchNDC(e.clientX, e.clientY);
  raycaster.setFromCamera(touchNDC, camera);
  const hits = raycaster.intersectObject(bottle.glassMesh, false);

  if (hits.length > 0) {
    isDragging = true;
    dragStartTime = performance.now();
    bottle.setDragging(true);
    // Offset zwischen Touchpunkt und Flaschenzentrum merken
    screenToDragPlane(e.clientX, e.clientY, dragTarget);
    dragOffset.copy(bottle.group.position).sub(dragTarget);
    dragOffset.y = 0; // nur horizontale Offset
    dragTarget.copy(bottle.group.position);
    hideHint();
    renderer.domElement.setPointerCapture(e.pointerId);
  }
}

function onPointerMove(e) {
  if (!isDragging) return;
  screenToDragPlane(e.clientX, e.clientY, dragTarget);
  dragTarget.add(dragOffset);
}

function onPointerUp(e) {
  if (!isDragging) return;
  isDragging = false;
  bottle.setDragging(false);
  const heldTime = performance.now() - dragStartTime;
  // Kurzes Tippen = leichter Impuls (Anstupsen)
  if (heldTime < 200) {
    const impulse = new CANNON.Vec3(
      (Math.random() - 0.5) * 2,
      1.5,
      (Math.random() - 0.5) * 2
    );
    bottle.body.applyImpulse(impulse);
  }
}

renderer.domElement.addEventListener('pointerdown', onPointerDown);
renderer.domElement.addEventListener('pointermove', onPointerMove);
renderer.domElement.addEventListener('pointerup', onPointerUp);
renderer.domElement.addEventListener('pointercancel', onPointerUp);

// ───────────────────────── Drag-Physik ─────────────────────────
function updateDragPhysics(dt) {
  if (!isDragging || bottle.broken) return;

  const body = bottle.body;
  const currentPos = bottle.group.position;

  // Federkraft zum Zielpunkt (sorgfältig gedämpft für realistisches Gefühl)
  const springK = 120;
  const damperC = 14;

  const targetX = THREE.MathUtils.clamp(dragTarget.x, -dragLimit, dragLimit);
  const targetZ = THREE.MathUtils.clamp(dragTarget.z, -dragLimit, dragLimit);
  const dx = targetX - currentPos.x;
  const dz = targetZ - currentPos.z;
  // Y-Ziel: Flasche schwebt während des Ziehens leicht über dem Boden
  const targetY = Math.max(dragTarget.y, 0.5);
  const dy = targetY - currentPos.y;

  const fx = dx * springK - body.velocity.x * damperC;
  const fy = dy * springK - body.velocity.y * damperC;
  const fz = dz * springK - body.velocity.z * damperC;

  body.applyForce(new CANNON.Vec3(fx, fy, fz));

  // Angular damping während des Ziehens damit sie nicht wild rotiert
  body.angularVelocity.scale(0.95, body.angularVelocity);
}

// ───────────────────────── UI ─────────────────────────
const btnCap = document.getElementById('btn-cap');
const btnDrop = document.getElementById('btn-drop');
const btnReset = document.getElementById('btn-reset');
const hint = document.getElementById('hint');

let hintHidden = false;
function hideHint() {
  if (hintHidden) return;
  hintHidden = true;
  hint.classList.add('hidden');
}
setTimeout(hideHint, 6000);

function updateCapButton() {
  const open = bottle.capOpen;
  btnCap.querySelector('.btn-icon').textContent = open ? '🔓' : '🔒';
  btnCap.querySelector('.btn-label').textContent = open ? 'Schließen' : 'Öffnen';
  btnCap.classList.toggle('active', open);
  btnCap.disabled = bottle.broken;
}

function resetSimulation() {
  isDragging = false;
  bottle.reset();
  milk.reset();
  updateCapButton();
}

btnCap.addEventListener('click', () => {
  if (bottle.broken) return;
  bottle.toggleCap();
  updateCapButton();
  hideHint();
});

btnDrop.addEventListener('click', () => {
  if (bottle.broken) resetSimulation();
  isDragging = false;
  bottle.setDragging(false);
  // Flasche in die Luft heben und fallen lassen
  bottle.body.position.set(
    (Math.random() - 0.5) * 2,
    3.5 + bottle.centerOfMassY,
    (Math.random() - 0.5) * 2
  );
  bottle.body.quaternion.setFromEuler(
    (Math.random() - 0.5) * 0.5,
    Math.random() * Math.PI * 2,
    (Math.random() - 0.5) * 0.5
  );
  bottle.body.velocity.setZero();
  bottle.body.angularVelocity.set(
    (Math.random() - 0.5) * 3,
    (Math.random() - 0.5) * 2,
    (Math.random() - 0.5) * 3
  );
  bottle.syncPhysicsPose();
  hideHint();
});

btnReset.addEventListener('click', () => {
  resetSimulation();
  hideHint();
});

// ───────────────────────── Resize ─────────────────────────
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ───────────────────────── Game Loop ─────────────────────────
const clock = new THREE.Clock();
let elapsed = 0;
const FIXED_DT = 1 / 120;

function animate() {
  requestAnimationFrame(animate);

  const dt = Math.min(clock.getDelta(), 0.05); // Cap bei 50ms
  elapsed += dt;

  updateDragPhysics(dt);

  // Physik mit fester Schrittweite für Stabilität
  world.step(FIXED_DT, dt, 4);

  const brokeNow = bottle.update(dt);
  if (brokeNow) {
    isDragging = false;
    milk.splash();
    updateCapButton();
  }
  milk.update(dt, elapsed);

  // Kamera folgt der Flasche sanft (nur leicht, damit Drag natürlich bleibt)
  const targetCamY = 2.2 + Math.max(0, bottle.group.position.y - 1) * 0.3;
  camera.position.y += (targetCamY - camera.position.y) * dt * 2;
  camera.lookAt(0, Math.max(0.8, bottle.group.position.y * 0.5), 0);

  renderer.render(scene, camera);
}

// Loading-Screen ausblenden wenn alles bereit
document.getElementById('loading').classList.add('hidden');
animate();

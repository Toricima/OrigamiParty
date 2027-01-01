import * as THREE from 'three';
import { EMPTY_INPUT, type ControllerState } from '../../../shared/protocol';
import type { MiniGameResult, PlayerState } from '../../../shared/types';
import {
  animateVillagerRig,
  createTurnipMesh,
  createVillagerMesh,
} from '../three/models';
import { applyOrigamiStyle } from '../three/origami';
import type {
  MiniGameContext,
  MiniGameHudSnapshot,
  MiniGameInstance,
} from './types';

type VillagerRig = ReturnType<typeof createVillagerMesh>;

const DURATION_SEC = 28;
const INNER_RADIUS = 3.25;
const OUTER_RADIUS = 8.45;
const HEDGE_RADIUS = 9.25;

const RUNNER_SPEED = 6.5;
const RUNNER_RADIUS = 0.56;
const HOP_DURATION = 0.44;
const HOP_PEAK_Y = 1.85;
const HOP_COOLDOWN = 0.68;
const HOP_CLEAR_Y = 0.72;
const INVULN_DURATION = 1.0;

const TURRET_TURN_SPEED = 7.4;
const SINGLE_COOLDOWN = 0.45;
const SPREAD_COOLDOWN = 2.4;
const SINGLE_SPEED = 12.2;
const SPREAD_SPEED = 11.1;
const TURNIP_HIT_RADIUS = 1.02;

interface TurnipShot {
  mesh: THREE.Group;
  shadowMesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  age: number;
  rollAxis: THREE.Vector3;
  speed: number;
  isSpread: boolean;
  hoppedBy: Set<number>;
}

interface Particle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

interface RunnerState {
  seatIndex: number;
  player: PlayerState;
  rig: VillagerRig;
  root: THREE.Object3D;
  ringMesh: THREE.Mesh;
  shieldMesh: THREE.Mesh;
  heartsGroup: THREE.Group;
  heartMeshes: [THREE.Mesh, THREE.Mesh];
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  facing: number;
  hearts: number;
  eliminated: boolean;
  survivalTime: number;
  hopTimer: number;
  hopCooldown: number;
  invulnTimer: number;
  knockVx: number;
  knockVz: number;
  knockTimer: number;
  prevA: boolean;
  aiOrbitDir: number;
  aiPreferredRadius: number;
  aiDecisionTimer: number;
  aiSteerX: number;
  aiSteerZ: number;
  aiDodgeSide: number;
  aiDodgeLockTimer: number;
}

function getRigRoot(rig: unknown): THREE.Object3D {
  if (rig instanceof THREE.Object3D) return rig;
  if (rig && typeof rig === 'object') {
    const rec = rig as Record<string, unknown>;
    if (rec.group instanceof THREE.Object3D) return rec.group;
    if (rec.root instanceof THREE.Object3D) return rec.root;
    if (rec.mesh instanceof THREE.Object3D) return rec.mesh;
  }
  return new THREE.Group();
}

function resolve1v3Teams(groups: readonly (readonly number[])[] | undefined): [number, number[]] {
  if (groups && groups.length >= 2) {
    const soloCandidate = groups[0]?.[0];
    const trioCandidates = (groups[1] ?? []).filter(
      (s) => Number.isInteger(s) && s >= 0 && s <= 3 && s !== soloCandidate
    );
    const uniqueTrio = Array.from(new Set(trioCandidates));
    if (
      typeof soloCandidate === 'number' &&
      Number.isInteger(soloCandidate) &&
      soloCandidate >= 0 &&
      soloCandidate <= 3 &&
      uniqueTrio.length === 3
    ) {
      return [soloCandidate, uniqueTrio];
    }
  }
  return [0, [1, 2, 3]];
}

function shortestAngleDiff(current: number, target: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function createHeartMesh(): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.18);
  shape.bezierCurveTo(0.24, 0.0, 0.26, 0.26, 0.0, 0.14);
  shape.bezierCurveTo(-0.26, 0.26, -0.24, 0.0, 0, -0.18);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.09,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.025,
    bevelSegments: 1,
    curveSegments: 6,
  });
  geo.center();
  const mat = new THREE.MeshStandardMaterial({
    color: '#ff4d6d',
    emissive: '#ff1f4c',
    emissiveIntensity: 0.25,
    roughness: 0.35,
  });
  const mesh = new THREE.Mesh(geo, mat);
  applyOrigamiStyle(mesh, { creaseOpacity: 0.36, thresholdAngle: 22 });
  return mesh;
}

function buildTownHallPlaza(scene: THREE.Scene): void {
  const plazaGroup = new THREE.Group();
  scene.add(plazaGroup);

  // Lush grass outside hedges
  const grass = new THREE.Mesh(
    new THREE.CircleGeometry(34, 16),
    new THREE.MeshStandardMaterial({ color: '#63c65e', roughness: 0.95 })
  );
  grass.rotation.x = -Math.PI / 2;
  grass.position.y = -0.06;
  grass.receiveShadow = true;
  plazaGroup.add(grass);

  // Main cobblestone plaza disc
  const plazaBase = new THREE.Mesh(
    new THREE.CylinderGeometry(HEDGE_RADIUS - 0.15, HEDGE_RADIUS, 0.14, 16),
    new THREE.MeshStandardMaterial({ color: '#dfd6c7', roughness: 0.9 })
  );
  plazaBase.position.y = -0.07;
  plazaBase.receiveShadow = true;
  plazaGroup.add(plazaBase);

  // Concentric decorative cobblestone rings
  const ringMatA = new THREE.MeshStandardMaterial({ color: '#cbbda8', roughness: 0.92 });
  const ringMatB = new THREE.MeshStandardMaterial({ color: '#e9e1d2', roughness: 0.9 });

  const outerTrackRing = new THREE.Mesh(new THREE.RingGeometry(5.3, 6.2, 16), ringMatA);
  outerTrackRing.rotation.x = -Math.PI / 2;
  outerTrackRing.position.y = 0.008;
  outerTrackRing.receiveShadow = true;
  plazaGroup.add(outerTrackRing);

  const innerBorderRing = new THREE.Mesh(
    new THREE.RingGeometry(INNER_RADIUS - 0.35, INNER_RADIUS + 0.08, 8),
    new THREE.MeshStandardMaterial({ color: '#b5a48e', roughness: 0.92 })
  );
  innerBorderRing.rotation.x = -Math.PI / 2;
  innerBorderRing.position.y = 0.01;
  innerBorderRing.receiveShadow = true;
  plazaGroup.add(innerBorderRing);

  // Individual radial cobblestone blocks for cozy handcrafted texture
  const stoneGeo = new THREE.BoxGeometry(0.95, 0.03, 0.62);
  const stoneCount = 24;
  for (let i = 0; i < stoneCount; i++) {
    const a = (i / stoneCount) * Math.PI * 2;
    const stone = new THREE.Mesh(stoneGeo, i % 2 === 0 ? ringMatA : ringMatB);
    stone.position.set(Math.cos(a) * 7.45, 0.012, Math.sin(a) * 7.45);
    stone.rotation.y = -a;
    stone.receiveShadow = true;
    plazaGroup.add(stone);
  }
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + 0.1;
    const stone = new THREE.Mesh(stoneGeo, i % 2 === 0 ? ringMatB : ringMatA);
    stone.position.set(Math.cos(a) * 4.35, 0.012, Math.sin(a) * 4.35);
    stone.rotation.y = -a;
    stone.receiveShadow = true;
    plazaGroup.add(stone);
  }

  // Stone curb around the central turret platform
  const pedestalBase = new THREE.Mesh(
    new THREE.CylinderGeometry(2.55, 2.78, 0.72, 8),
    new THREE.MeshStandardMaterial({ color: '#b9aea0', roughness: 0.85 })
  );
  pedestalBase.position.y = 0.36;
  pedestalBase.castShadow = true;
  pedestalBase.receiveShadow = true;
  plazaGroup.add(pedestalBase);

  const pedestalTrim = new THREE.Mesh(
    new THREE.TorusGeometry(2.55, 0.12, 6, 8),
    new THREE.MeshStandardMaterial({ color: '#f2c94c', roughness: 0.42, metalness: 0.35 })
  );
  pedestalTrim.rotation.x = Math.PI / 2;
  pedestalTrim.position.y = 0.72;
  plazaGroup.add(pedestalTrim);

  // Surrounding circular manicured origami hedges + flowers + lamp posts
  const hedgeMatA = new THREE.MeshStandardMaterial({ color: '#2f9e44', roughness: 0.85 });
  const hedgeMatB = new THREE.MeshStandardMaterial({ color: '#37b24d', roughness: 0.82 });
  const hedgeGeo = new THREE.DodecahedronGeometry(1.18, 0);
  const flowerColors = ['#ff85a1', '#ffd43b', '#74c0fc', '#ffffff'];
  const flowerGeo = new THREE.OctahedronGeometry(0.14, 0);

  const hedgeCount = 28;
  for (let i = 0; i < hedgeCount; i++) {
    const a = (i / hedgeCount) * Math.PI * 2;
    const hx = Math.cos(a) * HEDGE_RADIUS;
    const hz = Math.sin(a) * HEDGE_RADIUS;
    const hedge = new THREE.Mesh(hedgeGeo, i % 2 === 0 ? hedgeMatA : hedgeMatB);
    hedge.position.set(hx, 0.82, hz);
    hedge.scale.set(1.15, 0.95 + (i % 3) * 0.08, 1.05);
    hedge.castShadow = true;
    hedge.receiveShadow = true;
    plazaGroup.add(hedge);

    // Little decorative blossom on every second hedge
    if (i % 2 === 0) {
      const blossom = new THREE.Mesh(
        flowerGeo,
        new THREE.MeshStandardMaterial({
          color: flowerColors[i % flowerColors.length],
          roughness: 0.5,
        })
      );
      blossom.position.set(
        Math.cos(a) * (HEDGE_RADIUS - 0.75),
        1.22,
        Math.sin(a) * (HEDGE_RADIUS - 0.75)
      );
      plazaGroup.add(blossom);
    }
  }

  // 6 cozy Town Hall plaza lampposts around the outer perimeter
  const poleMat = new THREE.MeshStandardMaterial({ color: '#3c4856', roughness: 0.55, metalness: 0.45 });
  const globeMat = new THREE.MeshStandardMaterial({
    color: '#fff3bf',
    emissive: '#ffd43b',
    emissiveIntensity: 0.65,
    roughness: 0.3,
  });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const lx = Math.cos(a) * (HEDGE_RADIUS + 0.85);
    const lz = Math.sin(a) * (HEDGE_RADIUS + 0.85);
    const lamp = new THREE.Group();
    lamp.position.set(lx, 0, lz);

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 3.3, 6), poleMat);
    pole.position.y = 1.65;
    pole.castShadow = true;
    lamp.add(pole);

    const lantern = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), globeMat);
    lantern.position.y = 3.45;
    lamp.add(lantern);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.24, 6), poleMat);
    cap.position.y = 3.74;
    lamp.add(cap);

    plazaGroup.add(lamp);
  }

  applyOrigamiStyle(plazaGroup, { creaseOpacity: 0.36, thresholdAngle: 22 });
}

interface CannonRig {
  yawGroup: THREE.Group;
  barrelRecoilGroup: THREE.Group;
  spreadRing: THREE.Mesh;
  aimLine: THREE.Mesh;
  seatAnchor: THREE.Group;
}

function buildTurnipCannon(): CannonRig {
  const yawGroup = new THREE.Group();
  yawGroup.position.set(0, 0.72, 0);

  const woodMat = new THREE.MeshStandardMaterial({ color: '#8d5524', roughness: 0.8 });
  const darkWoodMat = new THREE.MeshStandardMaterial({ color: '#5c3616', roughness: 0.85 });
  const brassMat = new THREE.MeshStandardMaterial({
    color: '#f2c94c',
    roughness: 0.35,
    metalness: 0.55,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: '#4b5563',
    roughness: 0.45,
    metalness: 0.55,
  });

  // Rotating wooden origami turntable platform
  const turntable = new THREE.Mesh(new THREE.CylinderGeometry(2.05, 2.15, 0.28, 8), woodMat);
  turntable.position.y = 0.14;
  turntable.castShadow = true;
  turntable.receiveShadow = true;
  yawGroup.add(turntable);

  // Side cheek brackets holding barrel
  for (const sx of [-0.88, 0.88]) {
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.05, 1.7), darkWoodMat);
    cheek.position.set(sx, 0.72, 0.1);
    cheek.castShadow = true;
    yawGroup.add(cheek);
  }

  // Recoil barrel assembly (points along +Z in local space so rotation.y = atan2(dx, dz) aims right!)
  const barrelRecoilGroup = new THREE.Group();
  barrelRecoilGroup.position.set(0, 1.08, 0.2);
  yawGroup.add(barrelRecoilGroup);

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.88, 2.65, 8), woodMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.z = 0.85;
  barrel.castShadow = true;
  barrelRecoilGroup.add(barrel);

  // Flared iron muzzle ring
  const muzzle = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.14, 6, 8), ironMat);
  muzzle.position.z = 2.15;
  barrelRecoilGroup.add(muzzle);

  // Decorative dark bore hole
  const bore = new THREE.Mesh(
    new THREE.CircleGeometry(0.56, 8),
    new THREE.MeshBasicMaterial({ color: '#1b1d24' })
  );
  bore.position.z = 2.19;
  barrelRecoilGroup.add(bore);

  // Brass reinforcement bands
  for (const bz of [0.1, 1.05]) {
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.79 - bz * 0.06, 0.08, 6, 8), brassMat);
    hoop.position.z = bz;
    barrelRecoilGroup.add(hoop);
  }

  // Glowing golden charge ring indicating 3-way Spread Burst readiness
  const spreadRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.74, 0.07, 5, 8),
    new THREE.MeshBasicMaterial({ color: '#ffe066', transparent: true, opacity: 0.9 })
  );
  spreadRing.position.z = 1.68;
  spreadRing.userData.__origamiStyled = true;
  barrelRecoilGroup.add(spreadRing);

  // Breech knob at back (compact so it never clips the gunner during recoil)
  const breech = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), brassMat);
  breech.position.z = -0.48;
  barrelRecoilGroup.add(breech);

  // Ground aiming telegraph stripe (readable on TV for both operator and runners — no wireframe!)
  const aimLine = new THREE.Mesh(
    new THREE.PlaneGeometry(0.42, 5.2),
    new THREE.MeshBasicMaterial({
      color: '#ffe066',
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  aimLine.rotation.x = -Math.PI / 2;
  aimLine.position.set(0, -0.68, 5.1);
  aimLine.userData.__origamiStyled = true;
  yawGroup.add(aimLine);

  // Raised wooden gunner's deck behind the breech so the operator stands cleanly without clipping!
  const gunnerDeck = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.36, 0.95), darkWoodMat);
  gunnerDeck.position.set(0, 0.42, -1.52);
  gunnerDeck.castShadow = true;
  gunnerDeck.receiveShadow = true;
  yawGroup.add(gunnerDeck);

  // Tiny brass back railing behind the gunner
  const railBar = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.08, 0.08), brassMat);
  railBar.position.set(0, 1.02, -1.92);
  yawGroup.add(railBar);
  for (const sx of [-0.58, 0.58]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.46, 6), brassMat);
    post.position.set(sx, 0.8, -1.92);
    yawGroup.add(post);
  }

  applyOrigamiStyle(yawGroup, { creaseOpacity: 0.36, thresholdAngle: 22 });

  // Operator perch cleanly on the raised rear gunner deck (zero overlap with barrel or recoil!)
  const seatAnchor = new THREE.Group();
  seatAnchor.position.set(0, 0.62, -1.52);
  yawGroup.add(seatAnchor);

  return {
    yawGroup,
    barrelRecoilGroup,
    spreadRing,
    aimLine,
    seatAnchor,
  };
}

export function createTurnipTurretTrouble(ctx: MiniGameContext): MiniGameInstance {
  const scene = new THREE.Scene();
  // Matching Origami New Year's Eve twilight sky with bright warm plaza illumination!
  scene.background = new THREE.Color('#1c2c5a');
  scene.fog = new THREE.Fog('#22356b', 30, 62);

  const camera = new THREE.PerspectiveCamera(44, 16 / 9, 0.1, 120);
  const baseCamPos = new THREE.Vector3(0, 16.4, 14.0);
  const camLookAt = new THREE.Vector3(0, 0.35, -0.35);
  camera.position.copy(baseCamPos);
  camera.lookAt(camLookAt);

  // Bright festive twilight lighting so runners & turnips pop crisply on TV
  const hemi = new THREE.HemisphereLight('#ffeec2', '#4c7a6b', 1.08);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight('#fff2cc', 1.3);
  sun.position.set(8, 19, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 45;
  sun.shadow.camera.left = -13;
  sun.shadow.camera.right = 13;
  sun.shadow.camera.top = 13;
  sun.shadow.camera.bottom = -13;
  scene.add(sun);

  const rimLight = new THREE.DirectionalLight('#8ec5ff', 0.45);
  rimLight.position.set(-10, 12, -10);
  scene.add(rimLight);

  buildTownHallPlaza(scene);

  const cannon = buildTurnipCannon();
  scene.add(cannon.yawGroup);

  // Resolve 1v3 seats
  const [soloSeat, trioSeats] = resolve1v3Teams(ctx.teams?.groups);
  const playerBySeat = new Map<number, PlayerState>();
  ctx.players.forEach((p, idx) => {
    playerBySeat.set(p.seatIndex ?? idx, p);
  });

  // Solo turret operator perched cleanly on the rear gunner deck
  const soloPlayer = playerBySeat.get(soloSeat) ?? ctx.players[soloSeat] ?? ctx.players[0];
  const soloRig = createVillagerMesh(soloPlayer.villagerId);
  const soloRoot = getRigRoot(soloRig);
  soloRoot.position.set(0, 0, 0);
  cannon.seatAnchor.add(soloRoot);

  // 3 Trio runners around the cobblestone plaza ring
  const runners: RunnerState[] = [];

  trioSeats.forEach((seat, idx) => {
    const player = playerBySeat.get(seat) ?? ctx.players[seat] ?? ctx.players[0];
    const startAngle = (idx / 3) * Math.PI * 2 + Math.PI / 6;
    const startR = 6.2;
    const startX = Math.cos(startAngle) * startR;
    const startZ = Math.sin(startAngle) * startR;

    const rig = createVillagerMesh(player.villagerId);
    const root = getRigRoot(rig);
    root.position.set(startX, 0, startZ);
    root.rotation.y = startAngle + Math.PI / 2;
    scene.add(root);

    // Runner color ground ring
    const ringMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.52, 0.78, 8),
      new THREE.MeshBasicMaterial({
        color: player.color || '#60a5fa',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.88,
      })
    );
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.set(startX, 0.035, startZ);
    scene.add(ringMesh);

    // Translucent invulnerability bubble
    const shieldMesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.95, 0),
      new THREE.MeshBasicMaterial({
        color: '#93c5fd',
        transparent: true,
        opacity: 0.34,
        wireframe: false,
      })
    );
    shieldMesh.position.set(0, 0.9, 0);
    shieldMesh.visible = false;
    root.add(shieldMesh);

    // 2 Floating 3D hearts in world space (decoupled from character rotation/squash!)
    const heartsGroup = new THREE.Group();
    heartsGroup.position.set(startX, 2.35, startZ);
    const heartA = createHeartMesh();
    heartA.position.set(-0.28, 0, 0);
    const heartB = createHeartMesh();
    heartB.position.set(0.28, 0, 0);
    heartsGroup.add(heartA);
    heartsGroup.add(heartB);
    scene.add(heartsGroup);

    const runner: RunnerState = {
      seatIndex: seat,
      player,
      rig,
      root,
      ringMesh,
      shieldMesh,
      heartsGroup,
      heartMeshes: [heartA, heartB],
      x: startX,
      y: 0,
      z: startZ,
      vx: 0,
      vz: 0,
      facing: startAngle + Math.PI / 2,
      hearts: 2,
      eliminated: false,
      survivalTime: 0,
      hopTimer: 0,
      hopCooldown: 0,
      invulnTimer: 0,
      knockVx: 0,
      knockVz: 0,
      knockTimer: 0,
      prevA: false,
      aiOrbitDir: idx % 2 === 0 ? 1 : -1,
      aiPreferredRadius: 5.4 + idx * 0.75,
      aiDecisionTimer: 1.0 + idx * 0.5,
      aiSteerX: -Math.sin(startAngle) * (idx % 2 === 0 ? 1 : -1),
      aiSteerZ: Math.cos(startAngle) * (idx % 2 === 0 ? 1 : -1),
      aiDodgeSide: idx % 2 === 0 ? 1 : -1,
      aiDodgeLockTimer: 0,
    };
    runners.push(runner);
  });

  // Dynamic state
  const turnips: TurnipShot[] = [];
  const particles: Particle[] = [];
  const particleGeo = new THREE.OctahedronGeometry(0.13, 0);
  const shadowGeo = new THREE.CircleGeometry(0.68, 8);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: '#1b2030',
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  });
  const particleMats = new Map<string, THREE.MeshBasicMaterial>();

  function disposeTurnipMesh(root: THREE.Object3D): void {
    root.traverse((obj) => {
      if (obj instanceof THREE.LineSegments) {
        obj.geometry.dispose();
        return;
      }
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!(m instanceof THREE.LineBasicMaterial)) {
            m.dispose();
          }
        }
      }
    });
  }

  function getParticleMat(color: string): THREE.MeshBasicMaterial {
    let mat = particleMats.get(color);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({ color });
      particleMats.set(color, mat);
    }
    return mat;
  }

  let turretAngle = Math.PI / 4;
  let singleCooldown = 0.55;
  let spreadCooldown = 1.2;
  let barrelRecoil = 0;
  let soloCelebrateTimer = 0;
  let totalHits = 0;

  let timeLeft = DURATION_SEC;
  let elapsed = 0;
  let endingDelay = -1;
  let finished = false;
  let disposed = false;
  let cameraShake = 0;
  let finalTenAnnounced = false;
  let lastCountdownSec = 4;

  let bannerText = '1v3! Dodge the Turnip Launcher Cannon!';
  let bannerTimer = 2.6;

  function setBanner(text: string, duration = 1.9): void {
    bannerText = text;
    bannerTimer = duration;
  }

  function spawnParticles(
    x: number,
    y: number,
    z: number,
    color: string,
    count: number,
    speed = 4.5
  ): void {
    const mat = getParticleMat(color);
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(particleGeo, mat);
      mesh.position.set(x, y, z);
      scene.add(mesh);
      const a = Math.random() * Math.PI * 2;
      const spd = speed * (0.45 + Math.random() * 0.8);
      particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 2.0 + Math.random() * 3.6,
        vz: Math.sin(a) * spd,
        life: 0.4 + Math.random() * 0.25,
        maxLife: 0.62,
      });
    }
  }

  function fireTurnip(angle: number, speed: number, isSpread: boolean): void {
    const dirX = Math.sin(angle);
    const dirZ = Math.cos(angle);
    // Spawn directly at the actual cannon muzzle tip (y = 1.72) and arc smoothly down onto the cobblestones!
    const muzzleDist = 2.45;
    const spawnX = dirX * muzzleDist;
    const spawnZ = dirZ * muzzleDist;

    const mesh = createTurnipMesh(isSpread ? 'gold' : 'white');
    mesh.scale.setScalar(isSpread ? 1.22 : 1.35);
    mesh.position.set(spawnX, 1.68, spawnZ);
    scene.add(mesh);

    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.rotation.x = -Math.PI / 2;
    shadowMesh.position.set(spawnX, 0.03, spawnZ);
    scene.add(shadowMesh);

    const rollAxis = new THREE.Vector3(dirZ, 0, -dirX).normalize();

    turnips.push({
      mesh,
      shadowMesh,
      x: spawnX,
      y: 1.68,
      z: spawnZ,
      vx: dirX * speed,
      vz: dirZ * speed,
      age: 0,
      rollAxis,
      speed,
      isSpread,
      hoppedBy: new Set<number>(),
    });

    spawnParticles(spawnX, 1.72, spawnZ, isSpread ? '#ffe066' : '#fff8e7', 7, 4.0);
  }

  function fireSingle(): void {
    singleCooldown = SINGLE_COOLDOWN;
    barrelRecoil = 0.55;
    fireTurnip(turretAngle, SINGLE_SPEED, false);
    ctx.onHaptic(soloSeat, 'tap');
    ctx.audio.playCannon(false);
  }

  function fireSpread(): void {
    spreadCooldown = SPREAD_COOLDOWN;
    singleCooldown = Math.max(singleCooldown, 0.45);
    barrelRecoil = 0.92;
    cameraShake = Math.max(cameraShake, 0.22);
    const offsets = [-0.34, 0, 0.34];
    for (const off of offsets) {
      fireTurnip(turretAngle + off, SPREAD_SPEED, true);
    }
    ctx.onHaptic(soloSeat, 'bonk');
    ctx.audio.playCannon(true);
  }

  function computeAiTurretInput(): ControllerState {
    const active = runners.filter((r) => !r.eliminated);
    if (active.length === 0) return EMPTY_INPUT;

    // Prefer nearest vulnerable runner
    let target = active[0];
    let bestScore = Infinity;
    for (const r of active) {
      const dist = Math.hypot(r.x, r.z);
      const score = dist + (r.invulnTimer > 0.25 ? 4.5 : 0);
      if (score < bestScore) {
        bestScore = score;
        target = r;
      }
    }

    const dist = Math.hypot(target.x, target.z);
    const tof = dist / SINGLE_SPEED;
    // Lead shot gently with tiny natural wobble so human runners can out-juke
    const wobble = Math.sin(elapsed * 3.1) * 0.12;
    const predX = target.x + target.vx * tof * 0.72;
    const predZ = target.z + target.vz * tof * 0.72;
    const desiredAngle = Math.atan2(predX, predZ) + wobble;

    const dx = Math.sin(desiredAngle);
    const dy = Math.cos(desiredAngle);
    const angleErr = Math.abs(shortestAngleDiff(turretAngle, desiredAngle));

    const wantSpread = spreadCooldown <= 0 && angleErr < 0.28;
    const wantSingle = !wantSpread && singleCooldown <= 0 && angleErr < 0.22;

    return {
      dx,
      dy,
      a: wantSingle,
      b: wantSpread,
      x: false,
      y: false,
    };
  }

  function computeAiRunnerInput(r: RunnerState, dt: number): ControllerState {
    if (r.eliminated) return EMPTY_INPUT;

    r.aiDecisionTimer -= dt;
    r.aiDodgeLockTimer = Math.max(0, r.aiDodgeLockTimer - dt);
    if (r.aiDecisionTimer <= 0) {
      r.aiDecisionTimer = 1.8 + Math.random() * 1.6;
      if (Math.random() < 0.35) {
        r.aiOrbitDir *= -1;
      }
      r.aiPreferredRadius = 5.0 + Math.random() * 2.5;
    }

    const radius = Math.hypot(r.x, r.z) || 1;
    const radX = r.x / radius;
    const radZ = r.z / radius;
    // Smooth orbital cruise around the cobblestone plaza
    const tanX = -radZ * r.aiOrbitDir;
    const tanZ = radX * r.aiOrbitDir;

    const radialErr = r.aiPreferredRadius - radius;
    let targetX = tanX + radX * THREE.MathUtils.clamp(radialErr * 0.45, -0.55, 0.55);
    let targetZ = tanZ + radZ * THREE.MathUtils.clamp(radialErr * 0.45, -0.55, 0.55);

    let wantHop = false;

    // Pick only the single most immediate threatening turnip & COMMIT to one dodge side (no jitter!)
    let nearestThreat: { dirX: number; dirZ: number; lateral: number; tti: number } | null = null;
    for (const shot of turnips) {
      const toRunnerX = r.x - shot.x;
      const toRunnerZ = r.z - shot.z;
      const vLen = shot.speed || 1;
      const dirX = shot.vx / vLen;
      const dirZ = shot.vz / vLen;

      const forwardProj = toRunnerX * dirX + toRunnerZ * dirZ;
      if (forwardProj < 0.1 || forwardProj > 5.5) continue;

      const lateral = toRunnerX * -dirZ + toRunnerZ * dirX;
      if (Math.abs(lateral) < 1.35) {
        const tti = forwardProj / vLen;
        if (!nearestThreat || tti < nearestThreat.tti) {
          nearestThreat = { dirX, dirZ, lateral, tti };
        }
      }
    }

    if (nearestThreat) {
      if (
        nearestThreat.tti > 0.05 &&
        nearestThreat.tti < 0.26 &&
        r.hopCooldown <= 0 &&
        r.hopTimer <= 0
      ) {
        wantHop = true;
      }
      if (r.aiDodgeLockTimer <= 0) {
        r.aiDodgeSide = nearestThreat.lateral >= 0 ? 1 : -1;
        r.aiDodgeLockTimer = 0.6;
      }
      targetX += -nearestThreat.dirZ * r.aiDodgeSide * 1.45;
      targetZ += nearestThreat.dirX * r.aiDodgeSide * 1.45;
    }

    const tLen = Math.hypot(targetX, targetZ);
    if (tLen > 0.05) {
      targetX /= tLen;
      targetZ /= tLen;
    }

    // Smooth steering filter so AI runners glide gracefully instead of twitching/spasming!
    const steerBlend = 1 - Math.exp(-7.5 * dt);
    r.aiSteerX = THREE.MathUtils.lerp(r.aiSteerX, targetX, steerBlend);
    r.aiSteerZ = THREE.MathUtils.lerp(r.aiSteerZ, targetZ, steerBlend);
    const sLen = Math.hypot(r.aiSteerX, r.aiSteerZ);
    const outX = sLen > 0.1 ? r.aiSteerX / sLen : targetX;
    const outZ = sLen > 0.1 ? r.aiSteerZ / sLen : targetZ;

    return {
      dx: outX,
      dy: outZ,
      a: wantHop,
      b: false,
      x: false,
      y: false,
    };
  }

  function buildHudSnapshot(): MiniGameHudSnapshot {
    const scores: [string, string, string, string] = ['', '', '', ''];
    const knockouts = runners.filter((r) => r.eliminated).length;
    scores[soloSeat] = `🎯 ${knockouts}/3 KO`;
    for (const r of runners) {
      if (r.eliminated) {
        scores[r.seatIndex] = '💫 OUT';
      } else if (r.hearts >= 2) {
        scores[r.seatIndex] = '❤️❤️';
      } else {
        scores[r.seatIndex] = '❤️🤍';
      }
    }
    return {
      timeLeft: Math.max(0, timeLeft),
      seatScores: scores,
      banner: bannerTimer > 0 ? bannerText : undefined,
    };
  }

  const instance: MiniGameInstance = {
    id: 'turnip_turret_trouble',
    scene,
    camera,

    resize(w, h) {
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    },

    update(rawDt, inputs) {
      const dt = Math.min(Math.max(rawDt, 0), 0.05);
      if (finished || disposed) {
        return buildHudSnapshot();
      }

      elapsed += dt;
      if (bannerTimer > 0) {
        bannerTimer = Math.max(0, bannerTimer - dt);
      }

      // Brief celebratory end beat before switching to results
      if (endingDelay >= 0) {
        endingDelay -= dt;
        camera.position.copy(baseCamPos);
        camera.lookAt(camLookAt);
        animateVillagerRig(soloRig, dt, false, runners.every((r) => r.eliminated));
        for (const r of runners) {
          animateVillagerRig(r.rig, dt, false, !r.eliminated);
        }
        if (endingDelay <= 0) {
          finished = true;
        }
        return buildHudSnapshot();
      }

      timeLeft = Math.max(0, timeLeft - dt);
      if (!finalTenAnnounced && timeLeft <= 10) {
        finalTenAnnounced = true;
        setBanner('🔥 FINAL 10 SECONDS! KEEP DODGING!', 2.0);
      }
      const secLeft = Math.ceil(timeLeft);
      if (secLeft <= 3 && secLeft >= 1 && secLeft < lastCountdownSec) {
        lastCountdownSec = secLeft;
        ctx.audio.playCountdown(false);
      }

      // --- 1. Update Solo Turret Operator ---
      const soloInput: ControllerState =
        soloPlayer.mode === 'ai'
          ? computeAiTurretInput()
          : (inputs[soloSeat] ?? EMPTY_INPUT);

      singleCooldown = Math.max(0, singleCooldown - dt);
      spreadCooldown = Math.max(0, spreadCooldown - dt);
      soloCelebrateTimer = Math.max(0, soloCelebrateTimer - dt);

      const aimMag = Math.hypot(soloInput.dx, soloInput.dy);
      let turretTurning = false;
      if (aimMag > 0.14) {
        const targetAngle = Math.atan2(soloInput.dx, soloInput.dy);
        const diff = shortestAngleDiff(turretAngle, targetAngle);
        const maxStep = TURRET_TURN_SPEED * dt;
        if (Math.abs(diff) <= maxStep) {
          turretAngle = targetAngle;
        } else {
          turretAngle += Math.sign(diff) * maxStep;
          turretTurning = true;
        }
      }

      if (soloInput.b && spreadCooldown <= 0) {
        fireSpread();
      } else if (soloInput.a && singleCooldown <= 0) {
        fireSingle();
      }

      barrelRecoil = Math.max(0, barrelRecoil - dt * 3.4);
      cannon.yawGroup.rotation.y = turretAngle;
      cannon.barrelRecoilGroup.position.z = 0.2 - barrelRecoil * 0.28;
      const spreadReady = spreadCooldown <= 0;
      cannon.spreadRing.visible = spreadReady;
      if (spreadReady) {
        const s = 1 + Math.sin(elapsed * 8) * 0.08;
        cannon.spreadRing.scale.setScalar(s);
      }
      animateVillagerRig(soloRig, dt, turretTurning, soloCelebrateTimer > 0);

      // --- 2. Update 3 Trio Runners ---
      for (const r of runners) {
        if (r.eliminated) {
          // Sit calmly on the outer sidelines facing the action (no weird spinning!)
          r.root.rotation.y = Math.atan2(-r.x, -r.z);
          animateVillagerRig(r.rig, dt, false, false);
          continue;
        }

        r.survivalTime += dt;
        r.invulnTimer = Math.max(0, r.invulnTimer - dt);
        r.hopCooldown = Math.max(0, r.hopCooldown - dt);

        const input: ControllerState =
          r.player.mode === 'ai'
            ? computeAiRunnerInput(r, dt)
            : (inputs[r.seatIndex] ?? EMPTY_INPUT);

        const aPressed = input.a && !r.prevA;
        r.prevA = input.a;

        // Trigger Dodge Hop (A)
        if (aPressed && r.hopTimer <= 0 && r.hopCooldown <= 0 && r.knockTimer <= 0) {
          r.hopTimer = HOP_DURATION;
          r.hopCooldown = HOP_DURATION + HOP_COOLDOWN * 0.35;
          ctx.onHaptic(r.seatIndex, 'tap');
          ctx.audio.playHop();
          spawnParticles(r.x, 0.15, r.z, '#ffffff', 5, 2.5);
        }

        let moving = false;
        if (r.knockTimer > 0) {
          r.knockTimer = Math.max(0, r.knockTimer - dt);
          r.x += r.knockVx * dt;
          r.z += r.knockVz * dt;
          r.knockVx *= Math.pow(0.05, dt);
          r.knockVz *= Math.pow(0.05, dt);
          r.vx = r.knockVx;
          r.vz = r.knockVz;
        } else {
          let inX = input.dx;
          let inZ = input.dy;
          const mag = Math.hypot(inX, inZ);
          if (mag > 1) {
            inX /= mag;
            inZ /= mag;
          }
          const speedBoost = r.hopTimer > 0 ? 1.1 : 1.0;
          const targetVx = mag > 0.08 ? inX * RUNNER_SPEED * speedBoost : 0;
          const targetVz = mag > 0.08 ? inZ * RUNNER_SPEED * speedBoost : 0;
          const accel = 1 - Math.exp(-16 * dt);
          r.vx = THREE.MathUtils.lerp(r.vx, targetVx, accel);
          r.vz = THREE.MathUtils.lerp(r.vz, targetVz, accel);
          r.x += r.vx * dt;
          r.z += r.vz * dt;

          const spd = Math.hypot(r.vx, r.vz);
          if (spd > 0.7) {
            const targetFacing = Math.atan2(r.vx, r.vz);
            r.facing += shortestAngleDiff(r.facing, targetFacing) * (1 - Math.exp(-10 * dt));
            moving = true;
          }
        }

        // Hop arc height
        if (r.hopTimer > 0) {
          r.hopTimer = Math.max(0, r.hopTimer - dt);
          const p = 1 - r.hopTimer / HOP_DURATION;
          r.y = 4 * HOP_PEAK_Y * p * (1 - p);
          const stretch = 1 + Math.sin(p * Math.PI) * 0.16;
          r.root.scale.set(1 / Math.sqrt(stretch), stretch, 1 / Math.sqrt(stretch));
        } else {
          r.y = r.knockTimer > 0 ? Math.sin((r.knockTimer / 0.35) * Math.PI) * 0.45 : 0;
          r.root.scale.set(1, 1, 1);
        }

        animateVillagerRig(r.rig, dt, moving && r.y < 0.15, false);
      }

      // Gentle runner-to-runner separation BEFORE clamping & syncing transforms (zero teleport popping!)
      for (let i = 0; i < runners.length; i++) {
        for (let j = i + 1; j < runners.length; j++) {
          const a = runners[i];
          const b = runners[j];
          if (a.eliminated || b.eliminated) continue;
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const dist = Math.hypot(dx, dz);
          const minSep = RUNNER_RADIUS * 1.9;
          if (dist < minSep && dist > 0.0001) {
            const push = (minSep - dist) * Math.min(0.45, dt * 12);
            a.x -= (dx / dist) * push;
            a.z -= (dz / dist) * push;
            b.x += (dx / dist) * push;
            b.z += (dz / dist) * push;
          }
        }
      }

      // Final ring clamp + crisp visual sync (hearts & shield never flicker off!)
      for (const r of runners) {
        if (r.eliminated) continue;
        const distFromCenter = Math.hypot(r.x, r.z);
        if (distFromCenter < INNER_RADIUS + RUNNER_RADIUS) {
          const nx = distFromCenter > 0.001 ? r.x / distFromCenter : 1;
          const nz = distFromCenter > 0.001 ? r.z / distFromCenter : 0;
          r.x = nx * (INNER_RADIUS + RUNNER_RADIUS);
          r.z = nz * (INNER_RADIUS + RUNNER_RADIUS);
        } else if (distFromCenter > OUTER_RADIUS - RUNNER_RADIUS) {
          const nx = r.x / distFromCenter;
          const nz = r.z / distFromCenter;
          r.x = nx * (OUTER_RADIUS - RUNNER_RADIUS);
          r.z = nz * (OUTER_RADIUS - RUNNER_RADIUS);
        }

        r.root.position.set(r.x, r.y, r.z);
        r.root.rotation.y = r.facing;
        r.root.visible = true;

        r.ringMesh.position.set(r.x, 0.035, r.z);
        const ringShrink = 1 - Math.min(0.35, r.y * 0.16);
        r.ringMesh.scale.setScalar(ringShrink);

        r.shieldMesh.visible = r.invulnTimer > 0;
        if (r.shieldMesh.visible) {
          r.shieldMesh.rotation.y += 4.5 * dt;
          const mat = r.shieldMesh.material as THREE.MeshBasicMaterial;
          mat.opacity = 0.22 + Math.abs(Math.sin(elapsed * 16)) * 0.28;
        }

        r.heartsGroup.position.set(r.x, r.y + 2.35, r.z);
        r.heartsGroup.lookAt(camera.position);
        const pulse = 1 + Math.sin(elapsed * (r.hearts === 1 ? 10 : 4.5) + r.seatIndex) * 0.12;
        r.heartMeshes[0].visible = r.hearts >= 1;
        r.heartMeshes[1].visible = r.hearts >= 2;
        r.heartMeshes[0].scale.setScalar(pulse);
        r.heartMeshes[1].scale.setScalar(pulse);
        r.heartMeshes[0].position.x = r.hearts === 1 ? 0 : -0.28;
      }

      // --- 3. Update Rolling Turnips & Collisions ---
      for (let i = turnips.length - 1; i >= 0; i--) {
        const shot = turnips[i];
        shot.age += dt;
        shot.x += shot.vx * dt;
        shot.z += shot.vz * dt;
        // Smooth launch drop from cannon muzzle (1.68) down to cobblestone roll height (0.56)
        const dropT = Math.min(1, shot.age / 0.16);
        shot.y = THREE.MathUtils.lerp(1.68, 0.56, dropT * dropT);
        shot.mesh.position.set(shot.x, shot.y, shot.z);
        shot.mesh.rotateOnWorldAxis(shot.rollAxis, shot.speed * dt * 1.45);
        shot.shadowMesh.position.set(shot.x, 0.03, shot.z);
        shot.shadowMesh.scale.setScalar(0.75 + dropT * 0.3);

        let destroyed = false;

        // Hit outer hedge?
        if (Math.hypot(shot.x, shot.z) >= HEDGE_RADIUS - 0.65) {
          spawnParticles(shot.x, 0.7, shot.z, shot.isSpread ? '#ffe066' : '#f1f5f9', 6, 3.6);
          destroyed = true;
        }

        // Check runner hits / clean dodge hops
        if (!destroyed) {
          for (const r of runners) {
            if (r.eliminated) continue;
            const d = Math.hypot(r.x - shot.x, r.z - shot.z);
            if (d < TURNIP_HIT_RADIUS) {
              if (r.y >= HOP_CLEAR_Y) {
                // Cleanly hopped over the rolling turnip!
                if (!shot.hoppedBy.has(r.seatIndex)) {
                  shot.hoppedBy.add(r.seatIndex);
                  spawnParticles(r.x, r.y * 0.5, r.z, '#74c0fc', 4, 2.5);
                  ctx.onHaptic(r.seatIndex, 'tap');
                }
              } else if (r.invulnTimer <= 0) {
                // BONK!
                destroyed = true;
                totalHits++;
                soloCelebrateTimer = 0.75;
                r.hearts = Math.max(0, r.hearts - 1);
                r.hopTimer = 0;
                r.invulnTimer = INVULN_DURATION;
                r.knockTimer = 0.35;
                const dirLen = shot.speed || 1;
                r.knockVx = (shot.vx / dirLen) * 9.5;
                r.knockVz = (shot.vz / dirLen) * 9.5;

                cameraShake = Math.max(cameraShake, 0.32);
                ctx.onHaptic(r.seatIndex, 'bonk');
                ctx.onHaptic(soloSeat, 'tap');
                ctx.audio.playBonk();
                spawnParticles(r.x, 1.15, r.z, '#ff6b6b', 11, 5.2);

                if (r.hearts <= 0) {
                  r.eliminated = true;
                  r.heartsGroup.visible = false;
                  r.shieldMesh.visible = false;
                  r.ringMesh.visible = false;
                  r.root.visible = true;
                  // Place knocked-out villager comically on the outer grass sidelines (clear of hedge radius)
                  const outAngle = Math.atan2(r.z, r.x);
                  r.x = Math.cos(outAngle) * (HEDGE_RADIUS + 2.05);
                  r.z = Math.sin(outAngle) * (HEDGE_RADIUS + 2.05);
                  r.root.position.set(r.x, 0, r.z);
                  r.root.scale.set(0.88, 0.88, 0.88);
                  setBanner(`💥 ${r.player.name} BONKED OUT!`, 1.7);
                } else {
                  setBanner(`🥬 ${r.player.name} down to 1 Heart!`, 1.3);
                }
                break;
              }
            }
          }
        }

        if (destroyed) {
          scene.remove(shot.mesh);
          scene.remove(shot.shadowMesh);
          disposeTurnipMesh(shot.mesh);
          turnips.splice(i, 1);
        }
      }

      // --- 4. Update Particles ---
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life -= dt;
        p.vy -= 11 * dt;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        p.mesh.scale.setScalar(Math.max(0.01, p.life / p.maxLife));
        if (p.life <= 0) {
          scene.remove(p.mesh);
          particles.splice(i, 1);
        }
      }

      // Camera shake
      if (cameraShake > 0) {
        cameraShake = Math.max(0, cameraShake - dt * 1.5);
        camera.position.set(
          baseCamPos.x + (Math.random() - 0.5) * cameraShake,
          baseCamPos.y + (Math.random() - 0.5) * cameraShake * 0.6,
          baseCamPos.z
        );
      } else {
        camera.position.copy(baseCamPos);
      }
      camera.lookAt(camLookAt);

      // --- 5. Check Win / End Conditions ---
      const survivors = runners.filter((r) => !r.eliminated).length;
      if (survivors === 0) {
        endingDelay = 0.85;
        setBanner(`🎯 ALL RUNNERS BONKED! ${soloPlayer.name} WINS!`, 3.0);
        ctx.onHaptic(soloSeat, 'win');
        ctx.audio.playCountdown(true);
      } else if (timeLeft <= 0) {
        endingDelay = 0.85;
        setBanner(`🏃 TIME'S UP! TRIO SURVIVES (${survivors}/3)!`, 3.0);
        for (const s of trioSeats) {
          ctx.onHaptic(s, 'win');
        }
        ctx.audio.playCountdown(true);
      }

      return buildHudSnapshot();
    },

    isFinished() {
      return finished;
    },

    getResult(): MiniGameResult {
      const coinRewards: [number, number, number, number] = [2, 2, 2, 2];
      const survivors = runners.filter((r) => !r.eliminated);
      const trioSorted = [...runners]
        .sort((a, b) => {
          if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
          if (b.hearts !== a.hearts) return b.hearts - a.hearts;
          return b.survivalTime - a.survivalTime;
        })
        .map((r) => r.seatIndex);

      if (survivors.length === 0) {
        // Solo wins!
        coinRewards[soloSeat] = 10;
        for (const s of trioSeats) coinRewards[s] = 2;
        return {
          miniGameId: 'turnip_turret_trouble',
          category: '1v3',
          placements: [soloSeat, ...trioSorted],
          coinRewards,
          headline: `${soloPlayer.name} bonked all 3 runners with the Turnip Cannon!`,
          winners: [soloSeat],
        };
      }

      // Trio wins!
      coinRewards[soloSeat] = 2;
      for (const s of trioSeats) coinRewards[s] = 10;
      return {
        miniGameId: 'turnip_turret_trouble',
        category: '1v3',
        placements: [...trioSorted, soloSeat],
        coinRewards,
        headline: `The Trio survived the Turnip Cannon (${survivors.length}/3 standing, ${totalHits} hits)!`,
        winners: [...trioSeats],
      };
    },

    dispose() {
      if (disposed) return;
      disposed = true;

      const geometries = new Set<THREE.BufferGeometry>();
      const materials = new Set<THREE.Material>();

      scene.traverse((obj) => {
        if (obj instanceof THREE.LineSegments) {
          if (obj.geometry && obj.geometry instanceof THREE.BufferGeometry) {
            geometries.add(obj.geometry);
          }
          // Preserve globally cached LineBasicMaterial from applyOrigamiStyle
          return;
        }
        const meshLike = obj as THREE.Mesh;
        if (meshLike.geometry && meshLike.geometry instanceof THREE.BufferGeometry) {
          geometries.add(meshLike.geometry);
        }
        if (meshLike.material) {
          if (Array.isArray(meshLike.material)) {
            for (const m of meshLike.material) {
              if (!(m instanceof THREE.LineBasicMaterial)) {
                materials.add(m);
              }
            }
          } else if (!(meshLike.material instanceof THREE.LineBasicMaterial)) {
            materials.add(meshLike.material);
          }
        }
      });

      geometries.add(particleGeo);
      geometries.add(shadowGeo);
      materials.add(shadowMat);
      for (const m of particleMats.values()) materials.add(m);
      particleMats.clear();

      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      scene.clear();
    },
  };

  return instance;
}

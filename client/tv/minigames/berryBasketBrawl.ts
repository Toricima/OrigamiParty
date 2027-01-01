import * as THREE from 'three';
import { EMPTY_INPUT, type ControllerState } from '../../../shared/protocol';
import type { MiniGameResult, PlayerState } from '../../../shared/types';
import {
  animateVillagerRig,
  createBerryMesh,
  createVillagerMesh,
} from '../three/models';
import { applyOrigamiStyle } from '../three/origami';
import type {
  MiniGameContext,
  MiniGameHudSnapshot,
  MiniGameInstance,
} from './types';

type VillagerRig = ReturnType<typeof createVillagerMesh>;
type TeamId = 'blue' | 'red';

const DURATION_SEC = 32;
const ARENA_HALF_X = 9.0;
const ARENA_HALF_Z = 5.6;

const WAGON_X = 7.45;
const WAGON_DROP_RADIUS = 2.35;
const WAGON_TOSS_RADIUS = 3.55;

const PLAYER_BASE_SPEED = 6.7;
const PLAYER_RADIUS = 0.62;
const MAX_CARRY = 2;

const DASH_COOLDOWN = 1.0;
const DASH_DURATION = 0.22;
const DASH_SPEED = 14.5;
const BUMP_RADIUS = 1.38;
const STUN_DURATION = 0.52;
const INVULN_DURATION = 0.9;

const PICKUP_AUTO_RADIUS = 1.15;
const PICKUP_BUTTON_RADIUS = 1.75;
const MAX_LOOSE_BERRIES = 12;

const BLUE_HEX = '#3b82f6';
const BLUE_PASTEL = '#7cc4ff';
const RED_HEX = '#ef4444';
const RED_PASTEL = '#ff8596';

interface BushNode {
  group: THREE.Group;
  x: number;
  z: number;
  radius: number;
  bounceTimer: number;
}

interface LooseBerry {
  id: number;
  mesh: THREE.Group;
  halo: THREE.Mesh | null;
  value: 1 | 3;
  isGolden: boolean;
  color: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  age: number;
  lockoutSeat: number;
  lockoutTimer: number;
}

interface FlyingBerry {
  mesh: THREE.Group;
  startX: number;
  startY: number;
  startZ: number;
  endX: number;
  endY: number;
  endZ: number;
  progress: number;
  duration: number;
  team: TeamId;
  color: string;
  isGolden: boolean;
}

interface Particle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  spin: number;
}

interface CarriedBerry {
  mesh: THREE.Group;
  value: 1 | 3;
  isGolden: boolean;
  color: string;
}

interface RunnerActor {
  seatIndex: number;
  player: PlayerState;
  team: TeamId;
  rig: VillagerRig;
  root: THREE.Object3D;
  ringMesh: THREE.Mesh;
  dashReadyRing: THREE.Mesh;
  dizzyGroup: THREE.Group;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  facing: number;
  carried: CarriedBerry[];
  depositedPoints: number;
  dashCooldown: number;
  dashTimer: number;
  dashDirX: number;
  dashDirZ: number;
  stunTimer: number;
  invulnTimer: number;
  prevA: boolean;
  prevB: boolean;
  aiWanderAngle: number;
  aiWanderTimer: number;
}

interface WagonRig {
  group: THREE.Group;
  flagGroup: THREE.Group;
  dropRing: THREE.Mesh;
  bedBerryAnchor: THREE.Group;
  x: number;
  z: number;
  bounceTimer: number;
  visualBerries: number;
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

function playSfx(audio: unknown, ...methodNames: string[]): void {
  if (!audio || typeof audio !== 'object') return;
  const record = audio as Record<string, unknown>;
  for (const name of methodNames) {
    const fn = record[name];
    if (typeof fn === 'function') {
      try {
        (fn as () => void).call(audio);
      } catch {
        // Ignore sound errors if audio context is locked
      }
      return;
    }
  }
}

function resolve2v2Teams(groups: readonly (readonly number[])[] | undefined): [number[], number[]] {
  if (groups && groups.length >= 2) {
    const g0 = groups[0].filter((s) => Number.isInteger(s) && s >= 0 && s <= 3);
    const g1 = groups[1].filter((s) => Number.isInteger(s) && s >= 0 && s <= 3);
    const unique = new Set([...g0, ...g1]);
    if (g0.length === 2 && g1.length === 2 && unique.size === 4) {
      return [[...g0], [...g1]];
    }
  }
  return [
    [0, 1],
    [2, 3],
  ];
}

function lerpAngle(current: number, target: number, alpha: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}

function buildWagon(team: TeamId, x: number, z: number): WagonRig {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  const teamColor = team === 'blue' ? BLUE_HEX : RED_HEX;
  const pastelColor = team === 'blue' ? BLUE_PASTEL : RED_PASTEL;
  const facingSign = team === 'blue' ? 1 : -1;

  const woodMat = new THREE.MeshStandardMaterial({ color: '#9c6644', roughness: 0.85 });
  const darkWoodMat = new THREE.MeshStandardMaterial({ color: '#6b4226', roughness: 0.9 });
  const trimMat = new THREE.MeshStandardMaterial({ color: teamColor, roughness: 0.55 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: '#4a2e1b', roughness: 0.85 });
  const hubMat = new THREE.MeshStandardMaterial({ color: '#f3d37a', roughness: 0.45, metalness: 0.3 });

  // Bed base
  const base = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.32, 3.0), woodMat);
  base.position.y = 0.62;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  // Side walls
  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.82, 3.0), woodMat);
  leftWall.position.set(-1.08, 1.08, 0);
  leftWall.castShadow = true;
  group.add(leftWall);

  const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.82, 3.0), woodMat);
  rightWall.position.set(1.08, 1.08, 0);
  rightWall.castShadow = true;
  group.add(rightWall);

  const frontWall = new THREE.Mesh(new THREE.BoxGeometry(2.32, 0.82, 0.18), trimMat);
  frontWall.position.set(0, 1.08, 1.44);
  frontWall.castShadow = true;
  group.add(frontWall);

  const backWall = new THREE.Mesh(new THREE.BoxGeometry(2.32, 0.82, 0.18), trimMat);
  backWall.position.set(0, 1.08, -1.44);
  backWall.castShadow = true;
  group.add(backWall);

  // Team colored rail strips
  const railGeo = new THREE.BoxGeometry(0.22, 0.22, 3.12);
  const railL = new THREE.Mesh(railGeo, trimMat);
  railL.position.set(-1.08, 1.52, 0);
  group.add(railL);
  const railR = new THREE.Mesh(railGeo, trimMat);
  railR.position.set(1.08, 1.52, 0);
  group.add(railR);

  // Corner posts
  const postGeo = new THREE.BoxGeometry(0.2, 1.05, 0.2);
  for (const px of [-1.06, 1.06]) {
    for (const pz of [-1.42, 1.42]) {
      const post = new THREE.Mesh(postGeo, darkWoodMat);
      post.position.set(px, 1.1, pz);
      group.add(post);
    }
  }

  // 4 wooden origami wheels
  const wheelGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.22, 8);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.26, 6);
  hubGeo.rotateZ(Math.PI / 2);
  for (const wx of [-1.22, 1.22]) {
    for (const wz of [-0.95, 0.95]) {
      const wheel = new THREE.Mesh(wheelGeo, wheelMat);
      wheel.position.set(wx, 0.46, wz);
      wheel.castShadow = true;
      group.add(wheel);

      const hub = new THREE.Mesh(hubGeo, hubMat);
      hub.position.set(wx, 0.46, wz);
      group.add(hub);
    }
  }

  // Hitch tongue facing center slightly
  const tongue = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.12, 0.14), darkWoodMat);
  tongue.position.set(facingSign * 1.45, 0.52, 0);
  group.add(tongue);

  // Team pennant flag
  const flagGroup = new THREE.Group();
  flagGroup.position.set(-facingSign * 1.02, 1.55, -1.35);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.8, 6), darkWoodMat);
  pole.position.y = 0.9;
  flagGroup.add(pole);

  const pennantShape = new THREE.Shape();
  pennantShape.moveTo(0, 0);
  pennantShape.lineTo(1.05, 0.24);
  pennantShape.lineTo(0, 0.52);
  pennantShape.closePath();
  const pennant = new THREE.Mesh(
    new THREE.ShapeGeometry(pennantShape),
    new THREE.MeshStandardMaterial({
      color: teamColor,
      side: THREE.DoubleSide,
      roughness: 0.45,
    })
  );
  pennant.position.set(0, 1.25, 0);
  if (facingSign < 0) {
    pennant.rotation.y = Math.PI;
  }
  flagGroup.add(pennant);
  group.add(flagGroup);

  applyOrigamiStyle(group, { creaseOpacity: 0.36, thresholdAngle: 22 });

  // Drop zone ring on grass around wagon
  const dropRing = new THREE.Mesh(
    new THREE.RingGeometry(WAGON_DROP_RADIUS - 0.24, WAGON_DROP_RADIUS, 8),
    new THREE.MeshBasicMaterial({
      color: pastelColor,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
    })
  );
  dropRing.rotation.x = -Math.PI / 2;
  dropRing.position.y = 0.04;
  group.add(dropRing);

  const bedBerryAnchor = new THREE.Group();
  bedBerryAnchor.position.set(0, 0.92, 0);
  group.add(bedBerryAnchor);

  return {
    group,
    flagGroup,
    dropRing,
    bedBerryAnchor,
    x,
    z,
    bounceTimer: 0,
    visualBerries: 0,
  };
}

function buildBerryBush(x: number, z: number): BushNode {
  const group = new THREE.Group();
  group.position.set(x, 0, z);

  const foliageMain = new THREE.MeshStandardMaterial({ color: '#2f9e44', roughness: 0.8 });
  const foliageLight = new THREE.MeshStandardMaterial({ color: '#40c057', roughness: 0.78 });
  const berryDecoRed = new THREE.MeshStandardMaterial({ color: '#ff4d6d', roughness: 0.4 });
  const berryDecoPurple = new THREE.MeshStandardMaterial({ color: '#b197fc', roughness: 0.4 });

  const puffs: Array<[number, number, number, number, boolean]> = [
    [0, 0.62, 0, 0.76, false],
    [-0.5, 0.5, 0.32, 0.52, true],
    [0.52, 0.48, 0.28, 0.5, true],
    [0.05, 0.52, -0.5, 0.54, false],
    [-0.36, 0.82, -0.2, 0.44, true],
    [0.34, 0.86, 0.16, 0.42, false],
  ];

  for (const [px, py, pz, rad, isLight] of puffs) {
    const puff = new THREE.Mesh(
      new THREE.DodecahedronGeometry(rad, 0),
      isLight ? foliageLight : foliageMain
    );
    puff.position.set(px, py, pz);
    puff.castShadow = true;
    puff.receiveShadow = true;
    group.add(puff);
  }

  // Little decorative origami berries nestled in leaves
  const decoGeo = new THREE.OctahedronGeometry(0.11, 0);
  const decoOffsets: Array<[number, number, number]> = [
    [0.58, 0.62, 0.48],
    [-0.56, 0.68, 0.42],
    [0.12, 1.05, 0.36],
    [-0.25, 0.92, -0.45],
    [0.45, 0.76, -0.32],
  ];
  decoOffsets.forEach(([bx, by, bz], idx) => {
    const b = new THREE.Mesh(decoGeo, idx % 2 === 0 ? berryDecoRed : berryDecoPurple);
    b.position.set(bx, by, bz);
    group.add(b);
  });

  applyOrigamiStyle(group, { creaseOpacity: 0.36, thresholdAngle: 22 });

  // Ground shadow circle
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1.05, 8),
    new THREE.MeshBasicMaterial({ color: '#2b6b33', transparent: true, opacity: 0.28 })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  group.add(shadow);

  return { group, x, z, radius: 0.98, bounceTimer: 0 };
}

function buildOrchardTree(x: number, z: number, scale: number): THREE.Group {
  const tree = new THREE.Group();
  tree.position.set(x, 0, z);
  tree.scale.setScalar(scale);

  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.36, 1.6, 6),
    new THREE.MeshStandardMaterial({ color: '#8d5b4c', roughness: 0.9 })
  );
  trunk.position.y = 0.8;
  trunk.castShadow = true;
  tree.add(trunk);

  const leafMat = new THREE.MeshStandardMaterial({ color: '#51cf66', roughness: 0.8 });
  const top1 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.15, 0), leafMat);
  top1.position.y = 2.15;
  top1.castShadow = true;
  tree.add(top1);

  const top2 = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.82, 0),
    new THREE.MeshStandardMaterial({ color: '#69db7c', roughness: 0.78 })
  );
  top2.position.set(0.35, 2.75, 0.2);
  tree.add(top2);

  applyOrigamiStyle(tree, { creaseOpacity: 0.36, thresholdAngle: 22 });

  return tree;
}

function buildDizzyStars(): THREE.Group {
  const group = new THREE.Group();
  const starMat = new THREE.MeshBasicMaterial({ color: '#ffe066' });
  const starGeo = new THREE.OctahedronGeometry(0.14, 0);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const star = new THREE.Mesh(starGeo, starMat);
    star.position.set(Math.cos(a) * 0.55, 0, Math.sin(a) * 0.55);
    group.add(star);
  }
  applyOrigamiStyle(group, { creaseOpacity: 0.36, thresholdAngle: 22 });
  group.visible = false;
  return group;
}

export function createBerryBasketBrawl(ctx: MiniGameContext): MiniGameInstance {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#9ce4ff');
  scene.fog = new THREE.Fog('#c2eeff', 28, 56);

  const camera = new THREE.PerspectiveCamera(44, 16 / 9, 0.1, 120);
  const baseCamPos = new THREE.Vector3(0, 14.6, 13.6);
  const camLookAt = new THREE.Vector3(0, 0.35, 0.45);
  camera.position.copy(baseCamPos);
  camera.lookAt(camLookAt);

  // Lighting
  const hemi = new THREE.HemisphereLight('#fffdf0', '#69c961', 1.0);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight('#fff5db', 1.15);
  sun.position.set(9, 18, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 44;
  sun.shadow.camera.left = -15;
  sun.shadow.camera.right = 15;
  sun.shadow.camera.top = 12;
  sun.shadow.camera.bottom = -12;
  scene.add(sun);

  // Static origami arena group (meadow, lawn, paths, orchard fence)
  const arenaGroup = new THREE.Group();
  scene.add(arenaGroup);

  // Outer meadow & playable orchard lawn
  const outerMeadow = new THREE.Mesh(
    new THREE.PlaneGeometry(76, 60),
    new THREE.MeshStandardMaterial({ color: '#58b957', roughness: 0.95 })
  );
  outerMeadow.rotation.x = -Math.PI / 2;
  outerMeadow.position.y = -0.06;
  outerMeadow.receiveShadow = true;
  arenaGroup.add(outerMeadow);

  const lawn = new THREE.Mesh(
    new THREE.BoxGeometry(ARENA_HALF_X * 2 + 1.4, 0.14, ARENA_HALF_Z * 2 + 1.2),
    new THREE.MeshStandardMaterial({ color: '#74d66b', roughness: 0.88 })
  );
  lawn.position.y = -0.07;
  lawn.receiveShadow = true;
  arenaGroup.add(lawn);

  // Subtle orchard stripes & dirt paths
  const pathMat = new THREE.MeshStandardMaterial({ color: '#e6c79c', roughness: 0.95 });
  const centerPath = new THREE.Mesh(new THREE.PlaneGeometry(15.2, 2.2), pathMat);
  centerPath.rotation.x = -Math.PI / 2;
  centerPath.position.y = 0.012;
  centerPath.receiveShadow = true;
  arenaGroup.add(centerPath);

  const centerRing = new THREE.Mesh(
    new THREE.CircleGeometry(1.75, 8),
    new THREE.MeshStandardMaterial({ color: '#ecd2aa', roughness: 0.95 })
  );
  centerRing.rotation.x = -Math.PI / 2;
  centerRing.position.y = 0.015;
  centerRing.receiveShadow = true;
  arenaGroup.add(centerRing);

  // Cozy wooden orchard fence around perimeter
  const fencePostMat = new THREE.MeshStandardMaterial({ color: '#f3e5d0', roughness: 0.82 });
  const fencePostGeo = new THREE.BoxGeometry(0.24, 0.9, 0.24);
  const fx = ARENA_HALF_X + 0.65;
  const fz = ARENA_HALF_Z + 0.55;

  for (let x = -fx; x <= fx + 0.01; x += 2.2) {
    const pTop = new THREE.Mesh(fencePostGeo, fencePostMat);
    pTop.position.set(x, 0.45, -fz);
    pTop.castShadow = true;
    arenaGroup.add(pTop);

    const pBot = new THREE.Mesh(fencePostGeo, fencePostMat);
    pBot.position.set(x, 0.45, fz);
    pBot.castShadow = true;
    arenaGroup.add(pBot);
  }
  const horizRailTop = new THREE.Mesh(new THREE.BoxGeometry(fx * 2, 0.14, 0.1), fencePostMat);
  horizRailTop.position.set(0, 0.62, -fz);
  arenaGroup.add(horizRailTop);
  const horizRailBot = new THREE.Mesh(new THREE.BoxGeometry(fx * 2, 0.14, 0.1), fencePostMat);
  horizRailBot.position.set(0, 0.62, fz);
  arenaGroup.add(horizRailBot);

  for (let z = -fz; z <= fz + 0.01; z += 2.0) {
    const pLeft = new THREE.Mesh(fencePostGeo, fencePostMat);
    pLeft.position.set(-fx, 0.45, z);
    arenaGroup.add(pLeft);

    const pRight = new THREE.Mesh(fencePostGeo, fencePostMat);
    pRight.position.set(fx, 0.45, z);
    arenaGroup.add(pRight);
  }
  const sideRailL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, fz * 2), fencePostMat);
  sideRailL.position.set(-fx, 0.62, 0);
  arenaGroup.add(sideRailL);
  const sideRailR = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, fz * 2), fencePostMat);
  sideRailR.position.set(fx, 0.62, 0);
  arenaGroup.add(sideRailR);

  applyOrigamiStyle(arenaGroup, { creaseOpacity: 0.36, thresholdAngle: 22 });

  // Decorative orchard trees outside the fence
  const treeCoords: Array<[number, number, number]> = [
    [-12.2, -7.2, 1.1],
    [-6.5, -8.4, 0.95],
    [0.0, -8.8, 1.15],
    [6.8, -8.3, 1.0],
    [12.4, -7.0, 1.12],
    [-12.8, 2.5, 0.95],
    [12.8, 2.8, 1.02],
  ];
  for (const [tx, tz, sc] of treeCoords) {
    scene.add(buildOrchardTree(tx, tz, sc));
  }

  // Team wagons
  const blueWagon = buildWagon('blue', -WAGON_X, 0);
  const redWagon = buildWagon('red', WAGON_X, 0);
  scene.add(blueWagon.group);
  scene.add(redWagon.group);

  // 4 bouncy berry bushes symmetrically placed in center/corners
  const bushes: BushNode[] = [
    buildBerryBush(-3.1, -3.0),
    buildBerryBush(3.1, -3.0),
    buildBerryBush(-3.1, 3.0),
    buildBerryBush(3.1, 3.0),
  ];
  for (const bush of bushes) {
    scene.add(bush.group);
  }

  // Resolve 2v2 teams
  const [teamBlue, teamRed] = resolve2v2Teams(ctx.teams?.groups);
  const blueSet = new Set(teamBlue);

  const playerBySeat = new Map<number, PlayerState>();
  ctx.players.forEach((p, idx) => {
    playerBySeat.set(p.seatIndex ?? idx, p);
  });

  // Create 4 villager actors
  const actors: RunnerActor[] = [];
  let blueSlot = 0;
  let redSlot = 0;

  for (let seat = 0; seat < 4; seat++) {
    const player = playerBySeat.get(seat) ?? ctx.players[seat] ?? ctx.players[0];
    const team: TeamId = blueSet.has(seat) ? 'blue' : 'red';
    const slotIdx = team === 'blue' ? blueSlot++ : redSlot++;
    const startX = team === 'blue' ? -4.7 : 4.7;
    const startZ = slotIdx === 0 ? -1.45 : 1.45;

    const rig = createVillagerMesh(player.villagerId);
    const root = getRigRoot(rig);
    root.traverse((child) => {
      child.userData.externalModel = true;
    });
    root.position.set(startX, 0, startZ);
    const startFacing = team === 'blue' ? Math.PI / 2 : -Math.PI / 2;
    root.rotation.y = startFacing;
    scene.add(root);

    // Pastel team ring under each villager
    const ringMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.56, 0.84, 8),
      new THREE.MeshBasicMaterial({
        color: team === 'blue' ? BLUE_PASTEL : RED_PASTEL,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
      })
    );
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.set(startX, 0.04, startZ);
    scene.add(ringMesh);

    // Outer subtle dash-ready shimmer ring
    const dashReadyRing = new THREE.Mesh(
      new THREE.RingGeometry(0.86, 0.96, 8),
      new THREE.MeshBasicMaterial({
        color: '#ffffff',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.55,
      })
    );
    dashReadyRing.rotation.x = -Math.PI / 2;
    dashReadyRing.position.set(startX, 0.035, startZ);
    scene.add(dashReadyRing);

    const dizzyGroup = buildDizzyStars();
    dizzyGroup.position.set(0, 2.25, 0);
    root.add(dizzyGroup);

    actors.push({
      seatIndex: seat,
      player,
      team,
      rig,
      root,
      ringMesh,
      dashReadyRing,
      dizzyGroup,
      x: startX,
      y: 0,
      z: startZ,
      vx: 0,
      vz: 0,
      facing: startFacing,
      carried: [],
      depositedPoints: 0,
      dashCooldown: 0,
      dashTimer: 0,
      dashDirX: team === 'blue' ? 1 : -1,
      dashDirZ: 0,
      stunTimer: 0,
      invulnTimer: 0,
      prevA: false,
      prevB: false,
      aiWanderAngle: Math.random() * Math.PI * 2,
      aiWanderTimer: 0.6 + Math.random() * 0.8,
    });
  }

  // Dynamic entities
  const looseBerries: LooseBerry[] = [];
  const flyingBerries: FlyingBerry[] = [];
  const particles: Particle[] = [];
  const particleGeo = new THREE.OctahedronGeometry(0.11, 0);
  const particleMats = new Map<string, THREE.MeshBasicMaterial>();
  const haloGeo = new THREE.RingGeometry(0.36, 0.54, 8);

  function getParticleMat(color: string): THREE.MeshBasicMaterial {
    let mat = particleMats.get(color);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({ color });
      particleMats.set(color, mat);
    }
    return mat;
  }

  function markExternal(obj: THREE.Object3D): void {
    obj.traverse((child) => {
      child.userData.externalModel = true;
    });
  }

  let nextBerryId = 1;
  let blueScore = 0;
  let redScore = 0;
  let timeLeft = DURATION_SEC;
  let elapsed = 0;
  let spawnTimer = 0.25;
  let frenzyAnnounced = false;
  let finished = false;
  let disposed = false;
  let cameraShake = 0;

  let bannerText = '2v2! Grab berries & fill your team wagon!';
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
    speed = 4.2
  ): void {
    const mat = getParticleMat(color);
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(particleGeo, mat);
      mesh.position.set(x, y, z);
      scene.add(mesh);
      const angle = Math.random() * Math.PI * 2;
      const spd = speed * (0.45 + Math.random() * 0.75);
      particles.push({
        mesh,
        vx: Math.cos(angle) * spd,
        vy: 2.2 + Math.random() * 3.2,
        vz: Math.sin(angle) * spd,
        life: 0.42 + Math.random() * 0.28,
        maxLife: 0.65,
        spin: (Math.random() - 0.5) * 10,
      });
    }
  }

  function spawnLooseBerry(
    startX: number,
    startY: number,
    startZ: number,
    vx: number,
    vy: number,
    vz: number,
    isGolden: boolean,
    colorOverride?: string,
    lockoutSeat = -1,
    lockoutTimer = 0
  ): void {
    const color =
      colorOverride ??
      (isGolden ? '#ffd700' : Math.random() < 0.55 ? '#ef4444' : '#a855f7');
    const mesh = createBerryMesh(color);
    markExternal(mesh);
    const scale = isGolden ? 1.32 : 1.04;
    mesh.scale.setScalar(scale);
    mesh.position.set(startX, startY, startZ);
    scene.add(mesh);

    let halo: THREE.Mesh | null = null;
    if (isGolden) {
      halo = new THREE.Mesh(
        haloGeo,
        new THREE.MeshBasicMaterial({
          color: '#ffe066',
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
        })
      );
      halo.rotation.x = -Math.PI / 2;
      halo.position.set(startX, 0.05, startZ);
      scene.add(halo);
    }

    looseBerries.push({
      id: nextBerryId++,
      mesh,
      halo,
      value: isGolden ? 3 : 1,
      isGolden,
      color,
      x: startX,
      y: startY,
      z: startZ,
      vx,
      vy,
      vz,
      grounded: false,
      age: 0,
      lockoutSeat,
      lockoutTimer,
    });
  }

  function popBerryFromBush(bush: BushNode, forceGolden = false): void {
    bush.bounceTimer = 0.36;
    const isGolden = forceGolden || Math.random() < (timeLeft <= 10 ? 0.28 : 0.17);
    // Bias toss gently toward the playable center so berries stay easy to reach
    const toCenterAngle = Math.atan2(-bush.z, -bush.x);
    const angle = toCenterAngle + (Math.random() - 0.5) * 2.1;
    const speed = 3.2 + Math.random() * 2.2;
    const startOffset = bush.radius * 0.85;
    spawnLooseBerry(
      bush.x + Math.cos(angle) * startOffset,
      1.45,
      bush.z + Math.sin(angle) * startOffset,
      Math.cos(angle) * speed,
      4.6 + Math.random() * 1.4,
      Math.sin(angle) * speed,
      isGolden
    );
    if (isGolden) {
      setBanner('✨ GOLDEN BERRY (+3)!', 1.6);
      playSfx(ctx.audio, 'playChime', 'playSparkle', 'playCoin', 'playPop');
    } else {
      playSfx(ctx.audio, 'playPop', 'playTap', 'playClick');
    }
  }

  // Seed initial berries so action starts immediately at t = 0
  for (let i = 0; i < bushes.length; i++) {
    popBerryFromBush(bushes[i], false);
  }
  // One inviting golden berry right in the center!
  spawnLooseBerry(0, 1.5, 0, 0, 3.2, 0, true, '#ffd700');

  function updateCarriedBerryTransforms(actor: RunnerActor): void {
    actor.carried.forEach((cb, idx) => {
      const bob = Math.sin(elapsed * 8 + actor.seatIndex + idx * 1.5) * 0.06;
      cb.mesh.position.set(0, 2.02 + idx * 0.52 + bob, 0);
      cb.mesh.rotation.y = elapsed * 2.2 + idx;
    });
  }

  function addVisualBerryToWagon(wagon: WagonRig, color: string, isGolden: boolean): void {
    if (wagon.visualBerries >= 24) return;
    const idx = wagon.visualBerries++;
    const col = idx % 3;
    const row = Math.floor(idx / 3) % 4;
    const layer = Math.floor(idx / 12);
    const b = createBerryMesh(color);
    markExternal(b);
    b.scale.setScalar(isGolden ? 0.92 : 0.78);
    b.position.set(
      (col - 1) * 0.52 + (Math.random() - 0.5) * 0.12,
      layer * 0.36 + 0.12,
      (row - 1.5) * 0.56 + (Math.random() - 0.5) * 0.12
    );
    wagon.bedBerryAnchor.add(b);
  }

  function depositCarriedBerries(actor: RunnerActor): void {
    if (actor.carried.length === 0) return;
    const wagon = actor.team === 'blue' ? blueWagon : redWagon;
    let totalAdded = 0;
    let hadGolden = false;

    while (actor.carried.length > 0) {
      const cb = actor.carried.pop()!;
      totalAdded += cb.value;
      if (cb.isGolden) hadGolden = true;

      // Detach from villager and fly in an arc into wagon
      const worldPos = new THREE.Vector3();
      cb.mesh.getWorldPosition(worldPos);
      actor.root.remove(cb.mesh);
      cb.mesh.position.copy(worldPos);
      scene.add(cb.mesh);

      flyingBerries.push({
        mesh: cb.mesh,
        startX: worldPos.x,
        startY: worldPos.y,
        startZ: worldPos.z,
        endX: wagon.x + (Math.random() - 0.5) * 0.9,
        endY: 1.25,
        endZ: wagon.z + (Math.random() - 0.5) * 1.1,
        progress: 0,
        duration: 0.32,
        team: actor.team,
        color: cb.color,
        isGolden: cb.isGolden,
      });
    }

    actor.depositedPoints += totalAdded;
    if (actor.team === 'blue') {
      blueScore += totalAdded;
    } else {
      redScore += totalAdded;
    }
    wagon.bounceTimer = 0.34;

    ctx.onHaptic(actor.seatIndex, hadGolden ? 'win' : 'tap');
    playSfx(
      ctx.audio,
      hadGolden ? 'playFanfare' : 'playCoin',
      'playCoin',
      'playPop',
      'playScore'
    );
    spawnParticles(
      wagon.x,
      1.45,
      wagon.z,
      hadGolden ? '#ffd700' : actor.team === 'blue' ? BLUE_PASTEL : RED_PASTEL,
      hadGolden ? 14 : 8,
      5.0
    );
    if (hadGolden) {
      setBanner(
        `🌟 ${actor.player.name} scored a GOLDEN BERRY (+${totalAdded})!`,
        1.7
      );
    }
  }

  function knockBerriesOff(victim: RunnerActor, attacker: RunnerActor, dirX: number, dirZ: number): void {
    const droppedCount = victim.carried.length;
    while (victim.carried.length > 0) {
      const cb = victim.carried.pop()!;
      const worldPos = new THREE.Vector3();
      cb.mesh.getWorldPosition(worldPos);
      victim.root.remove(cb.mesh);

      const scatterAngle =
        Math.atan2(dirZ, dirX) + (Math.random() - 0.5) * 1.9 + (Math.random() < 0.5 ? 0.6 : -0.6);
      const speed = 3.2 + Math.random() * 2.2;
      spawnLooseBerry(
        worldPos.x,
        Math.max(1.0, worldPos.y),
        worldPos.z,
        Math.cos(scatterAngle) * speed,
        4.8 + Math.random() * 1.4,
        Math.sin(scatterAngle) * speed,
        cb.isGolden,
        cb.color,
        victim.seatIndex,
        0.58
      );
    }

    victim.stunTimer = STUN_DURATION;
    victim.invulnTimer = INVULN_DURATION;
    victim.vx = dirX * 9.5;
    victim.vz = dirZ * 9.5;
    victim.y = 0.55;

    cameraShake = Math.max(cameraShake, 0.28);
    ctx.onHaptic(attacker.seatIndex, 'tap');
    ctx.onHaptic(victim.seatIndex, 'bonk');
    playSfx(ctx.audio, 'playBonk', 'bonk', 'playBump', 'playHit');
    spawnParticles(victim.x, 1.2, victim.z, '#ffe066', 10, 5.6);

    if (droppedCount > 0) {
      setBanner(`💥 ${attacker.player.name} bumped ${victim.player.name}'s berries!`, 1.6);
    }
  }

  function computeAiInput(actor: RunnerActor, dt: number): ControllerState {
    if (actor.stunTimer > 0) {
      return EMPTY_INPUT;
    }

    const wagon = actor.team === 'blue' ? blueWagon : redWagon;
    const distToWagon = Math.hypot(wagon.x - actor.x, wagon.z - actor.z);
    const hasGolden = actor.carried.some((b) => b.isGolden);

    // 1. Decide whether to deliver carried berries
    const shouldDeliver =
      actor.carried.length >= MAX_CARRY ||
      (actor.carried.length > 0 && hasGolden) ||
      (actor.carried.length > 0 && timeLeft < 5.0) ||
      (actor.carried.length > 0 && distToWagon < 4.8);

    let targetX = wagon.x;
    let targetZ = wagon.z;
    let pressA = false;
    let pressB = false;

    if (shouldDeliver) {
      // Aim just inside the wagon edge facing the field
      const edgeOffset = actor.team === 'blue' ? 1.55 : -1.55;
      targetX = wagon.x + edgeOffset;
      targetZ = wagon.z;
      if (distToWagon <= WAGON_TOSS_RADIUS - 0.15) {
        pressA = true;
      }
    } else {
      // 2. Check for an opportunistic bump against a loaded rival
      let bumpTarget: RunnerActor | null = null;
      let bestBumpScore = -Infinity;
      if (actor.dashCooldown <= 0.02) {
        for (const other of actors) {
          if (other.team === actor.team || other.carried.length === 0 || other.invulnTimer > 0) {
            continue;
          }
          const d = Math.hypot(other.x - actor.x, other.z - actor.z);
          if (d < 4.1) {
            const value = other.carried.reduce((s, b) => s + b.value, 0);
            const score = value * 3.0 - d;
            if (score > bestBumpScore) {
              bestBumpScore = score;
              bumpTarget = other;
            }
          }
        }
      }

      if (bumpTarget) {
        targetX = bumpTarget.x;
        targetZ = bumpTarget.z;
        const distToRival = Math.hypot(bumpTarget.x - actor.x, bumpTarget.z - actor.z);
        if (distToRival < 2.65 && actor.dashCooldown <= 0) {
          pressB = true;
        }
      } else {
        // 3. Pick best loose berry (prioritize golden, slightly de-conflict with teammate)
        const teammate = actors.find(
          (a) => a.team === actor.team && a.seatIndex !== actor.seatIndex
        );
        let bestBerry: LooseBerry | null = null;
        let bestScore = -Infinity;

        for (const berry of looseBerries) {
          if (berry.lockoutSeat === actor.seatIndex && berry.lockoutTimer > 0) continue;
          const d = Math.hypot(berry.x - actor.x, berry.z - actor.z);
          let score = (berry.isGolden ? 14.0 : 5.5) - d;
          // Mild preference against crowding teammate's immediate berry
          if (teammate && Math.hypot(berry.x - teammate.x, berry.z - teammate.z) < d - 1.2) {
            score -= 2.2;
          }
          if (score > bestScore) {
            bestScore = score;
            bestBerry = berry;
          }
        }

        if (bestBerry) {
          targetX = bestBerry.x;
          targetZ = bestBerry.z;
          const d = Math.hypot(bestBerry.x - actor.x, bestBerry.z - actor.z);
          if (d <= PICKUP_BUTTON_RADIUS - 0.15 && bestBerry.y < 1.3) {
            pressA = true;
          }
        } else {
          // Patrol near center/bushes waiting for pop
          actor.aiWanderTimer -= dt;
          if (actor.aiWanderTimer <= 0) {
            actor.aiWanderTimer = 0.8 + Math.random() * 0.9;
            actor.aiWanderAngle = Math.random() * Math.PI * 2;
          }
          targetX = Math.cos(actor.aiWanderAngle) * 2.5;
          targetZ = Math.sin(actor.aiWanderAngle) * 2.2;
        }
      }
    }

    let dx = targetX - actor.x;
    let dz = targetZ - actor.z;
    const len = Math.hypot(dx, dz);
    if (len > 0.05) {
      dx /= len;
      dz /= len;
    } else {
      dx = 0;
      dz = 0;
    }

    // Gentle bush avoidance so AI never snags on a bush
    for (const bush of bushes) {
      const bx = actor.x - bush.x;
      const bz = actor.z - bush.z;
      const dist = Math.hypot(bx, bz);
      const avoidR = bush.radius + PLAYER_RADIUS + 0.55;
      if (dist < avoidR && dist > 0.001) {
        const push = (avoidR - dist) / avoidR;
        dx += (bx / dist) * push * 1.4;
        dz += (bz / dist) * push * 1.4;
      }
    }

    const finalLen = Math.hypot(dx, dz);
    if (finalLen > 1) {
      dx /= finalLen;
      dz /= finalLen;
    }

    return {
      dx,
      dy: dz,
      a: pressA,
      b: pressB,
      x: false,
      y: false,
    };
  }

  function buildHudSnapshot(): MiniGameHudSnapshot {
    const scores: [string, string, string, string] = ['', '', '', ''];
    for (const actor of actors) {
      const teamTotal = actor.team === 'blue' ? blueScore : redScore;
      const badge = actor.team === 'blue' ? '🔵' : '🔴';
      const carryTag = actor.carried.length > 0 ? ` (+${actor.carried.length})` : '';
      scores[actor.seatIndex] = `${badge} ${teamTotal}${carryTag}`;
    }
    return {
      timeLeft: Math.max(0, timeLeft),
      seatScores: scores,
      banner: bannerTimer > 0 ? bannerText : undefined,
    };
  }

  const instance: MiniGameInstance = {
    id: 'berry_basket_brawl',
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
      timeLeft = Math.max(0, timeLeft - dt);
      if (bannerTimer > 0) {
        bannerTimer = Math.max(0, bannerTimer - dt);
      }

      if (!frenzyAnnounced && timeLeft <= 10) {
        frenzyAnnounced = true;
        setBanner('🔥 FINAL 10s — BERRY FRENZY!', 2.2);
        // Pop an extra golden berry from a random bush!
        popBerryFromBush(bushes[Math.floor(Math.random() * bushes.length)], true);
      }

      // Berry spawning
      spawnTimer -= dt;
      if (spawnTimer <= 0) {
        spawnTimer = timeLeft <= 10 ? 0.92 : 1.38;
        if (looseBerries.length < MAX_LOOSE_BERRIES) {
          const bush = bushes[Math.floor(Math.random() * bushes.length)];
          popBerryFromBush(bush, false);
        }
      }

      // Update bushes squash & stretch
      for (const bush of bushes) {
        if (bush.bounceTimer > 0) {
          bush.bounceTimer = Math.max(0, bush.bounceTimer - dt);
          const p = 1 - bush.bounceTimer / 0.36;
          const s = 1 + Math.sin(p * Math.PI * 2) * 0.2 * (1 - p);
          bush.group.scale.set(s, 2 - s, s);
        } else {
          bush.group.scale.set(1, 1, 1);
        }
      }

      // Update wagons wobble & drop rings
      const wagons: WagonRig[] = [blueWagon, redWagon];
      for (const wagon of wagons) {
        wagon.flagGroup.rotation.z = Math.sin(elapsed * 4.5 + wagon.x) * 0.08;
        const pulse = 1 + Math.sin(elapsed * 4) * 0.035;
        wagon.dropRing.scale.setScalar(pulse);
        if (wagon.bounceTimer > 0) {
          wagon.bounceTimer = Math.max(0, wagon.bounceTimer - dt);
          const p = 1 - wagon.bounceTimer / 0.34;
          const sy = 1 + Math.sin(p * Math.PI) * 0.16;
          wagon.group.scale.set(1 / Math.sqrt(sy), sy, 1 / Math.sqrt(sy));
        } else {
          wagon.group.scale.set(1, 1, 1);
        }
      }

      // Update loose berries physics
      for (const berry of looseBerries) {
        berry.age += dt;
        if (berry.lockoutTimer > 0) {
          berry.lockoutTimer = Math.max(0, berry.lockoutTimer - dt);
        }
        if (!berry.grounded) {
          berry.vy -= 16.5 * dt;
          berry.x += berry.vx * dt;
          berry.y += berry.vy * dt;
          berry.z += berry.vz * dt;

          // Keep berries inside arena bounds
          if (berry.x < -ARENA_HALF_X + 1.2) {
            berry.x = -ARENA_HALF_X + 1.2;
            berry.vx = Math.abs(berry.vx) * 0.5;
          } else if (berry.x > ARENA_HALF_X - 1.2) {
            berry.x = ARENA_HALF_X - 1.2;
            berry.vx = -Math.abs(berry.vx) * 0.5;
          }
          if (berry.z < -ARENA_HALF_Z + 0.6) {
            berry.z = -ARENA_HALF_Z + 0.6;
            berry.vz = Math.abs(berry.vz) * 0.5;
          } else if (berry.z > ARENA_HALF_Z - 0.6) {
            berry.z = ARENA_HALF_Z - 0.6;
            berry.vz = -Math.abs(berry.vz) * 0.5;
          }

          if (berry.y <= 0.32) {
            berry.y = 0.32;
            if (Math.abs(berry.vy) > 1.8) {
              berry.vy = Math.abs(berry.vy) * 0.35;
              berry.vx *= 0.55;
              berry.vz *= 0.55;
            } else {
              berry.vy = 0;
              berry.vx = 0;
              berry.vz = 0;
              berry.grounded = true;
            }
          }
        }

        const bob = berry.grounded ? Math.sin(elapsed * 5 + berry.id) * 0.08 : 0;
        berry.mesh.position.set(berry.x, berry.y + bob, berry.z);
        berry.mesh.rotation.y += (berry.isGolden ? 2.8 : 1.5) * dt;
        if (berry.halo) {
          berry.halo.position.set(berry.x, 0.05, berry.z);
          berry.halo.rotation.z = elapsed * 2.5;
          const hs = 1 + Math.sin(elapsed * 6) * 0.14;
          berry.halo.scale.setScalar(hs);
        }
      }

      // Update flying berries tossed into wagons
      for (let i = flyingBerries.length - 1; i >= 0; i--) {
        const fb = flyingBerries[i];
        fb.progress += dt / fb.duration;
        const t = Math.min(1, fb.progress);
        const x = THREE.MathUtils.lerp(fb.startX, fb.endX, t);
        const z = THREE.MathUtils.lerp(fb.startZ, fb.endZ, t);
        const y = THREE.MathUtils.lerp(fb.startY, fb.endY, t) + Math.sin(t * Math.PI) * 1.9;
        fb.mesh.position.set(x, y, z);
        fb.mesh.rotation.x += 10 * dt;
        fb.mesh.rotation.y += 8 * dt;
        if (t >= 1) {
          scene.remove(fb.mesh);
          addVisualBerryToWagon(
            fb.team === 'blue' ? blueWagon : redWagon,
            fb.color,
            fb.isGolden
          );
          flyingBerries.splice(i, 1);
        }
      }

      // Update each villager
      for (const actor of actors) {
        const input: ControllerState =
          actor.player.mode === 'ai'
            ? computeAiInput(actor, dt)
            : (inputs[actor.seatIndex] ?? EMPTY_INPUT);

        const aPressed = input.a && !actor.prevA;
        const bPressed = input.b && !actor.prevB;
        actor.prevA = input.a;
        actor.prevB = input.b;

        actor.dashCooldown = Math.max(0, actor.dashCooldown - dt);
        actor.invulnTimer = Math.max(0, actor.invulnTimer - dt);

        let moving = false;

        if (actor.stunTimer > 0) {
          actor.stunTimer = Math.max(0, actor.stunTimer - dt);
          actor.x += actor.vx * dt;
          actor.z += actor.vz * dt;
          actor.vx *= Math.pow(0.06, dt);
          actor.vz *= Math.pow(0.06, dt);
          actor.y = Math.max(0, actor.y - 3.2 * dt);
          actor.dizzyGroup.visible = true;
          actor.dizzyGroup.rotation.y += 7 * dt;
        } else {
          actor.dizzyGroup.visible = false;
          actor.y = Math.max(0, actor.y - 5 * dt);

          // Movement vector
          let inX = input.dx;
          let inZ = input.dy;
          const mag = Math.hypot(inX, inZ);
          if (mag > 1) {
            inX /= mag;
            inZ /= mag;
          }

          // Trigger Dash Bump (B)
          if (bPressed && actor.dashCooldown <= 0 && actor.dashTimer <= 0) {
            actor.dashCooldown = DASH_COOLDOWN;
            actor.dashTimer = DASH_DURATION;
            if (mag > 0.15) {
              actor.dashDirX = inX / Math.max(mag, 0.001);
              actor.dashDirZ = inZ / Math.max(mag, 0.001);
              actor.facing = Math.atan2(actor.dashDirX, actor.dashDirZ);
            } else {
              actor.dashDirX = Math.sin(actor.facing);
              actor.dashDirZ = Math.cos(actor.facing);
            }
            ctx.onHaptic(actor.seatIndex, 'tap');
            playSfx(ctx.audio, 'playDash', 'playWhoosh', 'playJump', 'playPop');
            spawnParticles(actor.x, 0.25, actor.z, '#ffffff', 5, 2.8);
          }

          if (actor.dashTimer > 0) {
            actor.dashTimer = Math.max(0, actor.dashTimer - dt);
            actor.vx = actor.dashDirX * DASH_SPEED;
            actor.vz = actor.dashDirZ * DASH_SPEED;
            actor.x += actor.vx * dt;
            actor.z += actor.vz * dt;
            moving = true;
          } else {
            const carryPenalty = actor.carried.length === 2 ? 0.86 : actor.carried.length === 1 ? 0.94 : 1.0;
            const speed = PLAYER_BASE_SPEED * carryPenalty;
            if (mag > 0.08) {
              actor.vx = inX * speed;
              actor.vz = inZ * speed;
              actor.x += actor.vx * dt;
              actor.z += actor.vz * dt;
              const targetAngle = Math.atan2(inX, inZ);
              actor.facing = lerpAngle(actor.facing, targetAngle, Math.min(1, dt * 14));
              moving = true;
            } else {
              actor.vx = 0;
              actor.vz = 0;
            }
          }

          // Check deposit into own team wagon
          const ownWagon = actor.team === 'blue' ? blueWagon : redWagon;
          const distWagon = Math.hypot(ownWagon.x - actor.x, ownWagon.z - actor.z);
          if (
            actor.carried.length > 0 &&
            (distWagon <= WAGON_DROP_RADIUS || ((aPressed || input.a) && distWagon <= WAGON_TOSS_RADIUS))
          ) {
            depositCarriedBerries(actor);
          }

          // Check berry pickup (walk over or press A nearby)
          if (actor.carried.length < MAX_CARRY) {
            const grabRadius = aPressed || input.a ? PICKUP_BUTTON_RADIUS : PICKUP_AUTO_RADIUS;
            for (let i = looseBerries.length - 1; i >= 0; i--) {
              if (actor.carried.length >= MAX_CARRY) break;
              const berry = looseBerries[i];
              if (berry.lockoutSeat === actor.seatIndex && berry.lockoutTimer > 0) continue;
              if (berry.y > 1.35) continue;
              const dist = Math.hypot(berry.x - actor.x, berry.z - actor.z);
              if (dist <= grabRadius) {
                scene.remove(berry.mesh);
                if (berry.halo) {
                  scene.remove(berry.halo);
                  if (berry.halo.material instanceof THREE.Material) {
                    berry.halo.material.dispose();
                  }
                }
                looseBerries.splice(i, 1);

                berry.mesh.scale.setScalar(berry.isGolden ? 1.12 : 0.92);
                berry.mesh.rotation.set(0, 0, 0);
                actor.root.add(berry.mesh);
                actor.carried.push({
                  mesh: berry.mesh,
                  value: berry.value,
                  isGolden: berry.isGolden,
                  color: berry.color,
                });

                ctx.onHaptic(actor.seatIndex, 'tap');
                playSfx(ctx.audio, 'playPop', 'playPickup', 'playTap');
                spawnParticles(berry.x, 0.55, berry.z, berry.color, 5, 2.8);
              }
            }
          }
        }

        // Arena bounds & obstacle collisions (bushes & wagon solid bodies)
        actor.x = THREE.MathUtils.clamp(actor.x, -ARENA_HALF_X + 0.5, ARENA_HALF_X - 0.5);
        actor.z = THREE.MathUtils.clamp(actor.z, -ARENA_HALF_Z + 0.5, ARENA_HALF_Z - 0.5);

        for (const bush of bushes) {
          const dx = actor.x - bush.x;
          const dz = actor.z - bush.z;
          const dist = Math.hypot(dx, dz);
          const minDist = bush.radius + PLAYER_RADIUS;
          if (dist < minDist && dist > 0.0001) {
            actor.x = bush.x + (dx / dist) * minDist;
            actor.z = bush.z + (dz / dist) * minDist;
          }
        }

        for (const wagon of wagons) {
          // Box push-out around wagon body
          const halfW = 1.25 + PLAYER_RADIUS * 0.7;
          const halfD = 1.55 + PLAYER_RADIUS * 0.7;
          const dx = actor.x - wagon.x;
          const dz = actor.z - wagon.z;
          if (Math.abs(dx) < halfW && Math.abs(dz) < halfD) {
            const penX = halfW - Math.abs(dx);
            const penZ = halfD - Math.abs(dz);
            if (penX < penZ) {
              actor.x += dx >= 0 ? penX : -penX;
            } else {
              actor.z += dz >= 0 ? penZ : -penZ;
            }
          }
        }

        // Update visual transform
        actor.root.position.set(actor.x, actor.y, actor.z);
        actor.root.rotation.y = actor.facing;
        // Lean slightly forward during dash
        actor.root.rotation.x = actor.dashTimer > 0 ? 0.28 : 0;
        actor.root.visible =
          actor.invulnTimer <= 0 || Math.floor(actor.invulnTimer * 18) % 2 === 0;

        actor.ringMesh.position.set(actor.x, 0.04, actor.z);
        actor.dashReadyRing.position.set(actor.x, 0.035, actor.z);
        actor.dashReadyRing.visible = actor.dashCooldown <= 0;
        if (actor.dashReadyRing.visible) {
          const rs = 1 + Math.sin(elapsed * 7 + actor.seatIndex) * 0.05;
          actor.dashReadyRing.scale.setScalar(rs);
        }

        updateCarriedBerryTransforms(actor);
        animateVillagerRig(actor.rig, dt, moving, false);
      }

      // Player-vs-player collision & Dash Bump resolution
      for (let i = 0; i < actors.length; i++) {
        for (let j = i + 1; j < actors.length; j++) {
          const a = actors[i];
          const b = actors[j];
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          const dist = Math.hypot(dx, dz);

          // Check dash bump between opposing teams
          if (a.team !== b.team && dist < BUMP_RADIUS) {
            const nx = dist > 0.001 ? dx / dist : 1;
            const nz = dist > 0.001 ? dz / dist : 0;
            if (a.dashTimer > 0 && b.invulnTimer <= 0) {
              knockBerriesOff(b, a, nx, nz);
              a.dashTimer = 0;
            } else if (b.dashTimer > 0 && a.invulnTimer <= 0) {
              knockBerriesOff(a, b, -nx, -nz);
              b.dashTimer = 0;
            }
          }

          // Soft body separation
          const minSep = PLAYER_RADIUS * 1.9;
          if (dist < minSep && dist > 0.0001) {
            const overlap = (minSep - dist) * 0.5;
            const nx = dx / dist;
            const nz = dz / dist;
            a.x -= nx * overlap;
            a.z -= nz * overlap;
            b.x += nx * overlap;
            b.z += nz * overlap;
          }
        }
      }

      // Update particles
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life -= dt;
        p.vy -= 11 * dt;
        p.mesh.position.x += p.vx * dt;
        p.mesh.position.y += p.vy * dt;
        p.mesh.position.z += p.vz * dt;
        p.mesh.rotation.y += p.spin * dt;
        const scale = Math.max(0.01, p.life / p.maxLife);
        p.mesh.scale.setScalar(scale);
        if (p.life <= 0) {
          scene.remove(p.mesh);
          particles.splice(i, 1);
        }
      }

      // Camera micro-shake
      if (cameraShake > 0) {
        cameraShake = Math.max(0, cameraShake - dt * 1.4);
        camera.position.set(
          baseCamPos.x + (Math.random() - 0.5) * cameraShake,
          baseCamPos.y + (Math.random() - 0.5) * cameraShake * 0.6,
          baseCamPos.z
        );
      } else {
        camera.position.copy(baseCamPos);
      }
      camera.lookAt(camLookAt);

      if (timeLeft <= 0) {
        finished = true;
        setBanner("TIME'S UP!", 3.0);
        playSfx(ctx.audio, 'playWhistle', 'playFanfare', 'playWin');
      }

      return buildHudSnapshot();
    },

    isFinished() {
      return finished;
    },

    getResult(): MiniGameResult {
      const coinRewards: [number, number, number, number] = [2, 2, 2, 2];
      const byContrib = (a: number, b: number) =>
        (actors[b]?.depositedPoints ?? 0) - (actors[a]?.depositedPoints ?? 0);

      const blueSorted = [...teamBlue].sort(byContrib);
      const redSorted = [...teamRed].sort(byContrib);

      let winners: number[];
      let placements: number[];
      let headline: string;

      if (blueScore > redScore) {
        winners = [...teamBlue];
        placements = [...blueSorted, ...redSorted];
        for (const s of teamBlue) coinRewards[s] = 10;
        for (const s of teamRed) coinRewards[s] = 2;
        headline = `Blue Team wins Berry Basket Brawl (${blueScore}–${redScore})!`;
      } else if (redScore > blueScore) {
        winners = [...teamRed];
        placements = [...redSorted, ...blueSorted];
        for (const s of teamRed) coinRewards[s] = 10;
        for (const s of teamBlue) coinRewards[s] = 2;
        headline = `Red Team wins Berry Basket Brawl (${redScore}–${blueScore})!`;
      } else {
        winners = [0, 1, 2, 3];
        placements = [...blueSorted, ...redSorted].sort(byContrib);
        coinRewards[0] = 6;
        coinRewards[1] = 6;
        coinRewards[2] = 6;
        coinRewards[3] = 6;
        headline = `Berry Basket Tie (${blueScore}–${redScore})! Everyone earns +6 coins!`;
      }

      return {
        miniGameId: 'berry_basket_brawl',
        category: '2v2',
        placements,
        coinRewards,
        headline,
        winners,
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
      geometries.add(haloGeo);
      for (const m of particleMats.values()) materials.add(m);
      particleMats.clear();

      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      scene.clear();
    },
  };

  return instance;
}

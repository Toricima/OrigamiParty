import * as THREE from 'three';
import { EMPTY_INPUT, type ControllerState } from '@shared/protocol';
import type { MiniGameResult, PlayerState } from '@shared/types';
import { animateVillagerRig, createTurnipMesh, createVillagerMesh } from '../three/models';
import { applyOrigamiStyle } from '../three/origami';
import type { MiniGameContext, MiniGameHudSnapshot, MiniGameInstance } from './types';

type VillagerRig = ReturnType<typeof createVillagerMesh>;
type TurnipKind = 'white' | 'gold' | 'rotten';

interface TurnipItem {
  kind: TurnipKind;
  mesh: THREE.Group;
  shadow: THREE.Mesh;
  shadowMat: THREE.MeshBasicMaterial;
  auraRing?: THREE.Mesh;
  auraMat?: THREE.MeshBasicMaterial;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  state: 'falling' | 'popped' | 'grounded';
  groundAge: number;
  maxGroundAge: number;
  pickupDelay: number;
  spinPhase: number;
}

interface BurstEffect {
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  sparks: { mesh: THREE.Mesh; vx: number; vy: number; vz: number }[];
  elapsed: number;
  duration: number;
}

interface StampedeActor {
  player: PlayerState;
  rig: VillagerRig;
  ringMesh: THREE.Mesh;
  dizzyGroup: THREE.Group;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  knockVx: number;
  knockVz: number;
  facing: number;
  dashTimer: number;
  dashCooldown: number;
  dashDirX: number;
  dashDirZ: number;
  dizzyTimer: number;
  bonkImmunity: number;
  score: number;
  prevA: boolean;
}

const DURATION_SEC = 28;
const FRENZY_START_SEC = 18;
const ARENA_HALF = 5.95;
const SPAWN_HALF = 5.3;
const MOVE_SPEED = 5.0;
const DASH_SPEED = 11.4;
const DASH_DURATION = 0.23;
const DASH_COOLDOWN = 1.0;
const DIZZY_DURATION = 1.2;
const GRAVITY = 22;
const MAX_ACTIVE_TURNIPS = 24;
const RANK_COINS: readonly [number, number, number, number] = [10, 6, 3, 1];

function createDizzyStarsGroup(): THREE.Group {
  const group = new THREE.Group();
  const starGeo = new THREE.OctahedronGeometry(0.11, 0);
  const starMat = new THREE.MeshStandardMaterial({
    color: 0xffdf3b,
    emissive: 0xffb300,
    emissiveIntensity: 0.45,
    roughness: 0.3,
    flatShading: true,
  });

  for (let i = 0; i < 3; i++) {
    const angle = (i / 3) * Math.PI * 2;
    const star = new THREE.Mesh(starGeo, starMat);
    star.position.set(Math.cos(angle) * 0.45, 0, Math.sin(angle) * 0.45);
    group.add(star);
  }
  applyOrigamiStyle(group, { creaseOpacity: 0.36, thresholdAngle: 22 });
  group.visible = false;
  return group;
}

function createMeadowTree(scale = 1): THREE.Group {
  const tree = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.34, 1.5, 6),
    new THREE.MeshStandardMaterial({ color: 0x8e5d38, roughness: 0.9, flatShading: true }),
  );
  trunk.position.y = 0.75;
  trunk.castShadow = true;
  tree.add(trunk);

  const canopyMat = new THREE.MeshStandardMaterial({
    color: 0x4db54e,
    roughness: 0.78,
    flatShading: true,
  });
  const lower = new THREE.Mesh(new THREE.DodecahedronGeometry(1.15, 0), canopyMat);
  lower.position.y = 1.9;
  lower.castShadow = true;
  tree.add(lower);

  const upper = new THREE.Mesh(new THREE.DodecahedronGeometry(0.85, 0), canopyMat);
  upper.position.set(0.22, 2.55, -0.1);
  upper.castShadow = true;
  tree.add(upper);

  tree.scale.setScalar(scale);
  return tree;
}

function disposeObjectTree(
  root: THREE.Object3D,
  excludedRoots?: ReadonlySet<THREE.Object3D>,
): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();

  const walk = (obj: THREE.Object3D): void => {
    if (excludedRoots?.has(obj)) return;
    if (obj instanceof THREE.LineSegments) {
      if (obj.geometry) {
        geometries.add(obj.geometry);
      }
      // Preserve globally cached LineBasicMaterial from applyOrigamiStyle
    } else {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) {
        geometries.add(mesh.geometry);
      }
      if (mesh.material) {
        if (Array.isArray(mesh.material)) {
          for (const m of mesh.material) {
            if (!(m instanceof THREE.LineBasicMaterial)) {
              materials.add(m);
            }
          }
        } else if (!(mesh.material instanceof THREE.LineBasicMaterial)) {
          materials.add(mesh.material);
        }
      }
    }
    for (const child of obj.children) {
      walk(child);
    }
  };

  walk(root);

  for (const g of geometries) {
    g.dispose();
  }
  for (const m of materials) {
    m.dispose();
  }
}

export function createTurnipStampede(ctx: MiniGameContext): MiniGameInstance {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xa6e3ff);
  scene.fog = new THREE.Fog(0xa6e3ff, 26, 58);

  const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.5, 95);
  camera.position.set(0, 13.4, 13.0);
  camera.lookAt(0, 0.15, 0.35);

  // Sunny meadow lighting
  const hemi = new THREE.HemisphereLight(0xfffbe6, 0x5ca84f, 0.95);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff5d4, 1.32);
  sun.position.set(10, 18, 9);
  sun.castShadow = true;
  sun.shadow.mapSize.width = 1024;
  sun.shadow.mapSize.height = 1024;
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 46;
  const shadowExtent = 11;
  sun.shadow.camera.left = -shadowExtent;
  sun.shadow.camera.right = shadowExtent;
  sun.shadow.camera.top = shadowExtent;
  sun.shadow.camera.bottom = -shadowExtent;
  sun.shadow.bias = -0.001;
  scene.add(sun);

  const fill = new THREE.DirectionalLight(0xb5ebff, 0.3);
  fill.position.set(-9, 7, -8);
  scene.add(fill);

  // Static origami arena group (meadow, fence, wildflowers, trees)
  const arenaGroup = new THREE.Group();
  scene.add(arenaGroup);

  // Lush Town Hall meadow floor
  const outerGround = new THREE.Mesh(
    new THREE.PlaneGeometry(46, 46),
    new THREE.MeshStandardMaterial({ color: 0x67c459, roughness: 0.92 }),
  );
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.y = -0.02;
  outerGround.receiveShadow = true;
  arenaGroup.add(outerGround);

  // Mowed sunny playfield patch
  const playfield = new THREE.Mesh(
    new THREE.PlaneGeometry(ARENA_HALF * 2 + 0.5, ARENA_HALF * 2 + 0.5),
    new THREE.MeshStandardMaterial({ color: 0x84dc6a, roughness: 0.88 }),
  );
  playfield.rotation.x = -Math.PI / 2;
  playfield.position.y = 0;
  playfield.receiveShadow = true;
  arenaGroup.add(playfield);

  // Decorative checkered grass stripes for great speed/motion readability
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0x79d360,
    roughness: 0.9,
  });
  for (let i = -2; i <= 2; i += 2) {
    const stripe = new THREE.Mesh(
      new THREE.PlaneGeometry(ARENA_HALF * 2 + 0.4, 2.0),
      stripeMat,
    );
    stripe.rotation.x = -Math.PI / 2;
    stripe.position.set(0, 0.005, i * 2.0);
    stripe.receiveShadow = true;
    arenaGroup.add(stripe);
  }

  // Wooden meadow fence around the arena
  const fencePostGeo = new THREE.CylinderGeometry(0.14, 0.16, 1.05, 6);
  const fenceWoodMat = new THREE.MeshStandardMaterial({
    color: 0xc28a52,
    roughness: 0.82,
    flatShading: true,
  });
  const fenceDarkMat = new THREE.MeshStandardMaterial({
    color: 0x9b6839,
    roughness: 0.85,
    flatShading: true,
  });

  const fenceCoord = ARENA_HALF + 0.35;
  const postsPerSide = 7;

  // North, West, East full-height posts & rails; South slightly lower so camera view stays clear
  for (let i = 0; i < postsPerSide; i++) {
    const frac = -1 + (2 * i) / (postsPerSide - 1);
    const offset = frac * fenceCoord;

    const northPost = new THREE.Mesh(fencePostGeo, fenceWoodMat);
    northPost.position.set(offset, 0.52, -fenceCoord);
    northPost.castShadow = true;
    arenaGroup.add(northPost);

    const southPost = new THREE.Mesh(fencePostGeo, fenceWoodMat);
    southPost.scale.set(0.9, 0.55, 0.9);
    southPost.position.set(offset, 0.28, fenceCoord);
    arenaGroup.add(southPost);

    if (i > 0 && i < postsPerSide - 1) {
      const westPost = new THREE.Mesh(fencePostGeo, fenceWoodMat);
      westPost.position.set(-fenceCoord, 0.52, offset);
      westPost.castShadow = true;
      arenaGroup.add(westPost);

      const eastPost = new THREE.Mesh(fencePostGeo, fenceWoodMat);
      eastPost.position.set(fenceCoord, 0.52, offset);
      eastPost.castShadow = true;
      arenaGroup.add(eastPost);
    }
  }

  const railLen = fenceCoord * 2 + 0.2;
  const hRailGeo = new THREE.BoxGeometry(railLen, 0.12, 0.1);
  const vRailGeo = new THREE.BoxGeometry(0.1, 0.12, railLen);

  for (const ry of [0.35, 0.76]) {
    const northRail = new THREE.Mesh(hRailGeo, fenceDarkMat);
    northRail.position.set(0, ry, -fenceCoord);
    northRail.castShadow = true;
    arenaGroup.add(northRail);

    const westRail = new THREE.Mesh(vRailGeo, fenceDarkMat);
    westRail.position.set(-fenceCoord, ry, 0);
    westRail.castShadow = true;
    arenaGroup.add(westRail);

    const eastRail = new THREE.Mesh(vRailGeo, fenceDarkMat);
    eastRail.position.set(fenceCoord, ry, 0);
    eastRail.castShadow = true;
    arenaGroup.add(eastRail);
  }

  // Low front rail
  const southRail = new THREE.Mesh(hRailGeo, fenceDarkMat);
  southRail.position.set(0, 0.34, fenceCoord);
  arenaGroup.add(southRail);

  // Grass tufts & wildflowers inside/outside meadow
  const tuftGeo = new THREE.ConeGeometry(0.11, 0.34, 4);
  const tuftMat = new THREE.MeshStandardMaterial({
    color: 0x4ca843,
    roughness: 0.85,
    flatShading: true,
  });
  const flowerColors = [0xffe066, 0xff9ec7, 0xffffff];
  const flowerMats = flowerColors.map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, flatShading: true }),
  );
  const flowerGeo = new THREE.DodecahedronGeometry(0.09, 0);

  for (let i = 0; i < 28; i++) {
    const angle = (i / 28) * Math.PI * 2;
    const radius = 7.4 + (i % 4) * 1.15;
    const gx = Math.cos(angle) * radius;
    const gz = Math.sin(angle) * radius;
    if (gz > 7.2) continue;
    if (Math.abs(gx) < fenceCoord + 0.75 && Math.abs(gz) < fenceCoord + 0.75) continue;

    for (let b = 0; b < 3; b++) {
      const blade = new THREE.Mesh(tuftGeo, tuftMat);
      blade.position.set(gx + (b - 1) * 0.12, 0.14, gz + ((b % 2) - 0.5) * 0.1);
      blade.rotation.z = (b - 1) * 0.24;
      arenaGroup.add(blade);
    }
    if (i % 2 === 0) {
      const flower = new THREE.Mesh(flowerGeo, flowerMats[i % flowerMats.length]);
      flower.position.set(gx, 0.24, gz);
      arenaGroup.add(flower);
    }
  }

  // Framing cozy low-poly trees behind the north/side fence
  const treePlacements: [number, number, number][] = [
    [-8.4, -7.8, 1.15],
    [-4.2, -8.5, 0.95],
    [4.4, -8.4, 1.05],
    [8.5, -7.5, 1.1],
    [-8.8, -1.5, 0.9],
    [8.8, -1.8, 0.95],
  ];
  for (const [tx, tz, ts] of treePlacements) {
    const tree = createMeadowTree(ts);
    tree.position.set(tx, 0, tz);
    arenaGroup.add(tree);
  }

  applyOrigamiStyle(arenaGroup, { creaseOpacity: 0.36, thresholdAngle: 22 });

  // Spawn 4 villagers
  const spawnCoords: [number, number][] = [
    [-2.6, -2.4],
    [2.6, -2.4],
    [-2.6, 2.4],
    [2.6, 2.4],
  ];
  const playerRingGeo = new THREE.RingGeometry(0.42, 0.57, 8);
  playerRingGeo.rotateX(-Math.PI / 2);

  const actors: StampedeActor[] = [];
  for (let i = 0; i < ctx.players.length; i++) {
    const player = ctx.players[i];
    const [sx, sz] = spawnCoords[i % spawnCoords.length];
    const rig = createVillagerMesh(player.villagerId);
    rig.group.position.set(sx, 0, sz);
    rig.group.traverse((child) => {
      const m = child as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
      }
    });
    scene.add(rig.group);

    const ringMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(player.color),
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
    });
    const ringMesh = new THREE.Mesh(playerRingGeo, ringMat);
    ringMesh.position.set(sx, 0.03, sz);
    scene.add(ringMesh);

    const dizzyGroup = createDizzyStarsGroup();
    dizzyGroup.position.set(sx, 1.6, sz);
    scene.add(dizzyGroup);

    const facing = Math.atan2(-sx, -sz);
    rig.group.rotation.y = facing;

    actors.push({
      player,
      rig,
      ringMesh,
      dizzyGroup,
      x: sx,
      y: 0,
      z: sz,
      vx: 0,
      vy: 0,
      vz: 0,
      knockVx: 0,
      knockVz: 0,
      facing,
      dashTimer: 0,
      dashCooldown: 0,
      dashDirX: Math.sin(facing),
      dashDirZ: Math.cos(facing),
      dizzyTimer: 0,
      bonkImmunity: 0,
      score: 0,
      prevA: false,
    });
  }

  // Shared turnip/VFX geometries
  const shadowGeo = new THREE.CircleGeometry(0.46, 8);
  shadowGeo.rotateX(-Math.PI / 2);
  const auraRingGeo = new THREE.RingGeometry(0.52, 0.72, 8);
  auraRingGeo.rotateX(-Math.PI / 2);
  const burstRingGeo = new THREE.RingGeometry(0.24, 0.44, 8);
  burstRingGeo.rotateX(-Math.PI / 2);
  const sparkGeo = new THREE.OctahedronGeometry(0.11, 0);

  const turnips: TurnipItem[] = [];
  const turnipPool: Record<TurnipKind, THREE.Group[]> = {
    white: [],
    gold: [],
    rotten: [],
  };
  const bursts: BurstEffect[] = [];

  let elapsed = 0;
  let spawnTimer = 0.25;
  let lastCountdownBeep = 4;
  let frenzyAnnounced = false;
  let finished = false;

  function spawnBurst(x: number, y: number, z: number, colorHex: number, count = 6): void {
    const ringMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(burstRingGeo, ringMat);
    ring.position.set(x, Math.max(0.08, y), z);
    scene.add(ring);

    const sparkMat = new THREE.MeshBasicMaterial({ color: colorHex });
    const sparks: BurstEffect['sparks'] = [];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 2.0 + Math.random() * 2.2;
      const mesh = new THREE.Mesh(sparkGeo, sparkMat);
      mesh.position.set(x, y + 0.25, z);
      scene.add(mesh);
      sparks.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 3.0 + Math.random() * 2.2,
        vz: Math.sin(a) * spd,
      });
    }

    bursts.push({
      ring,
      ringMat,
      sparks,
      elapsed: 0,
      duration: 0.45,
    });
  }

  function addTurnip(
    kind: TurnipKind,
    x: number,
    z: number,
    mode: 'falling' | 'grounded' | 'popped',
    vx = 0,
    vy = 0,
    vz = 0,
  ): void {
    const pooled = turnipPool[kind].pop();
    const mesh = pooled ?? createTurnipMesh(kind);
    mesh.visible = true;
    if (!pooled) {
      mesh.traverse((child) => {
        const m = child as THREE.Mesh;
        if (m.isMesh) {
          m.castShadow = true;
        }
      });
    }

    const startY = mode === 'falling' ? 10.5 : mode === 'popped' ? 0.65 : 0.28;
    mesh.position.set(x, startY, z);
    scene.add(mesh);

    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x162914,
      transparent: true,
      opacity: mode === 'falling' ? 0.22 : 0.42,
    });
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.position.set(x, 0.025, z);
    scene.add(shadow);

    let auraRing: THREE.Mesh | undefined;
    let auraMat: THREE.MeshBasicMaterial | undefined;
    if (kind === 'gold' || kind === 'rotten') {
      auraMat = new THREE.MeshBasicMaterial({
        color: kind === 'gold' ? 0xffd700 : 0x9b51e0,
        transparent: true,
        opacity: kind === 'gold' ? 0.85 : 0.62,
        side: THREE.DoubleSide,
      });
      auraRing = new THREE.Mesh(auraRingGeo, auraMat);
      auraRing.position.set(x, 0.032, z);
      scene.add(auraRing);
    }

    turnips.push({
      kind,
      mesh,
      shadow,
      shadowMat,
      auraRing,
      auraMat,
      x,
      y: startY,
      z,
      vx,
      vy,
      vz,
      state: mode,
      groundAge: 0,
      maxGroundAge: kind === 'gold' ? 6.5 : 7.5,
      pickupDelay: mode === 'popped' ? 0.45 : 0,
      spinPhase: Math.random() * Math.PI * 2,
    });
  }

  function removeTurnipAt(index: number): void {
    const t = turnips[index];
    scene.remove(t.mesh);
    t.mesh.visible = true;
    turnipPool[t.kind].push(t.mesh);
    scene.remove(t.shadow);
    t.shadowMat.dispose();
    if (t.auraRing && t.auraMat) {
      scene.remove(t.auraRing);
      t.auraMat.dispose();
    }
    turnips.splice(index, 1);
  }

  function spawnRainTurnip(): void {
    if (turnips.length >= MAX_ACTIVE_TURNIPS) return;
    const roll = Math.random();
    const kind: TurnipKind =
      roll < 0.19 ? 'gold' : roll < 0.39 ? 'rotten' : 'white';

    const x = (Math.random() * 2 - 1) * SPAWN_HALF;
    const z = (Math.random() * 2 - 1) * SPAWN_HALF;
    addTurnip(kind, x, z, 'falling', 0, -8.8, 0);
  }

  // Initial starter turnips on the meadow so frame 1 is immediately exciting
  const starterSpots: [number, number, TurnipKind][] = [
    [0, 0, 'gold'],
    [-1.9, 0, 'white'],
    [1.9, 0, 'white'],
    [0, -1.9, 'white'],
    [0, 1.9, 'white'],
  ];
  for (const [sx, sz, sk] of starterSpots) {
    addTurnip(sk, sx, sz, 'grounded');
  }

  function collectTurnip(actor: StampedeActor, turnip: TurnipItem): void {
    const seat = actor.player.seatIndex;
    if (turnip.kind === 'white') {
      actor.score += 1;
      ctx.audio.playCoin();
      ctx.onHaptic(seat, 'tap');
      spawnBurst(turnip.x, 0.35, turnip.z, 0xc8ff8a, 5);
    } else if (turnip.kind === 'gold') {
      actor.score += 3;
      ctx.audio.playCoin();
      ctx.onHaptic(seat, 'win');
      spawnBurst(turnip.x, 0.45, turnip.z, 0xffd700, 9);
    } else {
      actor.score = Math.max(0, actor.score - 2);
      actor.dizzyTimer = DIZZY_DURATION;
      actor.dashTimer = 0;
      ctx.audio.playNegative();
      ctx.onHaptic(seat, 'bonk');
      spawnBurst(turnip.x, 0.5, turnip.z, 0x9b51e0, 8);
    }
  }

  function computeAiInput(actor: StampedeActor): ControllerState {
    if (actor.dizzyTimer > 0) {
      return EMPTY_INPUT;
    }

    let bestTargetX = 0;
    let bestTargetZ = 0;
    let bestValue = -Infinity;
    let bestIsGold = false;
    let bestDist = 99;

    for (const t of turnips) {
      if (t.kind === 'rotten') continue;
      if (t.pickupDelay > 0.25) continue;

      const dist = Math.hypot(t.x - actor.x, t.z - actor.z);
      // Estimate time until turnip lands
      const fallWait = t.state === 'falling' ? t.y / 8.8 : 0;
      const baseWeight = t.kind === 'gold' ? 38 : 13;
      let val = baseWeight - dist * 2.8 - fallWait * 4.5;

      // Penalize if a rotten turnip is sitting right on top of it
      for (const other of turnips) {
        if (other.kind !== 'rotten') continue;
        const rd = Math.hypot(other.x - t.x, other.z - t.z);
        if (rd < 1.3) val -= 16;
      }

      if (val > bestValue) {
        bestValue = val;
        bestTargetX = t.x;
        bestTargetZ = t.z;
        bestIsGold = t.kind === 'gold';
        bestDist = dist;
      }
    }

    let dirX = bestTargetX - actor.x;
    let dirZ = bestTargetZ - actor.z;
    const len = Math.hypot(dirX, dirZ);
    if (len > 0.1) {
      dirX /= len;
      dirZ /= len;
    } else {
      dirX = 0;
      dirZ = 0;
    }

    // Steer away from nearby rotten turnips (both grounded & falling shadows)
    for (const t of turnips) {
      if (t.kind !== 'rotten') continue;
      const rx = actor.x - t.x;
      const rz = actor.z - t.z;
      const rDist = Math.hypot(rx, rz);
      const dangerRadius = t.state === 'falling' && t.y < 4.5 ? 1.85 : 1.55;
      if (rDist > 0.01 && rDist < dangerRadius) {
        const push = ((dangerRadius - rDist) / dangerRadius) * 2.6;
        dirX += (rx / rDist) * push;
        dirZ += (rz / rDist) * push;
      }
    }

    const finalLen = Math.hypot(dirX, dirZ);
    if (finalLen > 0.01) {
      dirX /= finalLen;
      dirZ /= finalLen;
    }

    // Decide whether to Dash (A)
    let wantDash = false;
    if (actor.dashCooldown <= 0 && actor.dashTimer <= 0) {
      if (bestIsGold && bestDist > 1.6 && bestDist < 4.6) {
        wantDash = true;
      } else {
        // Check if we can bonk a nearby rival holding turnips
        const aggro =
          actor.player.personality === 'chaotic' || actor.player.personality === 'cranky'
            ? 0.08
            : 0.03;
        for (const other of actors) {
          if (other === actor || other.score <= 0 || other.bonkImmunity > 0) continue;
          const rx = other.x - actor.x;
          const rz = other.z - actor.z;
          const rDist = Math.hypot(rx, rz);
          if (rDist > 1.0 && rDist < 2.6 && Math.random() < aggro) {
            dirX = rx / rDist;
            dirZ = rz / rDist;
            wantDash = true;
            break;
          }
        }
      }
    }

    return {
      dx: dirX,
      dy: dirZ,
      a: wantDash && !actor.prevA,
      b: false,
      x: false,
      y: false,
    };
  }

  function buildHudSnapshot(): MiniGameHudSnapshot {
    const timeLeft = Math.max(0, DURATION_SEC - elapsed);
    const seatScores: [string, string, string, string] = ['0 pts', '0 pts', '0 pts', '0 pts'];
    for (const actor of actors) {
      const seat = actor.player.seatIndex;
      if (seat >= 0 && seat < 4) {
        seatScores[seat] = `${actor.score} pts`;
      }
    }

    let banner: string | undefined;
    if (finished) {
      const topScore = Math.max(...actors.map((a) => a.score));
      const tops = actors.filter((a) => a.score === topScore);
      banner =
        tops.length === 1
          ? `${tops[0].player.name.toUpperCase()} WINS THE HARVEST!`
          : 'HARVEST TIE!';
    } else if (elapsed < 1.7) {
      banner = 'GRAB GOLDEN TURNIPS! DODGE PURPLE!';
    } else if (elapsed >= FRENZY_START_SEC && elapsed < FRENZY_START_SEC + 2.4) {
      banner = 'TURNIP FRENZY!';
    } else if (timeLeft <= 3.1 && timeLeft > 0) {
      banner = 'FINAL SECONDS!';
    }

    return { timeLeft, seatScores, banner };
  }

  return {
    id: 'turnip_stampede',
    scene,
    camera,

    resize(width: number, height: number): void {
      if (height <= 0) return;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    },

    update(rawDt: number, inputs: readonly ControllerState[]): MiniGameHudSnapshot {
      const dt = Math.min(Math.max(rawDt, 0), 0.05);

      if (!finished) {
        elapsed += dt;

        // Countdown audio cues
        const timeLeft = DURATION_SEC - elapsed;
        const ceilLeft = Math.ceil(timeLeft);
        if (ceilLeft <= 3 && ceilLeft >= 1 && ceilLeft < lastCountdownBeep) {
          lastCountdownBeep = ceilLeft;
          ctx.audio.playCountdown(false);
        }

        if (!frenzyAnnounced && elapsed >= FRENZY_START_SEC) {
          frenzyAnnounced = true;
          ctx.audio.playCountdown(false);
        }

        // Turnip rain cadence
        spawnTimer -= dt;
        if (spawnTimer <= 0) {
          spawnRainTurnip();
          const inFrenzy = elapsed >= FRENZY_START_SEC;
          spawnTimer = inFrenzy ? 0.27 : 0.42;
        }

        if (elapsed >= DURATION_SEC) {
          finished = true;
          ctx.audio.playCountdown(true);
          const topScore = Math.max(...actors.map((a) => a.score));
          for (const actor of actors) {
            if (actor.score === topScore) {
              ctx.onHaptic(actor.player.seatIndex, 'win');
            }
          }
        }
      }

      // Update villagers
      for (const actor of actors) {
        const seat = actor.player.seatIndex;
        const ctrl =
          actor.player.mode === 'ai'
            ? computeAiInput(actor)
            : (inputs[seat] ?? EMPTY_INPUT);

        const pressedA = ctrl.a && !actor.prevA;
        actor.prevA = ctrl.a;

        actor.dashCooldown = Math.max(0, actor.dashCooldown - dt);
        actor.bonkImmunity = Math.max(0, actor.bonkImmunity - dt);

        if (finished) {
          const topScore = Math.max(...actors.map((a) => a.score));
          const isWinner = actor.score === topScore;
          actor.dizzyGroup.visible = false;
          actor.rig.group.scale.setScalar(1);
          actor.rig.group.position.set(actor.x, 0, actor.z);
          animateVillagerRig(actor.rig, dt, false, isWinner);
          continue;
        }

        // Knockback decay
        const knockDecay = Math.exp(-6.2 * dt);
        actor.knockVx *= knockDecay;
        actor.knockVz *= knockDecay;

        // Vertical hop (from bonk pop)
        if (actor.y > 0 || actor.vy > 0) {
          actor.vy -= GRAVITY * dt;
          actor.y += actor.vy * dt;
          if (actor.y < 0) {
            actor.y = 0;
            actor.vy = 0;
          }
        }

        // Dizzy state from Rotten Turnip
        if (actor.dizzyTimer > 0) {
          actor.dizzyTimer = Math.max(0, actor.dizzyTimer - dt);
          actor.facing += dt * 11.5;
          actor.x += actor.knockVx * dt;
          actor.z += actor.knockVz * dt;
          actor.x = THREE.MathUtils.clamp(actor.x, -ARENA_HALF, ARENA_HALF);
          actor.z = THREE.MathUtils.clamp(actor.z, -ARENA_HALF, ARENA_HALF);

          actor.rig.group.position.set(actor.x, actor.y, actor.z);
          actor.rig.group.rotation.y = actor.facing;
          actor.rig.group.scale.setScalar(1);
          actor.ringMesh.position.set(actor.x, 0.03, actor.z);

          actor.dizzyGroup.visible = true;
          actor.dizzyGroup.position.set(actor.x, actor.y + 1.62, actor.z);
          actor.dizzyGroup.rotation.y += dt * 6.5;

          animateVillagerRig(actor.rig, dt, false, false);
          continue;
        } else {
          actor.dizzyGroup.visible = false;
        }

        // Normalize movement input
        let inX = ctrl.dx;
        let inZ = ctrl.dy;
        const mag = Math.hypot(inX, inZ);
        if (mag > 1) {
          inX /= mag;
          inZ /= mag;
        }
        const isMoving = mag > 0.14;

        // Trigger snappy Dash (A)
        if (pressedA && actor.dashCooldown <= 0 && actor.dashTimer <= 0) {
          actor.dashTimer = DASH_DURATION;
          actor.dashCooldown = DASH_COOLDOWN;
          actor.dashDirX = isMoving ? inX : Math.sin(actor.facing);
          actor.dashDirZ = isMoving ? inZ : Math.cos(actor.facing);
          const dLen = Math.hypot(actor.dashDirX, actor.dashDirZ) || 1;
          actor.dashDirX /= dLen;
          actor.dashDirZ /= dLen;
          actor.facing = Math.atan2(actor.dashDirX, actor.dashDirZ);
          ctx.audio.playHop();
          ctx.onHaptic(seat, 'tap');
          spawnBurst(actor.x, 0.16, actor.z, 0xffffff, 4);
        }

        if (actor.dashTimer > 0) {
          actor.dashTimer = Math.max(0, actor.dashTimer - dt);
          actor.vx = actor.dashDirX * DASH_SPEED;
          actor.vz = actor.dashDirZ * DASH_SPEED;
        } else {
          const targetVx = isMoving ? inX * MOVE_SPEED : 0;
          const targetVz = isMoving ? inZ * MOVE_SPEED : 0;
          actor.vx = THREE.MathUtils.lerp(actor.vx, targetVx, Math.min(1, dt * 15));
          actor.vz = THREE.MathUtils.lerp(actor.vz, targetVz, Math.min(1, dt * 15));

          if (isMoving) {
            const desiredFacing = Math.atan2(inX, inZ);
            let diff = desiredFacing - actor.facing;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            actor.facing += diff * Math.min(1, dt * 14);
          }
        }

        actor.x += (actor.vx + actor.knockVx) * dt;
        actor.z += (actor.vz + actor.knockVz) * dt;
        actor.x = THREE.MathUtils.clamp(actor.x, -ARENA_HALF, ARENA_HALF);
        actor.z = THREE.MathUtils.clamp(actor.z, -ARENA_HALF, ARENA_HALF);

        actor.rig.group.position.set(actor.x, actor.y, actor.z);
        actor.rig.group.rotation.y = actor.facing;
        if (actor.dashTimer > 0) {
          actor.rig.group.scale.set(0.88, 0.9, 1.24);
        } else {
          actor.rig.group.scale.setScalar(1);
        }
        actor.ringMesh.position.set(actor.x, 0.03, actor.z);

        animateVillagerRig(actor.rig, dt, isMoving || actor.dashTimer > 0, false);
      }

      // Rival dash bonks & soft body separation
      if (!finished) {
        for (let i = 0; i < actors.length; i++) {
          const a = actors[i];
          for (let j = i + 1; j < actors.length; j++) {
            const b = actors[j];
            const dx = b.x - a.x;
            const dz = b.z - a.z;
            const dist = Math.hypot(dx, dz);

            // Dash bonk collision
            if (dist < 1.08) {
              const nx = dist > 0.01 ? dx / dist : 1;
              const nz = dist > 0.01 ? dz / dist : 0;

              if (a.dashTimer > 0 && b.bonkImmunity <= 0) {
                b.bonkImmunity = 0.65;
                b.knockVx += nx * 7.6;
                b.knockVz += nz * 7.6;
                b.vy = 3.2;
                a.dashTimer = 0;
                ctx.audio.playBonk();
                ctx.onHaptic(b.player.seatIndex, 'bonk');
                ctx.onHaptic(a.player.seatIndex, 'tap');
                spawnBurst((a.x + b.x) * 0.5, 0.55, (a.z + b.z) * 0.5, 0xffb84d, 7);

                if (b.score > 0) {
                  b.score -= 1;
                  const popAngle = Math.atan2(nz, nx) + (Math.random() - 0.5) * 1.1;
                  addTurnip(
                    'white',
                    b.x,
                    b.z,
                    'popped',
                    Math.cos(popAngle) * 3.1,
                    5.6,
                    Math.sin(popAngle) * 3.1,
                  );
                }
              } else if (b.dashTimer > 0 && a.bonkImmunity <= 0) {
                a.bonkImmunity = 0.65;
                a.knockVx -= nx * 7.6;
                a.knockVz -= nz * 7.6;
                a.vy = 3.2;
                b.dashTimer = 0;
                ctx.audio.playBonk();
                ctx.onHaptic(a.player.seatIndex, 'bonk');
                ctx.onHaptic(b.player.seatIndex, 'tap');
                spawnBurst((a.x + b.x) * 0.5, 0.55, (a.z + b.z) * 0.5, 0xffb84d, 7);

                if (a.score > 0) {
                  a.score -= 1;
                  const popAngle = Math.atan2(-nz, -nx) + (Math.random() - 0.5) * 1.1;
                  addTurnip(
                    'white',
                    a.x,
                    a.z,
                    'popped',
                    Math.cos(popAngle) * 3.1,
                    5.6,
                    Math.sin(popAngle) * 3.1,
                  );
                }
              }
            }

            // Soft separation handled in dedicated 2-pass solver below
          }
        }

        const minSep = 0.98;
        let separated = false;
        for (let pass = 0; pass < 2; pass++) {
          for (let i = 0; i < actors.length; i++) {
            const a = actors[i];
            for (let j = i + 1; j < actors.length; j++) {
              const b = actors[j];
              const dx = b.x - a.x;
              const dz = b.z - a.z;
              const dist = Math.hypot(dx, dz);
              if (dist < minSep) {
                const push = (minSep - dist) * 0.5;
                const angle = dist > 0.001 ? Math.atan2(dz, dx) : (i * 1.7 + j * 2.3);
                const nx = Math.cos(angle);
                const nz = Math.sin(angle);
                a.x = THREE.MathUtils.clamp(a.x - nx * push, -ARENA_HALF, ARENA_HALF);
                a.z = THREE.MathUtils.clamp(a.z - nz * push, -ARENA_HALF, ARENA_HALF);
                b.x = THREE.MathUtils.clamp(b.x + nx * push, -ARENA_HALF, ARENA_HALF);
                b.z = THREE.MathUtils.clamp(b.z + nz * push, -ARENA_HALF, ARENA_HALF);
                separated = true;
              }
            }
          }
        }
        if (separated) {
          for (const actor of actors) {
            actor.rig.group.position.x = actor.x;
            actor.rig.group.position.z = actor.z;
            actor.ringMesh.position.x = actor.x;
            actor.ringMesh.position.z = actor.z;
          }
        }
      }

      // Update turnips & check pickups
      for (let i = turnips.length - 1; i >= 0; i--) {
        const t = turnips[i];
        t.spinPhase += dt * (t.kind === 'gold' ? 3.8 : 2.1);
        t.pickupDelay = Math.max(0, t.pickupDelay - dt);

        if (t.state === 'falling') {
          t.y += t.vy * dt;
          if (t.y <= 0.28) {
            t.y = 0.28;
            t.vy = 0;
            t.state = 'grounded';
          }
          const heightFrac = THREE.MathUtils.clamp(1 - t.y / 10.5, 0, 1);
          t.shadow.scale.setScalar(0.35 + heightFrac * 0.72);
          t.shadowMat.opacity = 0.16 + heightFrac * 0.28;
        } else if (t.state === 'popped') {
          t.vy -= GRAVITY * dt;
          t.x += t.vx * dt;
          t.z += t.vz * dt;
          t.y += t.vy * dt;

          t.x = THREE.MathUtils.clamp(t.x, -SPAWN_HALF, SPAWN_HALF);
          t.z = THREE.MathUtils.clamp(t.z, -SPAWN_HALF, SPAWN_HALF);
          t.shadow.position.set(t.x, 0.025, t.z);
          if (t.auraRing) {
            t.auraRing.position.set(t.x, 0.032, t.z);
          }

          if (t.y <= 0.28) {
            t.y = 0.28;
            t.vx = 0;
            t.vy = 0;
            t.vz = 0;
            t.state = 'grounded';
          }
        } else {
          t.groundAge += dt;
          t.shadow.scale.setScalar(1.0);
          t.shadowMat.opacity = 0.42;

          // Blink before despawning
          if (t.groundAge > t.maxGroundAge - 1.4) {
            t.mesh.visible = Math.floor(t.groundAge * 14) % 2 === 0;
          }
          if (t.groundAge >= t.maxGroundAge) {
            removeTurnipAt(i);
            continue;
          }
        }

        const bobOffset = t.state === 'grounded' ? Math.sin(t.spinPhase * 1.4) * 0.07 : 0;
        t.mesh.position.set(t.x, t.y + bobOffset, t.z);
        t.mesh.rotation.y = t.spinPhase;

        if (t.auraRing && t.auraMat) {
          const pulse = 0.92 + Math.sin(t.spinPhase * 2.2) * 0.16;
          t.auraRing.scale.setScalar(pulse);
          t.auraRing.rotation.z = t.spinPhase;
        }

        // Check villager collection (grounded or landing right on villager)
        if (!finished && t.pickupDelay <= 0 && t.y < 0.95) {
          let collected = false;
          for (const actor of actors) {
            if (actor.dizzyTimer > 0 && t.kind === 'rotten') continue;
            if (actor.dizzyTimer > 0) continue;
            const d = Math.hypot(actor.x - t.x, actor.z - t.z);
            if (d < 0.94) {
              collectTurnip(actor, t);
              removeTurnipAt(i);
              collected = true;
              break;
            }
          }
          if (collected) continue;
        }
      }

      // Update pop / bonk bursts
      for (let i = bursts.length - 1; i >= 0; i--) {
        const b = bursts[i];
        b.elapsed += dt;
        const frac = b.elapsed / b.duration;
        if (frac >= 1) {
          scene.remove(b.ring);
          b.ringMat.dispose();
          const sparkMats = new Set<THREE.Material>();
          for (const sp of b.sparks) {
            scene.remove(sp.mesh);
            if (!Array.isArray(sp.mesh.material)) {
              sparkMats.add(sp.mesh.material);
            }
          }
          for (const m of sparkMats) {
            m.dispose();
          }
          bursts.splice(i, 1);
          continue;
        }

        b.ring.scale.setScalar(0.7 + frac * 2.6);
        b.ringMat.opacity = (1 - frac) * 0.85;

        for (const sp of b.sparks) {
          sp.vy -= 12 * dt;
          sp.mesh.position.x += sp.vx * dt;
          sp.mesh.position.y += sp.vy * dt;
          sp.mesh.position.z += sp.vz * dt;
          sp.mesh.scale.setScalar(Math.max(0.01, 1 - frac));
        }
      }

      return buildHudSnapshot();
    },

    isFinished(): boolean {
      return finished;
    },

    getResult(): MiniGameResult {
      const sorted = [...actors].sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return a.player.seatIndex - b.player.seatIndex;
      });

      const placements = sorted.map((a) => a.player.seatIndex);
      const coinRewards: [number, number, number, number] = [1, 1, 1, 1];
      const winners: number[] = [];

      let currentRank = 0;
      for (let i = 0; i < sorted.length; i++) {
        if (i > 0 && sorted[i].score !== sorted[i - 1].score) {
          currentRank = i;
        }
        const seat = sorted[i].player.seatIndex;
        const reward = RANK_COINS[Math.min(currentRank, 3)];
        if (seat >= 0 && seat < 4) {
          coinRewards[seat] = reward;
        }
        if (currentRank === 0) {
          winners.push(seat);
        }
      }

      const topScore = sorted[0]?.score ?? 0;
      const winnerNames = winners
        .map((s) => ctx.players.find((p) => p.seatIndex === s)?.name ?? `P${s + 1}`)
        .join(' & ');

      const headline =
        winners.length === 1
          ? `${winnerNames} harvested ${topScore} pts to win Turnip Stampede!`
          : `${winnerNames} tied at ${topScore} pts in Turnip Stampede!`;

      return {
        miniGameId: 'turnip_stampede',
        category: 'ffa',
        placements,
        coinRewards,
        headline,
        winners,
      };
    },

    dispose(): void {
      disposeObjectTree(scene);
      for (const pool of Object.values(turnipPool)) {
        for (const mesh of pool) {
          disposeObjectTree(mesh);
        }
        pool.length = 0;
      }
      playerRingGeo.dispose();
      shadowGeo.dispose();
      auraRingGeo.dispose();
      burstRingGeo.dispose();
      sparkGeo.dispose();
    },
  };
}

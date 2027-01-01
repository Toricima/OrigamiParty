import * as THREE from 'three';
import { EMPTY_INPUT, type ControllerState } from '@shared/protocol';
import type { MiniGameResult, PlayerState } from '@shared/types';
import { animateVillagerRig, createVillagerMesh } from '../three/models';
import { applyOrigamiStyle } from '../three/origami';
import type { MiniGameContext, MiniGameHudSnapshot, MiniGameInstance } from './types';

type VillagerRig = ReturnType<typeof createVillagerMesh>;
type TeamId = 'blue' | 'red';
type LanternOwner = 'neutral' | TeamId;

interface LanternNode {
  group: THREE.Group;
  bulb: THREE.Mesh;
  bulbMat: THREE.MeshStandardMaterial;
  halo: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  x: number;
  z: number;
  isGolden: boolean;
  owner: LanternOwner;
  bounceTimer: number;
  flipCooldown: number;
}

interface RelayActor {
  seatIndex: number;
  player: PlayerState;
  team: TeamId;
  rig: VillagerRig;
  ringMesh: THREE.Mesh;
  dizzyGroup: THREE.Group;
  x: number;
  z: number;
  vx: number;
  vz: number;
  facing: number;
  dashTimer: number;
  dashCooldown: number;
  dashDirX: number;
  dashDirZ: number;
  stunTimer: number;
  prevA: boolean;
  prevB: boolean;
  flipsCount: number;
}

interface SparkParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

const DURATION_SEC = 30;
const ARENA_HALF_X = 7.6;
const ARENA_HALF_Z = 5.1;
const MOVE_SPEED = 6.2;
const DASH_SPEED = 13.5;
const DASH_DURATION = 0.22;
const DASH_COOLDOWN = 1.1;
const STUN_DURATION = 0.65;
const LANTERN_RADIUS = 0.65;
const FLIP_RADIUS = 1.7;
const AUTO_FLIP_RADIUS = 1.2;
const MIN_SEP = 0.98;

const BLUE_HEX = '#3b82f6';
const RED_HEX = '#ef4444';
const NEUTRAL_HEX = '#fff3d1';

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

function createDizzyStars(): THREE.Group {
  const g = new THREE.Group();
  const geo = new THREE.OctahedronGeometry(0.11, 0);
  const mat = new THREE.MeshStandardMaterial({
    color: '#ffe066',
    emissive: '#ffb703',
    emissiveIntensity: 0.5,
    flatShading: true,
  });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const star = new THREE.Mesh(geo, mat);
    star.position.set(Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42);
    g.add(star);
  }
  g.visible = false;
  return g;
}

function disposeSceneTree(root: THREE.Object3D): void {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  root.traverse((obj) => {
    if (obj instanceof THREE.LineSegments) {
      if (obj.geometry) geos.add(obj.geometry);
    } else if (obj instanceof THREE.Mesh) {
      if (obj.geometry) geos.add(obj.geometry);
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) {
          if (!(m instanceof THREE.LineBasicMaterial)) mats.add(m);
        }
      } else if (obj.material && !(obj.material instanceof THREE.LineBasicMaterial)) {
        mats.add(obj.material);
      }
    }
  });
  for (const g of geos) g.dispose();
  for (const m of mats) m.dispose();
}

export function createLanternRelay(ctx: MiniGameContext): MiniGameInstance {
  const [blueSeats, redSeats] = resolve2v2Teams(ctx.teams?.groups);
  const teamOfSeat = new Map<number, TeamId>();
  for (const s of blueSeats) teamOfSeat.set(s, 'blue');
  for (const s of redSeats) teamOfSeat.set(s, 'red');

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#1d2752');
  scene.fog = new THREE.Fog('#222e61', 28, 66);

  const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.2, 110);
  camera.position.set(0, 14.5, 13.8);
  camera.lookAt(0, 0.2, 0.15);

  // Warm Twilight Festival Lighting
  scene.add(new THREE.HemisphereLight('#ffe9c2', '#3a4f7a', 1.05));
  const keyLight = new THREE.DirectionalLight('#fff2d4', 1.28);
  keyLight.position.set(10, 18, 12);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 2;
  keyLight.shadow.camera.far = 48;
  keyLight.shadow.camera.left = -12;
  keyLight.shadow.camera.right = 12;
  keyLight.shadow.camera.top = 10;
  keyLight.shadow.camera.bottom = -10;
  keyLight.shadow.bias = -0.001;
  scene.add(keyLight);

  const arenaGroup = new THREE.Group();
  scene.add(arenaGroup);

  // Outer twilight lawn
  const lawn = new THREE.Mesh(
    new THREE.PlaneGeometry(52, 52),
    new THREE.MeshStandardMaterial({ color: '#397d4d', roughness: 0.94 })
  );
  lawn.rotation.x = -Math.PI / 2;
  lawn.position.y = -0.04;
  lawn.receiveShadow = true;
  arenaGroup.add(lawn);

  // Cozy warm stone festival plaza floor
  const plaza = new THREE.Mesh(
    new THREE.BoxGeometry(ARENA_HALF_X * 2 + 1.0, 0.16, ARENA_HALF_Z * 2 + 1.0),
    new THREE.MeshStandardMaterial({ color: '#e6dcc8', roughness: 0.88, flatShading: true })
  );
  plaza.position.y = -0.08;
  plaza.receiveShadow = true;
  arenaGroup.add(plaza);

  // Subtle team-side floor strips on left (Blue) and right (Red)
  const blueTrim = new THREE.Mesh(
    new THREE.PlaneGeometry(1.4, ARENA_HALF_Z * 2 + 0.6),
    new THREE.MeshStandardMaterial({ color: '#6cb2ff', roughness: 0.85 })
  );
  blueTrim.rotation.x = -Math.PI / 2;
  blueTrim.position.set(-ARENA_HALF_X + 0.35, 0.008, 0);
  blueTrim.receiveShadow = true;
  arenaGroup.add(blueTrim);

  const redTrim = new THREE.Mesh(
    new THREE.PlaneGeometry(1.4, ARENA_HALF_Z * 2 + 0.6),
    new THREE.MeshStandardMaterial({ color: '#ff8a8a', roughness: 0.85 })
  );
  redTrim.rotation.x = -Math.PI / 2;
  redTrim.position.set(ARENA_HALF_X - 0.35, 0.008, 0);
  redTrim.receiveShadow = true;
  arenaGroup.add(redTrim);

  // Wooden perimeter border rails
  const woodMat = new THREE.MeshStandardMaterial({ color: '#8f5932', roughness: 0.84, flatShading: true });
  const fx = ARENA_HALF_X + 0.52;
  const fz = ARENA_HALF_Z + 0.52;
  const northWall = new THREE.Mesh(new THREE.BoxGeometry(fx * 2 + 0.4, 0.55, 0.32), woodMat);
  northWall.position.set(0, 0.275, -fz);
  northWall.castShadow = true;
  const southWall = new THREE.Mesh(new THREE.BoxGeometry(fx * 2 + 0.4, 0.32, 0.28), woodMat);
  southWall.position.set(0, 0.16, fz);
  const westWall = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.55, fz * 2 + 0.4), woodMat);
  westWall.position.set(-fx, 0.275, 0);
  westWall.castShadow = true;
  const eastWall = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.55, fz * 2 + 0.4), woodMat);
  eastWall.position.set(fx, 0.275, 0);
  eastWall.castShadow = true;
  arenaGroup.add(northWall, southWall, westWall, eastWall);

  applyOrigamiStyle(arenaGroup, { creaseOpacity: 0.34, thresholdAngle: 22 });

  // 7 Origami Paper Lantern Pedestals (center 2x Golden + 6 symmetric outer)
  const lanternCoords: Array<[number, number, boolean]> = [
    [0, 0, true],
    [-4.2, -2.7, false],
    [-4.2, 2.7, false],
    [0, -3.3, false],
    [0, 3.3, false],
    [4.2, -2.7, false],
    [4.2, 2.7, false],
  ];

  const lanterns: LanternNode[] = [];
  const postMat = new THREE.MeshStandardMaterial({ color: '#6b4226', roughness: 0.85, flatShading: true });
  const goldCapMat = new THREE.MeshStandardMaterial({ color: '#ffd32a', roughness: 0.35, metalness: 0.4, flatShading: true });
  const haloGeo = new THREE.RingGeometry(0.68, 0.96, 8);
  haloGeo.rotateX(-Math.PI / 2);

  for (const [lx, lz, isGolden] of lanternCoords) {
    const g = new THREE.Group();
    g.position.set(lx, 0, lz);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.54, 0.26, 8), postMat);
    base.position.y = 0.13;
    base.castShadow = true;
    base.receiveShadow = true;
    g.add(base);

    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.9, 6), postMat);
    stem.position.y = 0.65;
    g.add(stem);

    const bulbMat = new THREE.MeshStandardMaterial({
      color: isGolden ? '#ffe066' : NEUTRAL_HEX,
      emissive: isGolden ? '#ffb703' : '#d4b475',
      emissiveIntensity: isGolden ? 0.55 : 0.22,
      roughness: 0.38,
      flatShading: true,
    });
    const bulb = new THREE.Mesh(
      new THREE.OctahedronGeometry(isGolden ? 0.58 : 0.46, 0),
      bulbMat
    );
    bulb.position.y = 1.42;
    bulb.castShadow = true;
    g.add(bulb);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(isGolden ? 0.54 : 0.42, 0.28, 6), isGolden ? goldCapMat : postMat);
    cap.position.y = isGolden ? 1.98 : 1.88;
    g.add(cap);

    applyOrigamiStyle(g, { creaseOpacity: 0.36, thresholdAngle: 22 });

    const haloMat = new THREE.MeshBasicMaterial({
      color: isGolden ? '#ffd32a' : '#fff5d6',
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const halo = new THREE.Mesh(haloGeo, haloMat);
    halo.position.set(lx, 0.02, lz);
    scene.add(halo);
    scene.add(g);

    lanterns.push({
      group: g,
      bulb,
      bulbMat,
      halo,
      haloMat,
      x: lx,
      z: lz,
      isGolden,
      owner: 'neutral',
      bounceTimer: 0,
      flipCooldown: 0,
    });
  }

  // Spawn 4 villagers (Blue on left, Red on right)
  const actors: RelayActor[] = [];
  const ringGeo = new THREE.RingGeometry(0.45, 0.62, 8);
  ringGeo.rotateX(-Math.PI / 2);

  let blueIdx = 0;
  let redIdx = 0;
  for (let seat = 0; seat < 4; seat++) {
    const player = ctx.players[seat];
    const team = teamOfSeat.get(seat) ?? (seat < 2 ? 'blue' : 'red');
    const isBlue = team === 'blue';
    const slot = isBlue ? blueIdx++ : redIdx++;
    const x = isBlue ? -5.9 : 5.9;
    const z = slot === 0 ? -1.8 : 1.8;

    const rig = createVillagerMesh(player.villagerId);
    rig.group.position.set(x, 0, z);
    rig.group.rotation.y = isBlue ? Math.PI / 2 : -Math.PI / 2;
    scene.add(rig.group);

    const dizzyGroup = createDizzyStars();
    dizzyGroup.position.set(0, 1.95, 0);
    rig.group.add(dizzyGroup);

    const ringMesh = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: isBlue ? BLUE_HEX : RED_HEX, side: THREE.DoubleSide })
    );
    ringMesh.position.set(x, 0.03, z);
    scene.add(ringMesh);

    actors.push({
      seatIndex: seat,
      player,
      team,
      rig,
      ringMesh,
      dizzyGroup,
      x,
      z,
      vx: 0,
      vz: 0,
      facing: isBlue ? Math.PI / 2 : -Math.PI / 2,
      dashTimer: 0,
      dashCooldown: 0,
      dashDirX: isBlue ? 1 : -1,
      dashDirZ: 0,
      stunTimer: 0,
      prevA: false,
      prevB: false,
      flipsCount: 0,
    });
  }

  const particles: SparkParticle[] = [];
  const sparkGeo = new THREE.OctahedronGeometry(0.13, 0);
  function spawnBurst(x: number, y: number, z: number, color: string, count = 10): void {
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(sparkGeo, new THREE.MeshBasicMaterial({ color }));
      mesh.position.set(x, y, z);
      scene.add(mesh);
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 2.0 + Math.random() * 2.8;
      particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 2.8 + Math.random() * 2.8,
        vz: Math.sin(a) * spd,
        life: 0.55,
        maxLife: 0.55,
      });
    }
  }

  let elapsed = 0;
  let timeLeft = DURATION_SEC;
  let scoreTickAccum = 0;
  let blueScore = 0;
  let redScore = 0;
  let finished = false;
  let bannerText = '🏮 LIGHT LANTERNS FOR YOUR TEAM! CENTER = 2×!';
  let bannerTimer = 2.6;

  function flipLantern(lantern: LanternNode, actor: RelayActor): void {
    if (lantern.owner === actor.team || lantern.flipCooldown > 0) return;
    lantern.owner = actor.team;
    lantern.bounceTimer = 0.36;
    lantern.flipCooldown = 0.3;
    actor.flipsCount++;

    const hex = actor.team === 'blue' ? BLUE_HEX : RED_HEX;
    lantern.bulbMat.color.set(hex);
    lantern.bulbMat.emissive.set(hex);
    lantern.bulbMat.emissiveIntensity = lantern.isGolden ? 0.95 : 0.72;
    lantern.haloMat.color.set(hex);
    lantern.haloMat.opacity = 0.82;

    // Immediate bonus point on flip!
    const flipBonus = lantern.isGolden ? 2 : 1;
    if (actor.team === 'blue') blueScore += flipBonus;
    else redScore += flipBonus;

    spawnBurst(lantern.x, 1.45, lantern.z, hex, lantern.isGolden ? 14 : 9);
    ctx.audio.playCoin();
    ctx.onHaptic(actor.seatIndex, 'tap');
    if (lantern.isGolden) {
      bannerText = `✨ ${actor.player.name} LIT THE 2× GOLDEN LANTERN!`;
      bannerTimer = 1.5;
    }
  }

  function computeAiInput(actor: RelayActor): ControllerState {
    // Pick nearest lantern not owned by actor's team (prioritizing center Golden lantern)
    let bestLantern: LanternNode | null = null;
    let bestScore = -999;
    for (const l of lanterns) {
      if (l.owner === actor.team) continue;
      const d = Math.hypot(l.x - actor.x, l.z - actor.z);
      const priority = (l.isGolden ? 4.2 : 0) + (l.owner === 'neutral' ? 1.0 : 0.5) - d;
      if (priority > bestScore) {
        bestScore = priority;
        bestLantern = l;
      }
    }

    let tx = 0;
    let tz = 0;
    let wantA = false;
    let wantB = false;

    if (bestLantern) {
      tx = bestLantern.x - actor.x;
      tz = bestLantern.z - actor.z;
      const d = Math.hypot(tx, tz);
      if (d < FLIP_RADIUS) wantA = true;
    } else {
      // All lanterns owned! Patrol near center & bump enemies
      const enemy = actors.find((o) => o.team !== actor.team && o.stunTimer <= 0);
      if (enemy) {
        tx = enemy.x - actor.x;
        tz = enemy.z - actor.z;
        if (Math.hypot(tx, tz) < 2.2 && actor.dashCooldown <= 0) wantB = true;
      }
    }

    // Opportunistic dash bump if an enemy is right next to us
    if (!wantB && actor.dashCooldown <= 0) {
      for (const other of actors) {
        if (other.team === actor.team || other.stunTimer > 0) continue;
        if (Math.hypot(other.x - actor.x, other.z - actor.z) < 1.85) {
          wantB = true;
          break;
        }
      }
    }

    const len = Math.hypot(tx, tz) || 1;
    return {
      dx: tx / len,
      dy: tz / len,
      a: wantA,
      b: wantB,
      x: false,
      y: false,
    };
  }

  return {
    id: 'lantern_relay',
    scene,
    camera,
    resize(width: number, height: number): void {
      if (width <= 0 || height <= 0) return;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    },
    update(rawDt: number, inputs: readonly ControllerState[]): MiniGameHudSnapshot {
      const dt = Math.min(Math.max(rawDt, 0), 0.05);
      elapsed += dt;
      if (bannerTimer > 0) bannerTimer = Math.max(0, bannerTimer - dt);

      if (!finished) {
        timeLeft = Math.max(0, timeLeft - dt);

        // Score tick every 1.0s for controlled lanterns
        scoreTickAccum += dt;
        if (scoreTickAccum >= 1.0) {
          scoreTickAccum -= 1.0;
          for (const l of lanterns) {
            const pts = l.isGolden ? 2 : 1;
            if (l.owner === 'blue') blueScore += pts;
            else if (l.owner === 'red') redScore += pts;
          }
        }

        // Animate lanterns
        for (const l of lanterns) {
          l.flipCooldown = Math.max(0, l.flipCooldown - dt);
          l.bulb.rotation.y += dt * (l.isGolden ? 1.8 : 1.0);
          if (l.bounceTimer > 0) {
            l.bounceTimer = Math.max(0, l.bounceTimer - dt);
            const p = 1 - l.bounceTimer / 0.36;
            const s = 1 + Math.sin(p * Math.PI) * 0.28;
            l.group.scale.set(s, 2 - s * 0.9, s);
          } else {
            l.group.scale.set(1, 1, 1);
          }
        }

        // Update actors
        for (const actor of actors) {
          actor.dashCooldown = Math.max(0, actor.dashCooldown - dt);
          actor.stunTimer = Math.max(0, actor.stunTimer - dt);
          actor.dizzyGroup.visible = actor.stunTimer > 0;
          if (actor.stunTimer > 0) {
            actor.dizzyGroup.rotation.y += dt * 7.5;
            animateVillagerRig(actor.rig, dt, false, false);
            continue;
          }

          const ctrl =
            actor.player.mode === 'ai'
              ? computeAiInput(actor)
              : inputs[actor.seatIndex] ?? EMPTY_INPUT;

          const pressedA = ctrl.a && !actor.prevA;
          const pressedB = ctrl.b && !actor.prevB;
          actor.prevA = ctrl.a;
          actor.prevB = ctrl.b;

          let inX = ctrl.dx;
          let inZ = ctrl.dy;
          const mag = Math.hypot(inX, inZ);
          if (mag > 1) {
            inX /= mag;
            inZ /= mag;
          }
          const isMoving = mag > 0.14;

          if (pressedB && actor.dashCooldown <= 0 && actor.dashTimer <= 0) {
            actor.dashTimer = DASH_DURATION;
            actor.dashCooldown = DASH_COOLDOWN;
            actor.dashDirX = isMoving ? inX : Math.sin(actor.facing);
            actor.dashDirZ = isMoving ? inZ : Math.cos(actor.facing);
            const dLen = Math.hypot(actor.dashDirX, actor.dashDirZ) || 1;
            actor.dashDirX /= dLen;
            actor.dashDirZ /= dLen;
            actor.facing = Math.atan2(actor.dashDirX, actor.dashDirZ);
            ctx.audio.playHop();
            ctx.onHaptic(actor.seatIndex, 'tap');
            spawnBurst(actor.x, 0.2, actor.z, '#ffffff', 5);
          }

          if (actor.dashTimer > 0) {
            actor.dashTimer = Math.max(0, actor.dashTimer - dt);
            actor.vx = actor.dashDirX * DASH_SPEED;
            actor.vz = actor.dashDirZ * DASH_SPEED;
          } else {
            actor.vx = THREE.MathUtils.lerp(actor.vx, isMoving ? inX * MOVE_SPEED : 0, Math.min(1, dt * 15));
            actor.vz = THREE.MathUtils.lerp(actor.vz, isMoving ? inZ * MOVE_SPEED : 0, Math.min(1, dt * 15));
            if (isMoving) {
              const targetFacing = Math.atan2(inX, inZ);
              let diff = targetFacing - actor.facing;
              while (diff > Math.PI) diff -= Math.PI * 2;
              while (diff < -Math.PI) diff += Math.PI * 2;
              actor.facing += diff * Math.min(1, dt * 14);
            }
          }

          actor.x = THREE.MathUtils.clamp(actor.x + actor.vx * dt, -ARENA_HALF_X, ARENA_HALF_X);
          actor.z = THREE.MathUtils.clamp(actor.z + actor.vz * dt, -ARENA_HALF_Z, ARENA_HALF_Z);

          // Collide with lantern pedestals & check flip
          for (const l of lanterns) {
            const dx = actor.x - l.x;
            const dz = actor.z - l.z;
            const dist = Math.hypot(dx, dz);
            const minPed = LANTERN_RADIUS + 0.5;
            if (dist < minPed) {
              const ang = dist > 0.001 ? Math.atan2(dz, dx) : 0;
              actor.x = THREE.MathUtils.clamp(l.x + Math.cos(ang) * minPed, -ARENA_HALF_X, ARENA_HALF_X);
              actor.z = THREE.MathUtils.clamp(l.z + Math.sin(ang) * minPed, -ARENA_HALF_Z, ARENA_HALF_Z);
            }
            if ((pressedA && dist <= FLIP_RADIUS) || dist <= AUTO_FLIP_RADIUS) {
              flipLantern(l, actor);
            }
          }

          actor.rig.group.position.set(actor.x, 0, actor.z);
          actor.rig.group.rotation.y = actor.facing;
          actor.rig.group.scale.set(
            actor.dashTimer > 0 ? 0.88 : 1,
            actor.dashTimer > 0 ? 0.9 : 1,
            actor.dashTimer > 0 ? 1.24 : 1
          );
          actor.ringMesh.position.set(actor.x, 0.03, actor.z);
          animateVillagerRig(actor.rig, dt, isMoving || actor.dashTimer > 0, false);
        }

        // Dash bumps & 2-pass separation
        for (let pass = 0; pass < 2; pass++) {
          for (let i = 0; i < actors.length; i++) {
            const a = actors[i];
            for (let j = i + 1; j < actors.length; j++) {
              const b = actors[j];
              const dx = b.x - a.x;
              const dz = b.z - a.z;
              const dist = Math.hypot(dx, dz);

              if (pass === 0 && a.team !== b.team && dist < 1.25) {
                if (a.dashTimer > 0 && b.stunTimer <= 0) {
                  b.stunTimer = STUN_DURATION;
                  a.dashTimer = 0;
                  ctx.audio.playBonk();
                  ctx.onHaptic(b.seatIndex, 'bonk');
                  spawnBurst(b.x, 0.8, b.z, '#ffe066', 8);
                } else if (b.dashTimer > 0 && a.stunTimer <= 0) {
                  a.stunTimer = STUN_DURATION;
                  b.dashTimer = 0;
                  ctx.audio.playBonk();
                  ctx.onHaptic(a.seatIndex, 'bonk');
                  spawnBurst(a.x, 0.8, a.z, '#ffe066', 8);
                }
              }

              if (dist < MIN_SEP) {
                const ang = dist > 0.001 ? Math.atan2(dz, dx) : i * 1.5 + j * 2.1;
                const push = (MIN_SEP - dist) * 0.5;
                a.x = THREE.MathUtils.clamp(a.x - Math.cos(ang) * push, -ARENA_HALF_X, ARENA_HALF_X);
                a.z = THREE.MathUtils.clamp(a.z - Math.sin(ang) * push, -ARENA_HALF_Z, ARENA_HALF_Z);
                b.x = THREE.MathUtils.clamp(b.x + Math.cos(ang) * push, -ARENA_HALF_X, ARENA_HALF_X);
                b.z = THREE.MathUtils.clamp(b.z + Math.sin(ang) * push, -ARENA_HALF_Z, ARENA_HALF_Z);
              }
            }
          }
        }

        for (const actor of actors) {
          actor.rig.group.position.x = actor.x;
          actor.rig.group.position.z = actor.z;
          actor.ringMesh.position.x = actor.x;
          actor.ringMesh.position.z = actor.z;
        }

        if (timeLeft <= 0) {
          finished = true;
        }
      }

      // Particles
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
          (p.mesh.material as THREE.Material).dispose();
          particles.splice(i, 1);
        }
      }

      const seatScores = actors.map((a) =>
        a.team === 'blue' ? `🔵 ${blueScore} pts` : `🔴 ${redScore} pts`
      ) as [string, string, string, string];

      return {
        timeLeft,
        seatScores,
        banner: bannerTimer > 0 ? bannerText : undefined,
      };
    },
    isFinished(): boolean {
      return finished;
    },
    getResult(): MiniGameResult {
      const coinRewards: [number, number, number, number] = [0, 0, 0, 0];
      let winners: number[];
      let placements: number[];
      let headline: string;

      if (blueScore > redScore) {
        winners = [...blueSeats];
        placements = [...blueSeats, ...redSeats];
        for (const s of blueSeats) coinRewards[s] = 10;
        for (const s of redSeats) coinRewards[s] = 3;
        headline = `🔵 Blue Duo Lights Up the Plaza (${blueScore}–${redScore})!`;
      } else if (redScore > blueScore) {
        winners = [...redSeats];
        placements = [...redSeats, ...blueSeats];
        for (const s of redSeats) coinRewards[s] = 10;
        for (const s of blueSeats) coinRewards[s] = 3;
        headline = `🔴 Red Duo Lights Up the Plaza (${redScore}–${blueScore})!`;
      } else {
        winners = [0, 1, 2, 3];
        placements = [0, 1, 2, 3];
        for (let s = 0; s < 4; s++) coinRewards[s] = 6;
        headline = `🏮 Lantern Relay Tie (${blueScore}–${redScore})!`;
      }

      return {
        miniGameId: 'lantern_relay',
        category: '2v2',
        placements,
        coinRewards,
        headline,
        winners,
      };
    },
    dispose(): void {
      sparkGeo.dispose();
      ringGeo.dispose();
      haloGeo.dispose();
      disposeSceneTree(scene);
    },
  };
}

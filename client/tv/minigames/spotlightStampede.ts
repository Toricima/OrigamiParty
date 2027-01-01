import * as THREE from 'three';
import { EMPTY_INPUT, type ControllerState } from '@shared/protocol';
import type { MiniGameResult, PlayerState } from '@shared/types';
import { animateVillagerRig, createVillagerMesh } from '../three/models';
import { applyOrigamiStyle } from '../three/origami';
import type { MiniGameContext, MiniGameHudSnapshot, MiniGameInstance } from './types';

type VillagerRig = ReturnType<typeof createVillagerMesh>;

interface RunnerActor {
  seatIndex: number;
  player: PlayerState;
  rig: VillagerRig;
  ringMesh: THREE.Mesh;
  shieldMesh: THREE.Mesh;
  x: number;
  z: number;
  vx: number;
  vz: number;
  facing: number;
  hearts: number;
  eliminated: boolean;
  survivalTime: number;
  dashTimer: number;
  dashCooldown: number;
  dashDirX: number;
  dashDirZ: number;
  invulnTimer: number;
  prevA: boolean;
  aiWanderAngle: number;
  aiWanderTimer: number;
}

interface BurstParticle {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

const DURATION_SEC = 26;
const ARENA_HALF_X = 7.4;
const ARENA_HALF_Z = 4.9;
const STAMP_RADIUS = 2.05;
const SPOTLIGHT_SPEED = 7.6;
const RUNNER_SPEED = 5.6;
const DASH_SPEED = 12.6;
const DASH_DURATION = 0.22;
const DASH_COOLDOWN = 1.25;
const INVULN_DURATION = 1.05;
const PILLAR_RADIUS = 0.68;
const MIN_SEP = 0.96;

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

export function createSpotlightStampede(ctx: MiniGameContext): MiniGameInstance {
  const [soloSeat, trioSeats] = resolve1v3Teams(ctx.teams?.groups);
  const soloPlayer = ctx.players[soloSeat];

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#172042');
  scene.fog = new THREE.Fog('#1c2852', 28, 66);

  const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.2, 110);
  const baseCamPos = new THREE.Vector3(0, 15.2, 13.8);
  const camLookAt = new THREE.Vector3(0, 0.2, -0.35);
  camera.position.copy(baseCamPos);
  camera.lookAt(camLookAt);

  // Moody nocturnal courtyard lighting so the golden spotlight really pops!
  scene.add(new THREE.HemisphereLight('#b5c8ff', '#2a3758', 0.85));
  const moonLight = new THREE.DirectionalLight('#dce8ff', 0.95);
  moonLight.position.set(10, 18, 12);
  moonLight.castShadow = true;
  moonLight.shadow.mapSize.set(1024, 1024);
  moonLight.shadow.camera.near = 2;
  moonLight.shadow.camera.far = 48;
  moonLight.shadow.camera.left = -12;
  moonLight.shadow.camera.right = 12;
  moonLight.shadow.camera.top = 10;
  moonLight.shadow.camera.bottom = -10;
  moonLight.shadow.bias = -0.001;
  scene.add(moonLight);

  const arenaGroup = new THREE.Group();
  scene.add(arenaGroup);

  // Outer nocturnal grass
  const outerGrass = new THREE.Mesh(
    new THREE.PlaneGeometry(54, 54),
    new THREE.MeshStandardMaterial({ color: '#2e6b44', roughness: 0.94 })
  );
  outerGrass.rotation.x = -Math.PI / 2;
  outerGrass.position.y = -0.05;
  outerGrass.receiveShadow = true;
  arenaGroup.add(outerGrass);

  // Town Hall courtyard stone floor
  const courtyard = new THREE.Mesh(
    new THREE.BoxGeometry(ARENA_HALF_X * 2 + 1.0, 0.16, ARENA_HALF_Z * 2 + 1.0),
    new THREE.MeshStandardMaterial({ color: '#d8cfc0', roughness: 0.9, flatShading: true })
  );
  courtyard.position.y = -0.08;
  courtyard.receiveShadow = true;
  arenaGroup.add(courtyard);

  // Decorative checkered stone inset
  const insetMat = new THREE.MeshStandardMaterial({ color: '#c4b8a5', roughness: 0.92 });
  for (let gx = -5; gx <= 5; gx += 5) {
    for (let gz = -2.5; gz <= 2.5; gz += 5) {
      const tile = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2), insetMat);
      tile.rotation.x = -Math.PI / 2;
      tile.position.set(gx, 0.008, gz);
      tile.receiveShadow = true;
      arenaGroup.add(tile);
    }
  }

  // Low courtyard hedge walls
  const hedgeMat = new THREE.MeshStandardMaterial({ color: '#2f8a48', roughness: 0.85, flatShading: true });
  const wx = ARENA_HALF_X + 0.65;
  const wz = ARENA_HALF_Z + 0.65;
  const northWall = new THREE.Mesh(new THREE.BoxGeometry(wx * 2 + 0.6, 0.72, 0.55), hedgeMat);
  northWall.position.set(0, 0.36, -wz);
  northWall.castShadow = true;
  const southWall = new THREE.Mesh(new THREE.BoxGeometry(wx * 2 + 0.6, 0.36, 0.45), hedgeMat);
  southWall.position.set(0, 0.18, wz);
  const westWall = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.72, wz * 2 + 0.6), hedgeMat);
  westWall.position.set(-wx, 0.36, 0);
  westWall.castShadow = true;
  const eastWall = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.72, wz * 2 + 0.6), hedgeMat);
  eastWall.position.set(wx, 0.36, 0);
  eastWall.castShadow = true;
  arenaGroup.add(northWall, southWall, westWall, eastWall);

  // 4 Stone Courtyard Pillars for weaving cover
  const pillars: Array<{ x: number; z: number }> = [
    { x: -3.5, z: -2.0 },
    { x: 3.5, z: -2.0 },
    { x: -3.5, z: 2.0 },
    { x: 3.5, z: 2.0 },
  ];
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#b4a999', roughness: 0.84, flatShading: true });
  const capMat = new THREE.MeshStandardMaterial({ color: '#f2c94c', roughness: 0.4, metalness: 0.35, flatShading: true });
  for (const p of pillars) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.62, 1.55, 8), stoneMat);
    col.position.set(p.x, 0.775, p.z);
    col.castShadow = true;
    col.receiveShadow = true;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.56, 0.22, 8), capMat);
    cap.position.set(p.x, 1.62, p.z);
    arenaGroup.add(col, cap);
  }

  // Raised Auditor's Balcony on the north wall where the Solo player stands
  const balcony = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 0.85, 1.6),
    new THREE.MeshStandardMaterial({ color: '#8f5932', roughness: 0.82, flatShading: true })
  );
  balcony.position.set(0, 0.425, -(wz + 0.75));
  balcony.castShadow = true;
  arenaGroup.add(balcony);

  applyOrigamiStyle(arenaGroup, { creaseOpacity: 0.34, thresholdAngle: 22 });

  // Place Solo Auditor villager on the north balcony
  const soloRig = createVillagerMesh(soloPlayer.villagerId);
  soloRig.group.position.set(0, 0.86, -(wz + 0.75));
  soloRig.group.rotation.y = 0; // face south into courtyard
  scene.add(soloRig.group);

  // Giant Golden Spotlight + Hovering Origami Rubber Stamp
  const spotlightGroup = new THREE.Group();
  scene.add(spotlightGroup);

  const targetDiscMat = new THREE.MeshBasicMaterial({
    color: '#ffe066',
    transparent: true,
    opacity: 0.26,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const targetDisc = new THREE.Mesh(new THREE.CircleGeometry(STAMP_RADIUS, 16), targetDiscMat);
  targetDisc.rotation.x = -Math.PI / 2;
  targetDisc.position.y = 0.03;
  spotlightGroup.add(targetDisc);

  const targetRingMat = new THREE.MeshBasicMaterial({
    color: '#ffd32a',
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const targetRing = new THREE.Mesh(
    new THREE.RingGeometry(STAMP_RADIUS - 0.16, STAMP_RADIUS, 16),
    targetRingMat
  );
  targetRing.rotation.x = -Math.PI / 2;
  targetRing.position.y = 0.04;
  spotlightGroup.add(targetRing);

  const beamConeMat = new THREE.MeshBasicMaterial({
    color: '#ffe885',
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const beamCone = new THREE.Mesh(
    new THREE.CylinderGeometry(0.65, STAMP_RADIUS, 5.2, 12, 1, true),
    beamConeMat
  );
  beamCone.position.y = 2.6;
  spotlightGroup.add(beamCone);

  const spotPointLight = new THREE.PointLight('#ffe066', 2.4, 9, 1.5);
  spotPointLight.position.set(0, 1.8, 0);
  spotlightGroup.add(spotPointLight);

  // Giant Origami Rubber Stamp hovering over the spotlight
  const stampGroup = new THREE.Group();
  const stampPad = new THREE.Mesh(
    new THREE.CylinderGeometry(1.45, 1.55, 0.36, 8),
    new THREE.MeshStandardMaterial({ color: '#c0392b', roughness: 0.55, flatShading: true })
  );
  stampPad.position.y = 0.18;
  const stampBlock = new THREE.Mesh(
    new THREE.CylinderGeometry(1.52, 1.52, 0.42, 8),
    new THREE.MeshStandardMaterial({ color: '#a86938', roughness: 0.78, flatShading: true })
  );
  stampBlock.position.y = 0.56;
  const stampHandle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.32, 1.15, 8),
    new THREE.MeshStandardMaterial({ color: '#7a4822', roughness: 0.8, flatShading: true })
  );
  stampHandle.position.y = 1.3;
  const stampKnob = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.55, 0),
    new THREE.MeshStandardMaterial({ color: '#ffd32a', roughness: 0.35, metalness: 0.3, flatShading: true })
  );
  stampKnob.position.y = 2.05;
  stampGroup.add(stampPad, stampBlock, stampHandle, stampKnob);
  applyOrigamiStyle(stampGroup, { creaseOpacity: 0.36, thresholdAngle: 22 });
  stampGroup.position.y = 4.6;
  spotlightGroup.add(stampGroup);

  // Spawn 3 Runners
  const runners: RunnerActor[] = [];
  const ringGeo = new THREE.RingGeometry(0.44, 0.6, 8);
  ringGeo.rotateX(-Math.PI / 2);
  const shieldGeo = new THREE.IcosahedronGeometry(0.82, 1);

  const spawnPoints: Array<[number, number]> = [
    [-5.2, 2.6],
    [0, 3.2],
    [5.2, 2.6],
  ];

  trioSeats.forEach((seat, idx) => {
    const player = ctx.players[seat];
    const [sx, sz] = spawnPoints[idx % spawnPoints.length];

    const rig = createVillagerMesh(player.villagerId);
    rig.group.position.set(sx, 0, sz);
    scene.add(rig.group);

    const ringMesh = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: player.color, side: THREE.DoubleSide })
    );
    ringMesh.position.set(sx, 0.03, sz);
    scene.add(ringMesh);

    const shieldMesh = new THREE.Mesh(
      shieldGeo,
      new THREE.MeshBasicMaterial({
        color: '#74c0fc',
        transparent: true,
        opacity: 0.32,
        wireframe: false,
      })
    );
    shieldMesh.position.set(0, 0.72, 0);
    shieldMesh.visible = false;
    rig.group.add(shieldMesh);

    runners.push({
      seatIndex: seat,
      player,
      rig,
      ringMesh,
      shieldMesh,
      x: sx,
      z: sz,
      vx: 0,
      vz: 0,
      facing: 0,
      hearts: 2,
      eliminated: false,
      survivalTime: 0,
      dashTimer: 0,
      dashCooldown: 0,
      dashDirX: 0,
      dashDirZ: 1,
      invulnTimer: 0,
      prevA: false,
      aiWanderAngle: idx * 2.1,
      aiWanderTimer: 0.4 + idx * 0.2,
    });
  });

  const particles: BurstParticle[] = [];
  const sparkGeo = new THREE.OctahedronGeometry(0.15, 0);
  function spawnBurst(x: number, y: number, z: number, color: string, count = 12): void {
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(sparkGeo, new THREE.MeshBasicMaterial({ color }));
      mesh.position.set(x, y, z);
      scene.add(mesh);
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      const spd = 2.4 + Math.random() * 3.4;
      particles.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: 2.6 + Math.random() * 3.0,
        vz: Math.sin(a) * spd,
        life: 0.55,
        maxLife: 0.55,
      });
    }
  }

  let spotX = 0;
  let spotZ = -0.8;
  let prevSoloA = false;
  let stampPhase: 'idle' | 'windup' | 'slam' | 'recover' = 'idle';
  let stampTimer = 0;
  let totalHits = 0;

  let timeLeft = DURATION_SEC;
  let finished = false;
  let finishDelay = -1;
  let cameraShake = 0;
  let bannerText = '🔦 DODGE THE GIANT AUDIT STAMP!';
  let bannerTimer = 2.5;

  function computeSoloAiInput(): ControllerState {
    const alive = runners.filter((r) => !r.eliminated);
    if (alive.length === 0) return EMPTY_INPUT;
    // Track closest runner (or runner with 1 heart)
    let target = alive[0];
    let bestScore = -999;
    for (const r of alive) {
      const d = Math.hypot(r.x - spotX, r.z - spotZ);
      const score = (r.hearts === 1 ? 2.5 : 0) - d;
      if (score > bestScore) {
        bestScore = score;
        target = r;
      }
    }
    const leadX = THREE.MathUtils.clamp(target.x + target.vx * 0.22, -ARENA_HALF_X, ARENA_HALF_X);
    const leadZ = THREE.MathUtils.clamp(target.z + target.vz * 0.22, -ARENA_HALF_Z, ARENA_HALF_Z);
    const dx = leadX - spotX;
    const dz = leadZ - spotZ;
    const dist = Math.hypot(dx, dz);
    const len = dist || 1;
    return {
      dx: dist > 0.2 ? dx / len : 0,
      dy: dist > 0.2 ? dz / len : 0,
      a: stampPhase === 'idle' && Math.hypot(target.x - spotX, target.z - spotZ) < STAMP_RADIUS * 0.85,
      b: false,
      x: false,
      y: false,
    };
  }

  function computeRunnerAiInput(r: RunnerActor, dt: number): ControllerState {
    r.aiWanderTimer -= dt;
    if (r.aiWanderTimer <= 0) {
      r.aiWanderTimer = 0.65 + Math.random() * 0.7;
      r.aiWanderAngle = Math.random() * Math.PI * 2;
    }

    const dx = r.x - spotX;
    const dz = r.z - spotZ;
    const dist = Math.hypot(dx, dz);
    let tx = 0;
    let tz = 0;
    let wantDash = false;

    if (dist < STAMP_RADIUS * 1.95) {
      // Run perpendicular + away from spotlight
      const awayX = dist > 0.01 ? dx / dist : 1;
      const awayZ = dist > 0.01 ? dz / dist : 0;
      tx = awayX * 1.3 - awayZ * 0.4;
      tz = awayZ * 1.3 + awayX * 0.4;
      if (stampPhase === 'windup' && dist < STAMP_RADIUS * 1.15 && r.dashCooldown <= 0) {
        wantDash = true;
      }
    } else {
      tx = Math.cos(r.aiWanderAngle) - r.x * 0.08;
      tz = Math.sin(r.aiWanderAngle) - r.z * 0.08;
    }

    // Soft wall repulsion
    if (r.x > ARENA_HALF_X - 1.2) tx -= 1.2;
    if (r.x < -ARENA_HALF_X + 1.2) tx += 1.2;
    if (r.z > ARENA_HALF_Z - 1.1) tz -= 1.2;
    if (r.z < -ARENA_HALF_Z + 1.1) tz += 1.2;

    const len = Math.hypot(tx, tz) || 1;
    return {
      dx: tx / len,
      dy: tz / len,
      a: wantDash,
      b: false,
      x: false,
      y: false,
    };
  }

  return {
    id: 'spotlight_stampede',
    scene,
    camera,
    resize(width: number, height: number): void {
      if (width <= 0 || height <= 0) return;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    },
    update(rawDt: number, inputs: readonly ControllerState[]): MiniGameHudSnapshot {
      const dt = Math.min(Math.max(rawDt, 0), 0.05);
      if (bannerTimer > 0) bannerTimer = Math.max(0, bannerTimer - dt);

      if (!finished) {
        timeLeft = Math.max(0, timeLeft - dt);

        // --- 1. Solo Auditor Spotlight & Stamp Control ---
        const soloCtrl =
          soloPlayer.mode === 'ai'
            ? computeSoloAiInput()
            : inputs[soloSeat] ?? EMPTY_INPUT;
        const pressedSoloA = soloCtrl.a && !prevSoloA;
        prevSoloA = soloCtrl.a;

        let sInX = soloCtrl.dx;
        let sInZ = soloCtrl.dy;
        const sMag = Math.hypot(sInX, sInZ);
        if (sMag > 1) {
          sInX /= sMag;
          sInZ /= sMag;
        }

        // Spotlight moves freely when idle (and slowly during windup)
        const moveScale = stampPhase === 'idle' ? 1.0 : stampPhase === 'windup' ? 0.25 : 0;
        spotX = THREE.MathUtils.clamp(spotX + sInX * SPOTLIGHT_SPEED * moveScale * dt, -ARENA_HALF_X, ARENA_HALF_X);
        spotZ = THREE.MathUtils.clamp(spotZ + sInZ * SPOTLIGHT_SPEED * moveScale * dt, -ARENA_HALF_Z, ARENA_HALF_Z);
        spotlightGroup.position.set(spotX, 0, spotZ);
        soloRig.group.rotation.y = Math.atan2(spotX, spotZ + wz + 0.75);
        animateVillagerRig(soloRig, dt, sMag > 0.1, stampPhase === 'slam');

        if (stampPhase === 'idle') {
          stampGroup.position.y = THREE.MathUtils.lerp(stampGroup.position.y, 4.6, Math.min(1, dt * 8));
          targetRingMat.color.set('#ffd32a');
          targetDiscMat.color.set('#ffe066');
          targetDiscMat.opacity = 0.26;
          if (pressedSoloA) {
            stampPhase = 'windup';
            stampTimer = 0.32;
            ctx.audio.playDiceTick();
          }
        } else if (stampPhase === 'windup') {
          stampTimer -= dt;
          stampGroup.position.y = 4.9 + Math.sin(stampTimer * 35) * 0.12;
          targetRingMat.color.set('#ff4d4f');
          targetDiscMat.color.set('#ff5e57');
          targetDiscMat.opacity = 0.44;
          if (stampTimer <= 0) {
            stampPhase = 'slam';
            stampTimer = 0.16;
          }
        } else if (stampPhase === 'slam') {
          stampTimer -= dt;
          const t = Math.min(1, 1 - stampTimer / 0.16);
          stampGroup.position.y = THREE.MathUtils.lerp(4.9, 0.04, t * t);
          if (stampTimer <= 0) {
            stampGroup.position.y = 0.04;
            stampPhase = 'recover';
            stampTimer = 0.72;
            cameraShake = Math.max(cameraShake, 0.35);
            ctx.audio.playBonk();
            ctx.onHaptic(soloSeat, 'bonk');
            spawnBurst(spotX, 0.35, spotZ, '#ff5e57', 16);

            // Check hits on all runners inside STAMP_RADIUS!
            for (const r of runners) {
              if (r.eliminated || r.invulnTimer > 0) continue;
              const d = Math.hypot(r.x - spotX, r.z - spotZ);
              if (d <= STAMP_RADIUS) {
                r.hearts = Math.max(0, r.hearts - 1);
                r.invulnTimer = INVULN_DURATION;
                totalHits++;
                ctx.onHaptic(r.seatIndex, 'bonk');
                spawnBurst(r.x, 0.9, r.z, '#ffe066', 10);

                if (r.hearts <= 0) {
                  r.eliminated = true;
                  r.ringMesh.visible = false;
                  r.shieldMesh.visible = false;
                  // Place cleanly on outer east/west grass sidelines (zero hedge clipping)
                  const sideSign = r.x >= 0 ? 1 : -1;
                  r.x = sideSign * (wx + 1.45);
                  r.z = THREE.MathUtils.clamp(r.z, -3.5, 3.5);
                  r.rig.group.position.set(r.x, 0, r.z);
                  r.rig.group.scale.setScalar(0.88);
                  bannerText = `📋 ${r.player.name} AUDITED OUT!`;
                  bannerTimer = 1.7;
                } else {
                  bannerText = `📋 ${r.player.name} STAMPED! (1 Heart left)`;
                  bannerTimer = 1.3;
                }
              }
            }
          }
        } else if (stampPhase === 'recover') {
          stampTimer -= dt;
          if (stampTimer < 0.45) {
            stampGroup.position.y = THREE.MathUtils.lerp(stampGroup.position.y, 4.6, Math.min(1, dt * 8));
          }
          targetDiscMat.opacity = 0.16;
          if (stampTimer <= 0) {
            stampPhase = 'idle';
          }
        }

        // --- 2. Update 3 Runners ---
        for (const r of runners) {
          if (r.eliminated) {
            animateVillagerRig(r.rig, dt, false, false);
            continue;
          }

          r.survivalTime += dt;
          r.dashCooldown = Math.max(0, r.dashCooldown - dt);
          r.invulnTimer = Math.max(0, r.invulnTimer - dt);
          r.shieldMesh.visible = r.invulnTimer > 0;
          if (r.invulnTimer > 0) r.shieldMesh.rotation.y += dt * 4;

          const ctrl =
            r.player.mode === 'ai'
              ? computeRunnerAiInput(r, dt)
              : inputs[r.seatIndex] ?? EMPTY_INPUT;
          const pressedA = ctrl.a && !r.prevA;
          r.prevA = ctrl.a;

          let inX = ctrl.dx;
          let inZ = ctrl.dy;
          const mag = Math.hypot(inX, inZ);
          if (mag > 1) {
            inX /= mag;
            inZ /= mag;
          }
          const isMoving = mag > 0.14;

          if (pressedA && r.dashCooldown <= 0 && r.dashTimer <= 0) {
            r.dashTimer = DASH_DURATION;
            r.dashCooldown = DASH_COOLDOWN;
            r.dashDirX = isMoving ? inX : Math.sin(r.facing);
            r.dashDirZ = isMoving ? inZ : Math.cos(r.facing);
            const dLen = Math.hypot(r.dashDirX, r.dashDirZ) || 1;
            r.dashDirX /= dLen;
            r.dashDirZ /= dLen;
            r.facing = Math.atan2(r.dashDirX, r.dashDirZ);
            ctx.audio.playHop();
            ctx.onHaptic(r.seatIndex, 'tap');
            spawnBurst(r.x, 0.2, r.z, '#ffffff', 5);
          }

          if (r.dashTimer > 0) {
            r.dashTimer = Math.max(0, r.dashTimer - dt);
            r.vx = r.dashDirX * DASH_SPEED;
            r.vz = r.dashDirZ * DASH_SPEED;
          } else {
            r.vx = THREE.MathUtils.lerp(r.vx, isMoving ? inX * RUNNER_SPEED : 0, Math.min(1, dt * 15));
            r.vz = THREE.MathUtils.lerp(r.vz, isMoving ? inZ * RUNNER_SPEED : 0, Math.min(1, dt * 15));
            if (isMoving) {
              const targetFacing = Math.atan2(inX, inZ);
              let diff = targetFacing - r.facing;
              while (diff > Math.PI) diff -= Math.PI * 2;
              while (diff < -Math.PI) diff += Math.PI * 2;
              r.facing += diff * Math.min(1, dt * 14);
            }
          }

          r.x = THREE.MathUtils.clamp(r.x + r.vx * dt, -ARENA_HALF_X, ARENA_HALF_X);
          r.z = THREE.MathUtils.clamp(r.z + r.vz * dt, -ARENA_HALF_Z, ARENA_HALF_Z);

          // Pillar collision
          for (const p of pillars) {
            const dx = r.x - p.x;
            const dz = r.z - p.z;
            const dist = Math.hypot(dx, dz);
            const minP = PILLAR_RADIUS + 0.52;
            if (dist < minP) {
              const ang = dist > 0.001 ? Math.atan2(dz, dx) : 0;
              r.x = THREE.MathUtils.clamp(p.x + Math.cos(ang) * minP, -ARENA_HALF_X, ARENA_HALF_X);
              r.z = THREE.MathUtils.clamp(p.z + Math.sin(ang) * minP, -ARENA_HALF_Z, ARENA_HALF_Z);
            }
          }

          r.rig.group.position.set(r.x, 0, r.z);
          r.rig.group.rotation.y = r.facing;
          r.rig.group.scale.set(
            r.dashTimer > 0 ? 0.88 : 1,
            r.dashTimer > 0 ? 0.9 : 1,
            r.dashTimer > 0 ? 1.22 : 1
          );
          r.ringMesh.position.set(r.x, 0.03, r.z);
          animateVillagerRig(r.rig, dt, isMoving || r.dashTimer > 0, false);
        }

        // 2-pass runner separation
        for (let pass = 0; pass < 2; pass++) {
          for (let i = 0; i < runners.length; i++) {
            const a = runners[i];
            if (a.eliminated) continue;
            for (let j = i + 1; j < runners.length; j++) {
              const b = runners[j];
              if (b.eliminated) continue;
              const dx = b.x - a.x;
              const dz = b.z - a.z;
              const dist = Math.hypot(dx, dz);
              if (dist < MIN_SEP) {
                const ang = dist > 0.001 ? Math.atan2(dz, dx) : i * 1.9 + j * 2.3;
                const push = (MIN_SEP - dist) * 0.5;
                a.x = THREE.MathUtils.clamp(a.x - Math.cos(ang) * push, -ARENA_HALF_X, ARENA_HALF_X);
                a.z = THREE.MathUtils.clamp(a.z - Math.sin(ang) * push, -ARENA_HALF_Z, ARENA_HALF_Z);
                b.x = THREE.MathUtils.clamp(b.x + Math.cos(ang) * push, -ARENA_HALF_X, ARENA_HALF_X);
                b.z = THREE.MathUtils.clamp(b.z + Math.sin(ang) * push, -ARENA_HALF_Z, ARENA_HALF_Z);
              }
            }
          }
        }
        for (const r of runners) {
          if (r.eliminated) continue;
          r.rig.group.position.x = r.x;
          r.rig.group.position.z = r.z;
          r.ringMesh.position.x = r.x;
          r.ringMesh.position.z = r.z;
        }

        const survivors = runners.filter((r) => !r.eliminated).length;
        if (finishDelay < 0 && (survivors === 0 || timeLeft <= 0)) {
          finishDelay = 0.85;
          if (survivors === 0) {
            bannerText = `📋 ALL RUNNERS AUDITED! ${soloPlayer.name} WINS!`;
            bannerTimer = 2.5;
          } else {
            bannerText = '🏃 RUNNERS SURVIVED THE AUDIT!';
            bannerTimer = 2.5;
          }
        }
        if (finishDelay >= 0) {
          finishDelay -= dt;
          if (finishDelay <= 0) finished = true;
        }
      }

      // Particles
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life -= dt;
        p.vy -= 12 * dt;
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

      if (cameraShake > 0) {
        cameraShake = Math.max(0, cameraShake - dt * 1.6);
        camera.position.set(
          baseCamPos.x + (Math.random() - 0.5) * cameraShake,
          baseCamPos.y + (Math.random() - 0.5) * cameraShake * 0.6,
          baseCamPos.z
        );
      } else {
        camera.position.copy(baseCamPos);
      }
      camera.lookAt(camLookAt);

      const seatScores: [string, string, string, string] = ['', '', '', ''];
      const koCount = runners.filter((r) => r.eliminated).length;
      seatScores[soloSeat] = `🔦 ${koCount}/3 KO (${totalHits} hits)`;
      for (const r of runners) {
        seatScores[r.seatIndex] = r.eliminated ? '📋 OUT' : '❤️'.repeat(r.hearts);
      }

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
      const survivors = runners.filter((r) => !r.eliminated);
      const soloWon = survivors.length === 0;
      const coinRewards: [number, number, number, number] = [0, 0, 0, 0];

      const sortedRunners = [...runners].sort((a, b) => {
        if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
        return b.survivalTime - a.survivalTime;
      });

      if (soloWon) {
        coinRewards[soloSeat] = 12;
        for (const r of trioSeats) coinRewards[r] = 2;
        return {
          miniGameId: 'spotlight_stampede',
          category: '1v3',
          placements: [soloSeat, ...sortedRunners.map((r) => r.seatIndex)],
          coinRewards,
          headline: `🔦 ${soloPlayer.name} Audited All 3 Runners!`,
          winners: [soloSeat],
        };
      }

      coinRewards[soloSeat] = 2;
      for (const r of runners) {
        coinRewards[r.seatIndex] = r.eliminated ? 5 : 9;
      }
      return {
        miniGameId: 'spotlight_stampede',
        category: '1v3',
        placements: [...sortedRunners.map((r) => r.seatIndex), soloSeat],
        coinRewards,
        headline: `🏃 Runners Evaded ${soloPlayer.name}’s Audit!`,
        winners: [...trioSeats],
      };
    },
    dispose(): void {
      sparkGeo.dispose();
      ringGeo.dispose();
      shieldGeo.dispose();
      disposeSceneTree(scene);
    },
  };
}

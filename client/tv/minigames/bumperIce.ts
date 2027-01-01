import * as THREE from 'three';
import { EMPTY_INPUT, type ControllerState } from '@shared/protocol';
import type { MiniGameResult, PlayerState } from '@shared/types';
import { animateVillagerRig, createVillagerMesh } from '../three/models';
import { applyOrigamiStyle } from '../three/origami';
import type { MiniGameContext, MiniGameHudSnapshot, MiniGameInstance } from './types';

type VillagerRig = ReturnType<typeof createVillagerMesh>;

interface RinkRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  outerRadius: number;
  dropAtElapsed: number;
  warnLead: number;
  dropped: boolean;
  baseColor: number;
}

interface BumperActor {
  player: PlayerState;
  rig: VillagerRig;
  ringMesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  facing: number;
  boostTimer: number;
  boostCooldown: number;
  prevA: boolean;
  eliminated: boolean;
  falling: boolean;
  survivalTime: number;
  aiAngle: number;
  aiTimer: number;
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
const CORE_RADIUS = 4.1;
const MID_RADIUS = 5.6;
const OUTER_RADIUS = 7.1;
const ICE_ACCEL = 15.5;
const ICE_MAX_SPEED = 6.4;
const ICE_DRAG = 1.65;
const BOOST_IMPULSE = 8.8;
const BOOST_DURATION = 0.28;
const BOOST_COOLDOWN = 1.35;
const MIN_SEP = 1.02;
const RANK_COINS: readonly [number, number, number, number] = [10, 6, 3, 1];

function createAnnulusMesh(
  innerR: number,
  outerR: number,
  height: number,
  segments: number,
  mat: THREE.MeshStandardMaterial
): THREE.Mesh {
  const shape = new THREE.Shape();
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const x = Math.cos(a) * outerR;
    const y = Math.sin(a) * outerR;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  if (innerR > 0.01) {
    const hole = new THREE.Path();
    for (let i = 0; i < segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      const x = Math.cos(a) * innerR;
      const y = Math.sin(a) * innerR;
      if (i === 0) hole.moveTo(x, y);
      else hole.lineTo(x, y);
    }
    hole.closePath();
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 1,
  });
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  return mesh;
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

export function createBumperIce(ctx: MiniGameContext): MiniGameInstance {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#182a54');
  scene.fog = new THREE.Fog('#1b3061', 26, 62);

  const camera = new THREE.PerspectiveCamera(43, 16 / 9, 0.2, 110);
  const baseCamPos = new THREE.Vector3(0, 14.2, 13.6);
  const camLookAt = new THREE.Vector3(0, 0.1, 0.2);
  camera.position.copy(baseCamPos);
  camera.lookAt(camLookAt);

  // Crisp Arctic Twilight Lighting
  scene.add(new THREE.HemisphereLight('#d9f2ff', '#2b5d85', 1.05));
  const keyLight = new THREE.DirectionalLight('#fff5db', 1.35);
  keyLight.position.set(11, 19, 12);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.near = 2;
  keyLight.shadow.camera.far = 48;
  keyLight.shadow.camera.left = -11;
  keyLight.shadow.camera.right = 11;
  keyLight.shadow.camera.top = 11;
  keyLight.shadow.camera.bottom = -11;
  keyLight.shadow.bias = -0.001;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#7ce8ff', 0.5);
  rimLight.position.set(-10, 8, -10);
  scene.add(rimLight);

  // Deep shimmering winter water below the floating ice rink
  const waterGeo = new THREE.PlaneGeometry(54, 54, 16, 16);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMesh = new THREE.Mesh(
    waterGeo,
    new THREE.MeshStandardMaterial({
      color: '#1b6d96',
      roughness: 0.28,
      metalness: 0.14,
      flatShading: true,
    })
  );
  waterMesh.position.y = -1.65;
  waterMesh.receiveShadow = true;
  scene.add(waterMesh);

  // Floating decorative origami lanterns around the outer water (well clear of rink)
  const decorGroup = new THREE.Group();
  const lanternColors = ['#ffbe0b', '#ff6b6b', '#4cc9f0', '#b97aff', '#52b788', '#ffd166'];
  const floatingLanterns: Array<{ group: THREE.Group; phase: number; baseY: number }> = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.35;
    const r = 10.2;
    const lg = new THREE.Group();
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.5, 0.14, 6),
      new THREE.MeshStandardMaterial({ color: '#9c6644', roughness: 0.85, flatShading: true })
    );
    const bulb = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.36, 0),
      new THREE.MeshStandardMaterial({
        color: lanternColors[i % lanternColors.length],
        emissive: lanternColors[i % lanternColors.length],
        emissiveIntensity: 0.75,
        roughness: 0.3,
        flatShading: true,
      })
    );
    bulb.position.y = 0.44;
    lg.add(base, bulb);
    lg.position.set(Math.cos(a) * r, -1.52, Math.sin(a) * r);
    decorGroup.add(lg);
    floatingLanterns.push({ group: lg, phase: i * 1.1, baseY: -1.52 });
  }
  applyOrigamiStyle(decorGroup, { creaseOpacity: 0.32, thresholdAngle: 22 });
  scene.add(decorGroup);

  // 3 Concentric Origami Ice Rink Rings
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0xd8f4ff,
    roughness: 0.18,
    metalness: 0.08,
    flatShading: true,
  });
  const midMat = new THREE.MeshStandardMaterial({
    color: 0xa6e3ff,
    roughness: 0.2,
    metalness: 0.08,
    flatShading: true,
  });
  const outerMat = new THREE.MeshStandardMaterial({
    color: 0x76cffc,
    roughness: 0.22,
    metalness: 0.08,
    flatShading: true,
  });

  const coreMesh = createAnnulusMesh(0, CORE_RADIUS, 0.44, 10, coreMat);
  coreMesh.position.y = -0.44;
  const midMesh = createAnnulusMesh(CORE_RADIUS + 0.04, MID_RADIUS, 0.4, 10, midMat);
  midMesh.position.y = -0.4;
  const outerMesh = createAnnulusMesh(MID_RADIUS + 0.04, OUTER_RADIUS, 0.36, 10, outerMat);
  outerMesh.position.y = -0.36;

  // Decorative center star medallion on the core ice
  const starDecal = new THREE.Mesh(
    new THREE.RingGeometry(1.0, 1.32, 8),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, side: THREE.DoubleSide })
  );
  starDecal.rotation.x = -Math.PI / 2;
  starDecal.position.y = 0.05;
  starDecal.userData.__origamiStyled = true;

  applyOrigamiStyle(coreMesh, { creaseOpacity: 0.34, thresholdAngle: 20 });
  applyOrigamiStyle(midMesh, { creaseOpacity: 0.34, thresholdAngle: 20 });
  applyOrigamiStyle(outerMesh, { creaseOpacity: 0.34, thresholdAngle: 20 });
  scene.add(coreMesh, midMesh, outerMesh, starDecal);

  const rings: RinkRing[] = [
    { mesh: outerMesh, mat: outerMat, outerRadius: OUTER_RADIUS, dropAtElapsed: 8.5, warnLead: 2.4, dropped: false, baseColor: 0x76cffc },
    { mesh: midMesh, mat: midMat, outerRadius: MID_RADIUS, dropAtElapsed: 16.5, warnLead: 2.4, dropped: false, baseColor: 0xa6e3ff },
  ];

  // Spawn 4 villagers evenly around the inner ice rink
  const actors: BumperActor[] = [];
  const ringGeo = new THREE.RingGeometry(0.45, 0.62, 8);
  ringGeo.rotateX(-Math.PI / 2);

  for (let i = 0; i < 4; i++) {
    const player = ctx.players[i];
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const spawnR = 2.75;
    const x = Math.cos(a) * spawnR;
    const z = Math.sin(a) * spawnR;

    const rig = createVillagerMesh(player.villagerId);
    rig.group.position.set(x, 0.04, z);
    rig.group.rotation.y = Math.atan2(-x, -z);
    scene.add(rig.group);

    const ringMesh = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: player.color, side: THREE.DoubleSide })
    );
    ringMesh.position.set(x, 0.06, z);
    scene.add(ringMesh);

    actors.push({
      player,
      rig,
      ringMesh,
      x,
      y: 0.04,
      z,
      vx: 0,
      vy: 0,
      vz: 0,
      facing: Math.atan2(-x, -z),
      boostTimer: 0,
      boostCooldown: 0,
      prevA: false,
      eliminated: false,
      falling: false,
      survivalTime: 0,
      aiAngle: a + Math.PI,
      aiTimer: 0.25 + i * 0.15,
    });
  }

  const particles: BurstParticle[] = [];
  const sparkGeo = new THREE.OctahedronGeometry(0.14, 0);

  function spawnBurst(x: number, y: number, z: number, colorHex: number, count = 8): void {
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(
        sparkGeo,
        new THREE.MeshBasicMaterial({ color: colorHex })
      );
      mesh.position.set(x, y, z);
      scene.add(mesh);
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      const spd = 2.2 + Math.random() * 3.0;
      particles.push({
        mesh,
        vx: Math.cos(ang) * spd,
        vy: 2.5 + Math.random() * 3.0,
        vz: Math.sin(ang) * spd,
        life: 0.55 + Math.random() * 0.25,
        maxLife: 0.8,
      });
    }
  }

  let elapsed = 0;
  let timeLeft = DURATION_SEC;
  let finished = false;
  let finishDelay = -1;
  let cameraShake = 0;
  let bannerText = '❄️ BUMP RIVALS OFF THE SHRINKING ICE!';
  let bannerTimer = 2.4;

  function activeRinkRadius(): number {
    if (!rings[0].dropped) return OUTER_RADIUS;
    if (!rings[1].dropped) return MID_RADIUS;
    return CORE_RADIUS;
  }

  function computeAiInput(actor: BumperActor, dt: number): ControllerState {
    actor.aiTimer -= dt;
    const safeR = activeRinkRadius() - 0.85;
    const distFromCenter = Math.hypot(actor.x, actor.z);

    let tx = 0;
    let tz = 0;
    let wantBoost = false;

    if (distFromCenter > safeR * 0.72) {
      // Rush back toward safety in the center
      tx = -actor.x;
      tz = -actor.z;
      if (distFromCenter > safeR * 0.92 && actor.boostCooldown <= 0) {
        wantBoost = true;
      }
    } else {
      // Target the rival closest to the edge
      let target: BumperActor | null = null;
      let bestScore = -999;
      for (const other of actors) {
        if (other === actor || other.eliminated || other.falling) continue;
        const edgeDist = Math.hypot(other.x, other.z);
        const d = Math.hypot(other.x - actor.x, other.z - actor.z);
        const score = edgeDist * 1.4 - d * 0.6;
        if (score > bestScore) {
          bestScore = score;
          target = other;
        }
      }
      if (target) {
        tx = target.x - actor.x;
        tz = target.z - actor.z;
        const dist = Math.hypot(tx, tz);
        if (dist < 2.2 && actor.boostCooldown <= 0 && Math.hypot(target.x, target.z) > 1.8) {
          wantBoost = true;
        }
      } else {
        if (actor.aiTimer <= 0) {
          actor.aiTimer = 0.7 + Math.random() * 0.7;
          actor.aiAngle = Math.random() * Math.PI * 2;
        }
        tx = Math.cos(actor.aiAngle);
        tz = Math.sin(actor.aiAngle);
      }
    }

    const len = Math.hypot(tx, tz) || 1;
    return {
      dx: tx / len,
      dy: tz / len,
      a: wantBoost,
      b: false,
      x: false,
      y: false,
    };
  }

  return {
    id: 'bumper_ice',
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

      // Gently bob floating water lanterns
      for (const fl of floatingLanterns) {
        fl.group.position.y = fl.baseY + Math.sin(elapsed * 2.2 + fl.phase) * 0.08;
        fl.group.rotation.y += dt * 0.35;
      }

      if (!finished) {
        timeLeft = Math.max(0, timeLeft - dt);

        // Update shrinking ice rings
        for (const ring of rings) {
          if (!ring.dropped) {
            const untilDrop = ring.dropAtElapsed - elapsed;
            if (untilDrop <= 0) {
              ring.dropped = true;
              ctx.audio.playSplash();
              bannerText = '🧊 OUTER ICE RING CRACKED!';
              bannerTimer = 2.0;
              cameraShake = Math.max(cameraShake, 0.22);
            } else if (untilDrop <= ring.warnLead) {
              const pulse = 0.5 + 0.5 * Math.sin(elapsed * 22);
              ring.mat.emissive.setHex(0xff6b35);
              ring.mat.emissiveIntensity = 0.25 + pulse * 0.45;
              ring.mesh.position.x = Math.sin(elapsed * 45) * 0.05;
              ring.mesh.position.z = Math.cos(elapsed * 41) * 0.05;
            }
          } else {
            ring.mesh.position.y = Math.max(-3.6, ring.mesh.position.y - dt * 5.2);
            ring.mesh.rotation.x += dt * 0.15;
          }
        }

        const currentRadius = activeRinkRadius();

        for (let i = 0; i < actors.length; i++) {
          const actor = actors[i];
          if (actor.eliminated) continue;

          if (actor.falling) {
            actor.vy -= 22 * dt;
            actor.x += actor.vx * dt * 0.5;
            actor.z += actor.vz * dt * 0.5;
            actor.y += actor.vy * dt;
            actor.rig.group.position.set(actor.x, actor.y, actor.z);
            actor.rig.group.rotation.x += dt * 6;
            if (actor.y <= -1.65) {
              actor.eliminated = true;
              actor.rig.group.visible = false;
              actor.ringMesh.visible = false;
              spawnBurst(actor.x, -1.45, actor.z, 0x9ef0ff, 12);
              ctx.audio.playSplash();
              ctx.onHaptic(actor.player.seatIndex, 'bonk');
              bannerText = `💦 ${actor.player.name} SPLASHED OUT!`;
              bannerTimer = 1.6;
            }
            continue;
          }

          actor.survivalTime += dt;
          actor.boostTimer = Math.max(0, actor.boostTimer - dt);
          actor.boostCooldown = Math.max(0, actor.boostCooldown - dt);

          const ctrl =
            actor.player.mode === 'ai'
              ? computeAiInput(actor, dt)
              : inputs[i] ?? EMPTY_INPUT;

          const pressedA = ctrl.a && !actor.prevA;
          actor.prevA = ctrl.a;

          let inX = ctrl.dx;
          let inZ = ctrl.dy;
          const mag = Math.hypot(inX, inZ);
          if (mag > 1) {
            inX /= mag;
            inZ /= mag;
          }

          // Slippery ice steering
          actor.vx += inX * ICE_ACCEL * dt;
          actor.vz += inZ * ICE_ACCEL * dt;

          // Boost Bump (A)
          if (pressedA && actor.boostCooldown <= 0) {
            const dirX = mag > 0.1 ? inX : Math.sin(actor.facing);
            const dirZ = mag > 0.1 ? inZ : Math.cos(actor.facing);
            actor.vx += dirX * BOOST_IMPULSE;
            actor.vz += dirZ * BOOST_IMPULSE;
            actor.boostTimer = BOOST_DURATION;
            actor.boostCooldown = BOOST_COOLDOWN;
            ctx.audio.playHop();
            ctx.onHaptic(actor.player.seatIndex, 'tap');
            spawnBurst(actor.x, 0.3, actor.z, 0xffffff, 5);
          }

          // Ice drag
          const dragFactor = Math.exp(-ICE_DRAG * dt);
          actor.vx *= dragFactor;
          actor.vz *= dragFactor;

          const spd = Math.hypot(actor.vx, actor.vz);
          const maxSpd = actor.boostTimer > 0 ? ICE_MAX_SPEED * 1.65 : ICE_MAX_SPEED;
          if (spd > maxSpd) {
            actor.vx = (actor.vx / spd) * maxSpd;
            actor.vz = (actor.vz / spd) * maxSpd;
          }

          actor.x += actor.vx * dt;
          actor.z += actor.vz * dt;

          if (spd > 0.35) {
            const desiredFacing = Math.atan2(actor.vx, actor.vz);
            let diff = desiredFacing - actor.facing;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            actor.facing += diff * Math.min(1, dt * 11);
          }

          // Check if slid off the edge of the ice rink
          if (Math.hypot(actor.x, actor.z) > currentRadius + 0.18) {
            actor.falling = true;
            actor.vy = 2.4;
            actor.ringMesh.visible = false;
            continue;
          }

          actor.rig.group.position.set(actor.x, actor.y, actor.z);
          actor.rig.group.rotation.y = actor.facing;
          if (actor.boostTimer > 0) {
            actor.rig.group.scale.set(0.88, 0.9, 1.24);
          } else {
            actor.rig.group.scale.setScalar(1);
          }
          actor.ringMesh.position.set(actor.x, 0.06, actor.z);
          animateVillagerRig(actor.rig, dt, spd > 0.45, false);
        }

        // Elastic bumper collisions + 2-pass separation so villagers never overlap
        for (let pass = 0; pass < 2; pass++) {
          for (let i = 0; i < actors.length; i++) {
            const a = actors[i];
            if (a.eliminated || a.falling) continue;
            for (let j = i + 1; j < actors.length; j++) {
              const b = actors[j];
              if (b.eliminated || b.falling) continue;
              const dx = b.x - a.x;
              const dz = b.z - a.z;
              const dist = Math.hypot(dx, dz);
              if (dist < MIN_SEP) {
                const ang = dist > 0.001 ? Math.atan2(dz, dx) : i * 1.7 + j * 2.1;
                const nx = Math.cos(ang);
                const nz = Math.sin(ang);
                const overlap = (MIN_SEP - dist) * 0.5;
                a.x -= nx * overlap;
                a.z -= nz * overlap;
                b.x += nx * overlap;
                b.z += nz * overlap;

                if (pass === 0) {
                  // Elastic knockback exchange with Boost Bonus!
                  const aBoost = a.boostTimer > 0 ? 1.75 : 1.0;
                  const bBoost = b.boostTimer > 0 ? 1.75 : 1.0;
                  const baseBump = 5.4;
                  a.vx -= nx * baseBump * bBoost;
                  a.vz -= nz * baseBump * bBoost;
                  b.vx += nx * baseBump * aBoost;
                  b.vz += nz * baseBump * aBoost;
                  ctx.audio.playBonk();
                  ctx.onHaptic(a.player.seatIndex, 'bonk');
                  ctx.onHaptic(b.player.seatIndex, 'bonk');
                  cameraShake = Math.max(cameraShake, 0.16);
                  spawnBurst((a.x + b.x) * 0.5, 0.65, (a.z + b.z) * 0.5, 0xffe066, 8);
                }
              }
            }
          }
        }

        // Sync visual meshes after separation
        for (const actor of actors) {
          if (actor.eliminated || actor.falling) continue;
          actor.rig.group.position.x = actor.x;
          actor.rig.group.position.z = actor.z;
          actor.ringMesh.position.x = actor.x;
          actor.ringMesh.position.z = actor.z;
        }

        const aliveCount = actors.filter((a) => !a.eliminated && !a.falling).length;
        if (finishDelay < 0 && (timeLeft <= 0 || aliveCount <= 1)) {
          finishDelay = 0.85;
          if (aliveCount === 1) {
            const champ = actors.find((a) => !a.eliminated && !a.falling)!;
            bannerText = `🏆 ${champ.player.name} RULES THE ICE!`;
            bannerTimer = 2.5;
          } else {
            bannerText = '⏱️ TIME UP!';
            bannerTimer = 2.0;
          }
        }
        if (finishDelay >= 0) {
          finishDelay -= dt;
          if (finishDelay <= 0) finished = true;
        }
      }

      // Update particles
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

      const seatScores = actors.map((a) =>
        a.eliminated || a.falling ? `💦 OUT (${a.survivalTime.toFixed(1)}s)` : '❄️ ON ICE'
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
      const ranked = [...actors].sort((a, b) => {
        const aAlive = !a.eliminated && !a.falling ? 1 : 0;
        const bAlive = !b.eliminated && !b.falling ? 1 : 0;
        if (aAlive !== bAlive) return bAlive - aAlive;
        return b.survivalTime - a.survivalTime;
      });
      const placements = ranked.map((a) => a.player.seatIndex);
      const coinRewards: [number, number, number, number] = [0, 0, 0, 0];
      ranked.forEach((a, idx) => {
        coinRewards[a.player.seatIndex] = RANK_COINS[idx] ?? 1;
      });
      const aliveWinners = ranked.filter((a) => !a.eliminated && !a.falling);
      const winners =
        aliveWinners.length > 0
          ? aliveWinners.map((a) => a.player.seatIndex)
          : [ranked[0].player.seatIndex];
      const headline =
        winners.length > 1
          ? `❄️ Ice Survivors: ${winners.map((s) => ctx.players[s].name).join(' & ')}!`
          : `❄️ ${ctx.players[winners[0]].name} Wins Origami Bumper Rink!`;

      return {
        miniGameId: 'bumper_ice',
        category: 'ffa',
        placements,
        coinRewards,
        headline,
        winners,
      };
    },
    dispose(): void {
      sparkGeo.dispose();
      ringGeo.dispose();
      disposeSceneTree(scene);
    },
  };
}

import * as THREE from 'three';
import { EMPTY_INPUT, type ControllerState } from '@shared/protocol';
import type { MiniGameResult, PlayerState } from '@shared/types';
import { animateVillagerRig, createVillagerMesh } from '../three/models';
import { applyOrigamiStyle } from '../three/origami';
import type { MiniGameContext, MiniGameHudSnapshot, MiniGameInstance } from './types';

type VillagerRig = ReturnType<typeof createVillagerMesh>;

type PadState = 'safe' | 'telegraph' | 'sunk' | 'rising';

interface Lilypad {
  index: number;
  row: number;
  col: number;
  x: number;
  z: number;
  group: THREE.Group;
  leafMesh: THREE.Mesh;
  leafMat: THREE.MeshStandardMaterial;
  warningRing: THREE.Mesh;
  warningMat: THREE.MeshBasicMaterial;
  baseRotY: number;
  bobPhase: number;
  state: PadState;
  stateTimer: number;
  telegraphDuration: number;
  permanentSink: boolean;
}

interface KoiActor {
  group: THREE.Group;
  tail: THREE.Mesh;
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  elapsed: number;
  duration: number;
}

interface SplashEffect {
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  droplets: { mesh: THREE.Mesh; vx: number; vy: number; vz: number }[];
  elapsed: number;
  duration: number;
}

interface ShoveWave {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  elapsed: number;
  duration: number;
}

interface VillagerActor {
  player: PlayerState;
  rig: VillagerRig;
  ringMesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  knockVx: number;
  knockVz: number;
  facing: number;
  hopCooldown: number;
  shoveCooldown: number;
  shoveAnim: number;
  prevA: boolean;
  prevB: boolean;
  eliminated: boolean;
  survivalTime: number;
  aiBiasX: number;
  aiBiasZ: number;
  aiDecisionTimer: number;
  aiTargetPad: number;
}

const DURATION_SEC = 28;
const PERMANENT_SINK_TIME = 18;
const GRID_SIZE = 4;
const PAD_SPACING = 2.45;
const PAD_RADIUS = 1.04;
const PAD_SUPPORT_RADIUS = 1.26;
const POND_HALF_EXTENT = 5.45;
const GRAVITY = 24;
const HOP_VELOCITY = 7.4;
const MOVE_SPEED = 4.7;
const RANK_COINS: readonly [number, number, number, number] = [10, 6, 3, 1];

function createLilypadGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.absarc(0, 0, PAD_RADIUS, 0.2, Math.PI * 2 - 0.2, false);
  shape.lineTo(0, 0);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 1,
    curveSegments: 8,
  });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

function createLotusBlossom(): THREE.Group {
  const lotus = new THREE.Group();
  const outerMat = new THREE.MeshStandardMaterial({
    color: 0xff8ec4,
    roughness: 0.55,
    flatShading: true,
  });
  const innerMat = new THREE.MeshStandardMaterial({
    color: 0xffb8dc,
    roughness: 0.5,
    flatShading: true,
  });
  const centerMat = new THREE.MeshStandardMaterial({
    color: 0xffd54f,
    roughness: 0.4,
    flatShading: true,
  });

  const petalGeo = new THREE.ConeGeometry(0.11, 0.26, 4);
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    const petal = new THREE.Mesh(petalGeo, outerMat);
    petal.position.set(Math.cos(angle) * 0.13, 0.08, Math.sin(angle) * 0.13);
    petal.rotation.order = 'YXZ';
    petal.rotation.y = -angle;
    petal.rotation.z = -0.78;
    lotus.add(petal);
  }
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2 + 0.3;
    const petal = new THREE.Mesh(petalGeo, innerMat);
    petal.scale.set(0.75, 0.78, 0.75);
    petal.position.set(Math.cos(angle) * 0.08, 0.11, Math.sin(angle) * 0.08);
    petal.rotation.order = 'YXZ';
    petal.rotation.y = -angle;
    petal.rotation.z = -0.42;
    lotus.add(petal);
  }

  const center = new THREE.Mesh(new THREE.DodecahedronGeometry(0.08, 0), centerMat);
  center.position.y = 0.11;
  lotus.add(center);

  return lotus;
}

function createKoiMesh(): { group: THREE.Group; tail: THREE.Mesh } {
  const group = new THREE.Group();

  const whiteMat = new THREE.MeshStandardMaterial({
    color: 0xfff8f0,
    roughness: 0.35,
    flatShading: true,
  });
  const orangeMat = new THREE.MeshStandardMaterial({
    color: 0xff5a1f,
    roughness: 0.35,
    flatShading: true,
  });
  const finMat = new THREE.MeshStandardMaterial({
    color: 0xffb38a,
    roughness: 0.45,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x1c1c28 });

  // Plump stylized origami koi body oriented along +Z (nose at +Z, tail at -Z)
  const body = new THREE.Mesh(new THREE.DodecahedronGeometry(0.56, 0), whiteMat);
  body.scale.set(0.78, 0.85, 1.85);
  body.castShadow = true;
  group.add(body);

  // Calico orange spots
  const spot1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.36, 0), orangeMat);
  spot1.scale.set(0.95, 0.85, 1.35);
  spot1.position.set(0.04, 0.16, 0.38);
  group.add(spot1);

  const spot2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.3, 0), orangeMat);
  spot2.scale.set(1.05, 0.78, 1.1);
  spot2.position.set(-0.08, 0.12, -0.25);
  group.add(spot2);

  // Cute eyes
  const eyeGeo = new THREE.SphereGeometry(0.075, 6, 6);
  const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
  leftEye.position.set(0.24, 0.14, 0.72);
  group.add(leftEye);

  const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
  rightEye.position.set(-0.24, 0.14, 0.72);
  group.add(rightEye);

  // Dorsal fin
  const dorsal = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.55, 4), orangeMat);
  dorsal.position.set(0, 0.48, -0.05);
  dorsal.rotation.x = -0.55;
  group.add(dorsal);

  // Pectoral fins
  const pecGeo = new THREE.ConeGeometry(0.2, 0.52, 4);
  const leftFin = new THREE.Mesh(pecGeo, finMat);
  leftFin.position.set(0.45, -0.1, 0.25);
  leftFin.rotation.set(0.2, 0.3, -1.25);
  group.add(leftFin);

  const rightFin = new THREE.Mesh(pecGeo, finMat);
  rightFin.position.set(-0.45, -0.1, 0.25);
  rightFin.rotation.set(0.2, -0.3, 1.25);
  group.add(rightFin);

  // Sweeping tail fin
  const tailGeo = new THREE.ConeGeometry(0.44, 0.78, 4);
  tailGeo.rotateX(Math.PI / 2);
  tailGeo.translate(0, 0, -0.36);
  const tail = new THREE.Mesh(tailGeo, orangeMat);
  tail.scale.set(0.32, 1.15, 1);
  tail.position.set(0, 0.02, -0.82);
  group.add(tail);

  applyOrigamiStyle(group, { creaseOpacity: 0.36, thresholdAngle: 22 });

  return { group, tail };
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

export function createLilypadPlunge(ctx: MiniGameContext): MiniGameInstance {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x95dcf0);
  scene.fog = new THREE.Fog(0x95dcf0, 24, 50);

  const camera = new THREE.PerspectiveCamera(44, 16 / 9, 0.5, 95);
  camera.position.set(0, 12.6, 11.8);
  camera.lookAt(0, 0, 0.35);

  // Lighting
  const hemi = new THREE.HemisphereLight(0xfffbe8, 0x26858f, 1.0);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff5d6, 1.3);
  sun.position.set(9, 17, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.width = 1024;
  sun.shadow.mapSize.height = 1024;
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 42;
  const shadowExtent = 10.5;
  sun.shadow.camera.left = -shadowExtent;
  sun.shadow.camera.right = shadowExtent;
  sun.shadow.camera.top = shadowExtent;
  sun.shadow.camera.bottom = -shadowExtent;
  sun.shadow.bias = -0.001;
  scene.add(sun);

  const coolFill = new THREE.DirectionalLight(0x88e8ff, 0.35);
  coolFill.position.set(-8, 6, -9);
  scene.add(coolFill);

  // Pond floor & sunlit turquoise water
  const pondFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(34, 34),
    new THREE.MeshStandardMaterial({ color: 0x166470, roughness: 0.95 }),
  );
  pondFloor.rotation.x = -Math.PI / 2;
  pondFloor.position.y = -1.75;
  scene.add(pondFloor);

  const dockOffset = 6.25;
  const pondSpan = dockOffset * 2 + 0.1;
  const waterGeo = new THREE.PlaneGeometry(pondSpan, pondSpan, 18, 18);
  waterGeo.rotateX(-Math.PI / 2);
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x2cc8db,
    roughness: 0.22,
    metalness: 0.08,
    transparent: true,
    opacity: 0.84,
    flatShading: true,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = 0;
  waterMesh.receiveShadow = true;
  scene.add(waterMesh);

  // Save base water vertex heights for gentle shimmer
  const waterPosAttr = waterGeo.attributes.position as THREE.BufferAttribute;
  const waterBaseXZ: { x: number; z: number }[] = [];
  for (let i = 0; i < waterPosAttr.count; i++) {
    waterBaseXZ.push({ x: waterPosAttr.getX(i), z: waterPosAttr.getZ(i) });
  }

  // Static origami arena group (shore, dock, pilings, reeds)
  const arenaGroup = new THREE.Group();
  scene.add(arenaGroup);

  // Surrounding grassy shore banks aligned flush to the square wooden dock (zero water bleed)
  const shoreMat = new THREE.MeshStandardMaterial({
    color: 0x77cf62,
    roughness: 0.88,
    flatShading: true,
  });
  const bankOuter = 24;
  const bankInner = dockOffset;
  const bankDepth = bankOuter - bankInner;
  const bankCenter = bankInner + bankDepth / 2;
  const bankStrips: Array<[number, number, number, number]> = [
    [0, -bankCenter, bankOuter * 2, bankDepth], // North bank
    [0, bankCenter, bankOuter * 2, bankDepth],  // South bank
    [-bankCenter, 0, bankDepth, bankInner * 2], // West bank
    [bankCenter, 0, bankDepth, bankInner * 2],  // East bank
  ];
  for (const [bx, bz, bw, bd] of bankStrips) {
    const bank = new THREE.Mesh(new THREE.PlaneGeometry(bw, bd), shoreMat);
    bank.rotation.x = -Math.PI / 2;
    bank.position.set(bx, 0.12, bz);
    bank.receiveShadow = true;
    arenaGroup.add(bank);
  }

  // Wooden dock border around the pond
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0xb07443,
    roughness: 0.82,
    flatShading: true,
  });
  const woodDarkMat = new THREE.MeshStandardMaterial({
    color: 0x8a572f,
    roughness: 0.86,
    flatShading: true,
  });
  const beamLength = dockOffset * 2 + 1.1;

  const northBeam = new THREE.Mesh(new THREE.BoxGeometry(beamLength, 0.42, 0.85), woodMat);
  northBeam.position.set(0, 0.24, -dockOffset);
  northBeam.receiveShadow = true;
  northBeam.castShadow = true;
  arenaGroup.add(northBeam);

  const southBeam = new THREE.Mesh(new THREE.BoxGeometry(beamLength, 0.34, 0.72), woodMat);
  southBeam.position.set(0, 0.14, dockOffset);
  southBeam.receiveShadow = true;
  arenaGroup.add(southBeam);

  const westBeam = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.42, beamLength), woodMat);
  westBeam.position.set(-dockOffset, 0.24, 0);
  westBeam.receiveShadow = true;
  westBeam.castShadow = true;
  arenaGroup.add(westBeam);

  const eastBeam = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.42, beamLength), woodMat);
  eastBeam.position.set(dockOffset, 0.24, 0);
  eastBeam.receiveShadow = true;
  eastBeam.castShadow = true;
  arenaGroup.add(eastBeam);

  // Corner wooden pilings
  const pilingGeo = new THREE.CylinderGeometry(0.32, 0.36, 1.35, 7);
  const pilingCoords: [number, number][] = [
    [-dockOffset, -dockOffset],
    [dockOffset, -dockOffset],
    [-dockOffset, dockOffset],
    [dockOffset, dockOffset],
    [0, -dockOffset],
    [-dockOffset, 0],
    [dockOffset, 0],
  ];
  for (const [px, pz] of pilingCoords) {
    const piling = new THREE.Mesh(pilingGeo, woodDarkMat);
    piling.position.set(px, 0.35, pz);
    piling.castShadow = true;
    piling.receiveShadow = true;
    arenaGroup.add(piling);
  }

  // Reeds & cattails around outer dock corners
  const reedMat = new THREE.MeshStandardMaterial({
    color: 0x4ca64c,
    roughness: 0.75,
    flatShading: true,
  });
  const cattailMat = new THREE.MeshStandardMaterial({
    color: 0x6b3e26,
    roughness: 0.85,
    flatShading: true,
  });
  const reedGeo = new THREE.CylinderGeometry(0.035, 0.06, 1.65, 6);
  const cattailGeo = new THREE.CylinderGeometry(0.08, 0.085, 0.36, 6);

  const reedClusters: [number, number][] = [
    [-7.3, -6.9],
    [-6.9, -7.4],
    [7.2, -7.0],
    [7.6, -5.8],
    [-7.5, -2.5],
    [7.5, -2.2],
    [-7.4, 3.8],
    [7.4, 3.5],
    [-4.8, -7.3],
    [4.6, -7.2],
  ];
  for (let c = 0; c < reedClusters.length; c++) {
    const [cx, cz] = reedClusters[c];
    for (let s = 0; s < 4; s++) {
      const angle = (s / 4) * Math.PI * 2 + c;
      const stalk = new THREE.Mesh(reedGeo, reedMat);
      const heightScale = 0.8 + ((c + s) % 3) * 0.22;
      stalk.scale.set(1, heightScale, 1);
      stalk.position.set(
        cx + Math.cos(angle) * 0.28,
        0.55 * heightScale,
        cz + Math.sin(angle) * 0.28,
      );
      stalk.rotation.z = Math.cos(angle) * 0.14;
      stalk.rotation.x = Math.sin(angle) * 0.12;
      arenaGroup.add(stalk);

      if (s === 0 || s === 2) {
        const tip = new THREE.Mesh(cattailGeo, cattailMat);
        tip.position.set(
          stalk.position.x + Math.cos(angle) * 0.12,
          1.05 * heightScale,
          stalk.position.z + Math.sin(angle) * 0.12,
        );
        arenaGroup.add(tip);
      }
    }
  }

  applyOrigamiStyle(arenaGroup, { creaseOpacity: 0.36, thresholdAngle: 22 });

  // 4x4 Grid of 16 chunky 3D lilypads
  const sharedPadGeo = createLilypadGeometry();
  const warningRingGeo = new THREE.RingGeometry(PAD_RADIUS * 0.92, PAD_RADIUS * 1.12, 8);
  warningRingGeo.rotateX(-Math.PI / 2);

  const lotusPadIndices = new Set([0, 3, 6, 11, 13]);
  const pads: Lilypad[] = [];
  const halfGrid = (GRID_SIZE - 1) / 2;

  for (let row = 0; row < GRID_SIZE; row++) {
    for (let col = 0; col < GRID_SIZE; col++) {
      const index = row * GRID_SIZE + col;
      const x = (col - halfGrid) * PAD_SPACING;
      const z = (row - halfGrid) * PAD_SPACING;

      const group = new THREE.Group();
      group.position.set(x, 0.04, z);

      const leafMat = new THREE.MeshStandardMaterial({
        color: (row + col) % 2 === 0 ? 0x45b857 : 0x52c762,
        emissive: 0x000000,
        emissiveIntensity: 0,
        roughness: 0.65,
        flatShading: true,
      });

      const leafMesh = new THREE.Mesh(sharedPadGeo, leafMat);
      const baseRotY = ((index * 1.37) % (Math.PI * 2));
      leafMesh.rotation.y = baseRotY;
      leafMesh.receiveShadow = true;
      leafMesh.castShadow = true;
      group.add(leafMesh);

      if (lotusPadIndices.has(index)) {
        const lotus = createLotusBlossom();
        const lotusAngle = baseRotY + Math.PI * 0.85;
        lotus.scale.setScalar(0.82);
        lotus.position.set(
          Math.cos(lotusAngle) * 0.72,
          0.16,
          Math.sin(lotusAngle) * 0.72,
        );
        group.add(lotus);
      }

      applyOrigamiStyle(group, { creaseOpacity: 0.36, thresholdAngle: 22 });

      const warningMat = new THREE.MeshBasicMaterial({
        color: 0xff5a1f,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const warningRing = new THREE.Mesh(warningRingGeo, warningMat);
      warningRing.position.set(x, 0.025, z);
      scene.add(warningRing);

      scene.add(group);
      pads.push({
        index,
        row,
        col,
        x,
        z,
        group,
        leafMesh,
        leafMat,
        warningRing,
        warningMat,
        baseRotY,
        bobPhase: index * 0.72,
        state: 'safe',
        stateTimer: 0,
        telegraphDuration: 1.2,
        permanentSink: false,
      });
    }
  }

  // Spawn 4 villagers on the 4 inner safe pads (5, 6, 9, 10)
  const spawnPadIndices = [5, 6, 9, 10];
  const playerRingGeo = new THREE.RingGeometry(0.42, 0.56, 8);
  playerRingGeo.rotateX(-Math.PI / 2);

  const actors: VillagerActor[] = [];
  for (let i = 0; i < ctx.players.length; i++) {
    const player = ctx.players[i];
    const spawnPad = pads[spawnPadIndices[i % spawnPadIndices.length]];
    const rig = createVillagerMesh(player.villagerId);
    rig.group.position.set(spawnPad.x, 0.2, spawnPad.z);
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
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    const ringMesh = new THREE.Mesh(playerRingGeo, ringMat);
    ringMesh.position.set(spawnPad.x, 0.22, spawnPad.z);
    scene.add(ringMesh);

    const facing = Math.atan2(-spawnPad.x, -spawnPad.z);
    rig.group.rotation.y = facing;

    actors.push({
      player,
      rig,
      ringMesh,
      x: spawnPad.x,
      y: 0,
      z: spawnPad.z,
      vx: 0,
      vy: 0,
      vz: 0,
      knockVx: 0,
      knockVz: 0,
      facing,
      hopCooldown: 0,
      shoveCooldown: 0,
      shoveAnim: 0,
      prevA: false,
      prevB: false,
      eliminated: false,
      survivalTime: DURATION_SEC,
      aiBiasX: ((i % 2 === 0 ? -1 : 1) * 0.22),
      aiBiasZ: ((i < 2 ? -1 : 1) * 0.22),
      aiDecisionTimer: 0,
      aiTargetPad: spawnPad.index,
    });
  }

  // Active VFX and Koi actors
  const activeKois: KoiActor[] = [];
  const activeSplashes: SplashEffect[] = [];
  const activeShoves: ShoveWave[] = [];
  const sharedSplashRingGeo = new THREE.RingGeometry(0.25, 0.48, 8);
  sharedSplashRingGeo.rotateX(-Math.PI / 2);
  const sharedDropletGeo = new THREE.DodecahedronGeometry(0.11, 0);
  const sharedDropletMat = new THREE.MeshStandardMaterial({
    color: 0xe6fbff,
    roughness: 0.2,
    flatShading: true,
  });
  const sharedShoveGeo = new THREE.RingGeometry(0.3, 0.52, 8);
  sharedShoveGeo.rotateX(-Math.PI / 2);

  let elapsed = 0;
  let waveTimer = 1.55;
  let lastCountdownBeep = 4;
  let finishTriggered = false;
  let finishBeatTimer = 0;
  let finished = false;
  let shrinkAnnounced = false;

  function spawnSplash(x: number, z: number, scale = 1): void {
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xeefdff,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(sharedSplashRingGeo, ringMat);
    ring.position.set(x, 0.08, z);
    ring.scale.setScalar(0.6 * scale);
    scene.add(ring);

    const droplets: SplashEffect['droplets'] = [];
    const count = 7;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const spd = (1.6 + Math.random() * 1.8) * scale;
      const mesh = new THREE.Mesh(sharedDropletGeo, sharedDropletMat);
      mesh.position.set(x, 0.15, z);
      scene.add(mesh);
      droplets.push({
        mesh,
        vx: Math.cos(a) * spd,
        vy: (3.8 + Math.random() * 2.4) * scale,
        vz: Math.sin(a) * spd,
      });
    }

    activeSplashes.push({
      ring,
      ringMat,
      droplets,
      elapsed: 0,
      duration: 0.72,
    });
  }

  function spawnShoveWave(x: number, z: number, colorHex: string): void {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex),
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(sharedShoveGeo, mat);
    mesh.position.set(x, 0.34, z);
    scene.add(mesh);
    activeShoves.push({ mesh, mat, elapsed: 0, duration: 0.32 });
  }

  function spawnKoi(x: number, z: number): void {
    const { group, tail } = createKoiMesh();
    const angle = Math.random() * Math.PI * 2;
    const dirX = Math.cos(angle);
    const dirZ = Math.sin(angle);
    group.position.set(x - dirX * 0.7, -2.5, z - dirZ * 0.7);
    scene.add(group);
    activeKois.push({
      group,
      tail,
      x,
      z,
      dirX,
      dirZ,
      elapsed: 0,
      duration: 0.92,
    });
  }

  function findSupportingPad(x: number, z: number): Lilypad | null {
    let best: Lilypad | null = null;
    let bestDistSq = PAD_SUPPORT_RADIUS * PAD_SUPPORT_RADIUS;
    for (const pad of pads) {
      if (pad.state !== 'safe' && pad.state !== 'telegraph') continue;
      const dx = x - pad.x;
      const dz = z - pad.z;
      const dSq = dx * dx + dz * dz;
      if (dSq <= bestDistSq) {
        bestDistSq = dSq;
        best = pad;
      }
    }
    return best;
  }

  function triggerKoiWave(): void {
    const safePads = pads.filter((p) => p.state === 'safe');
    // Always keep at least 1 safe pad available
    const maxToSink = Math.max(0, safePads.length - 1);
    if (maxToSink === 0) return;

    const progress = Math.min(1, elapsed / DURATION_SEC);
    const desiredCount = progress < 0.35 ? 2 : progress < 0.7 ? 3 : 4;
    const count = Math.min(desiredCount, maxToSink);
    const telegraphDur = 1.25 - progress * 0.38;

    // Weight pads slightly higher if occupied by a live villager so players keep moving!
    const candidates = safePads.map((pad) => {
      let weight = 1 + Math.random() * 1.4;
      for (const actor of actors) {
        if (actor.eliminated) continue;
        const dist = Math.hypot(actor.x - pad.x, actor.z - pad.z);
        if (dist < PAD_SPACING * 0.65) {
          weight += 1.6;
        }
      }
      return { pad, weight };
    });

    candidates.sort((a, b) => b.weight - a.weight);

    for (let i = 0; i < count; i++) {
      const pad = candidates[i].pad;
      pad.state = 'telegraph';
      pad.stateTimer = 0;
      pad.telegraphDuration = telegraphDur;
      pad.permanentSink = elapsed >= PERMANENT_SINK_TIME;
    }
  }

  function computeAiInput(actor: VillagerActor, dt: number): ControllerState {
    actor.aiDecisionTimer -= dt;
    const currentPad = findSupportingPad(actor.x, actor.z);
    const standingOnDanger = !currentPad || currentPad.state === 'telegraph';

    if (actor.aiDecisionTimer <= 0 || standingOnDanger) {
      actor.aiDecisionTimer = 0.22 + Math.random() * 0.16;

      let bestPadIndex = actor.aiTargetPad;
      let bestScore = -Infinity;

      for (const pad of pads) {
        if (pad.state === 'sunk' || pad.state === 'rising') continue;

        let score = pad.state === 'safe' ? 60 : -110;

        // Prefer center pads
        const distCenter = Math.hypot(pad.x, pad.z);
        score -= distCenter * 4.2;

        // Count safe orthogonal neighbors
        let safeNeighbors = 0;
        for (const other of pads) {
          if (other.state !== 'safe') continue;
          const manhattan = Math.abs(other.row - pad.row) + Math.abs(other.col - pad.col);
          if (manhattan === 1) safeNeighbors++;
        }
        score += safeNeighbors * 7.5;

        // Prefer reasonably close pads
        const distSelf = Math.hypot(pad.x - actor.x, pad.z - actor.z);
        score -= distSelf * 3.4;

        // Slight repulsion from rivals so AIs spread across safe pads
        for (const other of actors) {
          if (other === actor || other.eliminated) continue;
          const dRival = Math.hypot(other.x - pad.x, other.z - pad.z);
          if (dRival < 1.35) {
            score -= (1.35 - dRival) * 14;
          }
        }

        // Small personality jitter
        score += Math.random() * 3.5;

        if (score > bestScore) {
          bestScore = score;
          bestPadIndex = pad.index;
        }
      }

      actor.aiTargetPad = bestPadIndex;
    }

    const targetPad = pads[actor.aiTargetPad];
    const tx = targetPad.x + actor.aiBiasX;
    const tz = targetPad.z + actor.aiBiasZ;
    const dxRaw = tx - actor.x;
    const dzRaw = tz - actor.z;
    const dist = Math.hypot(dxRaw, dzRaw);

    let dx = 0;
    let dy = 0;
    if (dist > 0.16) {
      dx = dxRaw / dist;
      dy = dzRaw / dist;
    }

    // Hop if fleeing a telegraphing pad or bridging a small gap to target
    let wantHop = false;
    if (actor.hopCooldown <= 0 && actor.y <= 0.05) {
      const lookX = actor.x + dx * 0.95;
      const lookZ = actor.z + dy * 0.95;
      const aheadSafe = findSupportingPad(lookX, lookZ);
      if (standingOnDanger && dist > 0.8) {
        wantHop = true;
      } else if (!aheadSafe && dist > 0.7 && targetPad.state === 'safe') {
        wantHop = true;
      }
    }

    // Cheeky shove if a rival is close and we're safe
    let wantShove = false;
    if (!standingOnDanger && actor.shoveCooldown <= 0) {
      const shoveChance =
        actor.player.personality === 'chaotic'
          ? 0.09
          : actor.player.personality === 'cranky'
            ? 0.07
            : 0.035;
      for (const other of actors) {
        if (other === actor || other.eliminated) continue;
        const d = Math.hypot(other.x - actor.x, other.z - actor.z);
        if (d < 1.45 && Math.random() < shoveChance) {
          wantShove = true;
          break;
        }
      }
    }

    return {
      dx,
      dy,
      a: wantHop && !actor.prevA,
      b: wantShove && !actor.prevB,
      x: false,
      y: false,
    };
  }

  function eliminateActor(actor: VillagerActor): void {
    if (actor.eliminated) return;
    actor.eliminated = true;
    actor.survivalTime = elapsed;
    actor.vy = -2.2;
    actor.ringMesh.visible = false;
    spawnSplash(actor.x, actor.z, 1.15);
    ctx.audio.playSplash();
    ctx.onHaptic(actor.player.seatIndex, 'bonk');
  }

  function buildHudSnapshot(): MiniGameHudSnapshot {
    const timeLeft = Math.max(0, DURATION_SEC - elapsed);
    const seatScores: [string, string, string, string] = ['', '', '', ''];
    for (const actor of actors) {
      const seat = actor.player.seatIndex;
      if (seat >= 0 && seat < 4) {
        if (!actor.eliminated) {
          seatScores[seat] = finishTriggered ? 'WIN!' : 'DRY';
        } else {
          seatScores[seat] = `OUT ${actor.survivalTime.toFixed(1)}s`;
        }
      }
    }

    const dryActors = actors.filter((a) => !a.eliminated);
    let banner: string | undefined;
    if (finishTriggered) {
      if (dryActors.length === 1) {
        banner = `${dryActors[0].player.name.toUpperCase()} STAYS DRY!`;
      } else if (dryActors.length > 1) {
        banner = 'TIME UP! DRY SURVIVORS WIN!';
      } else {
        banner = 'EVERYONE SPLASHED!';
      }
    } else if (elapsed < 1.6) {
      banner = 'DODGE THE LEAPING KOI!';
    } else if (elapsed >= PERMANENT_SINK_TIME && elapsed < PERMANENT_SINK_TIME + 2.5) {
      banner = 'FINAL SHRINK! PADS STAY SUNK!';
    } else if (timeLeft <= 3.1 && timeLeft > 0) {
      banner = 'HOLD ON!';
    }

    return { timeLeft, seatScores, banner };
  }

  return {
    id: 'lilypad_plunge',
    scene,
    camera,

    resize(width: number, height: number): void {
      if (height <= 0) return;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    },

    update(rawDt: number, inputs: readonly ControllerState[]): MiniGameHudSnapshot {
      const dt = Math.min(Math.max(rawDt, 0), 0.05);

      // Animate sunlit pond ripples
      const waveTime = elapsed * 2.1;
      for (let i = 0; i < waterPosAttr.count; i++) {
        const base = waterBaseXZ[i];
        const y =
          Math.sin(base.x * 0.75 + waveTime) * 0.045 +
          Math.cos(base.z * 0.8 + waveTime * 1.15) * 0.04;
        waterPosAttr.setY(i, y);
      }
      waterPosAttr.needsUpdate = true;

      if (!finished) {
        if (!finishTriggered) {
          elapsed += dt;

          // Countdown audio cues
          const timeLeft = DURATION_SEC - elapsed;
          const ceilLeft = Math.ceil(timeLeft);
          if (ceilLeft <= 3 && ceilLeft >= 1 && ceilLeft < lastCountdownBeep) {
            lastCountdownBeep = ceilLeft;
            ctx.audio.playCountdown(false);
          }

          if (!shrinkAnnounced && elapsed >= PERMANENT_SINK_TIME) {
            shrinkAnnounced = true;
            ctx.audio.playCountdown(false);
          }

          // Wave scheduling (accelerates from 2.25s down to 1.25s)
          waveTimer -= dt;
          if (waveTimer <= 0) {
            triggerKoiWave();
            const progress = Math.min(1, elapsed / DURATION_SEC);
            waveTimer = 2.25 - progress * 1.0;
          }
        } else {
          finishBeatTimer += dt;
          if (finishBeatTimer >= 1.15) {
            finished = true;
          }
        }
      }

      // Update lilypads
      for (const pad of pads) {
        pad.bobPhase += dt * 2.4;
        const idleBob = Math.sin(pad.bobPhase) * 0.035;

        if (pad.state === 'safe') {
          pad.group.position.y = 0.04 + idleBob;
          pad.group.rotation.x = Math.sin(pad.bobPhase * 0.7) * 0.03;
          pad.group.rotation.z = Math.cos(pad.bobPhase * 0.65) * 0.03;
          pad.leafMat.emissive.setHex(0x000000);
          pad.leafMat.emissiveIntensity = 0;
          pad.warningMat.opacity = 0;
        } else if (pad.state === 'telegraph') {
          if (finishTriggered) {
            pad.state = 'safe';
            pad.stateTimer = 0;
            pad.warningMat.opacity = 0;
            pad.leafMat.emissive.setHex(0x000000);
            pad.leafMat.emissiveIntensity = 0;
            continue;
          }
          pad.stateTimer += dt;
          const t = Math.min(1, pad.stateTimer / pad.telegraphDuration);
          const pulse = 0.5 + 0.5 * Math.sin(pad.stateTimer * (15 + t * 14));
          pad.leafMat.emissive.setHex(t > 0.65 ? 0xff2211 : 0xff6a1a);
          pad.leafMat.emissiveIntensity = 0.35 + pulse * 0.55;
          pad.group.position.y = 0.04 + Math.sin(pad.stateTimer * 24) * 0.05;
          pad.group.rotation.x = Math.sin(pad.stateTimer * 28) * (0.08 + t * 0.12);
          pad.group.rotation.z = Math.cos(pad.stateTimer * 25) * (0.08 + t * 0.12);

          // Expanding warning ripple ring (kept clear of adjacent lilypads)
          const ringCycle = (pad.stateTimer * 2.2) % 1;
          pad.warningRing.scale.setScalar(0.92 + ringCycle * 0.18);
          pad.warningMat.opacity = (1 - ringCycle) * 0.85;

          if (pad.stateTimer >= pad.telegraphDuration) {
            pad.state = 'sunk';
            pad.stateTimer = 0;
            pad.warningMat.opacity = 0;
            pad.leafMat.emissive.setHex(0x000000);
            pad.leafMat.emissiveIntensity = 0;

            spawnKoi(pad.x, pad.z);
            spawnSplash(pad.x, pad.z, 1.35);
            ctx.audio.playSplash();

            // Nudge any dry villager caught right on the bursting pad
            for (const actor of actors) {
              if (actor.eliminated) continue;
              const d = Math.hypot(actor.x - pad.x, actor.z - pad.z);
              if (d < PAD_RADIUS * 1.05 && actor.y < 0.35) {
                const pushAngle = Math.atan2(actor.z - pad.z, actor.x - pad.x);
                actor.knockVx += Math.cos(pushAngle) * 2.2;
                actor.knockVz += Math.sin(pushAngle) * 2.2;
              }
            }
          }
        } else if (pad.state === 'sunk') {
          pad.stateTimer += dt;
          pad.group.position.y = THREE.MathUtils.lerp(pad.group.position.y, -1.35, Math.min(1, dt * 8));
          pad.group.rotation.x = THREE.MathUtils.lerp(pad.group.rotation.x, 0.35, Math.min(1, dt * 5));
          pad.group.rotation.z = THREE.MathUtils.lerp(pad.group.rotation.z, -0.22, Math.min(1, dt * 5));

          if (!pad.permanentSink && pad.stateTimer >= 4.0) {
            pad.state = 'rising';
            pad.stateTimer = 0;
          }
        } else if (pad.state === 'rising') {
          pad.stateTimer += dt;
          const t = Math.min(1, pad.stateTimer / 0.5);
          pad.group.position.y = THREE.MathUtils.lerp(-1.35, 0.04, t);
          pad.group.rotation.x = THREE.MathUtils.lerp(0.35, 0, t);
          pad.group.rotation.z = THREE.MathUtils.lerp(-0.22, 0, t);
          if (t >= 1) {
            pad.state = 'safe';
            pad.stateTimer = 0;
          }
        }
      }

      // Update villagers
      for (const actor of actors) {
        const seat = actor.player.seatIndex;
        const ctrl =
          actor.player.mode === 'ai'
            ? computeAiInput(actor, dt)
            : (inputs[seat] ?? EMPTY_INPUT);

        const pressedA = ctrl.a && !actor.prevA;
        const pressedB = ctrl.b && !actor.prevB;
        actor.prevA = ctrl.a;
        actor.prevB = ctrl.b;

        if (actor.eliminated) {
          // Bob helplessly in water
          actor.y = THREE.MathUtils.lerp(actor.y, -0.52, Math.min(1, dt * 5));
          actor.rig.group.position.set(
            actor.x,
            actor.y + Math.sin(elapsed * 4 + seat) * 0.07,
            actor.z,
          );
          actor.rig.group.rotation.z = Math.sin(elapsed * 3.5 + seat) * 0.25;
          actor.rig.group.rotation.y += dt * 1.4;
          animateVillagerRig(actor.rig, dt, false, false);
          continue;
        }

        if (finishTriggered) {
          // Celebrate on pad!
          actor.y = Math.max(0, actor.y + actor.vy * dt);
          if (actor.y > 0) {
            actor.vy -= GRAVITY * dt;
          } else {
            actor.vy = 0;
          }
          actor.rig.group.position.set(actor.x, 0.2 + actor.y, actor.z);
          actor.ringMesh.position.set(actor.x, 0.22, actor.z);
          animateVillagerRig(actor.rig, dt, false, true);
          continue;
        }

        actor.hopCooldown = Math.max(0, actor.hopCooldown - dt);
        actor.shoveCooldown = Math.max(0, actor.shoveCooldown - dt);
        actor.shoveAnim = Math.max(0, actor.shoveAnim - dt);

        // Input direction normalized
        let inX = ctrl.dx;
        let inZ = ctrl.dy;
        const mag = Math.hypot(inX, inZ);
        if (mag > 1) {
          inX /= mag;
          inZ /= mag;
        }
        const isMoving = mag > 0.14;

        // Smooth movement velocity
        const targetVx = isMoving ? inX * MOVE_SPEED : 0;
        const targetVz = isMoving ? inZ * MOVE_SPEED : 0;
        const accel = actor.y > 0.05 ? 5.5 : 13.5;
        actor.vx = THREE.MathUtils.lerp(actor.vx, targetVx, Math.min(1, dt * accel));
        actor.vz = THREE.MathUtils.lerp(actor.vz, targetVz, Math.min(1, dt * accel));

        // Decay knockback
        const knockDrag = Math.exp(-5.5 * dt);
        actor.knockVx *= knockDrag;
        actor.knockVz *= knockDrag;

        // Hop (A)
        if (pressedA && actor.hopCooldown <= 0 && actor.y <= 0.08) {
          actor.vy = HOP_VELOCITY;
          actor.hopCooldown = 0.7;
          const burstX = isMoving ? inX : Math.sin(actor.facing);
          const burstZ = isMoving ? inZ : Math.cos(actor.facing);
          actor.vx += burstX * 1.65;
          actor.vz += burstZ * 1.65;
          ctx.audio.playHop();
          ctx.onHaptic(seat, 'tap');
        }

        // Comedic Shove Wave (B)
        if (pressedB && actor.shoveCooldown <= 0) {
          actor.shoveCooldown = 1.1;
          actor.shoveAnim = 0.24;
          spawnShoveWave(actor.x, actor.z, actor.player.color);
          ctx.onHaptic(seat, 'tap');

          let hitSomeone = false;
          for (const other of actors) {
            if (other === actor || other.eliminated) continue;
            const ddx = other.x - actor.x;
            const ddz = other.z - actor.z;
            const dist = Math.hypot(ddx, ddz);
            if (dist < 1.75) {
              const nx = dist > 0.01 ? ddx / dist : Math.sin(actor.facing);
              const nz = dist > 0.01 ? ddz / dist : Math.cos(actor.facing);
              other.knockVx += nx * 6.5;
              other.knockVz += nz * 6.5;
              if (other.y <= 0.1) {
                other.vy = Math.max(other.vy, 2.5);
              }
              ctx.onHaptic(other.player.seatIndex, 'bonk');
              hitSomeone = true;
            }
          }
          if (hitSomeone) {
            ctx.audio.playBonk();
          } else {
            ctx.audio.playHop();
          }
        }

        // Integrate position
        actor.x += (actor.vx + actor.knockVx) * dt;
        actor.z += (actor.vz + actor.knockVz) * dt;

        // Vertical physics
        actor.vy -= GRAVITY * dt;
        actor.y += actor.vy * dt;
        if (actor.y < 0) {
          actor.y = 0;
          actor.vy = 0;
        }

        // Clamp within dock walls so nobody clips outside the pond
        actor.x = THREE.MathUtils.clamp(actor.x, -POND_HALF_EXTENT, POND_HALF_EXTENT);
        actor.z = THREE.MathUtils.clamp(actor.z, -POND_HALF_EXTENT, POND_HALF_EXTENT);

        // Rotate smoothly toward movement
        if (isMoving) {
          const desiredFacing = Math.atan2(inX, inZ);
          let diff = desiredFacing - actor.facing;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          actor.facing += diff * Math.min(1, dt * 13);
        }

        // Check support pad when grounded
        const pad = findSupportingPad(actor.x, actor.z);
        if (actor.y <= 0.06 && !pad) {
          eliminateActor(actor);
          continue;
        }

        const padY = pad ? pad.group.position.y + 0.16 : 0.2;
        actor.rig.group.position.set(actor.x, padY + actor.y, actor.z);
        actor.rig.group.rotation.y = actor.facing;
        const shoveScale = actor.shoveAnim > 0 ? 1 + Math.sin((actor.shoveAnim / 0.24) * Math.PI) * 0.22 : 1;
        actor.rig.group.scale.set(shoveScale, 2 - shoveScale, shoveScale);

        actor.ringMesh.position.set(actor.x, padY + 0.02, actor.z);
        const ringScale = Math.max(0.55, 1 - actor.y * 0.25);
        actor.ringMesh.scale.setScalar(ringScale);

        animateVillagerRig(actor.rig, dt, isMoving || actor.y > 0.1, false);
      }

      // Soft villager-to-villager bump separation (synced immediately to prevent visual clipping)
      if (!finishTriggered) {
        const minSep = 0.96;
        let separated = false;
        for (let i = 0; i < actors.length; i++) {
          const a = actors[i];
          if (a.eliminated) continue;
          for (let j = i + 1; j < actors.length; j++) {
            const b = actors[j];
            if (b.eliminated) continue;
            const dx = b.x - a.x;
            const dz = b.z - a.z;
            const dist = Math.hypot(dx, dz);
            if (dist < minSep) {
              const push = (minSep - dist) * 0.5;
              const angle = dist > 0.001 ? Math.atan2(dz, dx) : (i * 1.7 + j * 2.3);
              const nx = Math.cos(angle);
              const nz = Math.sin(angle);
              a.x = THREE.MathUtils.clamp(a.x - nx * push, -POND_HALF_EXTENT, POND_HALF_EXTENT);
              a.z = THREE.MathUtils.clamp(a.z - nz * push, -POND_HALF_EXTENT, POND_HALF_EXTENT);
              b.x = THREE.MathUtils.clamp(b.x + nx * push, -POND_HALF_EXTENT, POND_HALF_EXTENT);
              b.z = THREE.MathUtils.clamp(b.z + nz * push, -POND_HALF_EXTENT, POND_HALF_EXTENT);
              separated = true;
            }
          }
        }
        if (separated) {
          for (const actor of actors) {
            if (actor.eliminated) continue;
            actor.rig.group.position.x = actor.x;
            actor.rig.group.position.z = actor.z;
            actor.ringMesh.position.x = actor.x;
            actor.ringMesh.position.z = actor.z;
          }
        }
      }

      // Update leaping Koi fish
      for (let i = activeKois.length - 1; i >= 0; i--) {
        const koi = activeKois[i];
        koi.elapsed += dt;
        const t = koi.elapsed / koi.duration;
        if (t >= 1) {
          scene.remove(koi.group);
          disposeObjectTree(koi.group);
          activeKois.splice(i, 1);
          continue;
        }

        // Parabolic leap from -2.4 up to +2.85 and back down to -2.6
        const horiz = (t - 0.5) * 1.4;
        const kx = koi.x + koi.dirX * horiz;
        const kz = koi.z + koi.dirZ * horiz;
        const ky = -2.4 + 4 * 5.25 * t * (1 - t);
        const vySlope = 4 * 5.25 * (1 - 2 * t);

        koi.group.position.set(kx, ky, kz);
        koi.group.rotation.order = 'YXZ';
        koi.group.rotation.y = Math.atan2(koi.dirX, koi.dirZ);
        koi.group.rotation.x = -Math.atan2(vySlope, 1.8);
        koi.tail.rotation.y = Math.sin(koi.elapsed * 32) * 0.48;
      }

      // Update splashes
      for (let i = activeSplashes.length - 1; i >= 0; i--) {
        const s = activeSplashes[i];
        s.elapsed += dt;
        const t = s.elapsed / s.duration;
        if (t >= 1) {
          scene.remove(s.ring);
          s.ringMat.dispose();
          for (const d of s.droplets) {
            scene.remove(d.mesh);
          }
          activeSplashes.splice(i, 1);
          continue;
        }

        s.ring.scale.setScalar(0.7 + t * 3.1);
        s.ringMat.opacity = (1 - t) * 0.85;

        for (const d of s.droplets) {
          d.vy -= 14 * dt;
          d.mesh.position.x += d.vx * dt;
          d.mesh.position.y += d.vy * dt;
          d.mesh.position.z += d.vz * dt;
          d.mesh.scale.setScalar(Math.max(0.01, 1 - t));
        }
      }

      // Update shove shockwaves
      for (let i = activeShoves.length - 1; i >= 0; i--) {
        const w = activeShoves[i];
        w.elapsed += dt;
        const t = w.elapsed / w.duration;
        if (t >= 1) {
          scene.remove(w.mesh);
          w.mat.dispose();
          activeShoves.splice(i, 1);
          continue;
        }
        w.mesh.scale.setScalar(0.8 + t * 3.0);
        w.mat.opacity = (1 - t) * 0.8;
      }

      // Check finish condition (timer expired OR <= 1 villager dry)
      if (!finishTriggered) {
        const dryCount = actors.filter((a) => !a.eliminated).length;
        if (elapsed >= DURATION_SEC || dryCount <= 1) {
          finishTriggered = true;
          ctx.audio.playCountdown(true);
          for (const actor of actors) {
            if (!actor.eliminated) {
              actor.survivalTime = DURATION_SEC;
              ctx.onHaptic(actor.player.seatIndex, 'win');
            }
          }
          if (elapsed >= DURATION_SEC) {
            finished = true;
          }
        }
      }

      return buildHudSnapshot();
    },

    isFinished(): boolean {
      return finished;
    },

    getResult(): MiniGameResult {
      const sorted = [...actors].sort((a, b) => {
        if (b.survivalTime !== a.survivalTime) {
          return b.survivalTime - a.survivalTime;
        }
        return a.player.seatIndex - b.player.seatIndex;
      });

      const placements = sorted.map((a) => a.player.seatIndex);
      const coinRewards: [number, number, number, number] = [1, 1, 1, 1];
      const winners: number[] = [];

      let currentRank = 0;
      for (let i = 0; i < sorted.length; i++) {
        if (i > 0 && Math.abs(sorted[i].survivalTime - sorted[i - 1].survivalTime) > 0.001) {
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

      const winnerNames = winners
        .map((s) => ctx.players.find((p) => p.seatIndex === s)?.name ?? `P${s + 1}`)
        .join(' & ');

      const headline =
        winners.length === 1
          ? `${winnerNames} stayed dry and won Lilypad Plunge!`
          : `${winnerNames} tied as dry survivors in Lilypad Plunge!`;

      return {
        miniGameId: 'lilypad_plunge',
        category: 'ffa',
        placements,
        coinRewards,
        headline,
        winners,
      };
    },

    dispose(): void {
      disposeObjectTree(scene);
      sharedPadGeo.dispose();
      warningRingGeo.dispose();
      playerRingGeo.dispose();
      sharedSplashRingGeo.dispose();
      sharedDropletGeo.dispose();
      sharedDropletMat.dispose();
      sharedShoveGeo.dispose();
    },
  };
}

import * as THREE from 'three';
import { BUREAUCRAT_BAY_SPACES, getSpace } from '@shared/board';
import { VILLAGERS } from '@shared/catalog';
import type { BoardItemId, PlayerState, PlushieDefinition, SpaceType } from '@shared/types';
import {
  animateVillagerRig,
  createClawBoothMesh,
  createClawSignTexture,
  createDiceMesh,
  createMayorBarnabyMesh,
  createPlushieMesh,
  createShopItemMesh,
  createShopkeeperMesh,
  createVaultPedestalMesh,
  createVillagerMesh,
  type VillagerRig,
} from './models';
import {
  applyOrigamiStyle,
  createOrigamiCraneMesh,
  makeOrigamiMaterial,
} from './origami';
import {
  getContactShadowTexture,
  getNewYearSkyDomeTexture,
  getOrigamiGrassTexture,
  getPlasterWallTexture,
  getRoofShingleTexture,
  getSandTexture,
  getWoodPlankTexture,
} from './textures';

export type CameraMode = 'overview' | 'follow' | 'dice' | 'claw' | 'shop' | 'podium';

interface ActiveHop {
  from: THREE.Vector3;
  to: THREE.Vector3;
  toSpaceId: number;
  elapsed: number;
  duration: number;
  resolve: () => void;
}

interface ParticleItem {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  age: number;
  maxAge: number;
  gravity: number;
}

interface SailboatHandle {
  group: THREE.Group;
  baseX: number;
  baseZ: number;
  phase: number;
  radius: number;
  speed: number;
}

interface OrigamiCraneHandle {
  group: THREE.Group;
  leftWing: THREE.Object3D;
  rightWing: THREE.Object3D;
  orbitRadiusX: number;
  orbitRadiusZ: number;
  baseY: number;
  bobAmp: number;
  speed: number;
  phase: number;
  flapSpeed: number;
  clockwise: number;
}

interface WaterfallDrop {
  mesh: THREE.Mesh;
  baseX: number;
  baseZ: number;
  topY: number;
  bottomY: number;
  speed: number;
  phase: number;
}

interface ClawGrabAnim {
  plushieMesh: THREE.Group;
  elapsed: number;
  phase: 'descend' | 'grab' | 'lift' | 'showcase';
  resolve: () => void;
}

interface OrigamiCloudHandle {
  group: THREE.Group;
  radius: number;
  angle: number;
  speed: number;
  baseY: number;
  bobPhase: number;
}

interface ShopStallHandle {
  spaceId: number;
  group: THREE.Group;
  shopkeeper: THREE.Group;
  shopkeeperBaseY: number;
  pedestalAnchors: THREE.Vector3[];
  spotlightRing: THREE.Group;
  lampLight: THREE.PointLight;
}

interface ShopItemSlot {
  group: THREE.Group;
  basePos: THREE.Vector3;
  currentLift: number;
  currentScale: number;
  purchased: boolean;
}

interface ShopPurchaseAnim {
  slotIndex: number;
  elapsed: number;
  duration: number;
  startPos: THREE.Vector3;
  resolve: () => void;
}

function makeTexturedOrigamiMat(
  color: string | number,
  map: THREE.Texture,
  opts?: {
    roughness?: number;
    metalness?: number;
    emissive?: string | number;
    emissiveIntensity?: number;
  }
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    map,
    roughness: opts?.roughness ?? 0.88,
    metalness: opts?.metalness ?? 0.04,
    flatShading: true,
    emissive: opts?.emissive ?? 0x000000,
    emissiveIntensity: opts?.emissiveIntensity ?? 0,
  });
}

function createContactShadowDecal(
  radiusX: number,
  radiusZ: number,
  opacity = 0.65
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(radiusX * 2, radiusZ * 2),
    new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(),
      transparent: true,
      opacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.userData.__origamiStyled = true;
  mesh.userData.__noShadows = true;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

function makeMat(
  color: string | number,
  opts?: {
    roughness?: number;
    metalness?: number;
    emissive?: string | number;
    emissiveIntensity?: number;
    flatShading?: boolean;
    transparent?: boolean;
    opacity?: number;
    side?: THREE.Side;
  }
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: opts?.roughness ?? 0.72,
    metalness: opts?.metalness ?? 0.04,
    emissive: opts?.emissive ?? 0x000000,
    emissiveIntensity: opts?.emissiveIntensity ?? 0,
    flatShading: opts?.flatShading ?? true,
    transparent: opts?.transparent ?? false,
    opacity: opts?.opacity ?? 1,
    side: opts?.side ?? THREE.FrontSide,
  });
}

function enableShadows(root: THREE.Object3D, cast = true, receive = true): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      if (obj.userData.__noShadows) {
        obj.castShadow = false;
        obj.receiveShadow = false;
        return;
      }
      obj.castShadow = cast;
      obj.receiveShadow = receive;
    }
  });
}

function createTileTexture(type: SpaceType): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const palette: Record<SpaceType, { bg: string; ring: string; fg: string; glyph: string }> = {
      start: { bg: '#d49a6a', ring: '#ffeaa7', fg: '#ffffff', glyph: '★' },
      blue: { bg: '#4aa8ff', ring: '#d6f0ff', fg: '#ffffff', glyph: '+3' },
      red: { bg: '#ff6b6b', ring: '#ffd6d6', fg: '#ffffff', glyph: '!' },
      event: { bg: '#ffc83d', ring: '#fff5c0', fg: '#6b3e00', glyph: '?' },
      shop: { bg: '#2ecc71', ring: '#d4f8e2', fg: '#ffffff', glyph: '✦' },
      claw_pad: { bg: '#b97aff', ring: '#ffe066', fg: '#fff8d6', glyph: '♛' },
    };
    const p = palette[type];

    ctx.fillStyle = p.bg;
    ctx.fillRect(0, 0, 256, 256);

    // Subtle washi paper fibers & diagonal origami fold crease lines
    for (let i = 0; i < 420; i++) {
      const fx = Math.random() * 256;
      const fy = Math.random() * 256;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.12)' : 'rgba(55,40,24,0.08)';
      ctx.fillRect(fx, fy, 3, 2);
    }

    ctx.strokeStyle = 'rgba(47, 35, 25, 0.16)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(256, 256);
    ctx.moveTo(256, 0);
    ctx.lineTo(0, 256);
    ctx.moveTo(128, 0);
    ctx.lineTo(128, 256);
    ctx.moveTo(0, 128);
    ctx.lineTo(256, 128);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(3, 0);
    ctx.lineTo(256, 253);
    ctx.moveTo(253, 0);
    ctx.lineTo(0, 253);
    ctx.stroke();

    // Crisp 8-sided octagonal folded-paper medallion border
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const rx = 128 + Math.cos(a) * 106;
      const ry = 128 + Math.sin(a) * 106;
      if (i === 0) ctx.moveTo(rx, ry);
      else ctx.lineTo(rx, ry);
    }
    ctx.closePath();
    ctx.strokeStyle = p.ring;
    ctx.lineWidth = 16;
    ctx.stroke();

    ctx.fillStyle = p.fg;
    ctx.font = 'bold 104px "Trebuchet MS", "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(p.glyph, 128, 134);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createNewYearBannerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 512, 160);
    grad.addColorStop(0, '#1e2761');
    grad.addColorStop(0.5, '#3b1d6e');
    grad.addColorStop(1, '#1e2761');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 160);

    ctx.strokeStyle = '#ffd700';
    ctx.lineWidth = 12;
    ctx.strokeRect(8, 8, 496, 144);

    // Sparkle dots
    ctx.fillStyle = '#fff3a1';
    for (const [sx, sy] of [
      [44, 42],
      [70, 120],
      [468, 44],
      [442, 118],
      [120, 32],
      [392, 32],
    ]) {
      ctx.beginPath();
      ctx.arc(sx, sy, 6, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#ffe066';
    ctx.font = 'bold 28px "Trebuchet MS", "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('★ HAPPY NEW YEAR ★', 256, 52);

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 72px "Trebuchet MS", "Segoe UI", sans-serif';
    ctx.fillText('2027', 256, 126);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createClockTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#fff9e6';
    ctx.beginPath();
    ctx.arc(64, 64, 60, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#c88d2c';
    ctx.lineWidth = 8;
    ctx.stroke();

    // 12 crisp hour tick marks
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
      const inner = i % 3 === 0 ? 41 : 46;
      const outer = 53;
      ctx.strokeStyle = i === 0 ? '#c0392b' : '#5d4a3a';
      ctx.lineWidth = i % 3 === 0 ? 4 : 2.5;
      ctx.beginPath();
      ctx.moveTo(64 + Math.cos(a) * inner, 64 + Math.sin(a) * inner);
      ctx.lineTo(64 + Math.cos(a) * outer, 64 + Math.sin(a) * outer);
      ctx.stroke();
    }

    // Hands set to 11:55 (5 minutes to midnight!)
    ctx.strokeStyle = '#2d3436';
    ctx.lineCap = 'round';

    // Hour hand: almost at 12 (11 + 55/60 hours)
    const hourAngle = -Math.PI / 2 - (5 / 60) * ((Math.PI * 2) / 12);
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(64, 64);
    ctx.lineTo(64 + Math.cos(hourAngle) * 24, 64 + Math.sin(hourAngle) * 24);
    ctx.stroke();

    // Minute hand: pointing cleanly at 11 (55 minutes)
    const minuteAngle = -Math.PI / 2 - Math.PI / 6;
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(64, 64);
    ctx.lineTo(64 + Math.cos(minuteAngle) * 37, 64 + Math.sin(minuteAngle) * 37);
    ctx.stroke();

    // Golden center pin
    ctx.fillStyle = '#d49a2a';
    ctx.beginPath();
    ctx.arc(64, 64, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function clusterOffset(slotIndex: number, count: number): { x: number; z: number } {
  if (count <= 1) return { x: 0, z: 0 };
  if (count === 2) {
    return { x: slotIndex === 0 ? -0.44 : 0.44, z: 0 };
  }
  if (count === 3) {
    const angle = (slotIndex / 3) * Math.PI * 2 - Math.PI / 2;
    return { x: Math.cos(angle) * 0.48, z: Math.sin(angle) * 0.48 };
  }
  const cols = [-0.46, 0.46, -0.46, 0.46];
  const rows = [-0.42, -0.42, 0.42, 0.42];
  return { x: cols[slotIndex % 4], z: rows[slotIndex % 4] };
}

/**
 * Full floating low-poly 3D Bureaucrat Bay island diorama for "Plushie Permits!".
 */
export class BoardScene {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;

  private oceanMesh!: THREE.Mesh;
  private oceanBaseY: Float32Array = new Float32Array(0);
  private foamRing!: THREE.Mesh;
  private sailboats: SailboatHandle[] = [];
  private waterfallDrops: WaterfallDrop[] = [];
  private clawPadRings: THREE.Mesh[] = [];
  private townHallFlag!: THREE.Mesh;
  private mayorGroup!: THREE.Group;

  private villagers: VillagerRig[] = [];
  private villagerShadows: THREE.Mesh[] = [];
  private playerSpaceIds: number[] = [0, 0, 0, 0];
  private playerTargets: THREE.Vector3[] = [];
  private activeHops: Array<ActiveHop | null> = [null, null, null, null];
  private celebratingSeats = new Set<number>();

  private clawBooth!: ReturnType<typeof createClawBoothMesh>;
  private clawFlashSale = false;
  private clawSignTextures: { normal: THREE.CanvasTexture; flash: THREE.CanvasTexture };
  private clawGrabAnim: ClawGrabAnim | null = null;

  private vaultPedestal!: THREE.Group;
  private vaultSpaceId: number | null = null;

  private dice!: ReturnType<typeof createDiceMesh>;
  private dice2!: ReturnType<typeof createDiceMesh>;
  private diceVisible = false;
  private diceRolling = false;
  private diceCount = 1;
  private diceSeat = 0;
  private dicePopScale = 1;
  private diceHitAnim: {
    seatIndex: number;
    roll1: number;
    roll2?: number;
    elapsed: number;
    bonked: boolean;
    onImpact?: () => void;
    resolve: () => void;
  } | null = null;

  private forkArrowsGroup = new THREE.Group();
  private forkArrowMeshes: Array<{
    mesh: THREE.Object3D;
    selected: boolean;
    baseX: number;
    baseY: number;
    baseZ: number;
    dirX: number;
    dirZ: number;
    optionIdx: number;
  }> = [];

  private particlesGroup = new THREE.Group();
  private particles: ParticleItem[] = [];
  private coinGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.055, 8);
  private confettiGeo = new THREE.BoxGeometry(0.14, 0.03, 0.18);
  private particleMatCache = new Map<string, THREE.MeshStandardMaterial>();

  private podiumGroup: THREE.Group | null = null;
  private podiumActive = false;
  private podiumConfettiTimer = 0;

  // New Year's Eve festive & origami sky animation handles
  private countdownBall: THREE.Group | null = null;
  private lanternBulbs: THREE.Mesh[] = [];
  private origamiCranes: OrigamiCraneHandle[] = [];
  private origamiClouds: OrigamiCloudHandle[] = [];
  private skyStars: THREE.Points | null = null;
  private fireworkTimer = 0.8;
  private fireworkSparkGeo = new THREE.OctahedronGeometry(0.18, 0);

  // Animated 3D Permit Shop Counter Showcase state
  private shopStalls = new Map<number, ShopStallHandle>();
  private activeShopSpaceId: number | null = null;
  private shopActive = false;
  private shopSelectedIdx = -1;
  private shopItemSlots: ShopItemSlot[] = [];
  private shopPurchaseAnim: ShopPurchaseAnim | null = null;

  private cameraMode: CameraMode = 'overview';
  private cameraTargetSeat = 0;
  private cameraPos = new THREE.Vector3(0, 18.5, 21.5);
  private cameraLook = new THREE.Vector3(0, 0.4, 0.6);
  private tmpDesiredPos = new THREE.Vector3();
  private tmpDesiredLook = new THREE.Vector3();
  private tmpVecA = new THREE.Vector3();
  private tmpVecB = new THREE.Vector3();
  private tmpVecC = new THREE.Vector3();
  private tmpUp = new THREE.Vector3(0, 1, 0);
  private tmpHopPos = new THREE.Vector3();

  constructor(aspect: number) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#1a2752');
    this.scene.fog = new THREE.Fog('#203163', 44, 110);

    this.camera = new THREE.PerspectiveCamera(42, Math.max(0.1, aspect), 0.2, 220);
    this.camera.position.copy(this.cameraPos);
    this.camera.lookAt(this.cameraLook);

    this.clawSignTextures = {
      normal: createClawSignTexture(false),
      flash: createClawSignTexture(true),
    };

    this.setupLighting();
    this.buildStarrySky();
    this.buildOceanAndFoam();
    this.buildIslandTerrain();
    this.buildWaterfalls();
    this.buildSailboats();
    this.buildBoardPathsAndTiles();
    this.buildLandmarks();
    this.buildFoliageAndProps();
    this.buildNewYearDecor();
    this.buildOrigamiCranes();
    this.buildInteractiveProps();
    this.buildVillagers();

    this.scene.add(this.forkArrowsGroup, this.particlesGroup);
    this.setClawBoothSpace(8, false);
  }

  public resize(width: number, height: number): void {
    if (width <= 0 || height <= 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  public update(dt: number, elapsed: number): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);

    this.animateEnvironment(safeDt, elapsed);
    this.animateVillagers(safeDt);
    this.animateDice(safeDt, elapsed);
    this.animateClawAndVault(safeDt, elapsed);
    this.animateShopShowcase(safeDt, elapsed);
    this.animateForkArrows(elapsed);
    this.animateParticles(safeDt);
    this.updateCamera(safeDt, elapsed);
  }

  public syncPlayers(players: readonly PlayerState[]): void {
    for (const p of players) {
      if (p.seatIndex < 0 || p.seatIndex >= this.villagers.length) continue;
      if (!this.activeHops[p.seatIndex]) {
        this.playerSpaceIds[p.seatIndex] = p.spaceId;
      }
    }
    if (!this.podiumActive) {
      this.recomputeClusterTargets();
    }
  }

  public animatePlayerHop(
    seatIndex: number,
    fromSpaceId: number,
    toSpaceId: number,
    durationSec = 0.34
  ): Promise<void> {
    if (seatIndex < 0 || seatIndex >= this.villagers.length) {
      return Promise.resolve();
    }

    const prevHop = this.activeHops[seatIndex];
    if (prevHop) {
      prevHop.resolve();
      this.activeHops[seatIndex] = null;
    }

    const fromSp = getSpace(fromSpaceId);
    const toSp = getSpace(toSpaceId);
    const rig = this.villagers[seatIndex];

    const startPos = rig.group.position.clone();
    // If villager was far from fromSpaceId, start cleanly at fromSpaceId
    if (startPos.distanceTo(new THREE.Vector3(fromSp.x, fromSp.y + 0.14, fromSp.z)) > 2.2) {
      startPos.set(fromSp.x, fromSp.y + 0.14, fromSp.z);
    }

    this.playerSpaceIds[seatIndex] = toSpaceId;
    this.recomputeClusterTargets();
    const endPos = this.playerTargets[seatIndex].clone();
    endPos.y = toSp.y + 0.14;

    return new Promise<void>((resolve) => {
      this.activeHops[seatIndex] = {
        from: startPos,
        to: endPos,
        toSpaceId,
        elapsed: 0,
        duration: Math.max(0.12, durationSec),
        resolve,
      };
    });
  }

  public setCameraMode(mode: CameraMode, targetSeat?: number): void {
    this.cameraMode = mode;
    if (targetSeat !== undefined && targetSeat >= 0 && targetSeat < this.villagers.length) {
      this.cameraTargetSeat = targetSeat;
    }
  }

  /**
   * Opens the animated 3D Shop Counter Showcase at the given shop space (`3` or `17`):
   * spawns the 3 spinning 3D origami items onto the wooden counter pedestals, lights up
   * the golden spotlight ring, wakes up Tiki the Owl waving excitedly, and swoops the camera in!
   */
  public openShopShowcase(
    shopSpaceId: number,
    stock: readonly BoardItemId[],
    selectedIdx: number
  ): void {
    this.closeShopShowcase();

    const stall =
      this.shopStalls.get(shopSpaceId) ?? this.shopStalls.values().next().value;
    if (!stall) return;

    this.activeShopSpaceId = stall.spaceId;
    this.shopActive = true;
    this.shopItemSlots = [];

    const count = Math.min(3, stock.length, stall.pedestalAnchors.length);
    for (let i = 0; i < count; i++) {
      const itemMesh = createShopItemMesh(stock[i]);
      const anchor = stall.pedestalAnchors[i].clone();
      itemMesh.position.copy(anchor);
      stall.group.add(itemMesh);

      this.shopItemSlots.push({
        group: itemMesh,
        basePos: anchor,
        currentLift: 0,
        currentScale: 0.96,
        purchased: false,
      });
    }

    this.setShopSelectedIndex(selectedIdx);
    this.setCameraMode('shop');
  }

  /**
   * Updates which pedestal item (`0 | 1 | 2`) is highlighted on the active shop counter.
   * Passing `< 0` or `>= 3` cleanly hides the golden spotlight ring (e.g. for "Leave").
   */
  public setShopSelectedIndex(selectedIdx: number): void {
    this.shopSelectedIdx = selectedIdx;
    const stall =
      this.activeShopSpaceId !== null ? this.shopStalls.get(this.activeShopSpaceId) : undefined;
    if (!stall) return;

    const valid =
      selectedIdx >= 0 &&
      selectedIdx < this.shopItemSlots.length &&
      !this.shopItemSlots[selectedIdx].purchased;

    if (valid) {
      const anchor = stall.pedestalAnchors[selectedIdx];
      if (!stall.spotlightRing.visible) {
        stall.spotlightRing.position.set(anchor.x, anchor.y - 0.01, anchor.z);
      }
      stall.spotlightRing.visible = true;
    } else {
      stall.spotlightRing.visible = false;
    }
  }

  /**
   * Plays a joyful ~0.75s celebratory purchase animation: the chosen 3D origami item leaps off
   * the counter in an arc with a gold coin-sparkle burst while Tiki the Owl does a happy hop!
   */
  public playShopPurchaseAnimation(selectedIdx: number): Promise<void> {
    if (this.shopPurchaseAnim) {
      this.shopPurchaseAnim.resolve();
      this.shopPurchaseAnim = null;
    }

    const stall =
      this.activeShopSpaceId !== null ? this.shopStalls.get(this.activeShopSpaceId) : undefined;
    const slot = this.shopItemSlots[selectedIdx];
    if (!stall || !slot || slot.purchased) {
      return Promise.resolve();
    }

    slot.purchased = true;
    stall.spotlightRing.visible = false;

    const worldPos = new THREE.Vector3();
    slot.group.getWorldPosition(worldPos);
    this.spawnGoldSparkleBurstAt(worldPos, 18);

    const startPos = slot.group.position.clone();
    return new Promise<void>((resolve) => {
      this.shopPurchaseAnim = {
        slotIndex: selectedIdx,
        elapsed: 0,
        duration: 0.75,
        startPos,
        resolve,
      };
    });
  }

  /**
   * Clears spawned shop counter items & hides the spotlight ring, safely disposing temporary
   * geometries/materials without touching shared cached textures or crease line materials.
   */
  public closeShopShowcase(): void {
    if (this.shopPurchaseAnim) {
      const done = this.shopPurchaseAnim.resolve;
      this.shopPurchaseAnim = null;
      done();
    }

    const stall =
      this.activeShopSpaceId !== null ? this.shopStalls.get(this.activeShopSpaceId) : undefined;
    if (stall) {
      for (const slot of this.shopItemSlots) {
        stall.group.remove(slot.group);
        this.disposeTempShowcaseObject(slot.group);
      }
      stall.spotlightRing.visible = false;
      stall.shopkeeper.position.y = stall.shopkeeperBaseY;
      stall.shopkeeper.rotation.z = 0;
    }

    this.shopItemSlots = [];
    this.shopActive = false;
    this.activeShopSpaceId = null;
    this.shopSelectedIdx = -1;
  }

  private disposeTempShowcaseObject(root: THREE.Object3D): void {
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          for (const m of obj.material) m.dispose();
        } else if (obj.material) {
          obj.material.dispose();
        }
      } else if (obj instanceof THREE.LineSegments) {
        obj.geometry.dispose();
        // Do NOT dispose obj.material — shared crease LineBasicMaterials are cached in origami.ts
      }
    });
  }

  private spawnGoldSparkleBurstAt(origin: THREE.Vector3, count = 16): void {
    const coinMat = this.getParticleMat('gold_sparkle_coin', '#ffd700', {
      roughness: 0.22,
      metalness: 0.65,
      emissive: '#ffaa00',
      emissiveIntensity: 0.45,
    });
    const sparkMat = this.getParticleMat('gold_sparkle_spark', '#fff4a3', {
      roughness: 0.18,
      emissive: '#ffe066',
      emissiveIntensity: 1.0,
    });

    for (let i = 0; i < count; i++) {
      const isCoin = i % 2 === 0;
      const mesh = new THREE.Mesh(
        isCoin ? this.coinGeo : this.fireworkSparkGeo,
        isCoin ? coinMat : sparkMat
      );
      mesh.position.copy(origin);
      mesh.scale.setScalar(isCoin ? 0.78 : 0.62);
      if (isCoin) mesh.rotation.x = Math.PI / 2;

      const angle = (i / Math.max(1, count)) * Math.PI * 2 + Math.random() * 0.4;
      const speed = 1.4 + Math.random() * 2.0;
      this.particlesGroup.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(
          Math.cos(angle) * speed,
          2.6 + Math.random() * 2.4,
          Math.sin(angle) * speed
        ),
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 10,
          7 + Math.random() * 6,
          (Math.random() - 0.5) * 10
        ),
        age: 0,
        maxAge: 0.75 + Math.random() * 0.35,
        gravity: 7.5,
      });
    }
  }

  public showDice(
    seatIndex: number,
    rolling: boolean,
    value1?: number,
    value2?: number,
    diceCount = 1
  ): void {
    this.diceSeat = Math.max(0, Math.min(this.villagers.length - 1, seatIndex));
    this.diceVisible = true;
    this.diceRolling = rolling;
    this.diceCount = diceCount === 2 || value2 !== undefined ? 2 : 1;
    this.dice.group.visible = true;
    this.dice2.group.visible = this.diceCount === 2;
    this.setCameraMode('dice', this.diceSeat);

    if (!rolling && value1 !== undefined) {
      this.dice.setFace(value1);
      if (this.diceCount === 2 && value2 !== undefined) {
        this.dice2.setFace(value2);
      }
      // Normalize accumulated tumbling rotation so settle never spins wildly backwards
      this.dice.group.rotation.x = this.dice.group.rotation.x % (Math.PI * 2);
      this.dice.group.rotation.y = this.dice.group.rotation.y % (Math.PI * 2);
      this.dice.group.rotation.z = this.dice.group.rotation.z % (Math.PI * 2);
      this.dice2.group.rotation.x = this.dice2.group.rotation.x % (Math.PI * 2);
      this.dice2.group.rotation.y = this.dice2.group.rotation.y % (Math.PI * 2);
      this.dice2.group.rotation.z = this.dice2.group.rotation.z % (Math.PI * 2);
      this.dicePopScale = 1.48;
    }
  }

  /**
   * Classic Mario Party dice-bonk animation:
   * Villager crouches, LEAPS up to head-bonk the floating 3D origami die (or 2 dice!),
   * triggering a sparkle burst & bouncy pop directly onto the exact rolled pip face(s)!
   */
  public playDiceHitAnimation(
    seatIndex: number,
    roll1: number,
    roll2?: number,
    onImpact?: () => void
  ): Promise<void> {
    if (this.diceHitAnim) {
      this.diceHitAnim.resolve();
      this.diceHitAnim = null;
    }
    this.diceSeat = Math.max(0, Math.min(this.villagers.length - 1, seatIndex));
    this.diceVisible = true;
    this.diceRolling = true;
    this.diceCount = roll2 !== undefined ? 2 : 1;
    this.dice.group.visible = true;
    this.dice2.group.visible = this.diceCount === 2;
    this.setCameraMode('dice', this.diceSeat);

    return new Promise<void>((resolve) => {
      this.diceHitAnim = {
        seatIndex: this.diceSeat,
        roll1,
        roll2,
        elapsed: 0,
        bonked: false,
        onImpact,
        resolve,
      };
    });
  }

  public hideDice(): void {
    this.diceVisible = false;
    this.diceRolling = false;
    this.dice.group.visible = false;
    this.dice2.group.visible = false;
    if (this.cameraMode === 'dice') {
      this.cameraMode = 'follow';
    }
    if (this.diceHitAnim) {
      this.diceHitAnim.resolve();
      this.diceHitAnim = null;
    }
  }

  public setClawBoothSpace(spaceId: number, flashSale = false): void {
    this.clawFlashSale = flashSale;
    const sp = getSpace(spaceId);

    // Offset inward on outer-ring pads so the cabinet base never overhangs the island cliff edge,
    // and outward on inner shortcut pads (like Bridge Plaza) so villagers stand cleanly in front.
    const radial = new THREE.Vector2(sp.x, sp.z);
    const distFromCenter = radial.length();
    if (distFromCenter < 0.01) {
      radial.set(0, -1);
    } else {
      radial.divideScalar(distFromCenter);
    }
    const dirSign = distFromCenter > 7.5 ? -1 : 1;
    const offsetDist = distFromCenter > 7.5 ? 1.78 : 1.68;
    const bx = sp.x + radial.x * offsetDist * dirSign;
    const bz = sp.z + radial.y * offsetDist * dirSign;

    this.clawBooth.group.position.set(bx, sp.y - 0.02, bz);
    // Face back toward the pad tile
    const angle = Math.atan2(sp.x - bx, sp.z - bz);
    this.clawBooth.group.rotation.y = angle;

    const signMat = this.clawBooth.signMesh.material as THREE.MeshStandardMaterial;
    signMat.map = flashSale ? this.clawSignTextures.flash : this.clawSignTextures.normal;
    signMat.emissiveIntensity = 0.22;
    signMat.needsUpdate = true;
  }

  public playClawGrabAnimation(plushie: PlushieDefinition): Promise<void> {
    if (this.clawGrabAnim) {
      this.clawBooth.prizeAnchor.remove(this.clawGrabAnim.plushieMesh);
      this.clawGrabAnim.resolve();
      this.clawGrabAnim = null;
    }

    const plushieMesh = createPlushieMesh(plushie);
    plushieMesh.scale.setScalar(0.85);
    plushieMesh.visible = false;
    this.clawBooth.prizeAnchor.add(plushieMesh);

    return new Promise<void>((resolve) => {
      this.clawGrabAnim = {
        plushieMesh,
        elapsed: 0,
        phase: 'descend',
        resolve,
      };
    });
  }

  public setVaultSpace(spaceId: number | null): void {
    this.vaultSpaceId = spaceId;
    if (spaceId === null) {
      this.vaultPedestal.visible = false;
      return;
    }
    const sp = getSpace(spaceId);
    const radial = new THREE.Vector2(sp.x, sp.z);
    const distFromCenter = radial.length();
    if (distFromCenter < 0.01) radial.set(0, -1);
    else radial.divideScalar(distFromCenter);

    const dirSign = distFromCenter > 7.5 ? -1 : 1;
    this.vaultPedestal.position.set(
      sp.x + radial.x * 1.55 * dirSign,
      sp.y - 0.02,
      sp.z + radial.y * 1.55 * dirSign
    );
    this.vaultPedestal.visible = true;
  }

  public showForkArrows(fromSpaceId: number, optionSpaceIds: number[], selectedIdx: number): void {
    this.hideForkArrows();
    const fromSp = getSpace(fromSpaceId);

    optionSpaceIds.forEach((optId, idx) => {
      const targetSp = getSpace(optId);
      const isSelected = idx === selectedIdx;

      const dir = new THREE.Vector3(targetSp.x - fromSp.x, 0, targetSp.z - fromSp.z);
      const dist = dir.length();
      if (dist > 0.001) dir.divideScalar(dist);

      const arrow = new THREE.Group();
      const mat = isSelected
        ? makeMat('#ffe066', {
            roughness: 0.22,
            emissive: '#ffaa00',
            emissiveIntensity: 0.9,
          })
        : makeMat('#dff6ff', {
            roughness: 0.45,
            transparent: true,
            opacity: 0.62,
          });

      const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.66), mat);
      shaft.position.z = -0.22;
      const head = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.58, 4), mat);
      head.rotation.x = Math.PI / 2;
      head.rotation.y = Math.PI / 4;
      head.position.z = 0.34;
      arrow.add(shaft, head);

      const scale = isSelected ? 1.52 : 0.96;
      arrow.scale.setScalar(scale);

      const baseX = fromSp.x + dir.x * Math.min(1.75, dist * 0.54);
      const baseY = Math.max(fromSp.y, targetSp.y) + (isSelected ? 1.38 : 1.02);
      const baseZ = fromSp.z + dir.z * Math.min(1.75, dist * 0.54);
      arrow.position.set(baseX, baseY, baseZ);
      arrow.rotation.y = Math.atan2(dir.x, dir.z);

      enableShadows(arrow, true, false);
      applyOrigamiStyle(arrow, { creaseColor: 0x2f2319, creaseOpacity: 0.45, thresholdAngle: 20 });
      this.forkArrowsGroup.add(arrow);
      this.forkArrowMeshes.push({
        mesh: arrow,
        selected: isSelected,
        baseX,
        baseY,
        baseZ,
        dirX: dir.x,
        dirZ: dir.z,
        optionIdx: idx,
      });
    });
  }

  public facePlayerTowardSpace(seatIndex: number, targetSpaceId: number): void {
    if (seatIndex < 0 || seatIndex >= this.villagers.length) return;
    const rig = this.villagers[seatIndex];
    const targetSp = getSpace(targetSpaceId);
    const dx = targetSp.x - rig.group.position.x;
    const dz = targetSp.z - rig.group.position.z;
    if (dx * dx + dz * dz > 0.0001) {
      rig.group.rotation.y = Math.atan2(dx, dz);
    }
  }

  public pickForkArrowAtNdc(ndcX: number, ndcY: number): number | null {
    if (this.forkArrowMeshes.length === 0) return null;
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    for (const item of this.forkArrowMeshes) {
      const hits = raycaster.intersectObject(item.mesh, true);
      if (hits.length > 0) {
        return item.optionIdx;
      }
    }
    return null;
  }

  public hideForkArrows(): void {
    while (this.forkArrowsGroup.children.length > 0) {
      const child = this.forkArrowsGroup.children[0];
      this.forkArrowsGroup.remove(child);
      child.traverse((obj) => {
        if (obj instanceof THREE.LineSegments) {
          obj.geometry.dispose();
        } else if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            for (const m of obj.material) m.dispose();
          } else if (obj.material) {
            obj.material.dispose();
          }
        }
      });
    }
    this.forkArrowMeshes = [];
  }

  public spawnCoinBurst(spaceId: number, count = 12, negative = false): void {
    const sp = getSpace(spaceId);
    const origin = new THREE.Vector3(sp.x, sp.y + 0.9, sp.z);
    const mat = negative
      ? this.getParticleMat('coin_negative', '#ff5e57', { roughness: 0.4, emissive: '#c0392b', emissiveIntensity: 0.35 })
      : this.getParticleMat('coin_positive', '#ffd700', {
          roughness: 0.22,
          metalness: 0.65,
          emissive: '#ffaa00',
          emissiveIntensity: 0.32,
        });

    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.coinGeo, mat);
      mesh.position.copy(origin);
      mesh.rotation.x = Math.PI / 2;
      mesh.castShadow = true;

      const angle = (i / Math.max(1, count)) * Math.PI * 2 + Math.random() * 0.5;
      const speed = 1.6 + Math.random() * 2.2;
      const vel = new THREE.Vector3(
        Math.cos(angle) * speed,
        negative ? 2.4 + Math.random() * 1.4 : 4.2 + Math.random() * 2.4,
        Math.sin(angle) * speed
      );

      this.particlesGroup.add(mesh);
      this.particles.push({
        mesh,
        vel,
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 9,
          7 + Math.random() * 6,
          (Math.random() - 0.5) * 9
        ),
        age: 0,
        maxAge: 0.95 + Math.random() * 0.45,
        gravity: 11.5,
      });
    }
  }

  public setupPodium(rankedSeatIndices: number[]): void {
    this.clearPodium();
    this.podiumActive = true;
    this.celebratingSeats.clear();

    const podium = new THREE.Group();
    podium.position.set(0, 0.25, 2.2);

    const wood = makeMat('#c87d4b', { roughness: 0.72 });
    const trimGold = makeMat('#ffd32a', { roughness: 0.3, metalness: 0.5 });
    const carpetRed = makeMat('#e74c3c', { roughness: 0.85 });

    // Festive red carpet mat
    const carpet = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.08, 2.6), carpetRed);
    carpet.position.y = 0.04;
    podium.add(carpet);

    // 1st (center), 2nd (left), 3rd (right), 4th (far right mat)
    const pedestals: Array<{ x: number; z: number; h: number; color: string }> = [
      { x: 0, z: 0, h: 1.4, color: '#ffd700' },
      { x: -1.45, z: 0.15, h: 0.92, color: '#dfe6e9' },
      { x: 1.45, z: 0.15, h: 0.62, color: '#e17055' },
      { x: 2.75, z: 0.45, h: 0.14, color: '#74b9ff' },
    ];

    pedestals.forEach((ped, rank) => {
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.18, ped.h, 1.18), wood);
      box.position.set(ped.x, ped.h / 2, ped.z);
      const top = new THREE.Mesh(
        new THREE.BoxGeometry(1.26, 0.12, 1.26),
        makeMat(ped.color, { roughness: 0.35, metalness: rank < 3 ? 0.45 : 0.1 })
      );
      top.position.set(ped.x, ped.h + 0.05, ped.z);
      podium.add(box, top);

      if (rank === 0) {
        const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), trimGold);
        star.position.set(ped.x, ped.h * 0.55, ped.z + 0.64);
        podium.add(star);
      }
    });

    applyOrigamiStyle(podium, { creaseColor: 0x2f2319, creaseOpacity: 0.42, thresholdAngle: 20 });
    enableShadows(podium, true, true);
    this.podiumGroup = podium;
    this.scene.add(podium);

    // Place ranked villagers onto the podium
    const ordered = rankedSeatIndices.length > 0 ? rankedSeatIndices : [0, 1, 2, 3];
    ordered.forEach((seatIdx, rank) => {
      if (seatIdx < 0 || seatIdx >= this.villagers.length) return;
      const ped = pedestals[Math.min(rank, pedestals.length - 1)];
      const rig = this.villagers[seatIdx];
      rig.group.position.set(podium.position.x + ped.x, podium.position.y + ped.h + 0.12, podium.position.z + ped.z);
      rig.group.rotation.y = 0; // face forward toward podium camera
      if (rank === 0) {
        this.celebratingSeats.add(seatIdx);
      }
    });

    // Move Mayor Barnaby next to podium to cheer
    this.mayorGroup.position.set(podium.position.x - 2.7, podium.position.y, podium.position.z + 0.45);
    this.mayorGroup.rotation.y = 0.35;

    this.spawnConfettiWave(new THREE.Vector3(0, 3.8, 2.2), 36);
  }

  public clearPodium(): void {
    this.podiumActive = false;
    this.celebratingSeats.clear();
    if (this.podiumGroup) {
      this.scene.remove(this.podiumGroup);
      this.podiumGroup = null;
    }
    // Restore Mayor Barnaby to Town Hall plaza
    this.mayorGroup.position.set(-2.35, 0.25, 0.65);
    this.mayorGroup.rotation.y = 0.55;
    this.recomputeClusterTargets();
  }

  private setupLighting(): void {
    // Cozy luminous New Year's Eve twilight lighting (bright & readable on TV!)
    const hemi = new THREE.HemisphereLight('#ffe9b8', '#4f7c8a', 1.05);
    this.scene.add(hemi);

    const moonKey = new THREE.DirectionalLight('#fff0c8', 1.32);
    moonKey.position.set(16, 28, 18);
    moonKey.castShadow = true;
    moonKey.shadow.mapSize.set(1024, 1024);
    moonKey.shadow.camera.near = 4;
    moonKey.shadow.camera.far = 75;
    moonKey.shadow.camera.left = -18;
    moonKey.shadow.camera.right = 18;
    moonKey.shadow.camera.top = 18;
    moonKey.shadow.camera.bottom = -18;
    moonKey.shadow.bias = -0.0005;
    this.scene.add(moonKey);

    const midnightRim = new THREE.DirectionalLight('#8ec5ff', 0.55);
    midnightRim.position.set(-16, 14, -16);
    this.scene.add(midnightRim);

    const plazaGlow = new THREE.PointLight('#ffd27d', 1.8, 22, 1.4);
    plazaGlow.position.set(-2.2, 3.2, 0.5);
    this.scene.add(plazaGlow);
  }

  private buildStarrySky(): void {
    // Painted Twilight New Year's Sky Dome (royal indigo -> festive violet -> warm golden horizon)
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(95, 24, 16),
      new THREE.MeshBasicMaterial({
        map: getNewYearSkyDomeTexture(),
        side: THREE.BackSide,
        fog: false,
        depthWrite: false,
      })
    );
    skyDome.userData.__origamiStyled = true;
    this.scene.add(skyDome);

    const count = 240;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const radius = 26 + Math.random() * 44;
      positions[i * 3] = Math.cos(theta) * radius;
      positions[i * 3 + 1] = 6 + Math.random() * 28;
      positions[i * 3 + 2] = Math.sin(theta) * radius;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: '#fff4b8',
      size: 0.45,
      transparent: true,
      opacity: 0.9,
      fog: false,
    });
    this.skyStars = new THREE.Points(geo, mat);
    this.scene.add(this.skyStars);

    // Big cheerful origami-faceted full moon in the background sky
    const moon = new THREE.Mesh(
      new THREE.IcosahedronGeometry(2.6, 0),
      makeOrigamiMaterial('#fff6c9', { emissive: '#ffe07d', emissiveIntensity: 0.95, roughness: 0.4 })
    );
    moon.position.set(22, 21, -34);
    applyOrigamiStyle(moon, { creaseColor: 0xc29838, creaseOpacity: 0.35, thresholdAngle: 18 });
    this.scene.add(moon);

    // 6 gentle low-poly Origami Paper Clouds drifting softly around the distant horizon
    const cloudMat = new THREE.MeshStandardMaterial({
      color: '#f6e7f7',
      emissive: '#76518a',
      emissiveIntensity: 0.32,
      roughness: 0.92,
      metalness: 0.0,
      flatShading: true,
      fog: false,
    });
    const cloudSpecs: Array<{ radius: number; angle: number; y: number; speed: number; scale: number }> = [
      { radius: 38, angle: -2.4, y: 12.5, speed: 0.018, scale: 1.35 },
      { radius: 44, angle: -1.55, y: 15.2, speed: 0.013, scale: 1.55 },
      { radius: 36, angle: -0.75, y: 11.4, speed: 0.02, scale: 1.15 },
      { radius: 46, angle: 0.55, y: 14.0, speed: 0.014, scale: 1.45 },
      { radius: 40, angle: 1.9, y: 12.2, speed: 0.017, scale: 1.25 },
      { radius: 43, angle: 2.85, y: 16.0, speed: 0.015, scale: 1.4 },
    ];

    cloudSpecs.forEach((spec, idx) => {
      const cloud = new THREE.Group();
      const puff1 = new THREE.Mesh(new THREE.IcosahedronGeometry(1.55, 0), cloudMat);
      puff1.scale.set(1.55, 0.72, 1.05);
      const puff2 = new THREE.Mesh(new THREE.OctahedronGeometry(1.25, 0), cloudMat);
      puff2.position.set(-1.65, -0.18, 0.15);
      puff2.scale.set(1.25, 0.68, 0.95);
      const puff3 = new THREE.Mesh(new THREE.OctahedronGeometry(1.18, 0), cloudMat);
      puff3.position.set(1.7, -0.22, -0.1);
      puff3.scale.set(1.3, 0.64, 0.9);
      const puff4 = new THREE.Mesh(new THREE.OctahedronGeometry(0.95, 0), cloudMat);
      puff4.position.set(0.35, 0.58, -0.15);
      puff4.scale.set(1.2, 0.65, 0.85);
      cloud.add(puff1, puff2, puff3, puff4);
      cloud.scale.setScalar(spec.scale);
      applyOrigamiStyle(cloud, {
        creaseColor: 0x624a78,
        creaseOpacity: 0.25,
        thresholdAngle: 20,
        makeMattePaper: false,
      });
      cloud.position.set(
        Math.cos(spec.angle) * spec.radius,
        spec.y,
        Math.sin(spec.angle) * spec.radius
      );
      cloud.lookAt(0, spec.y, 0);
      this.scene.add(cloud);

      this.origamiClouds.push({
        group: cloud,
        radius: spec.radius,
        angle: spec.angle,
        speed: spec.speed,
        baseY: spec.y,
        bobPhase: idx * 1.1,
      });
    });
  }

  public launchFireworkBurst(x?: number, y?: number, z?: number): void {
    const bx = x ?? (Math.random() - 0.5) * 28;
    const by = y ?? 8.5 + Math.random() * 6.5;
    const bz = z ?? -16 - Math.random() * 12;
    const palettes = [
      ['#ffd700', '#fff4a3', '#ff9f43'],
      ['#ff6b9d', '#ff9ff3', '#ffeaa7'],
      ['#48dbfb', '#74f9ff', '#ffffff'],
      ['#58c964', '#ffe066', '#56ccf2'],
    ];
    const colors = palettes[Math.floor(Math.random() * palettes.length)];
    const sparkCount = 26;

    for (let i = 0; i < sparkCount; i++) {
      const col = colors[i % colors.length];
      const mesh = new THREE.Mesh(
        this.fireworkSparkGeo,
        this.getParticleMat(`firework_${col}`, col, {
          emissive: col,
          emissiveIntensity: 1.15,
          roughness: 0.15,
        })
      );
      mesh.position.set(bx, by, bz);

      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = 3.2 + Math.random() * 4.4;
      this.particlesGroup.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(
          Math.sin(phi) * Math.cos(theta) * speed,
          Math.cos(phi) * speed + 1.1,
          Math.sin(phi) * Math.sin(theta) * speed
        ),
        rotVel: new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8),
        age: 0,
        maxAge: 1.1 + Math.random() * 0.55,
        gravity: 3.4,
      });
    }
  }

  private buildOceanAndFoam(): void {
    const oceanGeo = new THREE.PlaneGeometry(140, 140, 36, 36);
    oceanGeo.rotateX(-Math.PI / 2);
    const posAttr = oceanGeo.attributes.position as THREE.BufferAttribute;
    this.oceanBaseY = new Float32Array(posAttr.count);
    for (let i = 0; i < posAttr.count; i++) {
      this.oceanBaseY[i] = posAttr.getY(i);
    }

    this.oceanMesh = new THREE.Mesh(
      oceanGeo,
      makeMat('#1b6fa0', {
        roughness: 0.24,
        metalness: 0.18,
        flatShading: true,
      })
    );
    this.oceanMesh.position.y = -1.7;
    this.oceanMesh.receiveShadow = true;
    this.scene.add(this.oceanMesh);

    // Animated starlit foam shoreline ring
    this.foamRing = new THREE.Mesh(
      new THREE.RingGeometry(12.2, 13.45, 28),
      new THREE.MeshBasicMaterial({
        color: '#c7ecff',
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
      })
    );
    this.foamRing.rotation.x = -Math.PI / 2;
    this.foamRing.position.y = -1.58;
    this.scene.add(this.foamRing);
  }

  private buildIslandTerrain(): void {
    const island = new THREE.Group();

    // Lush pastel-green folded-paper top grass slab (12-sided origami island)
    const grassGeo = new THREE.CylinderGeometry(12.2, 12.6, 0.72, 12);
    const gPos = grassGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < gPos.count; i++) {
      const x = gPos.getX(i);
      const z = gPos.getZ(i);
      const r = Math.hypot(x, z);
      if (r > 1) {
        const angle = Math.atan2(z, x);
        const wobble = 1 + Math.sin(angle * 5) * 0.035 + Math.cos(angle * 3) * 0.025;
        gPos.setX(i, x * wobble);
        gPos.setZ(i, z * wobble);
      }
    }
    grassGeo.computeVertexNormals();
    const grassSlab = new THREE.Mesh(
      grassGeo,
      makeTexturedOrigamiMat('#ffffff', getOrigamiGrassTexture(5, 5), { roughness: 0.9 })
    );
    grassSlab.position.y = -0.11;
    island.add(grassSlab);

    // Crisp angular origami cliff underside tapering into ocean
    const cliffUpper = new THREE.Mesh(
      new THREE.CylinderGeometry(12.2, 10.6, 1.5, 12),
      makeOrigamiMaterial('#c88b5a')
    );
    cliffUpper.position.y = -1.18;
    const cliffLower = new THREE.Mesh(
      new THREE.CylinderGeometry(10.6, 7.6, 2.2, 10),
      makeOrigamiMaterial('#9d653c')
    );
    cliffLower.position.y = -2.95;
    island.add(cliffUpper, cliffLower);

    // Sandy southern origami beach crescent with crafted coastal sand ripples (wide enough to cover pier flanks cleanly!)
    const beach = new THREE.Mesh(
      new THREE.CylinderGeometry(7.6, 8.2, 0.24, 12, 1, false, -Math.PI * 0.48, Math.PI * 0.96),
      makeTexturedOrigamiMat('#ffffff', getSandTexture(3, 2), { roughness: 0.92 })
    );
    beach.position.set(0, 0.16, 5.75);
    beach.scale.set(1.48, 1, 0.98);
    island.add(beach);

    // Raised scenic faceted origami backdrop hills along northern rim
    const hillSpecs: Array<[number, number, number, number, string]> = [
      [-9.8, 0.72, -7.8, 3.1, '#79cc69'],
      [8.6, 0.62, -9.2, 2.7, '#7fd16e'],
      [0.6, 0.58, -11.4, 2.9, '#85d674'],
    ];
    for (const [hx, hy, hz, rad, col] of hillSpecs) {
      const hill = new THREE.Mesh(
        new THREE.CylinderGeometry(rad * 0.76, rad, 1.2, 6),
        makeOrigamiMaterial(col)
      );
      hill.position.set(hx, hy - 0.15, hz);
      island.add(hill);
    }

    // Central winding turquoise stream centered cleanly beneath Permit Bridge (Space 25 at 4.5, -1.7)
    // and flowing cleanly down the East meadow corridor with ZERO cottages anywhere near its banks
    const streamPoints = [
      new THREE.Vector2(6.0, -3.6),
      new THREE.Vector2(4.5, -1.7),
      new THREE.Vector2(4.4, 1.0),
      new THREE.Vector2(4.8, 3.6),
      new THREE.Vector2(4.3, 6.2),
      new THREE.Vector2(3.75, 8.6),
      new THREE.Vector2(4.0, 11.4),
    ];
    const streamMat = makeMat('#48d5e8', {
      roughness: 0.22,
      metalness: 0.1,
      emissive: '#1e90ff',
      emissiveIntensity: 0.08,
    });
    for (let i = 0; i < streamPoints.length - 1; i++) {
      const a = streamPoints[i];
      const b = streamPoints[i + 1];
      const segLen = a.distanceTo(b) + 0.45;
      const midX = (a.x + b.x) / 2;
      const midZ = (a.y + b.y) / 2;
      const segWidth = i >= streamPoints.length - 3 ? 1.18 : 1.42;
      const seg = new THREE.Mesh(new THREE.BoxGeometry(segWidth, 0.09, segLen), streamMat);
      seg.position.set(midX, 0.24, midZ);
      seg.rotation.y = Math.atan2(b.x - a.x, b.y - a.y);
      seg.userData.__origamiStyled = true;
      island.add(seg);
    }

    // Octagonal decorative headwater pond feeding the stream northeast of Permit Bridge
    const pond = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 0.1, 8), streamMat);
    pond.position.set(6.0, 0.24, -3.6);
    pond.userData.__origamiStyled = true;
    island.add(pond);

    // Octagonal warm paper-brick Town Hall central plaza apron centered under Town Hall (-2.4, -1.3)
    const plaza = new THREE.Mesh(
      new THREE.CylinderGeometry(3.15, 3.25, 0.09, 8),
      makeOrigamiMaterial('#ecd9ba')
    );
    plaza.position.set(-2.4, 0.23, -0.65);
    island.add(plaza);

    applyOrigamiStyle(island, { creaseColor: 0x3b2a1a, creaseOpacity: 0.36, thresholdAngle: 18 });
    enableShadows(island, true, true);
    this.scene.add(island);
  }

  private buildWaterfalls(): void {
    const configs = [
      { x: 11.75, z: -4.2, rotY: Math.PI / 2 - 0.35 },
      { x: -11.7, z: -3.2, rotY: -Math.PI / 2 + 0.28 },
    ];
    const fallMat = makeMat('#6be6ff', {
      roughness: 0.18,
      emissive: '#38bdf8',
      emissiveIntensity: 0.22,
      transparent: true,
      opacity: 0.88,
    });
    const foamMat = makeMat('#ffffff', { roughness: 0.5, transparent: true, opacity: 0.88 });

    for (const cfg of configs) {
      const sheet = new THREE.Mesh(new THREE.BoxGeometry(1.45, 2.0, 0.24), fallMat);
      sheet.position.set(cfg.x, -0.72, cfg.z);
      sheet.rotation.y = cfg.rotY;
      this.scene.add(sheet);

      // Misty octagonal origami splash ring
      const splash = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.2, 4, 8), foamMat);
      splash.rotation.x = Math.PI / 2;
      splash.position.set(cfg.x + Math.sin(cfg.rotY) * 0.25, -1.56, cfg.z + Math.cos(cfg.rotY) * 0.25);
      this.scene.add(splash);

      // Animated cascading origami droplets
      for (let i = 0; i < 6; i++) {
        const drop = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), foamMat);
        const sideOffset = ((i % 3) - 1) * 0.42;
        const dx = cfg.x + Math.cos(cfg.rotY) * sideOffset + Math.sin(cfg.rotY) * 0.16;
        const dz = cfg.z - Math.sin(cfg.rotY) * sideOffset + Math.cos(cfg.rotY) * 0.16;
        drop.position.set(dx, 0.1, dz);
        this.scene.add(drop);
        this.waterfallDrops.push({
          mesh: drop,
          baseX: dx,
          baseZ: dz,
          topY: 0.22,
          bottomY: -1.62,
          speed: 1.65 + (i % 3) * 0.35,
          phase: i * 0.45,
        });
      }
    }
  }

  private buildSailboats(): void {
    const boatSpecs = [
      { x: -16.2, z: 9.8, color: '#ff6b6b', radius: 1.6, speed: 0.35, phase: 0.2 },
      { x: 16.4, z: 6.2, color: '#ffd32a', radius: 1.4, speed: 0.28, phase: 2.1 },
      { x: 13.8, z: -13.2, color: '#ff9ff3', radius: 1.8, speed: 0.31, phase: 4.3 },
    ];

    const paperWhite = makeOrigamiMaterial('#fffaf0', { side: THREE.DoubleSide });
    const trimMat = makeOrigamiMaterial('#e2c8a4');

    for (const spec of boatSpecs) {
      const boat = new THREE.Group();
      const accentMat = makeOrigamiMaterial(spec.color, { side: THREE.DoubleSide });

      // Classic folded origami paper boat silhouette: crisp 4-sided diamond hull + triangular prows + central folded sail peak
      const hull = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.32, 0.44, 4), paperWhite);
      hull.rotation.y = Math.PI / 4;
      hull.scale.set(0.76, 1, 1.85);
      hull.position.y = 0.22;

      const bowFold = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.72, 3), accentMat);
      bowFold.position.set(0, 0.48, 0.96);
      bowFold.rotation.x = 0.56;

      const sternFold = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.72, 3), accentMat);
      sternFold.position.set(0, 0.48, -0.96);
      sternFold.rotation.x = -0.56;
      sternFold.rotation.y = Math.PI;

      const centerPeak = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.38, 4), paperWhite);
      centerPeak.rotation.y = Math.PI / 4;
      centerPeak.scale.set(0.58, 1, 1.12);
      centerPeak.position.set(0, 0.92, 0);

      const pennant = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.52, 3), accentMat);
      pennant.rotation.z = -Math.PI / 2;
      pennant.position.set(0.24, 1.48, 0);

      const gunwale = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.06, 1.45), trimMat);
      gunwale.position.y = 0.44;

      boat.add(hull, bowFold, sternFold, centerPeak, pennant, gunwale);
      boat.position.set(spec.x, -1.66, spec.z);
      applyOrigamiStyle(boat, { creaseColor: 0x2f2319, creaseOpacity: 0.46, thresholdAngle: 16 });
      enableShadows(boat, true, true);
      this.scene.add(boat);

      this.sailboats.push({
        group: boat,
        baseX: spec.x,
        baseZ: spec.z,
        phase: spec.phase,
        radius: spec.radius,
        speed: spec.speed,
      });
    }
  }

  private buildBoardPathsAndTiles(): void {
    const group = new THREE.Group();
    const dirtMat = makeOrigamiMaterial('#e5c99b');
    const shortcutMat = makeOrigamiMaterial('#c8935b');

    // Connecting origami stepping stones between spaces (skip Permit Bridge planks around Space 25)
    for (const sp of BUREAUCRAT_BAY_SPACES) {
      for (const nextId of sp.next) {
        if (sp.id === 24 || sp.id === 25 || nextId === 25) continue;
        const nextSp = getSpace(nextId);
        const a = new THREE.Vector3(sp.x, sp.y - 0.04, sp.z);
        const b = new THREE.Vector3(nextSp.x, nextSp.y - 0.04, nextSp.z);
        const dist = a.distanceTo(b);
        const steps = Math.max(2, Math.floor(dist / 0.72));
        const mat = sp.isShortcut || nextSp.isShortcut ? shortcutMat : dirtMat;

        for (let i = 1; i < steps; i++) {
          const t = i / steps;
          const p = new THREE.Vector3().lerpVectors(a, b, t);
          const stone = new THREE.Mesh(
            new THREE.CylinderGeometry(0.32, 0.36, 0.07, 6),
            mat
          );
          stone.position.copy(p);
          group.add(stone);
        }
      }
    }

    // Cache origami medallion textures per SpaceType
    const tileTexMap = new Map<SpaceType, THREE.CanvasTexture>();
    const types: SpaceType[] = ['start', 'blue', 'red', 'event', 'shop', 'claw_pad'];
    for (const t of types) {
      tileTexMap.set(t, createTileTexture(t));
    }

    const rimMat = makeOrigamiMaterial('#fff9e6');
    const clawGlowMat = makeOrigamiMaterial('#ffd32a', {
      emissive: '#ffbe0b',
      emissiveIntensity: 0.45,
    });

    // 30 Crisp 8-sided octagonal folded-paper origami medallion tiles
    for (const sp of BUREAUCRAT_BAY_SPACES) {
      const tileGroup = new THREE.Group();
      // Keep Space 25 cleanly above the Permit Bridge planks (plank tops <= 0.45)
      const tileY = sp.id === 25 ? 0.51 : sp.y;
      tileGroup.position.set(sp.x, tileY, sp.z);

      const bevel = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.94, 0.14, 8), rimMat);
      bevel.position.y = 0.04;

      const topFace = new THREE.Mesh(
        new THREE.CylinderGeometry(0.76, 0.78, 0.08, 8),
        makeOrigamiMaterial(
          sp.type === 'blue'
            ? '#4aa8ff'
            : sp.type === 'red'
              ? '#ff6b6b'
              : sp.type === 'event'
                ? '#ffc83d'
                : sp.type === 'shop'
                  ? '#2ecc71'
                  : sp.type === 'claw_pad'
                    ? '#b97aff'
                    : '#d49a6a'
        )
      );
      topFace.position.y = 0.1;

      const iconDisc = new THREE.Mesh(
        new THREE.CircleGeometry(0.76, 8),
        new THREE.MeshStandardMaterial({
          map: tileTexMap.get(sp.type),
          roughness: 0.78,
          metalness: 0.03,
          flatShading: true,
        })
      );
      iconDisc.rotation.x = -Math.PI / 2;
      iconDisc.position.y = 0.145;

      tileGroup.add(bevel, topFace, iconDisc);

      if (sp.type === 'claw_pad') {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.98, 0.055, 4, 8), clawGlowMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.14;
        tileGroup.add(ring);
        this.clawPadRings.push(ring);
      }

      group.add(tileGroup);
    }

    applyOrigamiStyle(group, { creaseColor: 0x2f2319, creaseOpacity: 0.38, thresholdAngle: 20 });
    enableShadows(group, true, true);
    this.scene.add(group);
  }

  private buildLandmarks(): void {
    const group = new THREE.Group();

    // 1. Bureaucrat Bay Town Hall at (-2.4, 0.25, -1.3) — centered clearly between shortcuts!
    const townHall = new THREE.Group();
    townHall.position.set(-2.4, 0.25, -1.3);
    townHall.rotation.y = 0.28;

    const creamWall = makeTexturedOrigamiMat('#fff4dc', getPlasterWallTexture(), { roughness: 0.88 });
    const redRoof = makeTexturedOrigamiMat('#4c3b9e', getRoofShingleTexture(3, 3), { roughness: 0.84 });
    const woodDoor = makeTexturedOrigamiMat('#c99567', getWoodPlankTexture(1, 2), { roughness: 0.86 });
    const winGlass = makeOrigamiMaterial('#ffeaa7', { emissive: '#ffbe0b', emissiveIntensity: 0.75 });

    // Soft grounding contact shadow under Town Hall
    const hallShadow = createContactShadowDecal(2.55, 2.05, 0.72);
    hallShadow.position.set(0, 0.018, 0.1);
    townHall.add(hallShadow);

    const hallBase = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.0, 2.6), creamWall);
    hallBase.position.y = 1.0;
    const roofMain = new THREE.Mesh(new THREE.ConeGeometry(2.75, 1.45, 4), redRoof);
    roofMain.rotation.y = Math.PI / 4;
    roofMain.position.y = 2.7;

    // Clock tower dormer
    const tower = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.25, 1.1), creamWall);
    tower.position.set(0, 2.55, 0.35);
    const towerRoof = new THREE.Mesh(new THREE.ConeGeometry(0.95, 0.9, 4), redRoof);
    towerRoof.rotation.y = Math.PI / 4;
    towerRoof.position.set(0, 3.6, 0.35);
    const clockFace = new THREE.Mesh(
      new THREE.CircleGeometry(0.36, 8),
      new THREE.MeshStandardMaterial({ map: createClockTexture(), roughness: 0.45 })
    );
    clockFace.position.set(0, 2.72, 0.92);

    // Front double doors + porch pillars + windows
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.84, 1.12, 0.14), woodDoor);
    door.position.set(0, 0.56, 1.29);
    const porch = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.18, 0.65), makeOrigamiMaterial('#e5c99b'));
    porch.position.set(0, 0.09, 1.55);
    for (const sx of [-1, 1]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 1.55, 6), makeOrigamiMaterial('#ffffff'));
      col.position.set(sx * 0.68, 0.85, 1.65);
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.12), winGlass);
      win.position.set(sx * 1.18, 1.05, 1.29);
      townHall.add(col, win);
    }

    // Flagpole with fluttering town flag
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.06, 3.2, 5),
      makeOrigamiMaterial('#dfe6e9')
    );
    pole.position.set(2.15, 1.6, 1.0);
    this.townHallFlag = new THREE.Mesh(
      new THREE.BoxGeometry(0.85, 0.48, 0.05),
      makeOrigamiMaterial('#ffd700', { emissive: '#f59e0b', emissiveIntensity: 0.35 })
    );
    this.townHallFlag.position.set(2.6, 2.86, 1.0);

    // Glowing "HAPPY NEW YEAR 2027" rooftop billboard & spinning Golden Countdown Ball!
    const bannerBoard = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 1.0, 0.14),
      new THREE.MeshStandardMaterial({
        map: createNewYearBannerTexture(),
        emissive: '#ffffff',
        emissiveMap: createNewYearBannerTexture(),
        emissiveIntensity: 0.42,
        roughness: 0.35,
      })
    );
    bannerBoard.position.set(0, 4.75, 0.4);

    const ballMast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.06, 1.35, 5),
      makeMat('#ffd700', { metalness: 0.6, roughness: 0.25 })
    );
    ballMast.position.set(0, 5.75, 0.4);

    const countdownBall = new THREE.Group();
    countdownBall.position.set(0, 6.45, 0.4);
    const discoCore = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.56, 1),
      makeMat('#ffd700', {
        emissive: '#ffcf33',
        emissiveIntensity: 0.85,
        metalness: 0.7,
        roughness: 0.15,
      })
    );
    const discoRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.76, 0.05, 6, 18),
      makeMat('#fff7c2', { emissive: '#ffe066', emissiveIntensity: 0.9 })
    );
    discoRing.rotation.x = Math.PI / 3;
    discoCore.userData.__origamiStyled = true;
    discoRing.userData.__origamiStyled = true;
    countdownBall.add(discoCore, discoRing);
    this.countdownBall = countdownBall;

    townHall.add(
      hallBase,
      roofMain,
      tower,
      towerRoof,
      clockFace,
      door,
      porch,
      pole,
      this.townHallFlag,
      bannerBoard,
      ballMast,
      countdownBall
    );
    group.add(townHall);

    // 2. Three Cozy Cottages — all placed cleanly on dry West/Central meadow (4+ units clear of the river!)
    this.addCottage(group, -4.6, 0.25, -4.9, 0.45, '#ffd6a5', '#ff6b6b');
    this.addCottage(group, -0.2, 0.25, 4.3, 0.18, '#e0fbfc', '#4ea8de');
    this.addCottage(group, -4.4, 0.25, 4.4, -0.25, '#fde2e4', '#9b5de5');

    // 3. Wooden Permit Bridge crossing the central stream at Space 25 (4.5, 0.5, -1.7)
    // Plank tops stay <= 0.45 so Space 25's octagonal tile (y = 0.51, bevel bottom = 0.48) NEVER clips!
    const bridge = new THREE.Group();
    const sp24 = getSpace(24);
    const sp25 = getSpace(25);
    const sp26 = getSpace(26);
    bridge.position.set(sp25.x, 0.28, sp25.z);
    bridge.rotation.y = Math.atan2(sp26.x - sp24.x, sp26.z - sp24.z);

    const plankMat = makeTexturedOrigamiMat('#ffffff', getWoodPlankTexture(2, 1), { roughness: 0.84 });
    const railMat = makeOrigamiMaterial('#8d5524', { roughness: 0.86 });
    const plankCount = 9;
    for (let i = 0; i < plankCount; i++) {
      const t = i / (plankCount - 1) - 0.5;
      const archY = Math.cos(t * Math.PI) * 0.12;
      const plank = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.1, 0.42), plankMat);
      plank.position.set(0, archY, t * 4.1);
      bridge.add(plank);
    }
    for (const side of [-1, 1]) {
      for (const zPost of [-1.8, 0, 1.8]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.78, 6), railMat);
        post.position.set(side * 1.0, 0.44, zPost);
        bridge.add(post);
      }
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 3.8), railMat);
      rail.position.set(side * 1.0, 0.74, 0);
      bridge.add(rail);
    }
    group.add(bridge);

    // 4. Permit Shop Awning Stalls beside Space 3 (6.93, 6.58) & Space 17 (-9.47, -2.41)
    const sp3 = getSpace(3);
    const sp17 = getSpace(17);
    this.addShopStall(
      group,
      3,
      8.55,
      0.25,
      8.05,
      Math.atan2(sp3.x - 8.55, sp3.z - 8.05),
      '#2ecc71',
      '#ffe066'
    );
    this.addShopStall(
      group,
      17,
      -11.15,
      0.25,
      -2.85,
      Math.atan2(sp17.x - -11.15, sp17.z - -2.85),
      '#56ccf2',
      '#ff9f43'
    );

    // 5. Wooden Start Pier extending south from Space 0 (0, 0.25, 9.30)
    // Raised to y = 0.24, z = 11.75 (plank tops at 0.31) so grass/beach NEVER clip over planks!
    const pier = new THREE.Group();
    pier.position.set(0, 0.24, 11.75);
    const pierPlankMat = makeTexturedOrigamiMat('#ffffff', getWoodPlankTexture(2, 1), { roughness: 0.84 });
    for (let i = 0; i < 8; i++) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(2.48, 0.14, 0.46), pierPlankMat);
      plank.position.set(0, 0, -1.7 + i * 0.52);
      pier.add(plank);
    }
    for (const sx of [-1, 1]) {
      for (const pz of [-1.3, 0.3, 1.9]) {
        const piling = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 2.4, 7), railMat);
        piling.position.set(sx * 1.15, -0.82, pz);
        pier.add(piling);
      }
    }
    group.add(pier);

    // 6. Mayor Barnaby waving near the Town Hall plaza (with soft contact shadow)
    this.mayorGroup = createMayorBarnabyMesh();
    this.mayorGroup.position.set(-2.35, 0.25, 0.65);
    this.mayorGroup.rotation.y = 0.55;
    const mayorShadow = createContactShadowDecal(0.58, 0.58, 0.62);
    mayorShadow.position.set(0, 0.016, 0);
    this.mayorGroup.add(mayorShadow);
    group.add(this.mayorGroup);

    applyOrigamiStyle(group, { creaseColor: 0x2f2319, creaseOpacity: 0.42, thresholdAngle: 20 });
    enableShadows(group, true, true);
    this.scene.add(group);
  }

  private addCottage(
    parent: THREE.Group,
    x: number,
    y: number,
    z: number,
    rotY: number,
    wallColor: string,
    roofColor: string
  ): void {
    const c = new THREE.Group();
    c.position.set(x, y, z);
    c.rotation.y = rotY;

    const shadow = createContactShadowDecal(1.42, 1.28, 0.68);
    shadow.position.set(0, 0.016, 0);

    const walls = new THREE.Mesh(
      new THREE.BoxGeometry(1.75, 1.25, 1.55),
      makeTexturedOrigamiMat(wallColor, getPlasterWallTexture(), { roughness: 0.88 })
    );
    walls.position.y = 0.625;
    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(1.52, 1.1, 4),
      makeTexturedOrigamiMat(roofColor, getRoofShingleTexture(2, 2), { roughness: 0.84 })
    );
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 1.72;
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.72, 0.28), makeOrigamiMaterial('#b86b52'));
    chimney.position.set(0.45, 1.85, -0.2);
    const door = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, 0.74, 0.1),
      makeTexturedOrigamiMat('#c99567', getWoodPlankTexture(1, 2), { roughness: 0.86 })
    );
    door.position.set(0, 0.37, 0.77);
    const win = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.36, 0.1),
      makeOrigamiMaterial('#ffeaa7', { emissive: '#fdcb6e', emissiveIntensity: 0.45 })
    );
    win.position.set(0.5, 0.68, 0.77);

    c.add(shadow, walls, roof, chimney, door, win);
    parent.add(c);
  }

  private addShopStall(
    parent: THREE.Group,
    spaceId: number,
    x: number,
    y: number,
    z: number,
    rotY: number,
    stripeA: string,
    stripeB: string
  ): void {
    const stall = new THREE.Group();
    stall.position.set(x, y, z);
    stall.rotation.y = rotY;

    // Soft grounding contact shadow under the shop stall
    const stallShadow = createContactShadowDecal(1.88, 1.16, 0.68);
    stallShadow.position.set(0, 0.016, -0.1);
    stall.add(stallShadow);

    const counterWood = makeTexturedOrigamiMat('#ffffff', getWoodPlankTexture(2, 1), { roughness: 0.82 });
    const topWood = makeTexturedOrigamiMat('#f2d6b3', getWoodPlankTexture(3, 1), { roughness: 0.78 });
    const darkWood = makeOrigamiMaterial('#8d5524');

    // Wide cozy wooden display counter (width 2.6) + polished wooden lip & trim
    const counter = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.86, 0.96), counterWood);
    counter.position.y = 0.43;
    const counterTop = new THREE.Mesh(new THREE.BoxGeometry(2.74, 0.1, 1.08), topWood);
    counterTop.position.y = 0.9;
    const apronBadge = new THREE.Mesh(
      new THREE.BoxGeometry(0.88, 0.32, 0.06),
      makeOrigamiMaterial('#fff5dc')
    );
    apronBadge.position.set(0, 0.48, 0.49);
    const badgeStar = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.11, 0),
      makeOrigamiMaterial('#ffd32a', { emissive: '#ffbe0b', emissiveIntensity: 0.35 })
    );
    badgeStar.scale.set(1, 1, 0.45);
    badgeStar.position.set(0, 0.48, 0.53);
    stall.add(counter, counterTop, apronBadge, badgeStar);

    // 4 sturdy corner wooden awning posts
    for (const sx of [-1.24, 1.24]) {
      for (const sz of [-0.42, 0.42]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 2.45, 6), darkWood);
        post.position.set(sx, 1.225, sz);
        stall.add(post);
      }
    }

    // Cozy striped origami awning (6 alternating panels)
    const stripeCount = 6;
    const totalAwningW = 2.88;
    const sw = totalAwningW / stripeCount;
    for (let i = 0; i < stripeCount; i++) {
      const sl = new THREE.Mesh(
        new THREE.BoxGeometry(sw, 0.11, 1.46),
        makeOrigamiMaterial(i % 2 === 0 ? stripeA : stripeB)
      );
      sl.position.set(-totalAwningW / 2 + sw * (i + 0.5), 2.46, 0.06);
      sl.rotation.x = 0.22;
      stall.add(sl);
    }

    // Warm glowing counter lamp hanging under the striped awning + local PointLight!
    const lampCord = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.24, 5), darkWood);
    lampCord.position.set(0, 2.32, 0.46);
    const lampShade = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.15, 0),
      makeOrigamiMaterial('#ffeaa7', { emissive: '#ffcf56', emissiveIntensity: 1.05 })
    );
    lampShade.scale.set(1.1, 0.85, 1.1);
    lampShade.position.set(0, 2.14, 0.46);
    const lampLight = new THREE.PointLight('#ffd070', 1.75, 10, 1.4);
    lampLight.position.set(0, 2.08, 0.55);
    stall.add(lampCord, lampShade, lampLight);

    // 3 wooden display pedestals along the counter top
    const pedestalWood = makeTexturedOrigamiMat('#e8c39b', getWoodPlankTexture(1, 1), { roughness: 0.8 });
    const coasterMat = makeOrigamiMaterial('#fff8e6');
    const pedestalAnchors: THREE.Vector3[] = [];
    for (const px of [-0.82, 0, 0.82]) {
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.1, 8), pedestalWood);
      ped.position.set(px, 0.99, 0.16);
      const coaster = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.23, 0.02, 8), coasterMat);
      coaster.position.set(px, 1.045, 0.16);
      stall.add(ped, coaster);
      pedestalAnchors.push(new THREE.Vector3(px, 1.06, 0.16));
    }

    // Golden selection spotlight ring (hidden until shop opens!)
    const spotlightRing = new THREE.Group();
    const goldRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.35, 0.042, 6, 16),
      makeMat('#ffd700', {
        emissive: '#ffbe0b',
        emissiveIntensity: 0.95,
        roughness: 0.22,
        metalness: 0.4,
      })
    );
    goldRing.rotation.x = Math.PI / 2;
    goldRing.userData.__origamiStyled = true;

    const glowCone = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.36, 0.88, 12, 1, true),
      new THREE.MeshBasicMaterial({
        color: '#ffe066',
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    glowCone.position.y = 0.44;
    glowCone.userData.__origamiStyled = true;
    glowCone.userData.__noShadows = true;
    glowCone.castShadow = false;
    spotlightRing.add(goldRing, glowCone);
    spotlightRing.position.copy(pedestalAnchors[0]);
    spotlightRing.visible = false;
    stall.add(spotlightRing);

    // Cute wooden behind-counter step-stool + Origami Owl Shopkeeper ("Tiki")!
    const stool = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.34, 0.5), counterWood);
    stool.position.set(0, 0.17, -0.58);
    stall.add(stool);

    const shopkeeper = createShopkeeperMesh();
    const shopkeeperBaseY = 0.34;
    shopkeeper.scale.setScalar(1.0);
    shopkeeper.position.set(0, shopkeeperBaseY, -0.58);
    stall.add(shopkeeper);

    this.shopStalls.set(spaceId, {
      spaceId,
      group: stall,
      shopkeeper,
      shopkeeperBaseY,
      pedestalAnchors,
      spotlightRing,
      lampLight,
    });

    parent.add(stall);
  }

  private buildFoliageAndProps(): void {
    const group = new THREE.Group();

    const streamCorridor = [
      new THREE.Vector2(6.0, -3.6),
      new THREE.Vector2(4.5, -1.7),
      new THREE.Vector2(4.4, 1.0),
      new THREE.Vector2(4.8, 3.6),
      new THREE.Vector2(4.3, 6.2),
      new THREE.Vector2(3.75, 8.6),
      new THREE.Vector2(4.0, 11.4),
    ];

    const distToSegmentSq = (
      px: number,
      pz: number,
      ax: number,
      az: number,
      bx: number,
      bz: number
    ): number => {
      const abx = bx - ax;
      const abz = bz - az;
      const lenSq = abx * abx + abz * abz;
      if (lenSq < 0.0001) return (px - ax) * (px - ax) + (pz - az) * (pz - az);
      const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
      const cx = ax + abx * t;
      const cz = az + abz * t;
      return (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
    };

    const isClearOfSpaces = (x: number, z: number, minDist = 1.9): boolean => {
      for (const sp of BUREAUCRAT_BAY_SPACES) {
        if (Math.hypot(sp.x - x, sp.z - z) < minDist) return false;
      }
      // Keep updated Town Hall (-2.4, -1.3), plaza & Mayor Barnaby (-2.35, 0.65) clear
      if (Math.hypot(x + 2.4, z + 1.3) < 3.8) return false;
      if (Math.hypot(x + 2.35, z - 0.65) < 1.75) return false;
      // Keep all 3 Cottages clear
      if (Math.hypot(x + 4.6, z + 4.9) < 2.35) return false;
      if (Math.hypot(x + 0.2, z - 4.3) < 2.35) return false;
      if (Math.hypot(x + 4.4, z - 4.4) < 2.35) return false;
      // Keep both Permit Shop stalls clear
      if (Math.hypot(x - 8.55, z - 8.05) < 2.55) return false;
      if (Math.hypot(x + 11.15, z + 2.85) < 2.55) return false;
      // Keep headwater pond & stream corridor clear
      if (Math.hypot(x - 6.0, z + 3.6) < 2.0) return false;
      for (let i = 0; i < streamCorridor.length - 1; i++) {
        const a = streamCorridor[i];
        const b = streamCorridor[i + 1];
        if (distToSegmentSq(x, z, a.x, a.y, b.x, b.y) < 1.35 * 1.35) return false;
      }
      return true;
    };

    const treePositions: Array<[number, number, number, string]> = [
      [8.6, 0.85, -9.2, '#4cc970'],
      [1.2, 0.85, -11.2, '#5ed67c'],
      [-1.0, 0.8, -11.3, '#44b868'],
      [11.0, 0.25, -1.2, '#52cf76'],
      [11.1, 0.25, 3.6, '#65db84'],
      [-11.2, 0.25, -1.4, '#4cc970'],
      [-11.0, 0.25, 2.2, '#5ed67c'],
      [-8.0, 0.25, 0.6, '#65db84'],
      [7.4, 0.25, 3.1, '#52cf76'],
      [0.6, 0.25, 3.6, '#5ed67c'],
      [6.2, 0.25, -4.6, '#44b868'],
      [-5.9, 0.25, -4.8, '#52cf76'],
      [-11.2, 0.85, -6.2, '#ff9ff3'], // cherry blossom accent tree!
      [6.5, 0.25, -9.4, '#ff9ff3'],
    ];

    const trunkMat = makeOrigamiMaterial('#8d5524');
    for (const [tx, ty, tz, leafCol] of treePositions) {
      if (!isClearOfSpaces(tx, tz, 1.75)) continue;
      const tree = new THREE.Group();
      tree.position.set(tx, ty, tz);
      const scale = 0.85 + Math.abs(Math.sin(tx * 1.7 + tz)) * 0.35;

      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.22, 0.95, 5), trunkMat);
      trunk.position.y = 0.47;
      const crownMat = makeOrigamiMaterial(leafCol);

      if (leafCol === '#ff9ff3') {
        // Folded origami cherry-blossom polyhedra cluster
        const puff1 = new THREE.Mesh(new THREE.OctahedronGeometry(0.76, 0), crownMat);
        puff1.position.set(0, 1.4, 0);
        const puff2 = new THREE.Mesh(new THREE.OctahedronGeometry(0.52, 0), crownMat);
        puff2.position.set(0.38, 1.15, 0.22);
        puff2.rotation.y = 0.6;
        const puff3 = new THREE.Mesh(new THREE.OctahedronGeometry(0.48, 0), crownMat);
        puff3.position.set(-0.34, 1.18, -0.2);
        puff3.rotation.y = -0.5;
        tree.add(trunk, puff1, puff2, puff3);
      } else {
        // Tiered angular folded origami pine cones
        const tier1 = new THREE.Mesh(new THREE.ConeGeometry(0.86, 0.95, 5), crownMat);
        tier1.position.y = 1.12;
        const tier2 = new THREE.Mesh(new THREE.ConeGeometry(0.68, 0.86, 5), crownMat);
        tier2.position.y = 1.62;
        tier2.rotation.y = Math.PI / 5;
        const tier3 = new THREE.Mesh(new THREE.ConeGeometry(0.46, 0.72, 5), crownMat);
        tier3.position.y = 2.08;
        tree.add(trunk, tier1, tier2, tier3);
      }

      tree.scale.setScalar(scale);
      group.add(tree);
    }

    // Angular folded origami bushes & paper flower patches
    const flowerColors = ['#ff6b9d', '#ffe066', '#ffffff', '#74b9ff', '#ff9f43'];
    for (let i = 0; i < 28; i++) {
      const angle = (i / 28) * Math.PI * 2;
      const r = 4.6 + (i % 5) * 1.55;
      const fx = Math.cos(angle) * r;
      const fz = Math.sin(angle) * r;
      if (!isClearOfSpaces(fx, fz, 1.55)) continue;

      if (i % 3 === 0) {
        const bush = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.44, 0),
          makeOrigamiMaterial('#4eb862')
        );
        bush.scale.set(1.2, 0.82, 1.1);
        bush.rotation.y = i * 0.7;
        bush.position.set(fx, 0.48, fz);
        group.add(bush);
      } else {
        const patch = new THREE.Group();
        patch.position.set(fx, 0.27, fz);
        for (let b = 0; b < 3; b++) {
          const blossom = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.12, 0),
            makeOrigamiMaterial(flowerColors[(i + b) % flowerColors.length])
          );
          blossom.position.set((b - 1) * 0.22, 0.09, ((b % 2) - 0.5) * 0.22);
          patch.add(blossom);
        }
        group.add(patch);
      }
    }

    // Cute white folded-paper picket fences near plaza
    const fenceMat = makeOrigamiMaterial('#fff7e6');
    const fenceSegments: Array<[number, number, number]> = [
      [-1.4, -4.1, 0.4],
      [-5.6, 1.3, -0.5],
      [1.2, 6.4, 0.1],
    ];
    for (const [fx, fz, rotY] of fenceSegments) {
      if (!isClearOfSpaces(fx, fz, 1.45)) continue;
      const fence = new THREE.Group();
      fence.position.set(fx, 0.25, fz);
      fence.rotation.y = rotY;
      for (let p = -2; p <= 2; p++) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.52, 0.08), fenceMat);
        post.position.set(p * 0.32, 0.26, 0);
        fence.add(post);
      }
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 0.06), fenceMat);
      bar.position.set(0, 0.34, 0);
      fence.add(bar);
      group.add(fence);
    }

    applyOrigamiStyle(group, { creaseColor: 0x2f2319, creaseOpacity: 0.42, thresholdAngle: 18 });
    enableShadows(group, true, true);
    this.scene.add(group);
  }

  private buildNewYearDecor(): void {
    const decor = new THREE.Group();
    const bulbColors = ['#ffd700', '#ff6b9d', '#56ccf2', '#ffe066', '#a29bfe'];
    const postMat = makeOrigamiMaterial('#5c3a1a');

    // Glowing folded origami paper-star lantern posts — every post physically ground-snapped!
    const lanternSpots: Array<[number, number, number]> = [
      // Mounted flush on the wooden Start Pier outer corners (pier plank top = 0.31)
      [-1.15, 0.31, 10.45],
      [1.15, 0.31, 10.45],
      [-1.15, 0.31, 13.05],
      [1.15, 0.31, 13.05],
      // Ground-snapped onto flat meadow (y = 0.25)
      [-1.5, 0.25, 2.3],
      [-5.8, 0.25, 1.8],
      [1.4, 0.25, -2.5],
      [6.2, 0.25, 2.6],
    ];

    lanternSpots.forEach(([x, y, z], idx) => {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.065, 1.35, 5), postMat);
      post.position.set(x, y + 0.67, z);
      const col = bulbColors[idx % bulbColors.length];
      const lantern = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.26, 0),
        makeOrigamiMaterial(col, { emissive: col, emissiveIntensity: 0.95 })
      );
      lantern.position.set(x, y + 1.5, z);
      decor.add(post, lantern);
      this.lanternBulbs.push(lantern);
    });

    // Bridge-post star lanterns mounted right on top of the 4 Permit Bridge end posts around Space 25
    const sp24 = getSpace(24);
    const sp25 = getSpace(25);
    const sp26 = getSpace(26);
    const dirAngle = Math.atan2(sp26.x - sp24.x, sp26.z - sp24.z);
    let bridgeLanternIdx = 0;
    for (const side of [-1, 1]) {
      for (const zPost of [-1.8, 1.8]) {
        const lx = side * 1.0;
        const wx = sp25.x + lx * Math.cos(dirAngle) + zPost * Math.sin(dirAngle);
        const wz = sp25.z - lx * Math.sin(dirAngle) + zPost * Math.cos(dirAngle);
        const col = bulbColors[bridgeLanternIdx++ % bulbColors.length];
        const capLantern = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.22, 0),
          makeOrigamiMaterial(col, { emissive: col, emissiveIntensity: 1.0 })
        );
        // Bridge base y = 0.28, post center = 0.44, half-height = 0.39 -> post top = 1.11
        capLantern.position.set(wx, 1.24, wz);
        decor.add(capLantern);
        this.lanternBulbs.push(capLantern);
      }
    }

    // Festive golden origami paper-star fairy lights arching over Permit Bridge (around Space 25)
    for (let i = 0; i < 9; i++) {
      const t = i / 8 - 0.5;
      const archY = 1.35 + Math.cos(t * Math.PI) * 0.65;
      const localZ = t * 3.8;
      for (const side of [-1, 1]) {
        const lx = side * 1.0;
        const wx = sp25.x + lx * Math.cos(dirAngle) + localZ * Math.sin(dirAngle);
        const wz = sp25.z - lx * Math.sin(dirAngle) + localZ * Math.cos(dirAngle);
        const col = bulbColors[(i + (side > 0 ? 2 : 0)) % bulbColors.length];
        const bulb = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.13, 0),
          makeOrigamiMaterial(col, { emissive: col, emissiveIntensity: 1.0 })
        );
        bulb.position.set(wx, archY, wz);
        decor.add(bulb);
        this.lanternBulbs.push(bulb);
      }
    }

    // Golden festive bunting stars framing the outer island ring
    const confettiColors = ['#ffd700', '#ff6b9d', '#48dbfb', '#58c964'];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const r = 10.6;
      const col = confettiColors[i % confettiColors.length];
      const spark = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.15, 0),
        makeOrigamiMaterial(col, { emissive: col, emissiveIntensity: 0.75 })
      );
      spark.position.set(Math.cos(a) * r, 0.45, Math.sin(a) * r);
      decor.add(spark);
    }

    applyOrigamiStyle(decor, { creaseColor: 0x3b2a1a, creaseOpacity: 0.36, thresholdAngle: 18 });
    this.scene.add(decor);
  }

  private buildOrigamiCranes(): void {
    const specs: Array<{
      color: string;
      radiusX: number;
      radiusZ: number;
      baseY: number;
      bobAmp: number;
      speed: number;
      phase: number;
      flapSpeed: number;
      clockwise: number;
      scale: number;
    }> = [
      {
        color: '#ff6b9d',
        radiusX: 13.5,
        radiusZ: 10.5,
        baseY: 7.4,
        bobAmp: 0.65,
        speed: 0.24,
        phase: 0.3,
        flapSpeed: 4.8,
        clockwise: 1,
        scale: 1.12,
      },
      {
        color: '#ffd700',
        radiusX: 15.8,
        radiusZ: 12.2,
        baseY: 8.8,
        bobAmp: 0.75,
        speed: 0.19,
        phase: 1.7,
        flapSpeed: 4.2,
        clockwise: -1,
        scale: 1.2,
      },
      {
        color: '#56ccf2',
        radiusX: 11.4,
        radiusZ: 13.4,
        baseY: 6.9,
        bobAmp: 0.55,
        speed: 0.27,
        phase: 3.0,
        flapSpeed: 5.2,
        clockwise: 1,
        scale: 1.0,
      },
      {
        color: '#a29bfe',
        radiusX: 17.2,
        radiusZ: 14.2,
        baseY: 10.2,
        bobAmp: 0.8,
        speed: 0.16,
        phase: 4.4,
        flapSpeed: 3.9,
        clockwise: -1,
        scale: 1.18,
      },
      {
        color: '#ff9f43',
        radiusX: 12.6,
        radiusZ: 9.6,
        baseY: 8.1,
        bobAmp: 0.6,
        speed: 0.22,
        phase: 5.5,
        flapSpeed: 4.6,
        clockwise: 1,
        scale: 1.06,
      },
    ];

    for (const spec of specs) {
      const { group, leftWing, rightWing } = createOrigamiCraneMesh(spec.color);
      group.scale.setScalar(spec.scale);
      group.position.set(
        Math.cos(spec.phase) * spec.radiusX,
        spec.baseY,
        Math.sin(spec.phase) * spec.radiusZ
      );
      enableShadows(group, true, false);
      this.scene.add(group);
      this.origamiCranes.push({
        group,
        leftWing,
        rightWing,
        orbitRadiusX: spec.radiusX,
        orbitRadiusZ: spec.radiusZ,
        baseY: spec.baseY,
        bobAmp: spec.bobAmp,
        speed: spec.speed,
        phase: spec.phase,
        flapSpeed: spec.flapSpeed,
        clockwise: spec.clockwise,
      });
    }
  }

  private buildInteractiveProps(): void {
    this.clawBooth = createClawBoothMesh();
    this.scene.add(this.clawBooth.group);

    this.vaultPedestal = createVaultPedestalMesh();
    this.vaultPedestal.visible = false;
    this.scene.add(this.vaultPedestal);

    this.dice = createDiceMesh();
    this.dice.group.visible = false;
    this.scene.add(this.dice.group);

    this.dice2 = createDiceMesh();
    this.dice2.group.visible = false;
    this.scene.add(this.dice2.group);
  }

  private buildVillagers(): void {
    const startSp = getSpace(0);
    for (let i = 0; i < VILLAGERS.length; i++) {
      const rig = createVillagerMesh(VILLAGERS[i].id);
      const off = clusterOffset(i, VILLAGERS.length);
      const pos = new THREE.Vector3(startSp.x + off.x, startSp.y + 0.14, startSp.z + off.z);
      rig.group.position.copy(pos);
      this.villagers.push(rig);
      this.playerTargets.push(pos.clone());
      this.scene.add(rig.group);

      // Soft contact-shadow decal grounded underneath each villager
      const shadow = createContactShadowDecal(0.46, 0.46, 0.58);
      shadow.position.set(pos.x, pos.y + 0.014, pos.z);
      this.villagerShadows.push(shadow);
      this.scene.add(shadow);
    }
  }

  private recomputeClusterTargets(): void {
    const bySpace = new Map<number, number[]>();
    for (let seat = 0; seat < this.villagers.length; seat++) {
      const sid = this.playerSpaceIds[seat];
      const list = bySpace.get(sid);
      if (list) list.push(seat);
      else bySpace.set(sid, [seat]);
    }

    for (const [sid, seats] of bySpace.entries()) {
      const sp = getSpace(sid);
      seats.forEach((seatIdx, slot) => {
        const off = clusterOffset(slot, seats.length);
        this.playerTargets[seatIdx].set(sp.x + off.x, sp.y + 0.14, sp.z + off.z);
      });
    }
  }

  private animateEnvironment(dt: number, elapsed: number): void {
    // Gentle turquoise wave ripples on ocean plane
    const posAttr = this.oceanMesh.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      const wave = Math.sin(x * 0.18 + elapsed * 1.4) * 0.16 + Math.cos(z * 0.16 + elapsed * 1.1) * 0.14;
      posAttr.setY(i, this.oceanBaseY[i] + wave);
    }
    posAttr.needsUpdate = true;

    // Breathing shoreline foam ring
    const foamScale = 1 + Math.sin(elapsed * 2.1) * 0.018;
    this.foamRing.scale.set(foamScale, foamScale, 1);

    // Bobbing sailboats drifting around the bay
    for (const boat of this.sailboats) {
      const a = elapsed * boat.speed + boat.phase;
      const nx = boat.baseX + Math.cos(a) * boat.radius;
      const nz = boat.baseZ + Math.sin(a) * boat.radius;
      const dx = -Math.sin(a) * boat.radius;
      const dz = Math.cos(a) * boat.radius;
      boat.group.position.set(nx, -1.64 + Math.sin(elapsed * 2.6 + boat.phase) * 0.12, nz);
      boat.group.rotation.y = Math.atan2(dx, dz);
      boat.group.rotation.z = Math.sin(elapsed * 2.1 + boat.phase) * 0.08;
    }

    // Cascading cliff waterfall droplets
    for (const drop of this.waterfallDrops) {
      const cycle = ((elapsed * drop.speed + drop.phase) % 1 + 1) % 1;
      const y = THREE.MathUtils.lerp(drop.topY, drop.bottomY, cycle);
      drop.mesh.position.set(drop.baseX, y, drop.baseZ);
      const s = 0.65 + Math.sin(cycle * Math.PI) * 0.55;
      drop.mesh.scale.setScalar(s);
    }

    // Claw pad glowing halo pulse
    this.clawPadRings.forEach((ring, i) => {
      const s = 1 + Math.sin(elapsed * 3.2 + i) * 0.05;
      ring.scale.set(s, s, 1);
    });

    // Town Hall flag gentle flutter
    if (this.townHallFlag) {
      this.townHallFlag.rotation.y = Math.sin(elapsed * 4.2) * 0.18;
    }

    // Mayor Barnaby cheerful wave
    const waveArm = this.mayorGroup.userData.waveArm as THREE.Object3D | undefined;
    if (waveArm) {
      waveArm.rotation.z = Math.sin(elapsed * 5.2) * 0.28;
    }
    this.mayorGroup.position.y = 0.25 + Math.abs(Math.sin(elapsed * 2.6)) * 0.04;

    // Spinning Golden New Year's Countdown Ball
    if (this.countdownBall) {
      this.countdownBall.rotation.y = elapsed * 1.4;
      this.countdownBall.position.y = 6.45 + Math.sin(elapsed * 2.4) * 0.12;
    }

    // Twinkling festive origami paper-star lanterns & sky stars
    this.lanternBulbs.forEach((bulb, i) => {
      const pulse = 0.9 + Math.sin(elapsed * 4.5 + i * 0.9) * 0.16;
      bulb.scale.setScalar(pulse);
      bulb.rotation.y = elapsed * 0.8 + i * 0.5;
    });
    if (this.skyStars) {
      this.skyStars.rotation.y = elapsed * 0.015;
    }

    // Gentle drifting Origami Paper Clouds around the twilight horizon
    for (const cloud of this.origamiClouds) {
      const a = cloud.angle + elapsed * cloud.speed;
      const cy = cloud.baseY + Math.sin(elapsed * 0.45 + cloud.bobPhase) * 0.35;
      cloud.group.position.set(Math.cos(a) * cloud.radius, cy, Math.sin(a) * cloud.radius);
      cloud.group.lookAt(0, cy, 0);
    }

    // Owl Shopkeepers waving warmly behind their Permit Shop counters!
    for (const stall of this.shopStalls.values()) {
      const isFocused = this.shopActive && this.activeShopSpaceId === stall.spaceId;
      const isPurchasing = isFocused && this.shopPurchaseAnim !== null;
      const waveWing = stall.shopkeeper.userData.waveWing as THREE.Object3D | undefined;
      if (waveWing) {
        const waveSpeed = isPurchasing ? 16 : isFocused ? 8.2 : 3.2;
        const waveAmp = isPurchasing ? 0.55 : isFocused ? 0.42 : 0.18;
        waveWing.rotation.z = Math.sin(elapsed * waveSpeed) * waveAmp;
      }
      if (!isPurchasing) {
        const bobSpeed = isFocused ? 4.4 : 2.1;
        const bobAmp = isFocused ? 0.045 : 0.018;
        stall.shopkeeper.position.y = stall.shopkeeperBaseY + Math.abs(Math.sin(elapsed * bobSpeed)) * bobAmp;
        stall.shopkeeper.rotation.z = isFocused ? Math.sin(elapsed * 2.4) * 0.05 : 0;
      }
    }

    // 5 colorful Origami Paper Cranes soaring in wide graceful arcs over twilight Bureaucrat Bay
    for (const crane of this.origamiCranes) {
      const a = elapsed * crane.speed * crane.clockwise + crane.phase;
      const x = Math.cos(a) * crane.orbitRadiusX;
      const z = Math.sin(a) * crane.orbitRadiusZ;
      const y = crane.baseY + Math.sin(elapsed * 1.15 + crane.phase) * crane.bobAmp;
      const dx = -Math.sin(a) * crane.orbitRadiusX * crane.clockwise;
      const dz = Math.cos(a) * crane.orbitRadiusZ * crane.clockwise;
      crane.group.position.set(x, y, z);
      crane.group.rotation.y = Math.atan2(dx, dz);
      crane.group.rotation.z = -0.15 * crane.clockwise + Math.sin(elapsed * 1.15 + crane.phase) * 0.05;
      crane.group.rotation.x = Math.cos(elapsed * 1.15 + crane.phase) * 0.06;

      const flap = Math.sin(elapsed * crane.flapSpeed + crane.phase * 2.1) * 0.52;
      crane.leftWing.rotation.z = flap;
      crane.rightWing.rotation.z = -flap;
    }

    // Live New Year's Eve 3D Fireworks bursting in the sky!
    this.fireworkTimer -= dt;
    if (this.fireworkTimer <= 0) {
      this.fireworkTimer = this.podiumActive ? 0.55 : 2.1 + Math.random() * 1.5;
      this.launchFireworkBurst();
    }

    // Continuous podium celebration confetti
    if (this.podiumActive) {
      this.podiumConfettiTimer += dt;
      if (this.podiumConfettiTimer >= 0.32) {
        this.podiumConfettiTimer = 0;
        this.spawnConfettiWave(new THREE.Vector3(0, 4.4, 2.2), 10);
      }
    }
  }

  private animateVillagers(dt: number): void {
    const smooth = 1 - Math.exp(-9 * dt);

    for (let i = 0; i < this.villagers.length; i++) {
      const rig = this.villagers[i];
      const hop = this.activeHops[i];

      if (hop) {
        hop.elapsed += dt;
        const t = Math.min(1, hop.elapsed / hop.duration);
        const pos = this.tmpHopPos.lerpVectors(hop.from, hop.to, t);
        const arc = Math.sin(t * Math.PI);
        pos.y += arc * 1.18;
        rig.group.position.copy(pos);

        // Joyful origami squash-and-stretch on tile hop
        const stretch = t < 0.18 || t > 0.86 ? 0.88 : 1 + arc * 0.14;
        rig.group.scale.set(1 / Math.sqrt(stretch), stretch, 1 / Math.sqrt(stretch));

        const dx = hop.to.x - hop.from.x;
        const dz = hop.to.z - hop.from.z;
        if (Math.hypot(dx, dz) > 0.01) {
          rig.group.rotation.y = Math.atan2(dx, dz);
        }

        animateVillagerRig(rig, dt, true, false);

        if (t >= 1) {
          rig.group.position.copy(hop.to);
          rig.group.scale.set(1, 1, 1);
          const done = hop.resolve;
          this.activeHops[i] = null;
          done();
        }
      } else if (this.diceHitAnim && this.diceHitAnim.seatIndex === i) {
        // Active villager jumping to head-bonk the dice block!
        const anim = this.diceHitAnim;
        const base = this.playerTargets[i];
        let jumpY = 0;
        let squashY = 1;

        if (anim.elapsed < 0.1) {
          // Anticipation crouch
          const c = anim.elapsed / 0.1;
          squashY = 1 - Math.sin(c * Math.PI) * 0.24;
        } else if (anim.elapsed < 0.46) {
          // High parabolic leap to bonk the dice at apex (t ~ 0.24s)
          const p = (anim.elapsed - 0.1) / 0.36;
          jumpY = Math.sin(p * Math.PI) * 1.32;
          squashY = 1 + Math.sin(p * Math.PI) * 0.18;
        } else if (anim.elapsed < 0.58) {
          // Landing squash bounce
          const l = (anim.elapsed - 0.46) / 0.12;
          squashY = 1 - Math.sin(l * Math.PI) * 0.18;
        }

        rig.group.position.set(base.x, base.y + jumpY, base.z);
        rig.group.scale.set(1 / Math.sqrt(squashY), squashY, 1 / Math.sqrt(squashY));

        // Face the camera happily while jumping!
        const faceCamY = Math.atan2(
          this.camera.position.x - base.x,
          this.camera.position.z - base.z
        );
        rig.group.rotation.y = faceCamY;
        animateVillagerRig(rig, dt, false, anim.elapsed >= 0.1 && anim.elapsed < 0.48);
      } else {
        if (!this.podiumActive) {
          rig.group.position.lerp(this.playerTargets[i], smooth);
        }
        rig.group.scale.set(1, 1, 1);
        animateVillagerRig(rig, dt, false, this.celebratingSeats.has(i));
      }

      // Ground-track each villager's soft contact-shadow decal (fades & shrinks smoothly on jumps)
      const shadow = this.villagerShadows[i];
      if (shadow) {
        const sp = getSpace(this.playerSpaceIds[i]);
        const tileBaseY = sp.id === 25 ? 0.51 : sp.y;
        const groundY = this.podiumActive ? rig.group.position.y + 0.008 : tileBaseY + 0.152;
        const heightAbove = Math.max(0, rig.group.position.y - groundY);
        shadow.position.set(rig.group.position.x, groundY, rig.group.position.z);
        const s = Math.max(0.45, 1 - heightAbove * 0.34);
        shadow.scale.setScalar(s);
        const mat = shadow.material as THREE.MeshBasicMaterial;
        mat.opacity = Math.max(0.18, 0.58 * s);
      }
    }
  }

  private animateDice(dt: number, elapsed: number): void {
    if (!this.diceVisible) return;
    const targetRig = this.villagers[this.diceSeat];
    if (!targetRig) return;

    const basePos = this.playerTargets[this.diceSeat] ?? targetRig.group.position;
    const faceCamY = Math.atan2(
      this.camera.position.x - basePos.x,
      this.camera.position.z - basePos.z
    );
    // Turn the villager smoothly to face the front dice camera!
    let rotDiff = faceCamY - targetRig.group.rotation.y;
    while (rotDiff > Math.PI) rotDiff -= Math.PI * 2;
    while (rotDiff < -Math.PI) rotDiff += Math.PI * 2;
    targetRig.group.rotation.y += rotDiff * Math.min(1, dt * 10);
    // Horizontal vector perpendicular to camera view so 2 dice sit neatly side-by-side facing viewer
    const rightX = Math.cos(faceCamY);
    const rightZ = -Math.sin(faceCamY);
    const pairSep = this.diceCount === 2 ? 0.66 : 0;

    let extraDiceY = Math.sin(elapsed * 5.2) * 0.14;

    // Progress dice-bonk jump animation!
    if (this.diceHitAnim) {
      const anim = this.diceHitAnim;
      anim.elapsed += dt;

      // Bonk impact right at villager jump apex (~0.24s)
      if (!anim.bonked && anim.elapsed >= 0.24) {
        anim.bonked = true;
        this.diceRolling = false;
        this.dice.setFace(anim.roll1);
        if (anim.roll2 !== undefined) {
          this.dice2.setFace(anim.roll2);
        }
        // Start cleanly near faceCamY + 1 quick celebratory flip so it settles crisply on the exact face!
        this.dice.group.rotation.set(-0.35, faceCamY - Math.PI * 0.85, 0.25);
        this.dice2.group.rotation.set(0.35, faceCamY + Math.PI * 0.85, -0.25);
        this.dicePopScale = 1.62;
        anim.onImpact?.();
        this.spawnConfettiWave(new THREE.Vector3(basePos.x, basePos.y + 2.6, basePos.z), 16);
      }

      if (anim.bonked) {
        // Juicy upward bounce arc after bonk!
        const sinceBonk = Math.min(1, (anim.elapsed - 0.24) / 0.44);
        extraDiceY = Math.sin(sinceBonk * Math.PI) * 1.15;
      } else {
        extraDiceY = 0;
      }

      if (anim.elapsed >= 0.92) {
        const done = anim.resolve;
        this.diceHitAnim = null;
        done();
      }
    }

    const baseY = basePos.y + 2.45 + extraDiceY;
    this.dice.group.position.set(
      basePos.x - rightX * pairSep,
      baseY,
      basePos.z - rightZ * pairSep
    );
    this.dice2.group.position.set(
      basePos.x + rightX * pairSep,
      baseY,
      basePos.z + rightZ * pairSep
    );

    const activeDice = this.diceCount === 2 ? [this.dice, this.dice2] : [this.dice];

    if (this.diceRolling) {
      activeDice.forEach((d, idx) => {
        const dir = idx === 0 ? 1 : -1;
        d.group.rotation.x += dt * 10.5 * dir;
        d.group.rotation.y += dt * 13.0 * dir;
        d.group.rotation.z += dt * 7.2 * dir;
        d.group.scale.setScalar(1.0);
      });
    } else {
      const k = 1 - Math.exp(-15 * dt);
      this.dicePopScale = THREE.MathUtils.lerp(this.dicePopScale, 1.08, 1 - Math.exp(-11 * dt));
      for (const d of activeDice) {
        d.group.rotation.x = THREE.MathUtils.lerp(d.group.rotation.x, 0, k);
        d.group.rotation.y = THREE.MathUtils.lerp(d.group.rotation.y, faceCamY, k);
        d.group.rotation.z = THREE.MathUtils.lerp(d.group.rotation.z, 0, k);
        d.group.scale.setScalar(this.dicePopScale);
      }
    }
  }

  private animateClawAndVault(dt: number, elapsed: number): void {
    // Flash sale marquee pulse
    if (this.clawFlashSale) {
      const mat = this.clawBooth.signMesh.material as THREE.MeshStandardMaterial;
      mat.emissiveIntensity = 0.25 + Math.abs(Math.sin(elapsed * 7)) * 0.5;
    }

    // Claw grab animation sequence
    if (this.clawGrabAnim) {
      const anim = this.clawGrabAnim;
      anim.elapsed += dt;

      const spinGroup = anim.plushieMesh.userData.spinGroup as THREE.Object3D | undefined;
      if (spinGroup) {
        spinGroup.rotation.y += dt * 2.8;
      }

      if (anim.phase === 'descend') {
        const t = Math.min(1, anim.elapsed / 0.45);
        this.clawBooth.claw.position.y = THREE.MathUtils.lerp(2.38, 1.72, t);
        if (t >= 1) {
          anim.phase = 'grab';
          anim.elapsed = 0;
          anim.plushieMesh.visible = true;
        }
      } else if (anim.phase === 'grab') {
        const t = Math.min(1, anim.elapsed / 0.28);
        this.clawBooth.claw.rotation.z = Math.sin(t * Math.PI * 6) * 0.1;
        if (t >= 1) {
          this.clawBooth.claw.rotation.z = 0;
          anim.phase = 'lift';
          anim.elapsed = 0;
        }
      } else if (anim.phase === 'lift') {
        const t = Math.min(1, anim.elapsed / 0.55);
        this.clawBooth.claw.position.y = THREE.MathUtils.lerp(1.72, 2.38, t);
        anim.plushieMesh.rotation.y += dt * 4.5;
        if (t >= 1) {
          anim.phase = 'showcase';
          anim.elapsed = 0;
          const worldOrigin = new THREE.Vector3();
          this.clawBooth.group.getWorldPosition(worldOrigin);
          worldOrigin.y += 2.2;
          this.spawnConfettiWave(worldOrigin, 22);
        }
      } else if (anim.phase === 'showcase') {
        const t = Math.min(1, anim.elapsed / 0.9);
        anim.plushieMesh.position.z = THREE.MathUtils.lerp(0, 1.05, Math.min(1, t * 2));
        anim.plushieMesh.scale.setScalar(0.85 + Math.sin(t * Math.PI) * 0.55);
        anim.plushieMesh.rotation.y += dt * 5.2;
        if (t >= 1) {
          this.clawBooth.prizeAnchor.remove(anim.plushieMesh);
          const done = anim.resolve;
          this.clawGrabAnim = null;
          done();
        }
      }
    } else {
      // Gentle idle sway on the claw
      this.clawBooth.claw.position.y = 2.38;
      this.clawBooth.claw.rotation.z = Math.sin(elapsed * 1.8) * 0.05;
    }

    // Vault pedestal floating crown spin
    if (this.vaultPedestal.visible && this.vaultSpaceId !== null) {
      const spinCrown = this.vaultPedestal.userData.spinCrown as THREE.Object3D | undefined;
      if (spinCrown) {
        spinCrown.rotation.y += dt * 1.8;
        spinCrown.position.y = 1.92 + Math.sin(elapsed * 3.1) * 0.14;
      }
    }
  }

  private animateShopShowcase(dt: number, elapsed: number): void {
    if (!this.shopActive || this.activeShopSpaceId === null) return;
    const stall = this.shopStalls.get(this.activeShopSpaceId);
    if (!stall) return;

    const smooth = 1 - Math.exp(-12 * dt);

    // Smoothly glide & pulse the golden selection spotlight ring under the active pedestal
    if (
      stall.spotlightRing.visible &&
      this.shopSelectedIdx >= 0 &&
      this.shopSelectedIdx < stall.pedestalAnchors.length
    ) {
      const targetAnchor = stall.pedestalAnchors[this.shopSelectedIdx];
      stall.spotlightRing.position.x = THREE.MathUtils.lerp(
        stall.spotlightRing.position.x,
        targetAnchor.x,
        smooth
      );
      stall.spotlightRing.position.z = THREE.MathUtils.lerp(
        stall.spotlightRing.position.z,
        targetAnchor.z,
        smooth
      );
      stall.spotlightRing.position.y = targetAnchor.y - 0.01;
      stall.spotlightRing.rotation.y += dt * 1.8;
      const pulse = 1 + Math.sin(elapsed * 5.2) * 0.07;
      stall.spotlightRing.scale.set(pulse, 1, pulse);
    }

    // Animate the 3 counter item props (selected lifts +0.32u, scales 1.28x, spins faster!)
    this.shopItemSlots.forEach((slot, idx) => {
      if (slot.purchased) return;
      const isSelected = idx === this.shopSelectedIdx;
      const targetLift = isSelected
        ? 0.32 + Math.sin(elapsed * 4.4) * 0.045
        : 0.03 + Math.sin(elapsed * 2.2 + idx * 1.4) * 0.025;
      const targetScale = isSelected ? 1.28 : 0.96;

      slot.currentLift = THREE.MathUtils.lerp(slot.currentLift, targetLift, smooth);
      slot.currentScale = THREE.MathUtils.lerp(slot.currentScale, targetScale, smooth);

      slot.group.position.set(
        slot.basePos.x,
        slot.basePos.y + slot.currentLift,
        slot.basePos.z
      );
      slot.group.scale.setScalar(slot.currentScale);
      slot.group.rotation.y += dt * (isSelected ? 2.5 : 0.9);
    });

    // Celebratory purchase arc animation (~0.75s) + Owl Shopkeeper happy hop!
    if (this.shopPurchaseAnim) {
      const anim = this.shopPurchaseAnim;
      anim.elapsed += dt;
      const t = Math.min(1, anim.elapsed / anim.duration);
      const slot = this.shopItemSlots[anim.slotIndex];

      if (slot) {
        const leapArc = Math.sin(t * Math.PI);
        slot.group.position.set(
          anim.startPos.x * (1 - t * 0.25),
          anim.startPos.y + leapArc * 1.38 + t * 0.25,
          anim.startPos.z + t * 0.92
        );
        slot.group.rotation.y += dt * 11.5;
        const popScale = t < 0.72 ? 1.28 + leapArc * 0.26 : THREE.MathUtils.lerp(1.38, 0.05, (t - 0.72) / 0.28);
        slot.group.scale.setScalar(Math.max(0.05, popScale));
      }

      // Owl Shopkeeper joyful double hop!
      const hop = Math.abs(Math.sin(t * Math.PI * 2));
      stall.shopkeeper.position.y = stall.shopkeeperBaseY + hop * 0.34;
      stall.shopkeeper.rotation.z = Math.sin(t * Math.PI * 4) * 0.14;

      if (t >= 1) {
        if (slot) {
          slot.group.visible = false;
        }
        stall.shopkeeper.position.y = stall.shopkeeperBaseY;
        stall.shopkeeper.rotation.z = 0;
        const done = anim.resolve;
        this.shopPurchaseAnim = null;
        done();
      }
    }
  }

  private animateForkArrows(elapsed: number): void {
    for (const item of this.forkArrowMeshes) {
      const amp = item.selected ? 0.2 : 0.08;
      const speed = item.selected ? 6.4 : 3.2;
      const forwardPulse = item.selected ? (0.5 + 0.5 * Math.sin(elapsed * speed)) * 0.28 : 0;
      item.mesh.position.set(
        item.baseX + item.dirX * forwardPulse,
        item.baseY + Math.sin(elapsed * speed) * amp,
        item.baseZ + item.dirZ * forwardPulse
      );
    }
  }

  private getParticleMat(key: string, color: string, opts?: { roughness?: number; metalness?: number; emissive?: string; emissiveIntensity?: number }): THREE.MeshStandardMaterial {
    let mat = this.particleMatCache.get(key);
    if (!mat) {
      mat = makeMat(color, opts);
      this.particleMatCache.set(key, mat);
    }
    return mat;
  }

  private animateParticles(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.particlesGroup.remove(p.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.rotVel.x * dt;
      p.mesh.rotation.y += p.rotVel.y * dt;
      p.mesh.rotation.z += p.rotVel.z * dt;

      const lifeLeft = 1 - p.age / p.maxAge;
      if (lifeLeft < 0.35) {
        p.mesh.scale.setScalar(Math.max(0.01, lifeLeft / 0.35));
      }
    }
  }

  private spawnConfettiWave(origin: THREE.Vector3, count: number): void {
    const colors = ['#ff6b6b', '#ffd32a', '#58c964', '#56ccf2', '#ff9ff3', '#ffffff'];
    for (let i = 0; i < count; i++) {
      const color = colors[i % colors.length];
      const mat = this.getParticleMat(`confetti_${color}`, color, { roughness: 0.4 });
      const mesh = new THREE.Mesh(this.confettiGeo, mat);
      mesh.position.set(
        origin.x + (Math.random() - 0.5) * 2.4,
        origin.y + (Math.random() - 0.5) * 0.6,
        origin.z + (Math.random() - 0.5) * 1.6
      );
      this.particlesGroup.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 3.4,
          1.4 + Math.random() * 2.4,
          (Math.random() - 0.5) * 3.4
        ),
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10,
          (Math.random() - 0.5) * 10
        ),
        age: 0,
        maxAge: 1.4 + Math.random() * 0.8,
        gravity: 4.2,
      });
    }
  }

  private updateCamera(dt: number, elapsed: number): void {
    const desiredPos = this.tmpDesiredPos;
    const desiredLook = this.tmpDesiredLook;

    if (this.cameraMode === 'overview') {
      desiredPos.set(Math.sin(elapsed * 0.22) * 1.2, 18.6, 21.8);
      desiredLook.set(0, 0.35, 0.5);
    } else if (this.cameraMode === 'follow') {
      const rig = this.villagers[this.cameraTargetSeat];
      const p = rig ? rig.group.position : this.tmpVecC.set(0, 0, 0);
      desiredPos.set(p.x * 0.85, p.y + 7.6, p.z + 9.4);
      desiredLook.set(p.x, p.y + 0.9, p.z);
    } else if (this.cameraMode === 'dice') {
      const base = this.playerTargets[this.cameraTargetSeat] ?? this.villagers[this.cameraTargetSeat]?.group.position ?? new THREE.Vector3();
      // Eye-level hero shot directly in front of the villager & floating 3D die so ONLY the rolled front face is prominent
      desiredPos.set(base.x, base.y + 2.25, base.z + 5.75);
      desiredLook.set(base.x, base.y + 1.8, base.z);
    } else if (this.cameraMode === 'claw') {
      const bp = this.clawBooth.group.position;
      const forward = this.tmpVecA.set(0, 0, 1).applyAxisAngle(
        this.tmpUp,
        this.clawBooth.group.rotation.y
      );
      desiredPos.copy(bp).addScaledVector(forward, 5.4);
      desiredPos.y += 3.1;
      desiredLook.copy(bp);
      desiredLook.y += 1.9;
    } else if (this.cameraMode === 'shop') {
      const stall =
        (this.activeShopSpaceId !== null ? this.shopStalls.get(this.activeShopSpaceId) : undefined) ??
        this.shopStalls.values().next().value;
      if (stall) {
        const sp = this.tmpVecC;
        stall.group.getWorldPosition(sp);
        const forward = this.tmpVecA.set(0, 0, 1).applyAxisAngle(
          this.tmpUp,
          stall.group.rotation.y
        );
        const right = this.tmpVecB.set(1, 0, 0).applyAxisAngle(
          this.tmpUp,
          stall.group.rotation.y
        );
        desiredPos
          .copy(sp)
          .addScaledVector(forward, 3.95)
          .addScaledVector(right, Math.sin(elapsed * 0.65) * 0.08);
        desiredPos.y += 2.12;
        desiredLook.copy(sp);
        desiredLook.y += 1.12;
      } else {
        desiredPos.set(0, 18.6, 21.8);
        desiredLook.set(0, 0.35, 0.5);
      }
    } else {
      // podium hero shot
      desiredPos.set(Math.sin(elapsed * 0.4) * 0.65, 3.6, 9.8);
      desiredLook.set(0.25, 1.75, 2.2);
    }

    const lerpRate = this.cameraMode === 'dice' ? 6.4 : 4.6;
    const alpha = 1 - Math.exp(-lerpRate * dt);
    this.cameraPos.lerp(desiredPos, alpha);
    this.cameraLook.lerp(desiredLook, alpha);

    this.camera.position.copy(this.cameraPos);
    this.camera.lookAt(this.cameraLook);
  }
}

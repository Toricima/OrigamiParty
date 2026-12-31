import * as THREE from 'three';

let cachedPaperTex: THREE.CanvasTexture | null = null;
let cachedPaperBump: THREE.CanvasTexture | null = null;

/**
 * Generates a subtle, tileable washi-paper grain + delicate origami fold-crease texture.
 */
export function getOrigamiPaperTexture(): THREE.CanvasTexture {
  if (cachedPaperTex) return cachedPaperTex;

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#faf7f0';
    ctx.fillRect(0, 0, size, size);

    // Subtle organic washi paper fiber specks
    for (let i = 0; i < 1600; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const len = 2 + Math.random() * 6;
      const angle = Math.random() * Math.PI * 2;
      ctx.strokeStyle =
        i % 3 === 0 ? 'rgba(130, 110, 88, 0.055)' : 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(angle) * len, y + Math.sin(angle) * len);
      ctx.stroke();
    }

    // Subtle diagonal origami fold crease lines (mountain & valley highlights)
    ctx.strokeStyle = 'rgba(85, 68, 52, 0.09)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(size, size);
    ctx.moveTo(size, 0);
    ctx.lineTo(0, size);
    ctx.moveTo(size / 2, 0);
    ctx.lineTo(size / 2, size);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(2, 0);
    ctx.lineTo(size, size - 2);
    ctx.moveTo(size - 2, 0);
    ctx.lineTo(0, size - 2);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedPaperTex = tex;
  return tex;
}

export function getOrigamiBumpTexture(): THREE.CanvasTexture {
  if (cachedPaperBump) return cachedPaperBump;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 900; i++) {
      const v = 112 + Math.floor(Math.random() * 32);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(Math.random() * size, Math.random() * size, 2, 2);
    }
    ctx.strokeStyle = '#5c5c5c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(size, size);
    ctx.moveTo(size, 0);
    ctx.lineTo(0, size);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  cachedPaperBump = tex;
  return tex;
}

/**
 * Creates a crisp matte folded-cardstock material with paper grain and flat-shaded facets.
 */
export function makeOrigamiMaterial(
  color: string | number,
  opts?: {
    emissive?: string | number;
    emissiveIntensity?: number;
    transparent?: boolean;
    opacity?: number;
    side?: THREE.Side;
    roughness?: number;
    metalness?: number;
  }
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    map: getOrigamiPaperTexture(),
    bumpMap: getOrigamiBumpTexture(),
    bumpScale: 0.025,
    roughness: opts?.roughness ?? 0.92,
    metalness: opts?.metalness ?? 0.02,
    flatShading: true,
    emissive: opts?.emissive ?? 0x000000,
    emissiveIntensity: opts?.emissiveIntensity ?? 0,
    transparent: opts?.transparent ?? false,
    opacity: opts?.opacity ?? 1,
    side: opts?.side ?? THREE.FrontSide,
  });
}

const creaseMatCache = new Map<string, THREE.LineBasicMaterial>();

function getCreaseMaterial(color: number, opacity: number): THREE.LineBasicMaterial {
  const key = `${color}_${opacity}`;
  let mat = creaseMatCache.get(key);
  if (!mat) {
    mat = new THREE.LineBasicMaterial({
      color,
      transparent: opacity < 1,
      opacity,
    });
    creaseMatCache.set(key, mat);
  }
  return mat;
}

/**
 * Adds crisp paper-fold crease outlines (`EdgesGeometry`) to all eligible meshes under `root`,
 * giving low-poly geometry a tactile folded-origami silhouette.
 */
export function applyOrigamiStyle(
  root: THREE.Object3D,
  opts?: {
    creaseColor?: number;
    creaseOpacity?: number;
    thresholdAngle?: number;
    skipTextured?: boolean;
    makeMattePaper?: boolean;
  }
): void {
  const creaseColor = opts?.creaseColor ?? 0x2d2219;
  const creaseOpacity = opts?.creaseOpacity ?? 0.38;
  const threshold = opts?.thresholdAngle ?? 24;
  const skipTextured = opts?.skipTextured ?? false;
  const makeMattePaper = opts?.makeMattePaper ?? true;
  const lineMat = getCreaseMaterial(creaseColor, creaseOpacity);

  const targets: THREE.Mesh[] = [];
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh && !obj.userData.__origamiStyled) {
      targets.push(obj);
    }
  });

  for (const mesh of targets) {
    mesh.userData.__origamiStyled = true;

    const mat = mesh.material;
    if (makeMattePaper && mat instanceof THREE.MeshStandardMaterial) {
      mat.flatShading = true;
      mat.roughness = Math.max(mat.roughness, 0.86);
      mat.metalness = Math.min(mat.metalness, 0.08);
      if (!mat.map) {
        mat.map = getOrigamiPaperTexture();
        mat.bumpMap = getOrigamiBumpTexture();
        mat.bumpScale = 0.02;
      }
      mat.needsUpdate = true;
    }

    if (skipTextured && mat instanceof THREE.MeshStandardMaterial && mat.map && mat.map !== cachedPaperTex) {
      continue;
    }
    if (mat instanceof THREE.MeshBasicMaterial && mat.transparent && mat.opacity < 0.7) {
      continue;
    }

    try {
      const edges = new THREE.EdgesGeometry(mesh.geometry, threshold);
      const lines = new THREE.LineSegments(edges, lineMat);
      lines.raycast = () => {};
      mesh.add(lines);
    } catch {
      // Skip geometries unsuitable for EdgesGeometry
    }
  }
}

/**
 * Builds an animated folded Origami Paper Crane for the sky!
 */
export function createOrigamiCraneMesh(color: string): {
  group: THREE.Group;
  leftWing: THREE.Object3D;
  rightWing: THREE.Object3D;
} {
  const group = new THREE.Group();
  const mat = makeOrigamiMaterial(color, { side: THREE.DoubleSide });
  const accent = makeOrigamiMaterial('#fffaf0', { side: THREE.DoubleSide });

  // Diamond folded body
  const body = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), mat);
  body.scale.set(0.65, 0.55, 1.5);
  group.add(body);

  // Folded neck & head
  const neck = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.68, 3), accent);
  neck.position.set(0, 0.28, 0.62);
  neck.rotation.x = 0.62;
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.34, 3), mat);
  beak.position.set(0, 0.48, 0.88);
  beak.rotation.x = 1.65;

  // Folded upright tail
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.74, 3), mat);
  tail.position.set(0, 0.32, -0.65);
  tail.rotation.x = -0.58;
  group.add(neck, beak, tail);

  // Left & right flapping folded triangular wings
  const wingGeo = new THREE.BufferGeometry();
  const wingVerts = new Float32Array([
    0, 0, 0.32,
    0, 0, -0.32,
    1.15, 0.14, -0.08,
  ]);
  wingGeo.setAttribute('position', new THREE.BufferAttribute(wingVerts, 3));
  wingGeo.computeVertexNormals();

  const leftWingPivot = new THREE.Group();
  leftWingPivot.position.set(0.12, 0.08, 0);
  const leftMesh = new THREE.Mesh(wingGeo, mat);
  leftWingPivot.add(leftMesh);

  const rightWingPivot = new THREE.Group();
  rightWingPivot.position.set(-0.12, 0.08, 0);
  const rightMesh = new THREE.Mesh(wingGeo, mat);
  rightMesh.scale.x = -1;
  rightWingPivot.add(rightMesh);

  group.add(leftWingPivot, rightWingPivot);
  applyOrigamiStyle(group, { creaseColor: 0x3b2c20, creaseOpacity: 0.45, thresholdAngle: 12 });

  return { group, leftWing: leftWingPivot, rightWing: rightWingPivot };
}

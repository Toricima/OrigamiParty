import * as THREE from 'three';

const textureCache = new Map<string, THREE.CanvasTexture>();

function makeCachedTexture(
  key: string,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const existing = textureCache.get(key);
  if (existing) return existing;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    draw(ctx, width, height);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

/**
 * Rich wooden plank texture with warm grain, seams, and tiny nail pegs (for Pier, Bridge, Shop Counters).
 */
export function getWoodPlankTexture(repeatX = 2, repeatY = 2): THREE.CanvasTexture {
  return makeCachedTexture(
    `wood_${repeatX}_${repeatY}`,
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#c4834b';
      ctx.fillRect(0, 0, w, h);

      const plankCount = 4;
      const ph = h / plankCount;
      const tones = ['#c8874f', '#bc7a43', '#d09158', '#b5743e'];

      for (let i = 0; i < plankCount; i++) {
        const y = i * ph;
        ctx.fillStyle = tones[i % tones.length];
        ctx.fillRect(0, y, w, ph);

        // Soft wood grain streaks
        for (let g = 0; g < 18; g++) {
          ctx.fillStyle = g % 2 === 0 ? 'rgba(92, 52, 22, 0.09)' : 'rgba(255, 228, 190, 0.08)';
          const gy = y + 3 + Math.random() * (ph - 6);
          ctx.fillRect(0, gy, w, 1.5 + Math.random() * 2);
        }

        // Plank seam line
        ctx.fillStyle = 'rgba(66, 36, 14, 0.45)';
        ctx.fillRect(0, y + ph - 3, w, 3);
        ctx.fillStyle = 'rgba(255, 232, 200, 0.22)';
        ctx.fillRect(0, y, w, 2);

        // Cross joint & nail pegs
        const jointX = ((i * 73 + 48) % (w - 40)) + 20;
        ctx.fillStyle = 'rgba(66, 36, 14, 0.35)';
        ctx.fillRect(jointX, y, 2, ph);
        ctx.fillStyle = '#4f2c12';
        for (const nx of [jointX - 10, jointX + 10]) {
          ctx.beginPath();
          ctx.arc(nx, y + ph * 0.3, 2.5, 0, Math.PI * 2);
          ctx.arc(nx, y + ph * 0.7, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    },
    repeatX,
    repeatY
  );
}

/**
 * Cozy scalloped/tiled roof shingle texture tinted by material color.
 */
export function getRoofShingleTexture(repeatX = 3, repeatY = 3): THREE.CanvasTexture {
  return makeCachedTexture(
    `shingle_${repeatX}_${repeatY}`,
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#ece6dc';
      ctx.fillRect(0, 0, w, h);

      const rows = 8;
      const cols = 6;
      const rh = h / rows;
      const cw = w / cols;

      for (let r = 0; r < rows; r++) {
        const offsetX = (r % 2) * (cw * 0.5);
        for (let c = -1; c <= cols; c++) {
          const x = c * cw + offsetX;
          const y = r * rh;
          ctx.fillStyle = (r + c) % 2 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(40,28,22,0.08)';
          ctx.beginPath();
          ctx.moveTo(x + 2, y);
          ctx.lineTo(x + cw - 2, y);
          ctx.lineTo(x + cw - 2, y + rh * 0.65);
          ctx.lineTo(x + cw * 0.5, y + rh);
          ctx.lineTo(x + 2, y + rh * 0.65);
          ctx.closePath();
          ctx.fill();

          ctx.strokeStyle = 'rgba(38, 26, 20, 0.24)';
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }
    },
    repeatX,
    repeatY
  );
}

/**
 * Lush origami-patchwork meadow grass texture with subtle paper diamonds & tiny blades.
 */
export function getOrigamiGrassTexture(repeatX = 5, repeatY = 5): THREE.CanvasTexture {
  return makeCachedTexture(
    `grass_${repeatX}_${repeatY}`,
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#8ad679';
      ctx.fillRect(0, 0, w, h);

      // Subtle diamond paper-quilt facets
      const step = 64;
      for (let y = 0; y < h; y += step) {
        for (let x = 0; x < w; x += step) {
          ctx.fillStyle = ((x + y) / step) % 2 === 0 ? 'rgba(255,255,255,0.07)' : 'rgba(35,96,42,0.07)';
          ctx.beginPath();
          ctx.moveTo(x + step / 2, y);
          ctx.lineTo(x + step, y + step / 2);
          ctx.lineTo(x + step / 2, y + step);
          ctx.lineTo(x, y + step / 2);
          ctx.closePath();
          ctx.fill();

          ctx.strokeStyle = 'rgba(42, 92, 46, 0.08)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
      }

      // Cozy grass tufts
      ctx.strokeStyle = 'rgba(48, 122, 54, 0.28)';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      for (let i = 0; i < 42; i++) {
        const gx = Math.random() * w;
        const gy = Math.random() * h;
        ctx.beginPath();
        ctx.moveTo(gx, gy);
        ctx.lineTo(gx - 3, gy - 7);
        ctx.moveTo(gx, gy);
        ctx.lineTo(gx + 3, gy - 6);
        ctx.stroke();
      }
    },
    repeatX,
    repeatY
  );
}

/**
 * Warm coastal paper-sand texture with gentle wave ripples and tiny speckles.
 */
export function getSandTexture(repeatX = 3, repeatY = 3): THREE.CanvasTexture {
  return makeCachedTexture(
    `sand_${repeatX}_${repeatY}`,
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#f4dfb0';
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = 'rgba(186, 146, 84, 0.2)';
      ctx.lineWidth = 3;
      for (let y = 16; y < h; y += 32) {
        ctx.beginPath();
        for (let x = 0; x <= w; x += 16) {
          const wy = y + Math.sin((x / w) * Math.PI * 2) * 5;
          if (x === 0) ctx.moveTo(x, wy);
          else ctx.lineTo(x, wy);
        }
        ctx.stroke();
      }

      for (let i = 0; i < 240; i++) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(155, 118, 68, 0.16)' : 'rgba(255, 250, 232, 0.32)';
        ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
      }
    },
    repeatX,
    repeatY
  );
}

/**
 * Warm timber-framed cottage plaster wall texture (grayscale-tinted so material color shines through).
 */
export function getPlasterWallTexture(): THREE.CanvasTexture {
  return makeCachedTexture(
    'plaster_wall',
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#f7f3eb';
      ctx.fillRect(0, 0, w, h);

      // Subtle paper fiber grain
      for (let i = 0; i < 500; i++) {
        ctx.fillStyle = i % 2 === 0 ? 'rgba(120, 96, 72, 0.06)' : 'rgba(255,255,255,0.16)';
        ctx.fillRect(Math.random() * w, Math.random() * h, 3, 2);
      }

      // Cozy timber half-framing trim
      ctx.fillStyle = 'rgba(120, 76, 38, 0.22)';
      ctx.fillRect(0, 0, w, 12);
      ctx.fillRect(0, h - 14, w, 14);
      ctx.fillRect(0, 0, 12, h);
      ctx.fillRect(w - 12, 0, 12, h);
    },
    1,
    1
  );
}

/**
 * Painted twilight New Year's Eve sky dome gradient (royal indigo -> festive violet -> warm golden horizon).
 */
export function getNewYearSkyDomeTexture(): THREE.CanvasTexture {
  return makeCachedTexture(
    'nye_sky_dome',
    512,
    512,
    (ctx, w, h) => {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0.0, '#0f1838');
      grad.addColorStop(0.32, '#1c2b5e');
      grad.addColorStop(0.56, '#383b7a');
      grad.addColorStop(0.72, '#694b8a');
      grad.addColorStop(0.84, '#b86b77');
      grad.addColorStop(0.94, '#e9a46b');
      grad.addColorStop(1.0, '#2a4f7c');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Soft twinkling starlight band in upper hemisphere
      for (let i = 0; i < 180; i++) {
        const sx = Math.random() * w;
        const sy = Math.random() * h * 0.58;
        const r = 0.8 + Math.random() * 1.8;
        ctx.fillStyle = i % 5 === 0 ? 'rgba(255, 232, 138, 0.9)' : 'rgba(255, 255, 255, 0.78)';
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    1,
    1
  );
}

/**
 * Soft circular ground contact-shadow decal texture so every building, tree, and prop sits grounded.
 */
export function getContactShadowTexture(): THREE.CanvasTexture {
  return makeCachedTexture(
    'contact_shadow',
    128,
    128,
    (ctx, w, h) => {
      const grad = ctx.createRadialGradient(w / 2, h / 2, 6, w / 2, h / 2, w / 2);
      grad.addColorStop(0, 'rgba(22, 18, 28, 0.42)');
      grad.addColorStop(0.55, 'rgba(22, 18, 28, 0.2)');
      grad.addColorStop(1, 'rgba(22, 18, 28, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    },
    1,
    1
  );
}

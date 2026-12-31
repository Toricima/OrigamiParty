import type { BoardSpace, SpaceType } from './types';

/**
 * Bureaucrat Bay — 30-space evenly spaced low-poly 3D island board.
 *
 * Outer Main Loop (0..23): 24 spaces evenly placed around a smooth ellipse
 * (rx = 9.8, rz = 9.3 -> ~2.50 units between every consecutive tile).
 *
 * Fork 1 at Space 5 -> Permit Bridge Shortcut (24..27 -> rejoins 12):
 *   Even ~3.0 unit steps diagonally across the scenic wooden bridge.
 *
 * Fork 2 at Space 16 -> Creek Side Alley (28..29 -> rejoins 20):
 *   Even ~3.3 unit steps along the inner western meadow.
 */
const OUTER_RING_SPEC: ReadonlyArray<{ type: SpaceType; label?: string; extraNext?: number[] }> = [
  { type: 'start', label: 'Town Pier' }, // 0  (0.00, +9.30)
  { type: 'blue' },                      // 1
  { type: 'blue' },                      // 2
  { type: 'shop', label: 'Permit Shop' },// 3
  { type: 'event' },                     // 4
  { type: 'blue', label: 'Bridge Fork', extraNext: [24] }, // 5
  { type: 'red' },                       // 6  (+9.80, 0.00)
  { type: 'blue' },                      // 7
  { type: 'claw_pad', label: 'Orchard Pad' }, // 8
  { type: 'event' },                     // 9
  { type: 'blue' },                      // 10
  { type: 'red' },                       // 11
  { type: 'event', label: 'Town Hall North' }, // 12 (0.00, -9.30)
  { type: 'blue' },                      // 13
  { type: 'claw_pad', label: 'Cottage Pad' }, // 14
  { type: 'red' },                       // 15
  { type: 'blue', label: 'Creek Fork', extraNext: [28] }, // 16
  { type: 'shop', label: 'West Stall' }, // 17
  { type: 'event' },                     // 18 (-9.80, 0.00)
  { type: 'blue' },                      // 19
  { type: 'claw_pad', label: 'Harbor Pad' }, // 20
  { type: 'red' },                       // 21
  { type: 'blue' },                      // 22
  { type: 'event' },                     // 23
];

function buildOuterRing(): BoardSpace[] {
  const rx = 9.8;
  const rz = 9.3;
  return OUTER_RING_SPEC.map((spec, i) => {
    const theta = Math.PI / 2 - (i / 24) * Math.PI * 2;
    const x = Number((Math.cos(theta) * rx).toFixed(2));
    const z = Number((Math.sin(theta) * rz).toFixed(2));
    const mainNext = (i + 1) % 24;
    return {
      id: i,
      type: spec.type,
      x,
      y: 0.25,
      z,
      next: spec.extraNext ? [mainNext, ...spec.extraNext] : [mainNext],
      ...(spec.label ? { label: spec.label } : {}),
    };
  });
}

const SHORTCUT_SPACES: readonly BoardSpace[] = [
  // Permit Bridge Shortcut: 5 (9.47, 2.41) -> 24 -> 25 -> 26 -> 27 -> 12 (0, -9.3)
  { id: 24, type: 'red', x: 6.9, y: 0.35, z: 0.4, next: [25], isShortcut: true },
  { id: 25, type: 'event', x: 4.5, y: 0.5, z: -1.7, next: [26], isShortcut: true, label: 'Permit Bridge' },
  { id: 26, type: 'claw_pad', x: 2.3, y: 0.35, z: -4.0, next: [27], isShortcut: true, label: 'Bridge Plaza' },
  { id: 27, type: 'event', x: 0.6, y: 0.3, z: -6.5, next: [12], isShortcut: true },

  // Creek Side Alley: 16 (-8.49, -4.65) -> 28 -> 29 -> 20 (-8.49, 4.65)
  { id: 28, type: 'event', x: -6.9, y: 0.25, z: -1.65, next: [29], isShortcut: true },
  { id: 29, type: 'red', x: -6.9, y: 0.25, z: 1.65, next: [20], isShortcut: true },
];

export const BUREAUCRAT_BAY_SPACES: readonly BoardSpace[] = [
  ...buildOuterRing(),
  ...SHORTCUT_SPACES,
];

export const BOARD_SPACES = BUREAUCRAT_BAY_SPACES;

export const SPACE_MAP: ReadonlyMap<number, BoardSpace> = new Map(
  BUREAUCRAT_BAY_SPACES.map((s) => [s.id, s])
);

export const CLAW_BOOTH_PADS: readonly number[] = [8, 14, 20, 26];
export const LEGENDARY_VAULT_PADS: readonly number[] = [12, 25];

export function getSpace(id: number): BoardSpace {
  const space = SPACE_MAP.get(id);
  if (!space) {
    throw new Error(`Invalid board space id: ${id}`);
  }
  return space;
}

export function shortestBoardDistance(fromId: number, targetId: number): number {
  if (fromId === targetId) return 0;
  const visited = new Set<number>([fromId]);
  const queue: Array<{ id: number; dist: number }> = [{ id: fromId, dist: 0 }];

  while (queue.length > 0) {
    const curr = queue.shift()!;
    const space = getSpace(curr.id);
    for (const nextId of space.next) {
      if (nextId === targetId) return curr.dist + 1;
      if (!visited.has(nextId)) {
        visited.add(nextId);
        queue.push({ id: nextId, dist: curr.dist + 1 });
      }
    }
  }
  return Number.POSITIVE_INFINITY;
}

export function pickNextClawPad(currentPad: number, rng: () => number = Math.random): number {
  const candidates = CLAW_BOOTH_PADS.filter((id) => id !== currentPad);
  const idx = Math.floor(rng() * candidates.length) % candidates.length;
  return candidates[idx];
}

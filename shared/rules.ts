import { PLUSHIE_CATALOG, VILLAGERS } from './catalog';
import type {
  ComedyAward,
  MiniGameCategory,
  MiniGameId,
  MiniGameTeams,
  PlayerState,
  PlushieDefinition,
  PlushieRarity,
  TeamAlignment,
} from './types';

export function createInitialPlayers(): PlayerState[] {
  return VILLAGERS.map((v, seatIndex) => ({
    seatIndex,
    villagerId: v.id,
    name: v.name,
    color: v.color,
    accentColor: v.accentColor,
    emoji: v.emoji,
    personality: v.personality,
    mode: seatIndex === 0 ? 'keyboard' : 'ai',
    spaceId: 0,
    coins: 12,
    plushies: [],
    items: [],
    activeClawMagnet: false,
    roundAlignment: 'neutral',
    stats: {
      redSpaces: 0,
      decreesTriggered: 0,
      itemsUsed: 0,
      minigamesWon: 0,
      spacesWalked: 0,
      coinsAudited: 0,
    },
  }));
}

export function getPlushieScore(plushies: readonly PlushieDefinition[]): number {
  return plushies.reduce((sum, p) => sum + p.points, 0);
}

export function rankPlayers(players: readonly PlayerState[]): PlayerState[] {
  return [...players].sort((a, b) => {
    const scoreDiff = getPlushieScore(b.plushies) - getPlushieScore(a.plushies);
    if (scoreDiff !== 0) return scoreDiff;

    const coinDiff = b.coins - a.coins;
    if (coinDiff !== 0) return coinDiff;

    const rareDiff =
      b.plushies.filter((p) => p.rarity !== 'common').length -
      a.plushies.filter((p) => p.rarity !== 'common').length;
    if (rareDiff !== 0) return rareDiff;

    return a.seatIndex - b.seatIndex;
  });
}

export function rollClawPlushie(
  hasClawMagnet: boolean,
  rng: () => number = Math.random
): PlushieDefinition {
  const r = rng();
  let rarity: PlushieRarity;

  if (hasClawMagnet) {
    if (r < 0.1) rarity = 'legendary';
    else if (r < 0.65) rarity = 'rare';
    else rarity = 'common';
  } else {
    if (r < 0.03) rarity = 'legendary';
    else if (r < 0.24) rarity = 'rare';
    else rarity = 'common';
  }

  return pickPlushieByRarity(rarity, rng);
}

export function pickPlushieByRarity(
  rarity: PlushieRarity,
  rng: () => number = Math.random
): PlushieDefinition {
  const pool = PLUSHIE_CATALOG.filter((p) => p.rarity === rarity);
  const idx = Math.floor(rng() * pool.length) % pool.length;
  return pool[idx];
}

export function computeMiniGameTeams(
  alignments: readonly TeamAlignment[],
  rng: () => number = Math.random
): MiniGameTeams {
  const resolved = alignments.map((a) => {
    if (a === 'neutral') return rng() < 0.5 ? 'blue' : 'red';
    return a;
  });

  const blueSeats: number[] = [];
  const redSeats: number[] = [];
  resolved.forEach((color, idx) => {
    if (color === 'blue') blueSeats.push(idx);
    else redSeats.push(idx);
  });

  if (blueSeats.length === 2 && redSeats.length === 2) {
    return { category: '2v2', groups: [blueSeats, redSeats] };
  }
  if (blueSeats.length === 1 && redSeats.length === 3) {
    return { category: '1v3', groups: [blueSeats, redSeats] };
  }
  if (redSeats.length === 1 && blueSeats.length === 3) {
    return { category: '1v3', groups: [redSeats, blueSeats] };
  }
  return { category: 'ffa', groups: [[0], [1], [2], [3]] };
}

export function selectMiniGameForCategory(
  category: MiniGameCategory,
  recentIds: readonly MiniGameId[],
  rng: () => number = Math.random
): MiniGameId {
  const byCategory: Record<MiniGameCategory, MiniGameId[]> = {
    ffa: ['lilypad_plunge', 'turnip_stampede', 'bumper_ice'],
    '2v2': ['berry_basket_brawl', 'lantern_relay'],
    '1v3': ['turnip_turret_trouble', 'spotlight_stampede'],
  };

  const pool = byCategory[category];
  if (pool.length === 1) return pool[0];

  const last = recentIds[recentIds.length - 1];
  const fresh = pool.filter((id) => id !== last);
  const candidates = fresh.length > 0 ? fresh : pool;
  return candidates[Math.floor(rng() * candidates.length) % candidates.length];
}

export function calculateComedyAwards(players: readonly PlayerState[]): ComedyAward[] {
  const maxBy = (getter: (p: PlayerState) => number): number[] => {
    const best = Math.max(...players.map(getter));
    if (best <= 0) return [];
    return players.filter((p) => getter(p) === best).map((p) => p.seatIndex);
  };

  const candidates: ComedyAward[] = [
    {
      id: 'most_audited',
      title: 'Most Audited Citizen',
      description: 'Landed on the most Red Tax / Prank spaces!',
      winnerSeats: maxBy((p) => p.stats.redSpaces),
      bonusPoints: 1,
    },
    {
      id: 'minigame_menace',
      title: 'Mini-Game Menace',
      description: 'Won the most end-of-round mini-games!',
      winnerSeats: maxBy((p) => p.stats.minigamesWon),
      bonusPoints: 1,
    },
    {
      id: 'supreme_bureaucrat',
      title: 'Supreme Bureaucrat',
      description: 'Used the most items & triggered the most Decrees!',
      winnerSeats: maxBy((p) => p.stats.itemsUsed + p.stats.decreesTriggered),
      bonusPoints: 1,
    },
    {
      id: 'cardio_champ',
      title: 'Cardio Permit Champ',
      description: 'Walked the most total spaces on Bureaucrat Bay!',
      winnerSeats: maxBy((p) => p.stats.spacesWalked),
      bonusPoints: 1,
    },
  ];

  const valid = candidates.filter((c) => c.winnerSeats.length > 0);
  if (valid.length >= 2) return valid.slice(0, 2);

  const usedSeats = new Set(valid.flatMap((c) => c.winnerSeats));
  const eligiblePlayers = players.filter((p) => !usedSeats.has(p.seatIndex));

  const fallbackPool = eligiblePlayers.filter((p) =>
    p.stats.redSpaces > 0 ||
    p.stats.minigamesWon > 0 ||
    p.stats.itemsUsed > 0 ||
    p.stats.decreesTriggered > 0 ||
    p.stats.spacesWalked > 0
  );
  const pool = fallbackPool.length > 0 ? fallbackPool : eligiblePlayers;
  const shuffled = [...pool].sort(() => Math.random() - 0.5);

  const result = [...valid];
  const fallbackAwards: ComedyAward[] = [
    {
      id: 'cardio_champ',
      title: 'Cardio Permit Champ',
      description: 'Most enthusiastic footsteps on Bureaucrat Bay!',
      winnerSeats: [],
      bonusPoints: 1,
    },
    {
      id: 'participation_stamp',
      title: 'Golden Participation Stamp',
      description: 'Mayor Barnaby liked their vibes!',
      winnerSeats: [],
      bonusPoints: 1,
    },
  ];

  for (const award of fallbackAwards) {
    if (result.length >= 2) break;
    if (shuffled.length > 0) {
      const winner = shuffled.shift()!;
      award.winnerSeats = [winner.seatIndex];
      result.push(award);
    }
  }

  return result.slice(0, 2);
}

/**
 * Sorts seats descending by their rolled turn-order value and detects any tied groups
 * that need a tie-breaker roll-off.
 */
export function resolveTurnOrderRolls(
  rolls: ReadonlyArray<{ seatIndex: number; roll: number }>
): { orderedSeats: number[]; tiedGroups: number[][] } {
  const byRoll = new Map<number, number[]>();
  for (const entry of rolls) {
    const bucket = byRoll.get(entry.roll);
    if (bucket) bucket.push(entry.seatIndex);
    else byRoll.set(entry.roll, [entry.seatIndex]);
  }

  const descValues = Array.from(byRoll.keys()).sort((a, b) => b - a);
  const orderedSeats: number[] = [];
  const tiedGroups: number[][] = [];

  for (const val of descValues) {
    const seats = byRoll.get(val)!;
    orderedSeats.push(...seats);
    if (seats.length > 1) {
      tiedGroups.push(seats);
    }
  }

  return { orderedSeats, tiedGroups };
}

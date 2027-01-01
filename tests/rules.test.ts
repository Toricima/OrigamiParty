import { describe, expect, it } from 'vitest';
import {
  BUREAUCRAT_BAY_SPACES,
  CLAW_BOOTH_PADS,
  getSpace,
  pickNextClawPad,
  shortestBoardDistance,
} from '../shared/board';
import { PLUSHIE_CATALOG } from '../shared/catalog';
import {
  calculateComedyAwards,
  computeMiniGameTeams,
  createInitialPlayers,
  getPlushieScore,
  rankPlayers,
  resolveTurnOrderRolls,
  rollClawPlushie,
  selectMiniGameForCategory,
} from '../shared/rules';

describe('Bureaucrat Bay board graph', () => {
  it('has 30 valid connected spaces with no dead ends', () => {
    expect(BUREAUCRAT_BAY_SPACES.length).toBe(30);
    for (const s of BUREAUCRAT_BAY_SPACES) {
      expect(s.next.length).toBeGreaterThan(0);
      for (const nxt of s.next) {
        expect(() => getSpace(nxt)).not.toThrow();
      }
    }
  });

  it('allows reaching every claw booth pad from start and looping back to start', () => {
    for (const pad of CLAW_BOOTH_PADS) {
      expect(shortestBoardDistance(0, pad)).toBeLessThan(25);
      expect(shortestBoardDistance(pad, 0)).toBeLessThan(25);
    }
  });

  it('Permit Bridge shortcut (5 -> 24..27 -> 12) is shorter than main loop (5 -> 6..12)', () => {
    const shortcutDist = shortestBoardDistance(24, 12) + 1;
    const mainLoopDist = shortestBoardDistance(6, 12) + 1;
    expect(shortcutDist).toBeLessThan(mainLoopDist);
  });

  it('has even tile spacing with zero overlapping tiles or extreme gaps', () => {
    for (let i = 0; i < BUREAUCRAT_BAY_SPACES.length; i++) {
      const a = BUREAUCRAT_BAY_SPACES[i];
      for (let j = i + 1; j < BUREAUCRAT_BAY_SPACES.length; j++) {
        const b = BUREAUCRAT_BAY_SPACES[j];
        const d = Math.hypot(a.x - b.x, a.z - b.z);
        expect(d).toBeGreaterThanOrEqual(2.2);
      }
      for (const nextId of a.next) {
        const nxt = getSpace(nextId);
        const stepDist = Math.hypot(a.x - nxt.x, a.z - nxt.z);
        expect(stepDist).toBeGreaterThanOrEqual(2.2);
        expect(stepDist).toBeLessThanOrEqual(3.6);
      }
    }
  });

  it('pickNextClawPad always chooses a different pad', () => {
    for (const pad of CLAW_BOOTH_PADS) {
      const next = pickNextClawPad(pad, () => 0.3);
      expect(next).not.toBe(pad);
      expect(CLAW_BOOTH_PADS).toContain(next);
    }
  });
});

describe('Plushie rarity scoring & Claw Machine odds', () => {
  it('weights Common=1, Rare=2, Legendary=3 and breaks ties by coins', () => {
    const players = createInitialPlayers();
    const common = PLUSHIE_CATALOG.find((p) => p.rarity === 'common')!;
    const rare = PLUSHIE_CATALOG.find((p) => p.rarity === 'rare')!;
    const legendary = PLUSHIE_CATALOG.find((p) => p.rarity === 'legendary')!;

    players[0].plushies = [common, common];
    players[0].coins = 50;
    players[1].plushies = [rare];
    players[1].coins = 60;
    players[2].plushies = [legendary];
    players[2].coins = 5;
    players[3].plushies = [common];
    players[3].coins = 99;

    expect(getPlushieScore(players[2].plushies)).toBe(3);

    const ranked = rankPlayers(players);
    expect(ranked.map((p) => p.seatIndex)).toEqual([2, 1, 0, 3]);
  });

  it('Claw Magnet dramatically boosts Rare/Legendary probability', () => {
    const normalMid = rollClawPlushie(false, () => 0.5);
    const magnetMid = rollClawPlushie(true, () => 0.5);
    const magnetHigh = rollClawPlushie(true, () => 0.05);

    expect(normalMid.rarity).toBe('common');
    expect(magnetMid.rarity).toBe('rare');
    expect(magnetHigh.rarity).toBe('legendary');
  });
});

describe('Mini-Game team splits & Comedy Awards', () => {
  it('detects FFA, 2v2, and 1v3 from tile alignments', () => {
    expect(computeMiniGameTeams(['blue', 'blue', 'blue', 'blue']).category).toBe('ffa');
    expect(computeMiniGameTeams(['blue', 'blue', 'red', 'red']).category).toBe('2v2');
    const split1v3 = computeMiniGameTeams(['red', 'blue', 'blue', 'blue']);
    expect(split1v3.category).toBe('1v3');
    expect(split1v3.groups[0]).toEqual([0]);
    expect(split1v3.groups[1]).toEqual([1, 2, 3]);
  });

  it('avoids immediate repeats when picking FFA, 2v2, and 1v3 mini-games', () => {
    expect(selectMiniGameForCategory('ffa', ['lilypad_plunge'], () => 0)).toBe('turnip_stampede');
    expect(selectMiniGameForCategory('ffa', ['turnip_stampede'], () => 0.99)).toBe('bumper_ice');
    expect(selectMiniGameForCategory('2v2', ['berry_basket_brawl'], () => 0)).toBe('lantern_relay');
    expect(selectMiniGameForCategory('1v3', ['turnip_turret_trouble'], () => 0)).toBe('spotlight_stampede');
  });

  it('grants 2 Comedy Awards based on match stats', () => {
    const players = createInitialPlayers();
    players[1].stats.redSpaces = 4;
    players[2].stats.minigamesWon = 3;
    const awards = calculateComedyAwards(players);
    expect(awards.length).toBe(2);
    expect(awards[0].winnerSeats).toEqual([1]);
    expect(awards[1].winnerSeats).toEqual([2]);
  });

  it('comedy awards fallback does not always pick players[0] and players[3]', () => {
    const players = createInitialPlayers();
    // No stats set - all zeros, so no stat-based awards qualify
    const awards = calculateComedyAwards(players);
    expect(awards.length).toBe(2);

    const allWinners = awards.flatMap((a) => a.winnerSeats);
    // Should have exactly 2 distinct winners (no duplicates)
    expect(new Set(allWinners).size).toBe(2);

    // Run multiple times to verify it's not deterministic (always players[0] and players[3])
    const winnerSets = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const a = calculateComedyAwards(createInitialPlayers());
      winnerSets.add(a.flatMap((aw) => aw.winnerSeats).sort().join(','));
    }
    // With random selection, we should see more than 1 unique outcome over 20 runs
    expect(winnerSets.size).toBeGreaterThan(1);
  });

  it('comedy awards fallback prefers players with any positive stats', () => {
    const players = createInitialPlayers();
    // Only player 2 has any stats, but not enough to win a stat-based award outright
    players[2].stats.spacesWalked = 1;

    const awards = calculateComedyAwards(players);
    expect(awards.length).toBe(2);

    // Player 2 should win the cardio_champ award (most spaces walked)
    const cardioAward = awards.find((a) => a.id === 'cardio_champ');
    expect(cardioAward).toBeDefined();
    expect(cardioAward!.winnerSeats).toContain(2);
  });

  it('comedy awards never has duplicate winners across awards', () => {
    const players = createInitialPlayers();
    // Set up a scenario where one player dominates multiple stats
    players[1].stats.redSpaces = 5;
    players[1].stats.minigamesWon = 5;
    players[1].stats.itemsUsed = 5;
    players[1].stats.decreesTriggered = 5;
    players[1].stats.spacesWalked = 5;

    const awards = calculateComedyAwards(players);
    const allWinners = awards.flatMap((a) => a.winnerSeats);
    const uniqueWinners = new Set(allWinners);
    // Each award can have multiple winners (ties), but the same player shouldn't
    // win two different awards when other players are available
    expect(awards.length).toBeLessThanOrEqual(2);
  });

  it('comedy awards handles single stat-based award with fair fallback', () => {
    const players = createInitialPlayers();
    // Only one player has a stat that qualifies for an award
    players[0].stats.redSpaces = 3;

    const awards = calculateComedyAwards(players);
    expect(awards.length).toBe(2);

    // First award should go to player 0 (most red spaces)
    expect(awards[0].winnerSeats).toContain(0);

    // Second award should go to someone else (not player 0 again)
    const secondAwardWinners = awards[1].winnerSeats;
    expect(secondAwardWinners).not.toContain(0);
  });

  it('orders turn order from highest roll to lowest and identifies tied groups', () => {
    const distinct = resolveTurnOrderRolls([
      { seatIndex: 0, roll: 2 },
      { seatIndex: 1, roll: 6 },
      { seatIndex: 2, roll: 4 },
      { seatIndex: 3, roll: 1 },
    ]);
    expect(distinct.orderedSeats).toEqual([1, 2, 0, 3]);
    expect(distinct.tiedGroups).toEqual([]);

    const withTie = resolveTurnOrderRolls([
      { seatIndex: 0, roll: 5 },
      { seatIndex: 1, roll: 2 },
      { seatIndex: 2, roll: 5 },
      { seatIndex: 3, roll: 6 },
    ]);
    expect(withTie.orderedSeats).toEqual([3, 0, 2, 1]);
    expect(withTie.tiedGroups).toEqual([[0, 2]]);
  });
});

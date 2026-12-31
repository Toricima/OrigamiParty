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

  it('avoids immediate repeats when picking FFA mini-games', () => {
    const next = selectMiniGameForCategory('ffa', ['lilypad_plunge'], () => 0);
    expect(next).toBe('turnip_stampede');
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

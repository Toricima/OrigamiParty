import { describe, expect, it } from 'vitest';
import {
  getClawCost,
  getUsableItems,
  isValidRoomStatePayload,
  isValidSeatSummary,
} from '../shared/validation';
import type { SeatSummary } from '../shared/protocol';
import type { BoardItemId } from '../shared/types';

function makeValidSeat(overrides: Partial<SeatSummary> = {}): SeatSummary {
  return {
    seatIndex: 0,
    villagerId: 'frog',
    name: 'Pip',
    color: '#58c964',
    emoji: '🐸',
    mode: 'keyboard',
    coins: 12,
    plushiePoints: 0,
    plushieCount: 0,
    isActiveTurn: false,
    ...overrides,
  };
}

function makeValidPayload(overrides: Record<string, unknown> = {}) {
  return {
    seats: [0, 1, 2, 3].map((i) => makeValidSeat({ seatIndex: i })),
    phase: 'lobby',
    turn: 1,
    maxTurns: 10,
    activeSeat: 0,
    ...overrides,
  };
}

describe('isValidSeatSummary', () => {
  it('accepts a valid seat summary', () => {
    expect(isValidSeatSummary(makeValidSeat())).toBe(true);
  });

  it('rejects null and non-objects', () => {
    expect(isValidSeatSummary(null)).toBe(false);
    expect(isValidSeatSummary(undefined)).toBe(false);
    expect(isValidSeatSummary('string')).toBe(false);
    expect(isValidSeatSummary(42)).toBe(false);
  });

  it('rejects seats with invalid seatIndex', () => {
    expect(isValidSeatSummary(makeValidSeat({ seatIndex: -1 }))).toBe(false);
    expect(isValidSeatSummary(makeValidSeat({ seatIndex: 4 }))).toBe(false);
    expect(isValidSeatSummary(makeValidSeat({ seatIndex: 1.5 }))).toBe(false);
  });

  it('rejects seats with missing required fields', () => {
    const seat = makeValidSeat() as unknown as Record<string, unknown>;
    delete seat.name;
    expect(isValidSeatSummary(seat)).toBe(false);
  });

  it('rejects seats with wrong field types', () => {
    expect(isValidSeatSummary(makeValidSeat({ coins: '12' as unknown as number }))).toBe(false);
    expect(isValidSeatSummary(makeValidSeat({ isActiveTurn: 'yes' as unknown as boolean }))).toBe(false);
  });
});

describe('isValidRoomStatePayload', () => {
  it('accepts a valid room state payload', () => {
    expect(isValidRoomStatePayload(makeValidPayload())).toBe(true);
  });

  it('rejects null and non-objects', () => {
    expect(isValidRoomStatePayload(null)).toBe(false);
    expect(isValidRoomStatePayload(undefined)).toBe(false);
    expect(isValidRoomStatePayload('string')).toBe(false);
  });

  it('rejects payloads with wrong number of seats', () => {
    expect(isValidRoomStatePayload(makeValidPayload({ seats: [] }))).toBe(false);
    expect(isValidRoomStatePayload(makeValidPayload({ seats: [makeValidSeat()] }))).toBe(false);
    expect(
      isValidRoomStatePayload(makeValidPayload({ seats: [0, 1, 2, 3, 4].map((i) => makeValidSeat({ seatIndex: i })) }))
    ).toBe(false);
  });

  it('rejects payloads with invalid seat entries', () => {
    const payload = makeValidPayload();
    payload.seats[2] = { invalid: true } as unknown as SeatSummary;
    expect(isValidRoomStatePayload(payload)).toBe(false);
  });

  it('rejects payloads with invalid phase', () => {
    expect(isValidRoomStatePayload(makeValidPayload({ phase: '' }))).toBe(false);
    expect(isValidRoomStatePayload(makeValidPayload({ phase: 123 }))).toBe(false);
  });

  it('rejects payloads with invalid turn numbers', () => {
    expect(isValidRoomStatePayload(makeValidPayload({ turn: 0 }))).toBe(false);
    expect(isValidRoomStatePayload(makeValidPayload({ turn: -1 }))).toBe(false);
    expect(isValidRoomStatePayload(makeValidPayload({ turn: 1.5 }))).toBe(false);
    expect(isValidRoomStatePayload(makeValidPayload({ turn: '1' }))).toBe(false);
  });

  it('rejects payloads with invalid maxTurns', () => {
    expect(isValidRoomStatePayload(makeValidPayload({ maxTurns: 0 }))).toBe(false);
    expect(isValidRoomStatePayload(makeValidPayload({ maxTurns: -5 }))).toBe(false);
  });

  it('rejects payloads with invalid activeSeat', () => {
    expect(isValidRoomStatePayload(makeValidPayload({ activeSeat: -1 }))).toBe(false);
    expect(isValidRoomStatePayload(makeValidPayload({ activeSeat: 4 }))).toBe(false);
    expect(isValidRoomStatePayload(makeValidPayload({ activeSeat: 1.5 }))).toBe(false);
  });
});

describe('getUsableItems', () => {
  it('returns all items when diceCount is 1', () => {
    const items: BoardItemId[] = ['double_dice', 'claw_magnet', 'tax_audit'];
    expect(getUsableItems(items, 1)).toEqual(['double_dice', 'claw_magnet', 'tax_audit']);
  });

  it('filters out double_dice when diceCount is 2', () => {
    const items: BoardItemId[] = ['double_dice', 'claw_magnet', 'tax_audit'];
    expect(getUsableItems(items, 2)).toEqual(['claw_magnet', 'tax_audit']);
  });

  it('returns empty array when only double_dice remains and diceCount is 2', () => {
    const items: BoardItemId[] = ['double_dice'];
    expect(getUsableItems(items, 2)).toEqual([]);
  });

  it('does not mutate the input array', () => {
    const items: BoardItemId[] = ['double_dice', 'claw_magnet'];
    getUsableItems(items, 2);
    expect(items).toEqual(['double_dice', 'claw_magnet']);
  });

  it('handles empty inventory', () => {
    expect(getUsableItems([], 1)).toEqual([]);
    expect(getUsableItems([], 2)).toEqual([]);
  });
});

describe('getClawCost', () => {
  it('returns base cost when flash sale is inactive', () => {
    expect(getClawCost(false, 20, 10)).toBe(20);
  });

  it('returns flash sale cost when flash sale is active', () => {
    expect(getClawCost(true, 20, 10)).toBe(10);
  });

  it('works with different cost values', () => {
    expect(getClawCost(false, 30, 15)).toBe(30);
    expect(getClawCost(true, 30, 15)).toBe(15);
  });
});

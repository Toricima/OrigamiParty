import type { SeatSummary } from './protocol';
import type { BoardItemId } from './types';

export interface RoomStatePayload {
  seats: SeatSummary[];
  phase: string;
  turn: number;
  maxTurns: number;
  activeSeat: number;
}

export function isValidSeatSummary(s: unknown): s is SeatSummary {
  if (typeof s !== 'object' || s === null) return false;
  const seat = s as Record<string, unknown>;
  return (
    typeof seat.seatIndex === 'number' &&
    Number.isInteger(seat.seatIndex) &&
    seat.seatIndex >= 0 &&
    seat.seatIndex <= 3 &&
    typeof seat.villagerId === 'string' &&
    typeof seat.name === 'string' &&
    typeof seat.color === 'string' &&
    typeof seat.emoji === 'string' &&
    typeof seat.mode === 'string' &&
    typeof seat.coins === 'number' &&
    typeof seat.plushiePoints === 'number' &&
    typeof seat.plushieCount === 'number' &&
    typeof seat.isActiveTurn === 'boolean'
  );
}

export function isValidRoomStatePayload(msg: unknown): msg is RoomStatePayload {
  if (typeof msg !== 'object' || msg === null) return false;
  const payload = msg as Record<string, unknown>;

  if (!Array.isArray(payload.seats) || payload.seats.length !== 4) return false;
  if (!payload.seats.every(isValidSeatSummary)) return false;
  if (typeof payload.phase !== 'string' || payload.phase.length === 0) return false;
  if (typeof payload.turn !== 'number' || !Number.isInteger(payload.turn) || payload.turn < 1) return false;
  if (typeof payload.maxTurns !== 'number' || !Number.isInteger(payload.maxTurns) || payload.maxTurns < 1) return false;
  if (typeof payload.activeSeat !== 'number' || !Number.isInteger(payload.activeSeat)) return false;
  if (payload.activeSeat < 0 || payload.activeSeat > 3) return false;

  return true;
}

export function getUsableItems(items: readonly BoardItemId[], diceCount: number): BoardItemId[] {
  if (diceCount === 2) {
    return items.filter((id) => id !== 'double_dice');
  }
  return [...items];
}

export function getClawCost(flashSaleActive: boolean, baseCost: number, flashSaleCost: number): number {
  return flashSaleActive ? flashSaleCost : baseCost;
}

import type { VillagerId } from './types';

export interface ControllerState {
  dx: number;
  dy: number;
  a: boolean;
  b: boolean;
  x: boolean;
  y: boolean;
}

export const EMPTY_INPUT: Readonly<ControllerState> = Object.freeze({
  dx: 0,
  dy: 0,
  a: false,
  b: false,
  x: false,
  y: false,
});

export type SeatControlMode = 'ai' | 'phone' | 'gamepad' | 'keyboard';

export interface SeatSummary {
  seatIndex: number;
  villagerId: VillagerId;
  name: string;
  color: string;
  emoji: string;
  mode: SeatControlMode;
  connectedName?: string;
  coins: number;
  plushiePoints: number;
  plushieCount: number;
  isActiveTurn: boolean;
}

export type HapticPattern = 'tap' | 'turn' | 'win' | 'bonk';

export type ClientToServerMessage =
  | { type: 'tv_register' }
  | {
      type: 'tv_room_state';
      seats: SeatSummary[];
      phase: string;
      turn: number;
      maxTurns: number;
      activeSeat: number;
    }
  | { type: 'tv_haptic'; seatIndex: number; pattern: HapticPattern }
  | { type: 'phone_hello'; nickname?: string }
  | { type: 'phone_claim_seat'; seatIndex: number; nickname?: string }
  | { type: 'phone_release_seat' }
  | { type: 'phone_input'; state: ControllerState };

export type ServerToClientMessage =
  | {
      type: 'room_info';
      roomCode: string;
      joinUrl: string;
      seats: SeatSummary[];
      phase: string;
      turn: number;
      maxTurns: number;
      activeSeat: number;
    }
  | { type: 'seat_assigned'; seatIndex: number | null; reason?: string }
  | { type: 'phone_connected'; seatIndex: number; nickname: string }
  | { type: 'phone_disconnected'; seatIndex: number }
  | { type: 'phone_input'; seatIndex: number; state: ControllerState }
  | { type: 'haptic_pulse'; pattern: HapticPattern };

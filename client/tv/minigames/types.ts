import type * as THREE from 'three';
import type { ControllerState } from '@shared/protocol';
import type { MiniGameId, MiniGameResult, MiniGameTeams, PlayerState } from '@shared/types';
import type { SoundEngine } from '../audio';

export interface MiniGameContext {
  players: readonly PlayerState[];
  teams: MiniGameTeams;
  audio: SoundEngine;
  onHaptic: (seatIndex: number, pattern: 'tap' | 'bonk' | 'win') => void;
}

export interface MiniGameHudSnapshot {
  timeLeft: number;
  seatScores: [string, string, string, string];
  banner?: string;
}

export interface MiniGameInstance {
  readonly id: MiniGameId;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  resize(width: number, height: number): void;
  update(dt: number, inputs: readonly ControllerState[]): MiniGameHudSnapshot;
  isFinished(): boolean;
  getResult(): MiniGameResult;
  dispose(): void;
}

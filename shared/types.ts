import type { SeatControlMode } from './protocol';

export type VillagerId = 'frog' | 'cat' | 'duck' | 'bear';
export type AIPersonality = 'peppy' | 'cranky' | 'chaotic' | 'lazy';
export type PlushieRarity = 'common' | 'rare' | 'legendary';

export interface PlushieDefinition {
  id: string;
  name: string;
  rarity: PlushieRarity;
  points: 1 | 2 | 3;
  color: string;
  accent: string;
  emoji: string;
  blurb: string;
}

export type BoardItemId =
  | 'double_dice'
  | 'claw_magnet'
  | 'tax_audit'
  | 'swap_whistle'
  | 'requisition_order';

export interface BoardItemDefinition {
  id: BoardItemId;
  name: string;
  cost: number;
  emoji: string;
  shortDesc: string;
}

export type SpaceType = 'start' | 'blue' | 'red' | 'event' | 'shop' | 'claw_pad';

export interface BoardSpace {
  id: number;
  type: SpaceType;
  x: number;
  y: number;
  z: number;
  next: number[];
  label?: string;
  isShortcut?: boolean;
}

export type MiniGameCategory = 'ffa' | '2v2' | '1v3';

export type MiniGameId =
  | 'lilypad_plunge'
  | 'turnip_stampede'
  | 'bumper_ice'
  | 'berry_basket_brawl'
  | 'lantern_relay'
  | 'turnip_turret_trouble'
  | 'spotlight_stampede';

export type TeamAlignment = 'blue' | 'red' | 'neutral';

export interface MiniGameTeams {
  category: MiniGameCategory;
  groups: number[][];
}

export interface MiniGameResult {
  miniGameId: MiniGameId;
  category: MiniGameCategory;
  placements: number[];
  coinRewards: [number, number, number, number];
  headline: string;
  winners: number[];
}

export interface PlayerStats {
  redSpaces: number;
  decreesTriggered: number;
  itemsUsed: number;
  minigamesWon: number;
  spacesWalked: number;
  coinsAudited: number;
}

export interface PlayerState {
  seatIndex: number;
  villagerId: VillagerId;
  name: string;
  color: string;
  accentColor: string;
  emoji: string;
  personality: AIPersonality;
  mode: SeatControlMode;
  connectedName?: string;
  spaceId: number;
  coins: number;
  plushies: PlushieDefinition[];
  items: BoardItemId[];
  activeClawMagnet: boolean;
  roundAlignment: TeamAlignment;
  stats: PlayerStats;
}

export type GamePhase =
  | 'lobby'
  | 'turn_order'
  | 'turn_start'
  | 'item_select'
  | 'dice_roll'
  | 'moving'
  | 'fork_choice'
  | 'passing_shop'
  | 'passing_claw'
  | 'passing_vault'
  | 'space_event'
  | 'municipal_event'
  | 'minigame_intro'
  | 'minigame_play'
  | 'minigame_results'
  | 'awards'
  | 'podium';

export interface VillagerMeta {
  id: VillagerId;
  name: string;
  title: string;
  color: string;
  accentColor: string;
  emoji: string;
  personality: AIPersonality;
  quips: string[];
}

export interface DecreeCard {
  id:
    | 'flash_sale'
    | 'tax_audit'
    | 'desk_shuffle'
    | 'lost_found_plushie'
    | 'speed_permit'
    | 'turnip_dividend'
    | 'cutie_fine';
  title: string;
  stampText: string;
  mayorLine: string;
}

export interface ComedyAward {
  id: string;
  title: string;
  description: string;
  winnerSeats: number[];
  bonusPoints: number;
}

import type {
  BoardItemDefinition,
  BoardItemId,
  DecreeCard,
  MiniGameCategory,
  MiniGameId,
  PlushieDefinition,
  VillagerId,
  VillagerMeta,
} from './types';

export const VILLAGERS: readonly VillagerMeta[] = [
  {
    id: 'frog',
    name: 'Pip',
    title: 'Junior Permit Clerk',
    color: '#58c964',
    accentColor: '#ffe066',
    emoji: '🐸',
    personality: 'peppy',
    quips: [
      'Form 12-B stamped and READY!',
      'Ribbit! Is that a shiny plushie?!',
      'I brought extra stickers!',
    ],
  },
  {
    id: 'cat',
    name: 'Mittens',
    title: 'Grumpy Taxpayer',
    color: '#f2994a',
    accentColor: '#8d5524',
    emoji: '🐱',
    personality: 'cranky',
    quips: [
      'Another island fee?! Outrageous.',
      'Touch my coins and I file a complaint.',
      'Hmph. Fine. I DO want that plushie.',
    ],
  },
  {
    id: 'duck',
    name: 'Waddles',
    title: 'Chaotic Hoarder',
    color: '#56ccf2',
    accentColor: '#f2c94c',
    emoji: '🦆',
    personality: 'chaotic',
    quips: [
      'QUACK! Shortcuts only, zero regrets!',
      'I need seventeen plushies immediately!',
      'Rules are just suggestions, Mayor!',
    ],
  },
  {
    id: 'bear',
    name: 'Bruno',
    title: 'Sleepy Villager',
    color: '#b07d56',
    accentColor: '#d9534f',
    emoji: '🐻',
    personality: 'lazy',
    quips: [
      'Wait... is it already my turn?',
      'Ooh, soft plushie... good for naps.',
      'I rolled a number! Neat.',
    ],
  },
];

export const VILLAGER_BY_ID: Record<VillagerId, VillagerMeta> = {
  frog: VILLAGERS[0],
  cat: VILLAGERS[1],
  duck: VILLAGERS[2],
  bear: VILLAGERS[3],
};

export const PLUSHIE_CATALOG: readonly PlushieDefinition[] = [
  {
    id: 'std_frog',
    name: 'Standard-Issue Frog',
    rarity: 'common',
    points: 1,
    color: '#6fcf97',
    accent: '#f2f2f2',
    emoji: '🐸',
    blurb: 'Approved for basic cuddles under Section 4A.',
  },
  {
    id: 'damp_duck',
    name: 'Slightly Damp Duck',
    rarity: 'common',
    points: 1,
    color: '#f2c94c',
    accent: '#56ccf2',
    emoji: '🦆',
    blurb: 'Fished out of the Town Hall fountain.',
  },
  {
    id: 'beige_bear',
    name: 'Beige Bureaucracy Bear',
    rarity: 'common',
    points: 1,
    color: '#c9a27c',
    accent: '#8d5524',
    emoji: '🧸',
    blurb: 'Soft, polite, and 100% compliant with zoning.',
  },
  {
    id: 'turnip_buddy',
    name: 'Regular Turnip Buddy',
    rarity: 'common',
    points: 1,
    color: '#f7f1e3',
    accent: '#9b59b6',
    emoji: '🥬',
    blurb: 'Smells faintly of municipal paperwork.',
  },
  {
    id: 'sleepy_snail',
    name: 'DMV Queue Snail',
    rarity: 'common',
    points: 1,
    color: '#f8a5c2',
    accent: '#e15f41',
    emoji: '🐌',
    blurb: 'Has been waiting for a stamp since Tuesday.',
  },
  {
    id: 'permit_axolotl',
    name: 'Stamped Permit Axolotl',
    rarity: 'rare',
    points: 2,
    color: '#ff9ff3',
    accent: '#feca57',
    emoji: '🦎',
    blurb: 'Gleaming pink royalty with official notary seal!',
  },
  {
    id: 'tax_exempt_owl',
    name: 'Deluxe Tax-Exempt Owl',
    rarity: 'rare',
    points: 2,
    color: '#70a1ff',
    accent: '#ffd32a',
    emoji: '🦉',
    blurb: 'Legally immune to Mayor Barnaby’s audits.',
  },
  {
    id: 'stapler_crab',
    name: 'Golden Stapler Crab',
    rarity: 'rare',
    points: 2,
    color: '#ff6b6b',
    accent: '#ffd93d',
    emoji: '🦀',
    blurb: 'Pinches loose receipts into tidy stacks!',
  },
  {
    id: 'vip_otter',
    name: 'VIP Notary Otter',
    rarity: 'rare',
    points: 2,
    color: '#48dbfb',
    accent: '#ff9f43',
    emoji: '🦦',
    blurb: 'Floats exclusively in first-class ponds.',
  },
  {
    id: 'golden_nookaloon',
    name: 'The Golden Axo-Crown',
    rarity: 'legendary',
    points: 3,
    color: '#ffd700',
    accent: '#ff6348',
    emoji: '👑',
    blurb: 'Worth THREE Plushie Points! Rumored to pay zero taxes.',
  },
  {
    id: 'mayor_raccoon_ltd',
    name: 'Mayor Barnaby Limited Ed.',
    rarity: 'legendary',
    points: 3,
    color: '#f9ca24',
    accent: '#535c68',
    emoji: '🦝',
    blurb: 'Signed in glitter ink by the Mayor himself!',
  },
  {
    id: 'diamond_turnip',
    name: 'Tax-Free Diamond Turnip',
    rarity: 'legendary',
    points: 3,
    color: '#7ed6df',
    accent: '#f9ca24',
    emoji: '💎',
    blurb: 'So sparkly it blinds passing seagulls.',
  },
];

export const BOARD_ITEMS: Record<BoardItemId, BoardItemDefinition> = {
  double_dice: {
    id: 'double_dice',
    name: 'Double-Stamp Dice',
    cost: 8,
    emoji: '🎲',
    shortDesc: 'Roll TWO 3D dice (2–12 spaces) this turn!',
  },
  claw_magnet: {
    id: 'claw_magnet',
    name: 'Claw Magnet',
    cost: 10,
    emoji: '🧲',
    shortDesc: 'Boosts your next Claw pull to 55% Rare / 10% Legendary!',
  },
  tax_audit: {
    id: 'tax_audit',
    name: 'Tax Audit Notice',
    cost: 12,
    emoji: '📋',
    shortDesc: 'Confiscate 6–10 coins from the richest rival!',
  },
  swap_whistle: {
    id: 'swap_whistle',
    name: 'Zoning Swap Whistle',
    cost: 12,
    emoji: '📯',
    shortDesc: 'Swap board spaces with the closest rival to the Claw Booth!',
  },
  requisition_order: {
    id: 'requisition_order',
    name: 'Plushie Requisition',
    cost: 24,
    emoji: '📜',
    shortDesc: 'Official heist! Confiscate a random plushie from the leader!',
  },
};

export const ITEM_SHOP_ORDER: readonly BoardItemId[] = [
  'double_dice',
  'claw_magnet',
  'tax_audit',
  'swap_whistle',
  'requisition_order',
];

export const DECREE_DECK: readonly DecreeCard[] = [
  {
    id: 'flash_sale',
    title: 'MIDNIGHT PLUSHIE FLASH SALE!',
    stampText: '50% OFF!',
    mayorLine: 'Happy New Year, citizens! Next Claw pull is HALF PRICE (10 coins) until midnight!',
  },
  {
    id: 'tax_audit',
    title: 'YEAR-END TAX AUDIT!',
    stampText: 'AUDITED!',
    mayorLine: 'Closing the 2026 books! The richest villager owes 6 coins to the poorest villager!',
  },
  {
    id: 'desk_shuffle',
    title: 'BALL-DROP SEAT SHUFFLE!',
    stampText: 'RE-ZONED!',
    mayorLine: 'New Year, new tile! By midnight ordinance, two villagers immediately swap places!',
  },
  {
    id: 'lost_found_plushie',
    title: 'NEW YEAR’S PARTY GIFT BAG!',
    stampText: 'GIFTED!',
    mayorLine: 'Pop the confetti! You found a sparkly unclaimed RARE PLUSHIE under the party table!',
  },
  {
    id: 'speed_permit',
    title: 'CHAMPAGNE TOAST BONUS!',
    stampText: 'CHEERS!',
    mayorLine: 'Clink-clink! Town Hall grants you a festive +8 coin New Year’s bonus!',
  },
  {
    id: 'turnip_dividend',
    title: '2027 TURNIP DIVIDEND!',
    stampText: 'PAYDAY!',
    mayorLine: 'New Year turnip stonks are booming! Everyone gets +4 coins—and you get +7!',
  },
  {
    id: 'cutie_fine',
    title: 'UNLICENSED NOISEMAKER!',
    stampText: 'FINED!',
    mayorLine: 'Whoa! Blowing a party horn without Form NYE-27 costs 4 coins into the Mayor’s pot!',
  },
];

export interface MiniGameMeta {
  id: MiniGameId;
  title: string;
  category: MiniGameCategory;
  durationSec: number;
  tagline: string;
  controlsHint: string;
}

export const MINIGAME_META: Record<MiniGameId, MiniGameMeta> = {
  lilypad_plunge: {
    id: 'lilypad_plunge',
    title: 'Lilypad Plunge',
    category: 'ffa',
    durationSec: 28,
    tagline: 'Giant Koi are splashing the pond! Stay dry to win!',
    controlsHint: 'D-Pad: Move • A: Hop • B: Shove Rival',
  },
  turnip_stampede: {
    id: 'turnip_stampede',
    title: 'Turnip Stampede',
    category: 'ffa',
    durationSec: 28,
    tagline: 'Grab White (+1) & Golden (+3) turnips! Dodge Purple Rotten ones!',
    controlsHint: 'D-Pad: Run • A: Dash & Bonk Rivals',
  },
  berry_basket_brawl: {
    id: 'berry_basket_brawl',
    title: 'Berry Basket Brawl',
    category: '2v2',
    durationSec: 32,
    tagline: '2 vs 2! Grab berries and drop them in your team wagon!',
    controlsHint: 'D-Pad: Run • A: Pick / Toss • B: Dash Bump',
  },
  turnip_turret_trouble: {
    id: 'turnip_turret_trouble',
    title: 'Turnip Turret Trouble',
    category: '1v3',
    durationSec: 28,
    tagline: '1 Cannon Operator vs 3 Runners! Dodge the rolling turnips!',
    controlsHint: 'Turret: D-Pad Aim, A Fire, B Spread • Trio: D-Pad Run, A Dodge Hop',
  },
};

export const MAYOR_RED_QUIPS: readonly string[] = [
  'Forgot your Midnight Confetti Permit! That’s a 3-coin fine!',
  'Broke your New Year’s resolution already! Pay 3 coins to Town Hall!',
  'Unlicensed party horn honking! -3 coins!',
  'Spilled sparkling cider on Mayor Barnaby’s sash! -3 coins!',
  'Late fee on your 2026 paperwork! Drop 3 coins in the bucket!',
];

export const MAYOR_BLUE_QUIPS: readonly string[] = [
  'Sparkling New Year’s spirit! Enjoy a +3 coin stipend!',
  'Your 2027 Party Permit is stamped! +3 shiny coins!',
  'Cheers to immaculate forms! +3 coins!',
  'Midnight loyalty cashback! +3 coins!',
];

export const CLAW_BOOTH_COST = 20;
export const LEGENDARY_VAULT_COST = 28;

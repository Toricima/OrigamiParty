import type { MiniGameId } from '../../../shared/types';
import type { MiniGameContext, MiniGameInstance } from './types';
import { createLilypadPlunge } from './lilypadPlunge';
import { createTurnipStampede } from './turnipStampede';
import { createBumperIce } from './bumperIce';
import { createBerryBasketBrawl } from './berryBasketBrawl';
import { createLanternRelay } from './lanternRelay';
import { createTurnipTurretTrouble } from './turnipTurretTrouble';
import { createSpotlightStampede } from './spotlightStampede';

export function createMiniGame(
  id: MiniGameId,
  ctx: MiniGameContext
): MiniGameInstance {
  switch (id) {
    case 'lilypad_plunge':
      return createLilypadPlunge(ctx);
    case 'turnip_stampede':
      return createTurnipStampede(ctx);
    case 'bumper_ice':
      return createBumperIce(ctx);
    case 'berry_basket_brawl':
      return createBerryBasketBrawl(ctx);
    case 'lantern_relay':
      return createLanternRelay(ctx);
    case 'turnip_turret_trouble':
      return createTurnipTurretTrouble(ctx);
    case 'spotlight_stampede':
      return createSpotlightStampede(ctx);
    default: {
      const _exhaustive: never = id;
      throw new Error(`Unknown mini-game id: ${String(_exhaustive)}`);
    }
  }
}

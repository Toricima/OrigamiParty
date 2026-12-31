import type { MiniGameId } from '../../../shared/types';
import type { MiniGameContext, MiniGameInstance } from './types';
import { createLilypadPlunge } from './lilypadPlunge';
import { createTurnipStampede } from './turnipStampede';
import { createBerryBasketBrawl } from './berryBasketBrawl';
import { createTurnipTurretTrouble } from './turnipTurretTrouble';

export function createMiniGame(
  id: MiniGameId,
  ctx: MiniGameContext
): MiniGameInstance {
  switch (id) {
    case 'lilypad_plunge':
      return createLilypadPlunge(ctx);
    case 'turnip_stampede':
      return createTurnipStampede(ctx);
    case 'berry_basket_brawl':
      return createBerryBasketBrawl(ctx);
    case 'turnip_turret_trouble':
      return createTurnipTurretTrouble(ctx);
    default: {
      const _exhaustive: never = id;
      throw new Error(`Unknown mini-game id: ${String(_exhaustive)}`);
    }
  }
}

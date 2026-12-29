import type { ScreenFactory } from '../app/app.ts';
import type { AppState } from '../app/flow.ts';
import { homeScreen } from './home.ts';
import { lobbyScreen } from './lobby.ts';
import { matchScreen } from './match.ts';
import { playScreen } from './play.ts';
import { podiumScreen } from './podium.ts';
import { rewardsScreen } from './rewards.ts';
import { shopScreen, skinsScreen } from './closet.ts';
import { tutorialScreen } from './tutorial.ts';

/** Uma tela por estado. Estado novo em flow.ts sem tela aqui não compila. */
export const SCREENS: Record<Exclude<AppState, 'boot'>, ScreenFactory> = {
  home: homeScreen,
  play: playScreen,
  lobby: lobbyScreen,
  match: matchScreen,
  podium: podiumScreen,
  skins: skinsScreen,
  shop: shopScreen,
  rewards: rewardsScreen,
  tutorial: tutorialScreen,
};

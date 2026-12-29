import type { Transitions } from '../../core/lib/fsm.ts';

/**
 * As telas do jogo. As fases DENTRO da partida (anúncio, contagem, jogo,
 * placar) são outra máquina, em core/match: aquela manda, esta acompanha.
 * Opções não é um estado: é uma sobreposição que abre por cima de qualquer tela.
 */
export type AppState =
  | 'boot'
  | 'home'
  | 'play'
  | 'lobby'
  | 'match'
  | 'podium'
  | 'skins'
  | 'shop'
  | 'rewards'
  | 'tutorial';

export const APP_FLOW: Transitions<AppState> = {
  // Direto a Jogar: abriu por um convite, ou recarregou a página no meio de uma sala.
  boot: ['home', 'play'],
  home: ['play', 'skins', 'shop', 'rewards', 'tutorial'],
  // Direto à partida: a rápida contra bots já nasce valendo, sem lobby.
  play: ['home', 'lobby', 'match', 'podium'],
  // Quem caiu e voltou encontra a sala onde ela estiver: de qualquer uma para qualquer outra.
  lobby: ['match', 'podium', 'home'],
  match: ['podium', 'lobby', 'home'],
  podium: ['lobby', 'match', 'home'],
  skins: ['home', 'shop', 'rewards'],
  shop: ['home', 'skins', 'rewards'],
  rewards: ['home', 'skins', 'play'],
  tutorial: ['home', 'play'],
};

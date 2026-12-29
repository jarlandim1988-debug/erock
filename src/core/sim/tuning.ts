/**
 * Todos os números que definem a "sensação" do jogo ficam aqui.
 * Unidade de distância: ~1 passo. Um jogador tem 1.1 de largura; uma arena, ~22.
 */

/** Passo fixo da simulação. Nunca varia com o FPS da tela. */
export const TICK_RATE = 60;
export const TICK = 1 / TICK_RATE;

export const TUNING = {
  /** Raio do corpo do jogador. */
  radius: 0.55,
  /** Velocidade andando, em unidades por segundo. */
  walkSpeed: 6.8,
  /** Tração no chão comum: alto = responde na hora. O piso multiplica este valor. */
  grip: 12,
  /** Tração no ar e enquanto atordoado: baixa, para o arremesso continuar. */
  airGrip: 1.4,
  stunGrip: 2.4,
  gravity: 18,
  /** Quanto tempo a pessoa ainda "está no chão" depois de sair da borda. */
  coyote: 0.06,
  /** Fração do raio usada para achar chão perto do pé: perdoa a beirada. */
  footReach: 0.5,
  /** Velocidade inicial da queda. Sem ela, correr por cima de um buraco não derruba. */
  dropSpeed: 2.5,
  /** Afundou mais que isto, não volta. */
  sinkDepth: 0.2,
  /** Profundidade em que a queda termina e o minigame é avisado. */
  fallDepth: 7,

  /** Investida: a única ação do jogo. Pula buraco e arremessa quem estiver na frente. */
  dash: {
    speed: 13.5,
    duration: 0.2,
    hop: 2.7,
    cooldown: 0.85,
    /** Apertar um pouquinho antes da recarga acabar também conta. */
    buffer: 0.14,
  },

  /** O que a investida faz em quem é atingido. */
  hit: {
    speed: 11.5,
    lift: 4.8,
    /** Menor que o tempo de voo (~0.53 s): a sobra é a janela para se salvar investindo no ar. */
    stun: 0.36,
    /** Tempo sem poder ser atingido de novo (evita pingue-pongue sem defesa). */
    guard: 0.4,
    /** Fração da velocidade que sobra para quem bateu. */
    recoil: 0.25,
  },

  /** Esbarrão sem investida. */
  bumpBounce: 0.3,
  /** Obstáculos e paredes. */
  obstacleBounce: 0.4,
  obstacleStun: 0.28,
  /** Impacto mínimo contra obstáculo para atordoar e tocar som. */
  obstacleThreshold: 5,

  /** Por quanto tempo um empurrão rende crédito pelo tombo. */
  creditSeconds: 4,
} as const;

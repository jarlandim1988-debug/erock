import { BotDriver } from '../bots/driver.ts';
import { StateMachine, type Transitions } from '../lib/fsm.ts';
import { round2 } from '../lib/math.ts';
import { Rng } from '../lib/rng.ts';
import type { MinigameDef } from '../minigame/minigame.ts';
import { Round, type RoundSnapshot } from '../minigame/round.ts';
import type { GameEvent, PlayerInput } from '../sim/types.ts';
import { buildPlaylist } from './rotation.ts';
import { scoreRound, type Placing } from './scoring.ts';

/**
 * intro     anúncio do minigame e da regra
 * countdown 3, 2, 1 com a arena à vista e os controles travados
 * playing   o minigame em si
 * finish    um respiro para ver quem venceu
 * result    placar
 * over      fim da partida (pódio)
 */
export type MatchPhase = 'intro' | 'countdown' | 'playing' | 'finish' | 'result' | 'over';

export const MATCH_FLOW: Transitions<MatchPhase> = {
  intro: ['countdown'],
  countdown: ['playing'],
  playing: ['finish'],
  finish: ['result'],
  result: ['intro', 'over'],
  over: [],
};

/** Duração das fases com relógio. `playing` termina quando a rodada termina. */
export const PHASE_SECONDS: Record<Exclude<MatchPhase, 'playing' | 'over'>, number> = {
  intro: 4,
  countdown: 3,
  finish: 2,
  result: 5,
};

export interface PlayerStats {
  /** Rodadas vencidas. */
  wins: number;
  /** Investidas que acertaram alguém. */
  hits: number;
  /** Eliminações causadas por um empurrão seu. */
  kos: number;
}

/** O que a tela precisa saber da partida. Muda pouco: só é enviado quando muda. */
export interface MatchHeader {
  /** Única por partida: o prêmio é pago uma vez só, mesmo se a tela for reaberta. */
  id: string;
  phase: MatchPhase;
  /** Segundos que faltavam para a fase acabar no momento do envio. */
  phaseLeft: number;
  /** Rodada atual, a partir de 1. */
  round: number;
  rounds: number;
  /** Id do minigame da rodada. */
  minigame: string;
  /** Parte fixa do mapa da rodada (ver Minigame.layout). */
  layout: unknown;
  /** Esta rodada vale o dobro? */
  double: boolean;
  scores: Record<string, number>;
  stats: Record<string, PlayerStats>;
  /** Resultado da última rodada terminada. */
  last: Placing[] | null;
  /** Quantas pessoas já pediram para pular esta fase, e de quantas é preciso. */
  skips: number;
  humans: number;
}

export interface MatchOptions {
  id: string;
  players: readonly { id: string; bot: boolean }[];
  minigames: readonly MinigameDef[];
  rounds: number;
  seed: number;
}

/** Fases que as pessoas podem pular apertando o botão de ação. */
const SKIPPABLE: readonly MatchPhase[] = ['intro', 'result'];

/**
 * Uma partida: várias rodadas de minigames sorteados, com placar acumulado.
 *
 * Só avança com `step(dt)`: não usa relógio nem timers. O navegador (sala
 * local) e o servidor rodam exatamente esta mesma classe.
 */
export class Match {
  /** Sobe a cada mudança visível no cabeçalho; quem transmite compara com o último envio. */
  version = 0;

  private readonly id: string;
  private readonly flow = new StateMachine<MatchPhase>('intro', MATCH_FLOW);
  private readonly rng: Rng;
  private readonly bots: BotDriver;
  private readonly playlist: MinigameDef[];
  private readonly ids: string[];
  private readonly humans: Set<string>;
  private readonly inputs = new Map<string, PlayerInput>();
  /** Acabou de voltar: o contador de apertos recomeça no primeiro comando. */
  private readonly returning = new Set<string>();
  private readonly skipVotes = new Set<string>();
  private readonly scores: Record<string, number> = {};
  private readonly stats: Record<string, PlayerStats> = {};
  private last: Placing[] | null = null;
  private index = 0;
  private phaseLeft: number = PHASE_SECONDS.intro;
  private round: Round;
  private events: GameEvent[] = [];

  constructor(options: MatchOptions) {
    this.id = options.id;
    this.rng = new Rng(options.seed);
    this.ids = options.players.map((p) => p.id);
    this.humans = new Set(options.players.filter((p) => !p.bot).map((p) => p.id));
    this.bots = new BotDriver(options.players.filter((p) => p.bot).map((p) => p.id), new Rng(options.seed + 1));

    const byId = new Map(options.minigames.map((def) => [def.id, def]));
    const order = buildPlaylist([...byId.keys()], options.rounds, this.rng);
    this.playlist = order.map((id) => byId.get(id) as MinigameDef);
    for (const id of this.ids) {
      this.scores[id] = 0;
      this.stats[id] = { wins: 0, hits: 0, kos: 0 };
      this.inputs.set(id, { x: 0, y: 0, press: 0 });
    }
    this.round = this.setUpRound();
  }

  get phase(): MatchPhase {
    return this.flow.current;
  }

  setInput(id: string, input: PlayerInput): void {
    const before = this.inputs.get(id);
    if (!before) return;
    this.inputs.set(id, input);
    if (this.returning.delete(id)) {
      const player = this.round.world.find(id);
      if (player) player.pressSeen = input.press;
      return;
    }
    if (input.press !== before.press && SKIPPABLE.includes(this.phase) && this.humans.has(id)) this.voteSkip(id);
  }

  /** Um bot assume o lugar de quem saiu, para a partida não quebrar. */
  takeOver(id: string): void {
    if (!this.humans.delete(id)) return;
    this.skipVotes.delete(id);
    this.bots.add(id);
    this.version++;
  }

  /** A pessoa voltou: o bot larga o controle e o boneco espera parado pelo primeiro comando. */
  giveBack(id: string): void {
    const player = this.round.world.find(id);
    if (!player || this.humans.has(id)) return;
    this.humans.add(id);
    this.bots.remove(id);
    this.inputs.set(id, { x: 0, y: 0, press: player.pressSeen });
    this.returning.add(id);
    this.version++;
  }

  step(dt: number): void {
    if (this.phase === 'over') return;
    if (this.phase === 'playing') {
      this.play(dt);
      return;
    }
    if (this.phase === 'finish') {
      this.round.step(dt);
      this.collectEvents();
    }
    this.phaseLeft -= dt;
    if (this.phaseLeft <= 0) this.advancePhase();
  }

  header(): MatchHeader {
    return {
      id: this.id,
      phase: this.phase,
      phaseLeft: round2(Math.max(0, this.phaseLeft)),
      round: this.index + 1,
      rounds: this.playlist.length,
      minigame: this.round.def.id,
      layout: this.round.game.layout(),
      double: this.isDouble(),
      scores: { ...this.scores },
      stats: structuredCloneStats(this.stats),
      last: this.last,
      skips: this.skipVotes.size,
      humans: this.humans.size,
    };
  }

  snapshot(): RoundSnapshot {
    return this.round.snapshot();
  }

  drainEvents(): GameEvent[] {
    const drained = this.events;
    this.events = [];
    return drained;
  }

  // ------------------------------------------------------------------ fases

  private play(dt: number): void {
    this.bots.step(this.round, dt);
    for (const player of this.round.world.players) {
      if (this.humans.has(player.id)) player.input = this.inputs.get(player.id) as PlayerInput;
    }
    this.round.step(dt);
    this.collectEvents();
    if (!this.round.finished) return;
    this.closeRound();
    this.enter('finish');
  }

  private advancePhase(): void {
    switch (this.phase) {
      case 'intro':
        return this.enter('countdown');
      case 'countdown':
        this.releaseControls();
        return this.enter('playing');
      case 'finish':
        return this.enter('result');
      case 'result':
        if (this.index + 1 >= this.playlist.length) return this.enter('over');
        this.index++;
        this.round = this.setUpRound();
        return this.enter('intro');
      default:
        return;
    }
  }

  private enter(phase: MatchPhase): void {
    this.flow.go(phase);
    this.phaseLeft = phase === 'playing' || phase === 'over' ? 0 : PHASE_SECONDS[phase];
    this.skipVotes.clear();
    this.version++;
  }

  private voteSkip(id: string): void {
    if (this.skipVotes.has(id)) return;
    this.skipVotes.add(id);
    // Todos concordaram: encurta para um instante, em vez de cortar seco.
    if (this.skipVotes.size >= this.humans.size) this.phaseLeft = Math.min(this.phaseLeft, 0.25);
    this.version++;
  }

  // ----------------------------------------------------------------- rodada

  private setUpRound(): Round {
    const def = this.playlist[this.index] as MinigameDef;
    // Embaralha para ninguém nascer sempre no mesmo canto.
    return new Round(def, this.rng.shuffle(this.ids), this.rng.int(1, 2 ** 31));
  }

  /** O que foi apertado durante o anúncio não pode virar uma investida no VALENDO. */
  private releaseControls(): void {
    for (const player of this.round.world.players) {
      if (!this.humans.has(player.id)) continue;
      const input = this.inputs.get(player.id) as PlayerInput;
      player.input = input;
      player.pressSeen = input.press;
    }
  }

  private closeRound(): void {
    this.last = scoreRound(this.round.ranking(), this.isDouble() ? 2 : 1);
    for (const { id, place, points } of this.last) {
      this.scores[id] = (this.scores[id] ?? 0) + points;
      if (place === 1) (this.stats[id] as PlayerStats).wins++;
    }
  }

  private isDouble(): boolean {
    return this.playlist.length > 1 && this.index === this.playlist.length - 1;
  }

  private collectEvents(): void {
    for (const event of this.round.world.drainEvents()) {
      this.events.push(event);
      if (event.k !== 'hit' && event.k !== 'out') continue;
      const author = event.by === null ? undefined : this.stats[event.by];
      if (!author) continue;
      if (event.k === 'hit') author.hits++;
      else author.kos++;
    }
  }
}

const structuredCloneStats = (stats: Record<string, PlayerStats>): Record<string, PlayerStats> =>
  Object.fromEntries(Object.entries(stats).map(([id, s]) => [id, { ...s }]));

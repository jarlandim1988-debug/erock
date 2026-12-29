import { Emitter } from '../../core/lib/emitter.ts';
import { round3 } from '../../core/lib/math.ts';
import type { MatchHeader } from '../../core/match/match.ts';
import type { MinigameDef } from '../../core/minigame/minigame.ts';
import type { RoundSnapshot } from '../../core/minigame/round.ts';
import type {
  CloseReason, EntryCommand, RoomCommand, RoomErrorCode, RoomInfo, SeatInfo, ServerMessage,
} from '../../core/room/protocol.ts';
import { TICK } from '../../core/sim/tuning.ts';
import type { GameEvent, PlayerInput } from '../../core/sim/types.ts';
import { minigameById } from '../../minigames/catalog.ts';
import { Predictor } from './predictor.ts';
import { SnapshotBuffer } from './snapshot-buffer.ts';
import type { Connect, Transport } from './transport.ts';

export interface SessionEvents {
  room: RoomInfo;
  match: MatchHeader | null;
  /** Acontecimentos do jogo, já sincronizados com o que está na tela. */
  game: GameEvent;
  error: RoomErrorCode;
  /** A conexão caiu (false) ou voltou (true). */
  link: boolean;
  closed: CloseReason;
}

export interface SessionOptions {
  /** Relógio, em segundos. Trocável para testar com tempo simulado. */
  now?: () => number;
  findMinigame?: (id: string) => MinigameDef;
}

/** Folga mínima para misturar dois passos da sala local. */
const LOCAL_DELAY = TICK * 1.5;
const INPUT_INTERVAL = 1 / 60;

/**
 * A sala vista por este aparelho. As telas só conhecem esta classe: não sabem
 * (nem precisam saber) se a sala roda aqui ou num servidor.
 */
export class RoomSession {
  readonly events = new Emitter<SessionEvents>();
  room: RoomInfo | null = null;
  match: MatchHeader | null = null;
  private client = '';
  private readonly now: () => number;
  private readonly findMinigame: (id: string) => MinigameDef;
  private readonly transport: Transport;
  /** Sala local: mistura os passos. Sala online: prevê o que ainda não chegou. */
  private readonly buffer = new SnapshotBuffer(LOCAL_DELAY);
  private readonly predictor = new Predictor();
  private readonly sent = new Map<string, PlayerInput & { n: number; at: number }>();
  private over = false;

  constructor(connect: Connect, options: SessionOptions = {}) {
    this.now = options.now ?? (() => performance.now() / 1000);
    this.findMinigame = options.findMinigame ?? minigameById;
    this.transport = connect({
      message: (message) => this.receive(message),
      trip: (seconds) => this.predictor.clock.pong(seconds),
      link: (up) => this.onLink(up),
      lost: () => this.finish('lost'),
    });
  }

  get online(): boolean {
    return this.transport.online;
  }

  get isHost(): boolean {
    return this.room !== null && this.room.host === this.client;
  }

  /** Lugares controlados por este aparelho (dois, com convidado no mesmo teclado). */
  get mySeats(): SeatInfo[] {
    return this.room?.seats.filter((s) => s.client === this.client) ?? [];
  }

  enter(command: EntryCommand): void {
    this.transport.send(command);
  }

  send(command: RoomCommand): void {
    this.transport.send(command);
  }

  /** Envia o controle de um lugar. Só quando muda e, pela rede, no máximo 60 vezes por segundo. */
  setInput(seat: string, input: PlayerInput): void {
    const now = this.now();
    const last = this.sent.get(seat);
    const pressed = last?.press !== input.press;
    const moved = !last || Math.abs(last.x - input.x) > 0.01 || Math.abs(last.y - input.y) > 0.01;
    if (!pressed && !moved) return;
    if (this.online && !pressed && last && now - last.at < INPUT_INTERVAL * 0.9) return;
    const command = { x: round3(input.x), y: round3(input.y), press: input.press, n: (last?.n ?? 0) + 1 };
    this.sent.set(seat, { ...command, at: now });
    this.transport.send({ t: 'input', seat, ...command });
    if (this.online) this.predictor.command(seat, command, now);
  }

  /** Avança um quadro e devolve o estado a desenhar (ou null, se ainda não há partida). */
  frame(dt: number): RoundSnapshot | null {
    if (this.over) return null;
    this.transport.tick(dt);
    const { snap, events } = this.online ? this.predictor.frame(this.now(), dt) : this.buffer.advance(dt);
    for (const event of events) this.events.emit('game', event);
    return snap;
  }

  leave(): void {
    if (this.over) return;
    this.over = true;
    this.transport.send({ t: 'leave' });
    this.transport.close();
    this.room = null;
    this.match = null;
  }

  private receive(message: ServerMessage): void {
    if (this.over) return;
    switch (message.t) {
      case 'welcome':
        this.client = message.client;
        break;
      case 'room':
        this.room = message.room;
        this.events.emit('room', message.room);
        break;
      case 'match':
        this.follow(message.match);
        this.events.emit('match', message.match);
        break;
      case 'snap':
        if (this.online) this.predictor.receive(message.at, message.snap, message.events, this.now());
        else this.buffer.push(message.at, message.snap, message.events);
        break;
      case 'error':
        this.events.emit('error', message.code);
        break;
      case 'closed':
        this.finish(message.reason);
        break;
    }
  }

  private follow(match: MatchHeader | null): void {
    const last = this.match;
    this.match = match;
    if (!match) return;
    if (match.id !== last?.id) this.forgetInputs();
    // Rodada nova, mapa novo: não pode misturar com os estados da anterior.
    if (match.id !== last?.id || match.round !== last.round) {
      this.buffer.clear();
      this.predictor.begin(this.findMinigame(match.minigame), match.layout);
    }
    this.predictor.setRunning(match.phase === 'playing' || match.phase === 'finish');
  }

  private onLink(up: boolean): void {
    if (this.over) return;
    // Enquanto a conexão esteve fora, um bot jogou: os comandos de antes não valem mais.
    this.forgetInputs();
    this.events.emit('link', up);
  }

  private forgetInputs(): void {
    this.sent.clear();
    this.predictor.forget();
  }

  private finish(reason: CloseReason): void {
    if (this.over) return;
    this.over = true;
    this.transport.close();
    this.room = null;
    this.match = null;
    this.events.emit('closed', reason);
  }
}

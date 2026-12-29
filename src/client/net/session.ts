import { Emitter } from '../../core/lib/emitter.ts';
import type { MatchHeader } from '../../core/match/match.ts';
import type { RoundSnapshot } from '../../core/minigame/round.ts';
import type { EntryCommand, RoomCommand, RoomErrorCode, RoomInfo, SeatInfo, ServerMessage } from '../../core/room/protocol.ts';
import { TICK } from '../../core/sim/tuning.ts';
import type { GameEvent, PlayerInput } from '../../core/sim/types.ts';
import { SnapshotBuffer } from './snapshot-buffer.ts';
import type { Connect, Transport } from './transport.ts';

export interface SessionEvents {
  room: RoomInfo;
  match: MatchHeader | null;
  /** Acontecimentos do jogo, já sincronizados com o que está na tela. */
  game: GameEvent;
  error: RoomErrorCode;
  closed: 'removed' | 'lost';
}

/** Três estados de folga na rede; localmente, só o suficiente para interpolar. */
const ONLINE_DELAY = 0.1;
const LOCAL_DELAY = TICK * 1.5;
const INPUT_INTERVAL = 1 / 30;

/**
 * A sala vista por este aparelho. As telas só conhecem esta classe: não sabem
 * (nem precisam saber) se a sala roda aqui ou num servidor.
 */
export class RoomSession {
  readonly events = new Emitter<SessionEvents>();
  room: RoomInfo | null = null;
  match: MatchHeader | null = null;
  private client = '';
  private readonly transport: Transport;
  private readonly buffer: SnapshotBuffer;
  private readonly sent = new Map<string, PlayerInput & { at: number }>();
  private clock = 0;
  private over = false;

  constructor(connect: Connect) {
    this.transport = connect({
      message: (message) => this.receive(message),
      lost: () => this.finish('lost'),
    });
    this.buffer = new SnapshotBuffer(this.transport.online ? ONLINE_DELAY : LOCAL_DELAY);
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

  /** Envia o controle de um lugar. Pela rede, no máximo 30 vezes por segundo. */
  setInput(seat: string, input: PlayerInput): void {
    const last = this.sent.get(seat);
    const pressed = last?.press !== input.press;
    const moved = !last || Math.abs(last.x - input.x) > 0.01 || Math.abs(last.y - input.y) > 0.01;
    if (!pressed && !moved) return;
    if (this.online && !pressed && last && this.clock - last.at < INPUT_INTERVAL) return;
    this.sent.set(seat, { ...input, at: this.clock });
    this.transport.send({ t: 'input', seat, ...input });
  }

  /** Avança um quadro e devolve o estado a desenhar (ou null, se ainda não há partida). */
  frame(dt: number): RoundSnapshot | null {
    if (this.over) return null;
    this.clock += dt;
    this.transport.tick(dt);
    const { snap, events } = this.buffer.advance(dt, this.online ? this.mySeats.map((s) => s.id) : []);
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
      case 'match': {
        const changedRound = message.match?.round !== this.match?.round;
        this.match = message.match;
        // Rodada nova, mapa novo: não pode misturar com os estados da anterior.
        if (changedRound) this.buffer.clear();
        this.events.emit('match', message.match);
        break;
      }
      case 'snap':
        this.buffer.push(message.at, message.snap, message.events);
        break;
      case 'error':
        this.events.emit('error', message.code);
        break;
      case 'closed':
        this.finish(message.reason);
        break;
    }
  }

  private finish(reason: 'removed' | 'lost'): void {
    if (this.over) return;
    this.over = true;
    this.transport.close();
    this.room = null;
    this.match = null;
    this.events.emit('closed', reason);
  }
}

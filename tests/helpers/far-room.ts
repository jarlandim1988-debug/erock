import { RoomSession } from '../../src/client/net/session.ts';
import type { Connect, TransportHandlers } from '../../src/client/net/transport.ts';
import type { MatchHeader } from '../../src/core/match/match.ts';
import type { MinigameDef } from '../../src/core/minigame/minigame.ts';
import type { PlayerSnap, RoundSnapshot } from '../../src/core/minigame/round.ts';
import type { ClientMessage, RoomCommand, ServerMessage } from '../../src/core/room/protocol.ts';
import { NETWORK_SNAPSHOT_EVERY, Room } from '../../src/core/room/room.ts';
import { TICK } from '../../src/core/sim/tuning.ts';
import type { GameEvent, PlayerInput } from '../../src/core/sim/types.ts';

const loadout = { body: 'coxinha', hat: 'sem-chapeu', trail: 'poeira' };

interface Parcel<T> {
  at: number;
  message: T;
}

/**
 * Uma sala de verdade do outro lado de uma rede com atraso. O tempo é simulado:
 * dá para comparar, quadro a quadro, o que a tela mostrou com o que o servidor fez.
 */
export class FarRoom {
  /** Segundos desde o começo. É também o relógio da tela. */
  time = 0;
  readonly session: RoomSession;
  readonly room: Room;
  /** O que a tela mostrou em cada quadro. */
  readonly shown: { time: number; snap: RoundSnapshot; events: GameEvent[] }[] = [];
  /** Onde cada um estava de verdade, por passo da sala. */
  readonly truth: { time: number; players: PlayerSnap[] }[] = [];
  /** Com a rede cortada, nada mais chega à tela. */
  cut = false;

  private readonly oneWay: number;
  private readonly jitter: number;
  private readonly up: Parcel<ClientMessage>[] = [];
  private readonly down: Parcel<ServerMessage>[] = [];
  private handlers: TransportHandlers | null = null;
  private debt = 0;
  private noise = 1;
  private events: GameEvent[] = [];

  constructor(def: MinigameDef, options: { trip: number; jitter?: number; seed?: number; every?: number }) {
    this.oneWay = options.trip / 2;
    this.jitter = options.jitter ?? 0;
    this.room = new Room({
      code: 'LONGE', kind: 'private', seed: options.seed ?? 3, minigames: [def], snapshotEvery: options.every ?? NETWORK_SNAPSHOT_EVERY,
      cleanLoadout: (l) => l, randomLoadout: () => loadout,
      send: (to, message) => {
        if (to === 'eu') this.post(this.down, JSON.parse(JSON.stringify(message)) as ServerMessage);
        // Um espião sem atraso: a verdade do servidor.
        if (to === 'rival' && message.t === 'snap') this.truth.push({ time: this.time, players: message.snap.players });
      },
    });
    const connect: Connect = (handlers) => {
      this.handlers = handlers;
      return { online: true, send: (message) => this.post(this.up, message), tick() {}, close() {} };
    };
    this.session = new RoomSession(connect, { now: () => this.time, findMinigame: () => def });
    this.session.events.on('game', (event) => this.events.push(event));
    handlersReady(this.handlers).message({ t: 'welcome', client: 'eu', token: 'x' });
    this.room.join('eu', { name: 'Eu', loadout });
    this.room.join('rival', { name: 'Rival', loadout });
    this.room.handle('rival', { t: 'ready', ready: true });
  }

  /** Começa a partida e avança até o VALENDO aparecer na tela. */
  start(): this {
    this.command({ t: 'start' });
    this.until((match) => match.phase === 'playing');
    return this;
  }

  /** Avança até a partida, como a tela a conhece, satisfazer a condição. */
  until(done: (match: MatchHeader) => boolean, input?: Partial<PlayerInput>): void {
    for (let i = 0; i < 60 * 200; i++) {
      if (this.session.match && done(this.session.match)) return;
      this.frame(input);
    }
    throw new Error('a partida não chegou ao ponto esperado');
  }

  command(message: RoomCommand): void {
    this.room.handle('eu', message);
  }

  /** Um quadro da tela, a 60 por segundo, com o servidor andando junto. */
  frame(input?: Partial<PlayerInput>): RoundSnapshot | null {
    this.time += TICK;
    this.deliver(this.up, (m) => {
      if (m.t !== 'ping' && m.t !== 'resume' && m.t !== 'create' && m.t !== 'join' && m.t !== 'quick') this.room.handle('eu', m);
    });
    this.debt += TICK;
    while (this.debt >= TICK - 1e-9) {
      this.debt -= TICK;
      this.room.step(TICK);
    }
    if (Math.round(this.time / TICK) % 30 === 0) this.handlers?.trip(this.oneWay * 2);
    if (!this.cut) this.deliver(this.down, (m) => this.handlers?.message(m));
    const seat = this.session.mySeats[0]?.id;
    if (input && seat) this.session.setInput(seat, { x: 0, y: 0, press: 0, ...input });
    this.events = [];
    const snap = this.session.frame(TICK);
    if (snap) this.shown.push({ time: this.time, snap, events: this.events });
    return snap;
  }

  run(seconds: number, input?: Partial<PlayerInput> | ((elapsed: number) => Partial<PlayerInput>)): void {
    const frames = Math.round(seconds / TICK);
    for (let i = 0; i < frames; i++) this.frame(typeof input === 'function' ? input(i * TICK) : input);
  }

  get me(): string {
    return this.session.mySeats[0]?.id as string;
  }

  get rival(): string {
    return this.session.room?.seats.find((s) => s.client === 'rival')?.id as string;
  }

  /** Comando do rival, que joga colado no servidor. */
  rivalInput(input: Partial<PlayerInput>): void {
    this.room.handle('rival', { t: 'input', seat: this.rival, x: 0, y: 0, press: 0, n: 1, ...input });
  }

  seen(id: string, since = 0): { time: number; p: PlayerSnap }[] {
    return this.shown.filter((s) => s.time >= since).map(({ time, snap }) => ({ time, p: snap.players.find((p) => p.id === id) as PlayerSnap }));
  }

  /** Onde `id` estava de verdade no servidor neste instante (entre dois passos, interpola). */
  real(id: string, time: number): PlayerSnap | null {
    const after = this.truth.findIndex((t) => t.time >= time);
    if (after < 1) return null;
    const [a, b] = [this.truth[after - 1], this.truth[after]] as [(typeof this.truth)[0], (typeof this.truth)[0]];
    const [p, q] = [a, b].map((t) => t.players.find((x) => x.id === id) as PlayerSnap) as [PlayerSnap, PlayerSnap];
    const k = (time - a.time) / (b.time - a.time);
    return { ...q, x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k };
  }

  private post<T>(queue: Parcel<T>[], message: T): void {
    // Variação de atraso repetível, sem nunca trocar a ordem (é TCP).
    this.noise = (this.noise * 16807) % 2147483647;
    const at = this.time + this.oneWay + (this.noise / 2147483647) * this.jitter;
    queue.push({ at: Math.max(at, queue.at(-1)?.at ?? 0), message });
  }

  private deliver<T>(queue: Parcel<T>[], to: (message: T) => void): void {
    while (queue[0] && queue[0].at <= this.time + 1e-9) to((queue.shift() as Parcel<T>).message);
  }
}

function handlersReady(handlers: TransportHandlers | null): TransportHandlers {
  if (!handlers) throw new Error('a sessão não abriu a conexão');
  return handlers;
}

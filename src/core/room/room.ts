import { round2 } from '../lib/math.ts';
import { Rng } from '../lib/rng.ts';
import { Match } from '../match/match.ts';
import type { MinigameDef } from '../minigame/minigame.ts';
import { TICK } from '../sim/tuning.ts';
import type {
  Loadout, Profile, RoomCommand, RoomErrorCode, RoomInfo, RoomKind, SeatInfo, ServerMessage,
} from './protocol.ts';

export type { RoomKind } from './protocol.ts';

export const MAX_SEATS = 8;
export const ROUND_CHOICES = [3, 5, 7, 10] as const;
const DEFAULT_ROUNDS = 5;
/**
 * Pela rede vai um estado a cada 3 passos: 20 por segundo. A tela prevê o que
 * falta, e medindo não há diferença visível para 30; já os dados caem um terço.
 */
export const NETWORK_SNAPSHOT_EVERY = 3;

/** Sala pública: começa sozinha depois deste tempo, completada com bots. */
const PUBLIC_WAIT_SECONDS = 20;
const PUBLIC_READY_SECONDS = 3;
const PUBLIC_MIN_SEATS = 6;
/** Tempo no pódio antes de a sala pública voltar ao lobby sozinha. */
const PUBLIC_PODIUM_SECONDS = 14;

const BOT_NAMES = [
  'Cleitinho', 'Dona Neide', 'Juninho', 'Tia do Café', 'Zé Rolinho', 'Vó Cida', 'Tonhão', 'Gabi Trator',
  'O Síndico', 'O Estagiário', 'Primo Beto', 'Cunhado', 'Motoboy', 'Seu Osmar', 'Lúcia do 302', 'Marquinhos',
] as const;

export interface RoomOptions {
  code: string;
  kind: RoomKind;
  seed: number;
  minigames: readonly MinigameDef[];
  send: (client: string, message: ServerMessage) => void;
  /** Troca itens inexistentes por padrões. Injetado para a sala não depender do catálogo. */
  cleanLoadout: (loadout: Loadout) => Loadout;
  randomLoadout: (rng: Rng) => Loadout;
  /** Envia um estado a cada N ticks. Padrão: todos (sala local). */
  snapshotEvery?: number;
}

/**
 * A sala: lobby + partida, com autoridade total.
 *
 * Recebe pedidos (`handle`) e emite mensagens (`send`). Não sabe se do outro
 * lado há um WebSocket ou a própria aba do navegador, e é por isso que jogar
 * offline com bots e jogar online se comportam igual.
 */
export class Room {
  readonly code: string;
  readonly kind: RoomKind;
  private readonly options: RoomOptions;
  private readonly rng: Rng;
  /** Pessoas na ordem de chegada: a primeira presente é a anfitriã. */
  private readonly clients: string[] = [];
  /** Quem está fora agora, com o lugar guardado. */
  private readonly absent = new Set<string>();
  private seats: SeatInfo[] = [];
  /** Lugares de quem saiu de vez no meio da partida: um bot joga até o fim. */
  private readonly abandoned = new Set<string>();
  private rounds: number = DEFAULT_ROUNDS;
  private match: Match | null = null;
  private sentVersion = -1;
  private ticks = 0;
  private paused = false;
  private startsIn: number | null = null;
  private podiumLeft = 0;
  private nextSeat = 1;

  constructor(options: RoomOptions) {
    this.options = options;
    this.code = options.code;
    this.kind = options.kind;
    this.rng = new Rng(options.seed);
  }

  get isEmpty(): boolean {
    return this.clients.length === 0;
  }

  get stage(): RoomInfo['stage'] {
    return this.match ? 'match' : 'lobby';
  }

  /** Aceita gente nova? Usado pela partida rápida para achar uma sala. */
  get isOpen(): boolean {
    return !this.match && this.seats.filter((s) => !s.bot).length < MAX_SEATS;
  }

  info(): RoomInfo {
    return {
      code: this.code,
      kind: this.kind,
      stage: this.stage,
      host: this.host,
      rounds: this.rounds,
      seats: this.seats.map((s) => ({ ...s, loadout: { ...s.loadout } })),
      startsIn: this.startsIn === null ? null : round2(this.startsIn),
      paused: this.paused,
    };
  }

  // ------------------------------------------------------- entrada e saída

  /** Devolve o motivo da recusa, ou null se entrou. */
  join(client: string, profile: Profile): RoomErrorCode | null {
    if (this.clients.includes(client)) return null;
    if (this.match) return 'in-match';
    if (!this.makeSpace()) return 'full';
    this.clients.push(client);
    this.addSeat(profile, client);
    if (this.kind === 'public') this.startsIn ??= PUBLIC_WAIT_SECONDS;
    this.broadcastRoom();
    return null;
  }

  /** Saiu da tela, mas pode voltar: o lugar fica guardado e, na partida, um bot joga por ela. */
  away(client: string): void {
    if (!this.clients.includes(client) || this.absent.has(client)) return;
    this.absent.add(client);
    for (const seat of this.seatsOf(client)) {
      seat.away = true;
      this.match?.takeOver(seat.id);
    }
    this.broadcastRoom();
  }

  /** Voltou: reassume o boneco e recebe tudo o que precisa para redesenhar a tela. */
  back(client: string): void {
    if (!this.clients.includes(client)) return;
    this.absent.delete(client);
    for (const seat of this.seatsOf(client)) {
      seat.away = false;
      this.match?.giveBack(seat.id);
    }
    this.broadcastRoom();
    this.options.send(client, { t: 'match', match: this.match?.header() ?? null });
  }

  /** Encerra para todos. Usado quando a sala não tem como continuar. */
  close(): void {
    for (const client of this.clients) this.options.send(client, { t: 'closed', reason: 'lost' });
    this.clients.length = 0;
  }

  /** Saiu de vez. */
  leave(client: string): void {
    const index = this.clients.indexOf(client);
    if (index < 0) return;
    this.clients.splice(index, 1);
    this.absent.delete(client);
    if (this.match) {
      for (const seat of this.seatsOf(client)) {
        Object.assign(seat, { bot: true, client: null, ready: true, away: false });
        this.abandoned.add(seat.id);
        this.match.takeOver(seat.id);
      }
    } else {
      this.seats = this.seats.filter((s) => s.client !== client);
    }
    this.broadcastRoom();
  }

  // --------------------------------------------------------------- pedidos

  handle(client: string, command: RoomCommand): void {
    if (!this.clients.includes(client)) return;
    if (command.t === 'input') {
      const seat = this.seats.find((s) => s.id === command.seat);
      if (seat?.client !== client || this.absent.has(client)) return;
      const { x, y, press, n } = command;
      this.match?.setInput(seat.id, { x, y, press, n });
      return;
    }
    const error = this.apply(client, command);
    if (error) this.options.send(client, { t: 'error', code: error });
  }

  private apply(client: string, command: Exclude<RoomCommand, { t: 'input' }>): RoomErrorCode | null {
    switch (command.t) {
      case 'leave':
        this.leave(client);
        return null;
      case 'away':
        if (command.on) this.away(client);
        else this.back(client);
        return null;
      case 'profile':
        return this.inLobby(() => {
          const seat = this.seats.find((s) => s.client === client) as SeatInfo;
          Object.assign(seat, this.tidy(command.profile));
        });
      case 'ready':
        return this.inLobby(() => {
          for (const seat of this.seatsOf(client)) seat.ready = command.ready;
          this.hurryPublicStart();
        });
      case 'addGuest':
        return this.inLobby(() => {
          if (this.seatsOf(client).length < 2 && this.makeSpace()) this.addSeat(command.profile, client);
        });
      case 'remove':
        return this.removeSeat(client, command.seat);
      case 'addBot':
        return this.asHost(client, () => this.inLobby(() => void (this.seats.length < MAX_SEATS && this.addBot())));
      case 'config':
        return this.asHost(client, () =>
          this.inLobby(() => {
            const choice = ROUND_CHOICES.find((n) => n === command.rounds);
            if (choice) this.rounds = choice;
          }),
        );
      case 'start':
        return this.asHost(client, () => this.requestStart());
      case 'lobby':
        return this.asHost(client, () => {
          if (this.match?.phase === 'over') this.backToLobby();
          return null;
        });
      case 'pause':
        // Online o jogo não para: pausar congelaria a partida dos outros.
        if (this.kind === 'local' && this.match) {
          this.paused = command.on;
          this.broadcastRoom();
        }
        return null;
    }
  }

  private get host(): string | null {
    if (this.kind === 'public') return null;
    return this.clients.find((c) => !this.absent.has(c)) ?? this.clients[0] ?? null;
  }

  private asHost(client: string, action: () => RoomErrorCode | null): RoomErrorCode | null {
    return client === this.host ? action() : 'not-host';
  }

  private inLobby(action: () => void): RoomErrorCode | null {
    if (this.match) return 'in-match';
    action();
    this.broadcastRoom();
    return null;
  }

  private removeSeat(client: string, seatId: string): RoomErrorCode | null {
    if (this.match) return 'in-match';
    const seat = this.seats.find((s) => s.id === seatId);
    if (!seat) return null;
    const isOwnGuest = seat.client === client && this.seats.find((s) => s.client === client) !== seat;
    if (client !== this.host && !isOwnGuest) return 'not-host';
    // Tirar a si mesmo não existe: para isso há "sair".
    if (seat.client === client && !isOwnGuest) return null;

    if (seat.client && !isOwnGuest) {
      this.options.send(seat.client, { t: 'closed', reason: 'removed' });
      this.leave(seat.client);
      return null;
    }
    this.seats = this.seats.filter((s) => s !== seat);
    this.broadcastRoom();
    return null;
  }

  // --------------------------------------------------------------- lugares

  private seatsOf(client: string): SeatInfo[] {
    return this.seats.filter((s) => s.client === client);
  }

  private addSeat(profile: Profile, client: string | null): void {
    const taken = new Set(this.seats.map((s) => s.color));
    const color = [0, 1, 2, 3, 4, 5, 6, 7].find((c) => !taken.has(c)) ?? 0;
    this.seats.push({
      id: `s${this.nextSeat++}`,
      ...this.tidy(profile),
      color,
      bot: client === null,
      ready: client === null,
      client,
      away: false,
    });
  }

  private addBot(): void {
    const used = new Set(this.seats.map((s) => s.name));
    const free = BOT_NAMES.filter((n) => !used.has(n));
    this.addSeat({ name: this.rng.pick(free), loadout: this.options.randomLoadout(this.rng) }, null);
  }

  /** Garante uma vaga; se só restarem bots para tirar, um deles cede o lugar. */
  private makeSpace(): boolean {
    if (this.seats.length < MAX_SEATS) return true;
    const bot = this.seats.findLastIndex((s) => s.bot);
    if (bot < 0) return false;
    this.seats.splice(bot, 1);
    return true;
  }

  private tidy(profile: Profile): Profile {
    return { name: profile.name, loadout: this.options.cleanLoadout(profile.loadout) };
  }

  // --------------------------------------------------------------- partida

  private requestStart(): RoomErrorCode | null {
    if (this.match) return 'in-match';
    if (this.seats.length < 2) return 'need-players';
    const waiting = this.seats.some((s) => !s.bot && (s.away || !s.ready) && s.client !== this.host);
    if (waiting) return 'not-ready';
    this.startMatch();
    return null;
  }

  private startMatch(): void {
    this.match = new Match({
      id: this.rng.int(1, 2 ** 31).toString(36),
      players: this.seats.map(({ id, bot, away }) => ({ id, bot: bot || away })),
      minigames: this.options.minigames,
      rounds: this.rounds,
      seed: this.rng.int(1, 2 ** 31),
    });
    this.sentVersion = -1;
    this.startsIn = null;
    this.podiumLeft = PUBLIC_PODIUM_SECONDS;
    this.broadcastRoom();
  }

  private backToLobby(): void {
    this.match = null;
    this.paused = false;
    // Quem abandonou sai de vez. Bots chamados pelo anfitrião continuam; os que
    // só completaram uma sala pública dão lugar para gente nova.
    this.seats = this.seats.filter((s) => !this.abandoned.has(s.id) && !(s.bot && this.kind === 'public'));
    this.abandoned.clear();
    for (const seat of this.seats) seat.ready = seat.bot;
    if (this.kind === 'public' && !this.isEmpty) this.startsIn = PUBLIC_WAIT_SECONDS;
    this.broadcast({ t: 'match', match: null });
    this.broadcastRoom();
  }

  /** Todos prontos numa sala pública: não há por que esperar o relógio inteiro. */
  private hurryPublicStart(): void {
    if (this.startsIn === null) return;
    if (this.seats.every((s) => s.ready || s.away)) this.startsIn = Math.min(this.startsIn, PUBLIC_READY_SECONDS);
  }

  // ----------------------------------------------------------------- relógio

  /** Avança um tick da sala. Sem ninguém olhando, ela espera parada. */
  step(dt: number): void {
    if (this.paused || this.absent.size === this.clients.length) return;
    this.ticks++;
    if (!this.match) {
      this.countDownPublicStart(dt);
      return;
    }
    const { match } = this;
    match.step(dt);
    if (match.version !== this.sentVersion) {
      this.sentVersion = match.version;
      this.broadcast({ t: 'match', match: match.header() });
    }
    if (match.phase === 'over') {
      this.podiumLeft -= dt;
      if (this.kind === 'public' && this.podiumLeft <= 0) this.backToLobby();
      return;
    }
    if (this.ticks % (this.options.snapshotEvery ?? 1) === 0) {
      this.broadcast({ t: 'snap', at: this.ticks * TICK, snap: match.snapshot(), events: match.drainEvents() });
    }
  }

  private countDownPublicStart(dt: number): void {
    if (this.startsIn === null) return;
    this.startsIn -= dt;
    if (this.startsIn > 0) return;
    while (this.seats.length < PUBLIC_MIN_SEATS) this.addBot();
    this.startMatch();
  }

  // ------------------------------------------------------------------ envio

  private broadcast(message: ServerMessage): void {
    for (const client of this.clients) if (!this.absent.has(client)) this.options.send(client, message);
  }

  private broadcastRoom(): void {
    this.broadcast({ t: 'room', room: this.info() });
  }
}

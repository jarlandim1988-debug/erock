import { randomBytes, randomUUID } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import {
  PROTOCOL, parseClientMessage,
  type ClientMessage, type Profile, type RoomErrorCode, type ServerMessage,
} from '../core/room/protocol.ts';
import type { Room } from '../core/room/room.ts';
import { RoomRegistry } from './room-registry.ts';

export const GAME_PATH = '/ws';

/** Maior mensagem legítima (perfil) tem ~200 bytes. */
const MAX_MESSAGE_BYTES = 2048;
/** Até 60 comandos por segundo por jogador, e pode haver dois no mesmo aparelho. */
const MESSAGES_PER_SECOND = 180;
const BURST = 360;
const PING_INTERVAL_MS = 15_000;
/**
 * Tempo para voltar ao lugar. No lobby é bem maior: quem criou a sala sai do app
 * para chamar os amigos, e o convite não pode morrer enquanto isso.
 */
const HOLD_SECONDS = { lobby: 15 * 60, match: 3 * 60 };
/** Conexão entupida: melhor pular um estado do que mostrar o passado. */
const MAX_BACKLOG_BYTES = 24_000;

/**
 * Compressão com memória entre mensagens: um estado é quase igual ao anterior,
 * então encolhe ~8 vezes. A franquia de dados das hospedagens grátis é curta.
 * Janela de 13 bits: metade da memória do padrão, com o mesmo resultado.
 */
const DEFLATE = { serverMaxWindowBits: 13, zlibDeflateOptions: { level: 6, memLevel: 7 } };

export interface GameServerOptions {
  /** Por quantos segundos o lugar de quem caiu fica guardado. */
  hold?: typeof HOLD_SECONDS;
}

/** Uma pessoa. Sobrevive à troca de conexão: é o que permite cair e voltar. */
interface Person {
  /** Público: aparece nos lugares da sala. */
  readonly id: string;
  /** Segredo: quem o apresenta volta para este lugar. */
  readonly token: string;
  room: Room | null;
  /** null enquanto está sem conexão. */
  link: Link | null;
  /** Corre enquanto está sem conexão. Quando acaba, o lugar é liberado. */
  expiry: NodeJS.Timeout | null;
}

/** Uma conexão aberta. */
interface Link {
  readonly socket: WebSocket;
  person: Person;
  alive: boolean;
  /** Balde de fichas: cada mensagem gasta uma, o tempo repõe. */
  tokens: number;
  refilledAt: number;
}

export interface GameServer {
  readonly roomCount: number;
  close(): void;
}

/**
 * Liga o jogo a um servidor HTTP existente. Atende só `/ws`; qualquer outro
 * upgrade é deixado para quem for de direito (em desenvolvimento, o Vite).
 */
export function attachGameServer(http: Pick<Server, 'on' | 'off'>, options: GameServerOptions = {}): GameServer {
  const { hold = HOLD_SECONDS } = options;
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES, perMessageDeflate: DEFLATE });
  const links = new Set<Link>();
  const people = new Map<string, Person>();
  const byToken = new Map<string, Person>();

  // ----------------------------------------------------------------- envio

  /** A sala manda o mesmo objeto para todos: converte uma vez só por envio, não por pessoa. */
  let encoded: { message: ServerMessage; text: string } | null = null;
  const encode = (message: ServerMessage): string => {
    if (encoded?.message !== message) encoded = { message, text: JSON.stringify(message) };
    return encoded.text;
  };

  const transmit = (socket: WebSocket, message: ServerMessage): void => {
    if (socket.readyState !== WebSocket.OPEN) return;
    if (message.t === 'snap' && socket.bufferedAmount > MAX_BACKLOG_BYTES) return;
    socket.send(encode(message));
  };

  const send = (id: string, message: ServerMessage): void => {
    const person = people.get(id);
    if (!person) return;
    if (person.link) transmit(person.link.socket, message);
    if (message.t !== 'closed') return;
    // Tirado da sala: quem está conectado fica livre para entrar em outra.
    person.room = null;
    if (!person.link) forget(person);
  };
  const rooms = new RoomRegistry(send);

  // --------------------------------------------------------------- conexões

  const onUpgrade = (request: IncomingMessage, socket: Duplex, head: Buffer): void => {
    const [path, query] = (request.url ?? '').split('?');
    if (path !== GAME_PATH) return;
    const current = new URLSearchParams(query).get('v') === String(PROTOCOL);
    sockets.handleUpgrade(request, socket, head, (ws) => (current ? open(ws) : refuse(ws)));
  };
  http.on('upgrade', onUpgrade);

  function refuse(socket: WebSocket): void {
    socket.on('error', () => socket.terminate());
    transmit(socket, { t: 'closed', reason: 'outdated' });
    socket.close();
  }

  function open(socket: WebSocket): void {
    const link: Link = { socket, person: newPerson(), alive: true, tokens: BURST, refilledAt: performance.now() };
    link.person.link = link;
    links.add(link);
    socket.on('pong', () => (link.alive = true));
    socket.on('error', () => socket.terminate());
    socket.on('close', () => {
      links.delete(link);
      hangUp(link);
    });
    socket.on('message', (data, isBinary) => {
      // A pessoa já voltou por outra conexão: esta aqui não manda mais nada.
      if (link.person.link !== link) return;
      if (!spendToken(link)) {
        socket.close(1008, 'mensagens demais');
        return;
      }
      const message = isBinary ? null : decode(data);
      if (message) route(link, message);
      else transmit(socket, { t: 'error', code: 'bad-message' });
    });
  }

  function route(link: Link, message: ClientMessage): void {
    const { person } = link;
    switch (message.t) {
      case 'ping':
        return transmit(link.socket, { t: 'pong', at: message.at });
      case 'resume':
        return resume(link, message.token);
      case 'create':
        return enterRoom(person, rooms.create('private'), message.profile, 'full');
      case 'quick':
        return enterRoom(person, rooms.quick(), message.profile, 'full');
      case 'join':
        return enterRoom(person, rooms.find(message.code) ?? null, message.profile, 'not-found');
      case 'leave':
        return exitRoom(person);
      default:
        person.room?.handle(person.id, message);
    }
  }

  // --------------------------------------------------------------- pessoas

  function newPerson(): Person {
    const person: Person = {
      id: randomUUID(), token: randomBytes(18).toString('base64url'), room: null, link: null, expiry: null,
    };
    people.set(person.id, person);
    byToken.set(person.token, person);
    return person;
  }

  /** A conexão acabou. Quem estava numa sala tem um tempo para voltar. */
  function hangUp(link: Link): void {
    const { person } = link;
    if (person.link !== link) return;
    person.link = null;
    if (!person.room) return forget(person);
    person.room.away(person.id);
    person.expiry = setTimeout(() => forget(person), hold[person.room.stage] * 1000);
  }

  /** Retoma o lugar guardado, com a identidade de antes, nesta conexão. */
  function resume(link: Link, token: string): void {
    const person = byToken.get(token);
    if (!person?.room) return transmit(link.socket, { t: 'error', code: 'gone' });
    if (person === link.person) return;
    forget(link.person);
    if (person.expiry) clearTimeout(person.expiry);
    person.expiry = null;

    const previous = person.link;
    person.link = link;
    link.person = person;
    if (previous) {
      transmit(previous.socket, { t: 'closed', reason: 'moved' });
      previous.socket.close();
      person.room.away(person.id);
    }
    welcome(person);
    person.room.back(person.id);
  }

  function forget(person: Person): void {
    if (person.expiry) clearTimeout(person.expiry);
    exitRoom(person);
    people.delete(person.id);
    byToken.delete(person.token);
  }

  const welcome = (person: Person): void => send(person.id, { t: 'welcome', client: person.id, token: person.token });

  function enterRoom(person: Person, room: Room | null, profile: Profile, missing: RoomErrorCode): void {
    if (room !== person.room) exitRoom(person);
    if (room) welcome(person);
    const error = room ? room.join(person.id, profile) : missing;
    if (!error) {
      person.room = room;
      return;
    }
    send(person.id, { t: 'error', code: error });
    if (room) rooms.discardIfEmpty(room);
  }

  function exitRoom(person: Person): void {
    const { room } = person;
    if (!room) return;
    person.room = null;
    room.leave(person.id);
    rooms.discardIfEmpty(room);
  }

  // Sem isto, um celular que perdeu o sinal pareceria presente para sempre.
  const heartbeat = setInterval(() => {
    for (const link of links) {
      if (!link.alive) {
        link.socket.terminate();
        continue;
      }
      link.alive = false;
      link.socket.ping();
    }
  }, PING_INTERVAL_MS);

  return {
    get roomCount() {
      return rooms.size;
    },
    close() {
      clearInterval(heartbeat);
      rooms.stop();
      http.off('upgrade', onUpgrade);
      for (const { expiry } of people.values()) if (expiry) clearTimeout(expiry);
      people.clear();
      for (const { socket } of links) socket.terminate();
      sockets.close();
    },
  };
}

function spendToken(link: Link): boolean {
  const now = performance.now();
  link.tokens = Math.min(BURST, link.tokens + ((now - link.refilledAt) / 1000) * MESSAGES_PER_SECOND);
  link.refilledAt = now;
  link.tokens -= 1;
  return link.tokens >= 0;
}

function decode(data: RawData): ClientMessage | null {
  try {
    return parseClientMessage(JSON.parse(data.toString()));
  } catch {
    return null;
  }
}

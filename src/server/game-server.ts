import { randomUUID } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import { parseClientMessage, type ClientMessage, type RoomErrorCode, type ServerMessage } from '../core/room/protocol.ts';
import type { Room } from '../core/room/room.ts';
import { RoomRegistry } from './room-registry.ts';

export const GAME_PATH = '/ws';

/** Maior mensagem legítima (perfil) tem ~200 bytes. */
const MAX_MESSAGE_BYTES = 2048;
/** Um cliente normal manda ~30 mensagens por segundo. */
const MESSAGES_PER_SECOND = 120;
const BURST = 240;
const PING_INTERVAL_MS = 15_000;

interface Connection {
  id: string;
  socket: WebSocket;
  room: Room | null;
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
export function attachGameServer(http: Pick<Server, 'on' | 'off'>): GameServer {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  const connections = new Map<string, Connection>();

  /** A sala manda o mesmo objeto para todos: converte uma vez só por envio, não por pessoa. */
  let encoded: { message: ServerMessage; text: string } | null = null;
  const encode = (message: ServerMessage): string => {
    if (encoded?.message !== message) encoded = { message, text: JSON.stringify(message) };
    return encoded.text;
  };

  const send = (client: string, message: ServerMessage): void => {
    const connection = connections.get(client);
    if (connection?.socket.readyState === WebSocket.OPEN) connection.socket.send(encode(message));
    // Removido da sala pelo anfitrião: a conexão continua, livre para entrar em outra.
    if (message.t === 'closed' && connection) connection.room = null;
  };
  const rooms = new RoomRegistry(send);

  const onUpgrade = (request: IncomingMessage, socket: Duplex, head: Buffer): void => {
    if (request.url?.split('?')[0] !== GAME_PATH) return;
    sockets.handleUpgrade(request, socket, head, (ws) => welcome(ws));
  };
  http.on('upgrade', onUpgrade);

  function welcome(socket: WebSocket): void {
    const connection: Connection = {
      id: randomUUID(), socket, room: null, alive: true, tokens: BURST, refilledAt: performance.now(),
    };
    connections.set(connection.id, connection);
    socket.on('pong', () => (connection.alive = true));
    socket.on('error', () => socket.terminate());
    socket.on('close', () => {
      exitRoom(connection);
      connections.delete(connection.id);
    });
    socket.on('message', (data, isBinary) => {
      if (!spendToken(connection)) {
        socket.close(1008, 'mensagens demais');
        return;
      }
      const message = isBinary ? null : decode(data);
      if (message) route(connection, message);
      else send(connection.id, { t: 'error', code: 'bad-message' });
    });
  }

  function route(connection: Connection, message: ClientMessage): void {
    switch (message.t) {
      case 'create':
        return enterRoom(connection, rooms.create('private'), message.profile, 'full');
      case 'quick':
        return enterRoom(connection, rooms.quick(), message.profile, 'full');
      case 'join':
        return enterRoom(connection, rooms.find(message.code) ?? null, message.profile, 'not-found');
      case 'leave':
        return exitRoom(connection);
      default:
        connection.room?.handle(connection.id, message);
    }
  }

  function enterRoom(connection: Connection, room: Room | null, profile: Parameters<Room['join']>[1], missing: RoomErrorCode): void {
    if (room !== connection.room) exitRoom(connection);
    const error = room ? room.join(connection.id, profile) : missing;
    if (!error) {
      connection.room = room;
      return;
    }
    send(connection.id, { t: 'error', code: error });
    if (room) rooms.discardIfEmpty(room);
  }

  function exitRoom(connection: Connection): void {
    const { room } = connection;
    if (!room) return;
    connection.room = null;
    room.leave(connection.id);
    rooms.discardIfEmpty(room);
  }

  // Sem isto, um celular que perdeu o sinal ficaria "na sala" para sempre.
  const heartbeat = setInterval(() => {
    for (const connection of connections.values()) {
      if (!connection.alive) {
        connection.socket.terminate();
        continue;
      }
      connection.alive = false;
      connection.socket.ping();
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
      for (const { socket } of connections.values()) socket.terminate();
      sockets.close();
    },
  };
}

function spendToken(connection: Connection): boolean {
  const now = performance.now();
  connection.tokens = Math.min(BURST, connection.tokens + ((now - connection.refilledAt) / 1000) * MESSAGES_PER_SECOND);
  connection.refilledAt = now;
  connection.tokens -= 1;
  return connection.tokens >= 0;
}

function decode(data: RawData): ClientMessage | null {
  try {
    return parseClientMessage(JSON.parse(data.toString()));
  } catch {
    return null;
  }
}

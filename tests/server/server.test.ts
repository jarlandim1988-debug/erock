import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { WebSocket } from 'ws';
import type { ClientMessage, ServerMessage } from '../../src/core/room/protocol.ts';
import { attachGameServer, type GameServer } from '../../src/server/game-server.ts';

const loadout = { body: 'coxinha', hat: 'sem-chapeu', trail: 'poeira' };
const profile = (name: string) => ({ name, loadout });

let http: Server;
let game: GameServer;
let url: string;
const open: Client[] = [];

/** Cliente de verdade, falando o protocolo de verdade. */
class Client {
  readonly messages: ServerMessage[] = [];
  readonly socket: WebSocket;
  closed = false;

  constructor(socket: WebSocket) {
    this.socket = socket;
    socket.on('message', (data) => this.messages.push(JSON.parse(String(data)) as ServerMessage));
    socket.on('close', () => (this.closed = true));
    socket.on('error', () => {});
  }
  static async connect(): Promise<Client> {
    const socket = new WebSocket(url);
    const client = new Client(socket);
    open.push(client);
    await new Promise((resolve, reject) => {
      socket.once('open', resolve);
      socket.once('error', reject);
    });
    return client;
  }
  send(message: ClientMessage): void {
    this.socket.send(JSON.stringify(message));
  }
  /** Espera uma mensagem que satisfaça a condição (inclusive as já recebidas). */
  async wait<T extends ServerMessage['t']>(t: T, when: (m: Extract<ServerMessage, { t: T }>) => boolean = () => true) {
    type M = Extract<ServerMessage, { t: T }>;
    for (let i = 0; i < 300; i++) {
      const found = this.messages.findLast((m): m is M => m.t === t && when(m as M));
      if (found) return found;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error(`não chegou "${t}" a tempo; recebidas: ${this.messages.map((m) => m.t).join()}`);
  }
}

beforeEach(async () => {
  http = createServer();
  game = attachGameServer(http);
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  url = `ws://127.0.0.1:${(http.address() as AddressInfo).port}/ws`;
});

afterEach(async () => {
  for (const client of open.splice(0)) client.socket.terminate();
  game.close();
  await new Promise((resolve) => http.close(resolve));
});

describe('servidor online', () => {
  test('dois amigos: um cria, o outro entra pelo código e os dois jogam a mesma partida', async () => {
    const bia = await Client.connect();
    bia.send({ t: 'create', profile: profile('Bia') });
    const { room } = await bia.wait('room');
    expect(room.code).toMatch(/^[B-Z2-9]{4}$/);

    const leo = await Client.connect();
    leo.send({ t: 'join', code: room.code.toLowerCase(), profile: profile('Leo') });
    const seen = await bia.wait('room', (m) => m.room.seats.length === 2);
    expect(seen.room.seats.map((s) => s.name)).toEqual(['Bia', 'Leo']);

    leo.send({ t: 'ready', ready: true });
    await bia.wait('room', (m) => m.room.seats.every((s) => s.ready || s.name === 'Bia'));
    bia.send({ t: 'start' });
    const [a, b] = await Promise.all([bia.wait('match'), leo.wait('match')]);
    expect(a.match?.minigame).toBe(b.match?.minigame);
    const [snapA, snapB] = await Promise.all([bia.wait('snap'), leo.wait('snap')]);
    expect(snapA.snap.players.map((p) => p.id)).toEqual(snapB.snap.players.map((p) => p.id));
  });

  test('código errado é avisado e dá para tentar de novo na mesma conexão', async () => {
    const leo = await Client.connect();
    leo.send({ t: 'join', code: 'XXXX', profile: profile('Leo') });
    expect((await leo.wait('error')).code).toBe('not-found');
    leo.send({ t: 'create', profile: profile('Leo') });
    expect((await leo.wait('room')).room.seats).toHaveLength(1);
  });

  test('partida rápida junta desconhecidos na mesma sala pública', async () => {
    const [bia, leo] = [await Client.connect(), await Client.connect()];
    bia.send({ t: 'quick', profile: profile('Bia') });
    const first = await bia.wait('room');
    leo.send({ t: 'quick', profile: profile('Leo') });
    const second = await leo.wait('room');
    expect(second.room.code).toBe(first.room.code);
    expect(second.room.kind).toBe('public');
  });

  test('sala privada nunca é usada na partida rápida', async () => {
    const [bia, leo] = [await Client.connect(), await Client.connect()];
    bia.send({ t: 'create', profile: profile('Bia') });
    const mine = await bia.wait('room');
    leo.send({ t: 'quick', profile: profile('Leo') });
    expect((await leo.wait('room')).room.code).not.toBe(mine.room.code);
  });

  test('queda no meio da partida: um bot assume e o amigo continua', async () => {
    const [bia, leo] = [await Client.connect(), await Client.connect()];
    bia.send({ t: 'create', profile: profile('Bia') });
    const { room } = await bia.wait('room');
    leo.send({ t: 'join', code: room.code, profile: profile('Leo') });
    await leo.wait('room');
    leo.send({ t: 'ready', ready: true });
    await bia.wait('room', (m) => m.room.seats[1]?.ready === true);
    bia.send({ t: 'start' });
    await bia.wait('snap');
    leo.socket.terminate();
    const after = await bia.wait('room', (m) => m.room.seats[1]?.bot === true);
    expect(after.room.stage).toBe('match');
  });

  test('sala vazia some e o código deixa de valer', async () => {
    const bia = await Client.connect();
    bia.send({ t: 'create', profile: profile('Bia') });
    const { room } = await bia.wait('room');
    bia.socket.close();
    for (let i = 0; i < 100 && game.roomCount > 0; i++) await new Promise((r) => setTimeout(r, 10));
    expect(game.roomCount).toBe(0);
    const leo = await Client.connect();
    leo.send({ t: 'join', code: room.code, profile: profile('Leo') });
    expect((await leo.wait('error')).code).toBe('not-found');
  });

  test('lixo na conexão não derruba o servidor nem os outros', async () => {
    const [troll, bia] = [await Client.connect(), await Client.connect()];
    for (const junk of ['', '{', '[]', 'null', '{"t":"input"}', '{"t":"create"}']) troll.socket.send(junk);
    troll.socket.send(Buffer.from([1, 2, 3]));
    bia.send({ t: 'create', profile: profile('Bia') });
    expect((await bia.wait('room')).room.seats).toHaveLength(1);
    expect((await troll.wait('error')).code).toBe('bad-message');
  });

  test('quem inunda o servidor de mensagens é desconectado', async () => {
    const troll = await Client.connect();
    for (let i = 0; i < 2000; i++) troll.socket.send('{"t":"ready","ready":true}');
    for (let i = 0; i < 200 && !troll.closed; i++) await new Promise((r) => setTimeout(r, 10));
    expect(troll.closed).toBe(true);
  });

  test('só atende o caminho do jogo: outros upgrades (HMR do Vite) passam reto', async () => {
    let foreign = 0;
    http.on('upgrade', (req, socket) => {
      if (req.url === '/outro') {
        foreign++;
        socket.destroy();
      }
    });
    const socket = new WebSocket(url.replace('/ws', '/outro'));
    await new Promise((resolve) => socket.once('error', resolve));
    expect(foreign).toBe(1);
  });
});

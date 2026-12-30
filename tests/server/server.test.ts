import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { WebSocket } from 'ws';
import { Unpacker } from '../../src/client/net/unpacker.ts';
import { PROTOCOL, type ClientMessage, type RoomInfo, type ServerMessage } from '../../src/core/room/protocol.ts';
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
  /** Quantos quadros vieram comprimidos. */
  binaries = 0;

  constructor(socket: WebSocket) {
    this.socket = socket;
    const unpacker = new Unpacker();
    socket.on('message', (data: Buffer, isBinary) => {
      if (isBinary) this.binaries++;
      const texts = isBinary ? unpacker.push(new Uint8Array(data)) : [String(data)];
      for (const text of texts) this.messages.push(JSON.parse(text) as ServerMessage);
    });
    socket.on('close', () => (this.closed = true));
    socket.on('error', () => {});
  }
  get token(): string {
    const welcome = this.messages.findLast((m) => m.t === 'welcome');
    return welcome?.t === 'welcome' ? welcome.token : '';
  }
  static async connect(version: number = PROTOCOL, packed = true): Promise<Client> {
    // Sem a compressão da conexão: há hospedagem que a descarta no caminho.
    const socket = new WebSocket(`${url}?v=${version}${packed ? '&z=1' : ''}`, { perMessageDeflate: false });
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

/** Espera a sala, como `client` a vê AGORA, satisfazer a condição (ignora o que já passou). */
async function settled(client: Client, when: (room: RoomInfo) => boolean): Promise<RoomInfo> {
  for (let i = 0; i < 300; i++) {
    const last = client.messages.findLast((m) => m.t === 'room');
    if (last?.t === 'room' && when(last.room)) return last.room;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('a sala não chegou ao estado esperado');
}

beforeEach(async () => {
  http = createServer();
  game = attachGameServer(http, { hold: { lobby: 0.6, match: 0.2 } });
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
    await settled(bia, (r) => r.seats[1]?.ready === true);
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

  /** Bia cria, Leo entra e fica pronto. */
  const pair = async () => {
    const [bia, leo] = [await Client.connect(), await Client.connect()];
    bia.send({ t: 'create', profile: profile('Bia') });
    const { room } = await bia.wait('room');
    leo.send({ t: 'join', code: room.code, profile: profile('Leo') });
    await leo.wait('room');
    leo.send({ t: 'ready', ready: true });
    await bia.wait('room', (m) => m.room.seats[1]?.ready === true);
    return { bia, leo, code: room.code };
  };

  test('queda no meio da partida: um bot segura o lugar e a pessoa volta para o mesmo boneco', async () => {
    const { bia, leo, code } = await pair();
    bia.send({ t: 'start' });
    await bia.wait('snap');
    leo.socket.terminate();
    const gone = await bia.wait('room', (m) => m.room.seats[1]?.away === true);
    expect(gone.room.stage).toBe('match');

    const again = await Client.connect();
    again.send({ t: 'resume', token: leo.token });
    const back = await again.wait('room');
    expect(back.room.code).toBe(code);
    expect(back.room.seats[1]).toMatchObject({ name: 'Leo', away: false });
    // A identidade é a mesma de antes: é assim que a tela sabe qual boneco é o seu.
    const me = await again.wait('welcome', (m) => m.client === back.room.seats[1]?.client);
    expect(me.token).toBe(leo.token);
    await again.wait('match');
    await again.wait('snap');
  });

  test('quem demora demais para voltar perde o lugar, e a chave deixa de valer', async () => {
    const { bia, leo } = await pair();
    leo.socket.terminate();
    await settled(bia, (room) => room.seats[1]?.away === true);
    await settled(bia, (room) => room.seats.length === 1);
    const late = await Client.connect();
    late.send({ t: 'resume', token: leo.token });
    expect((await late.wait('error')).code).toBe('gone');
  });

  test('no lobby a espera é maior: chamar os amigos demora; no meio da partida, ninguém espera tanto', async () => {
    const inLobby = await pair();
    inLobby.leo.socket.terminate();
    const inMatch = await pair();
    inMatch.bia.send({ t: 'start' });
    await inMatch.bia.wait('snap');
    inMatch.leo.socket.terminate();
    // 0,4 s: já passou do limite da partida (0,2), mas não do lobby (0,6).
    await settled(inMatch.bia, (room) => room.seats[1]?.bot === true);
    expect((await settled(inLobby.bia, () => true)).seats.map((s) => s.name)).toEqual(['Bia', 'Leo']);
    await settled(inLobby.bia, (room) => room.seats.length === 1);
  });

  test('sair de propósito não guarda lugar', async () => {
    const { bia, leo } = await pair();
    leo.send({ t: 'leave' });
    // Bem antes de acabar o tempo de espera (0,6 s) de quem cai.
    await new Promise((r) => setTimeout(r, 150));
    expect((await settled(bia, () => true)).seats.map((s) => s.name)).toEqual(['Bia']);
  });

  test('voltar com a conexão antiga ainda pendurada derruba a antiga, sem duplicar a pessoa', async () => {
    const { bia, leo } = await pair();
    const again = await Client.connect();
    again.send({ t: 'resume', token: leo.token });
    await again.wait('room');
    for (let i = 0; i < 100 && !leo.closed; i++) await new Promise((r) => setTimeout(r, 10));
    expect(leo.closed).toBe(true);
    // Avisada do motivo: senão as duas abas ficariam se derrubando para sempre.
    expect((await leo.wait('closed')).reason).toBe('moved');
    const { room } = await bia.wait('room');
    expect(room.seats.map((s) => [s.name, s.away])).toEqual([['Bia', false], ['Leo', false]]);
  });

  test('a chave de volta nunca vai para os outros: com ela daria para roubar o lugar', async () => {
    const { bia, leo } = await pair();
    expect(leo.token.length).toBeGreaterThanOrEqual(20);
    expect(JSON.stringify(bia.messages)).not.toContain(leo.token);
  });

  test('chave inventada é recusada e a conexão continua utilizável', async () => {
    const troll = await Client.connect();
    troll.send({ t: 'resume', token: 'chute' });
    expect((await troll.wait('error')).code).toBe('gone');
    troll.send({ t: 'create', profile: profile('Troll') });
    expect((await troll.wait('room')).room.seats).toHaveLength(1);
  });

  test('página antiga guardada no celular é avisada para recarregar, em vez de falhar aos poucos', async () => {
    const old = await Client.connect(PROTOCOL - 1);
    expect((await old.wait('closed')).reason).toBe('outdated');
    for (let i = 0; i < 100 && !old.closed; i++) await new Promise((r) => setTimeout(r, 10));
    expect(old.closed).toBe(true);
  });

  test('responde ao ping, com que o cliente mede o atraso e percebe conexão morta', async () => {
    const bia = await Client.connect();
    bia.send({ t: 'ping', at: 1234.5 });
    expect((await bia.wait('pong')).at).toBe(1234.5);
  });

  /** Joga um instante e compara o que passou no fio com o que as mensagens diziam. */
  const traffic = async (packed: boolean) => {
    const bia = await Client.connect(PROTOCOL, packed);
    bia.send({ t: 'create', profile: profile('Bia') });
    await bia.wait('room');
    bia.send({ t: 'addBot' });
    bia.send({ t: 'start' });
    await bia.wait('snap');
    const wire = () => (bia.socket as unknown as { _socket: { bytesRead: number } })._socket.bytesRead;
    const [bytes, count] = [wire(), bia.messages.length];
    await new Promise((r) => setTimeout(r, 700));
    const plain = JSON.stringify(bia.messages.slice(count)).length;
    expect(plain).toBeGreaterThan(5000);
    return { bia, ratio: (wire() - bytes) / plain };
  };

  test('o jogo comprime sozinho: não depende de a hospedagem deixar passar a compressão da conexão', async () => {
    const { bia, ratio } = await traffic(true);
    expect(ratio).toBeLessThan(0.2);
    // E nada se perde nem troca de ordem.
    const times = bia.messages.flatMap((m) => (m.t === 'snap' ? [m.at] : []));
    expect(times.length).toBeGreaterThan(8);
    expect(times).toEqual([...times].sort((x, y) => x - y));
    expect(new Set(times).size).toBe(times.length);
  });

  test('página antiga, que não sabe abrir o comprimido, continua recebendo texto', async () => {
    const { bia, ratio } = await traffic(false);
    expect(ratio).toBeGreaterThan(0.9);
    expect(bia.binaries).toBe(0);
  });

  test('comprimida ou não, a despedida chega antes de a conexão fechar', async () => {
    for (const packed of [true, false]) {
      const bia = await Client.connect(PROTOCOL, packed);
      bia.send({ t: 'create', profile: profile('Bia') });
      await bia.wait('room');
      const again = await Client.connect(PROTOCOL, packed);
      again.send({ t: 'resume', token: bia.token });
      expect((await bia.wait('closed')).reason).toBe('moved');
      for (let i = 0; i < 100 && !bia.closed; i++) await new Promise((r) => setTimeout(r, 10));
      expect(bia.closed).toBe(true);
    }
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

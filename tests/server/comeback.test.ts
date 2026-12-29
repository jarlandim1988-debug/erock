import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { RoomSession } from '../../src/client/net/session.ts';
import { socketTransport, type Keepsake, type PageLife } from '../../src/client/net/socket-transport.ts';
import { attachGameServer, type GameServer } from '../../src/server/game-server.ts';
import { FragileNet } from '../helpers/fragile-net.ts';

const profile = { name: 'Bia', loadout: { body: 'coxinha', hat: 'sem-chapeu', trail: 'poeira' } };

class Page implements PageLife {
  hidden = false;
  private listener: () => void = () => {};
  watch(listener: () => void): () => void {
    this.listener = listener;
    return () => (this.listener = () => {});
  }
  show(visible: boolean): void {
    this.hidden = !visible;
    this.listener();
  }
}

class Memory implements Keepsake {
  token: string | null = null;
  save(token: string): void {
    this.token = token;
  }
  clear(): void {
    this.token = null;
  }
}

let http: Server;
let game: GameServer;
let net: FragileNet;
let page: Page;
let memory: Memory;
const sessions: RoomSession[] = [];

const until = async (what: string, done: () => boolean, ms = 3000): Promise<void> => {
  for (let i = 0; i < ms / 10; i++) {
    if (done()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`não aconteceu a tempo: ${what}`);
};

const open = (resume?: string, seenBy: Page = page): RoomSession => {
  const session = new RoomSession(
    socketTransport(`ws://127.0.0.1:${net.port}/ws`, {
      page: seenBy, keep: memory, resume, timing: { ping: 100, silence: 700, proof: 250, retry: 60, giveUp: 1200 },
    }),
  );
  sessions.push(session);
  return session;
};

/** Cria uma sala, chama um bot e começa a jogar. */
const playing = async (): Promise<RoomSession> => {
  const session = open();
  session.enter({ t: 'create', profile });
  await until('entrar na sala', () => session.room !== null);
  session.send({ t: 'addBot' });
  session.send({ t: 'start' });
  await until('a partida começar', () => session.match !== null);
  return session;
};

beforeEach(async () => {
  http = createServer();
  game = attachGameServer(http, { hold: { lobby: 2, match: 2 } });
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
  net = await new FragileNet((http.address() as AddressInfo).port).open();
  page = new Page();
  memory = new Memory();
});

afterEach(async () => {
  for (const session of sessions.splice(0)) session.leave();
  net.close();
  game.close();
  await new Promise((resolve) => http.close(resolve));
});

describe('cair e voltar', () => {
  test('a conexão cai no meio da partida e volta sozinha para o mesmo boneco', async () => {
    const session = await playing();
    const seat = session.mySeats[0]?.id;
    const links: boolean[] = [];
    session.events.on('link', (up) => links.push(up));
    net.cut(true);
    await until('perceber a queda', () => links.length === 1);
    await new Promise((r) => setTimeout(r, 250));
    net.restore();
    await until('voltar', () => links.length === 2);
    expect(links).toEqual([false, true]);
    expect(session.mySeats[0]).toMatchObject({ id: seat, name: 'Bia', away: false });
    // E os estados voltam a chegar.
    let frames = 0;
    session.events.on('match', () => frames++);
    await until('o jogo seguir', () => session.frame(1 / 60) !== null);
  });

  test('trocar de app avisa os amigos na hora; voltar devolve o lugar sem refazer a conexão', async () => {
    const bia = open();
    bia.enter({ t: 'create', profile });
    await until('entrar na sala', () => bia.room !== null);
    const leo = open(undefined, new Page());
    leo.enter({ t: 'join', code: bia.room?.code as string, profile: { ...profile, name: 'Leo' } });
    await until('o amigo entrar', () => leo.room?.seats.length === 2);

    let drops = 0;
    bia.events.on('link', () => drops++);
    page.show(false);
    await until('o amigo ver que ela saiu', () => leo.room?.seats[0]?.away === true);
    page.show(true);
    await until('o amigo ver que ela voltou', () => leo.room?.seats[0]?.away === false);
    expect(drops).toBe(0);
  });

  test('conexão que morreu sem avisar (trocou de Wi-Fi para 4G) é percebida e refeita', async () => {
    const session = await playing();
    const links: boolean[] = [];
    session.events.on('link', (up) => links.push(up));
    net.silence();
    page.show(false);
    page.show(true);
    await until('refazer a conexão', () => links.at(-1) === true);
    expect(session.mySeats[0]?.away).toBe(false);
  });

  test('silêncio longo com a tela aberta também conta como queda', async () => {
    const session = await playing();
    const links: boolean[] = [];
    session.events.on('link', (up) => links.push(up));
    net.silence();
    await until('refazer a conexão', () => links.at(-1) === true);
  });

  test('o celular recarregou a página: a chave guardada leva de volta à mesma partida', async () => {
    const first = await playing();
    const seat = first.mySeats[0]?.id;
    const token = memory.token as string;
    expect(token.length).toBeGreaterThan(19);
    net.cut();

    const second = open(token);
    await until('retomar', () => second.match !== null);
    expect(second.mySeats[0]?.id).toBe(seat);
    expect(memory.token).toBe(token);
  });

  test('sala que já acabou: avisa e esquece a chave, em vez de tentar para sempre', async () => {
    const reasons: string[] = [];
    memory.save('chave-de-ontem');
    const session = open('chave-de-ontem');
    session.events.on('closed', (reason) => reasons.push(reason));
    await until('desistir', () => reasons.length > 0);
    expect(reasons).toEqual(['lost']);
    expect(memory.token).toBeNull();
  });

  test('voltou a conexão com o app ainda escondido: para os amigos, a pessoa continua fora', async () => {
    const bia = open();
    bia.enter({ t: 'create', profile });
    await until('entrar na sala', () => bia.room !== null);
    const leo = open(undefined, new Page());
    leo.enter({ t: 'join', code: bia.room?.code as string, profile: { ...profile, name: 'Leo' } });
    await until('o amigo entrar', () => leo.room?.seats.length === 2);
    const links: boolean[] = [];
    bia.events.on('link', (up) => links.push(up));
    page.show(false);
    net.cut();
    await until('refazer a conexão', () => links.at(-1) === true);
    await new Promise((r) => setTimeout(r, 200));
    expect(leo.room?.seats[0]?.away).toBe(true);
  });

  test('sem sinal por tempo demais, desiste e avisa uma vez só', async () => {
    const session = await playing();
    const reasons: string[] = [];
    session.events.on('closed', (reason) => reasons.push(reason));
    net.cut(true);
    await until('desistir', () => reasons.length > 0, 4000);
    await new Promise((r) => setTimeout(r, 300));
    expect(reasons).toEqual(['lost']);
    expect(session.room).toBeNull();
  });

  test('sair de propósito não deixa chave para trás nem tenta voltar', async () => {
    const session = await playing();
    session.leave();
    expect(memory.token).toBeNull();
    await until('a sala sumir', () => game.roomCount === 0);
  });

  test('mede a ida e volta sozinho, para a previsão saber a distância', async () => {
    const trips: number[] = [];
    const transport = socketTransport(`ws://127.0.0.1:${net.port}/ws`, { page, timing: { ping: 60 } })({
      message() {}, link() {}, lost() {}, trip: (seconds) => trips.push(seconds),
    });
    await until('medir três vezes', () => trips.length >= 3);
    transport.close();
    expect(Math.min(...trips)).toBeGreaterThan(0);
    expect(Math.max(...trips)).toBeLessThan(0.2);
  });
});

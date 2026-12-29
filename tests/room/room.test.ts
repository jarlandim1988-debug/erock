import { beforeEach, describe, expect, test } from 'vitest';
import type { Loadout, ServerMessage } from '../../src/core/room/protocol.ts';
import { Room, type RoomKind } from '../../src/core/room/room.ts';
import { TICK } from '../../src/core/sim/tuning.ts';
import { MINIGAMES } from '../../src/minigames/catalog.ts';

const loadout: Loadout = { body: 'coxinha', hat: 'none', trail: 'poeira' };
const profile = (name: string) => ({ name, loadout });

interface Sent {
  to: string;
  msg: ServerMessage;
}
let sent: Sent[] = [];
beforeEach(() => {
  sent = [];
});

const makeRoom = (kind: RoomKind = 'private') =>
  new Room({
    code: 'KBCA',
    kind,
    seed: 5,
    minigames: MINIGAMES,
    send: (to, msg) => sent.push({ to, msg }),
    cleanLoadout: (l) => l,
    randomLoadout: () => loadout,
  });

const run = (room: Room, seconds: number) => {
  for (let i = 0; i < Math.round(seconds / TICK); i++) room.step(TICK);
};
const errorsTo = (client: string) => sent.filter((s) => s.to === client && s.msg.t === 'error').map((s) => (s.msg as { code: string }).code);
const seatNames = (room: Room) => room.info().seats.map((s) => s.name);

describe('lobby', () => {
  test('quem cria é o anfitrião; todos recebem a lista atualizada quando alguém entra', () => {
    const room = makeRoom();
    room.join('c1', profile('Bia'));
    sent = [];
    room.join('c2', profile('Leo'));
    const updates = sent.filter((s) => s.msg.t === 'room');
    expect(updates.map((s) => s.to).sort()).toEqual(['c1', 'c2']);
    expect(room.info().host).toBe('c1');
    expect(seatNames(room)).toEqual(['Bia', 'Leo']);
  });

  test('cada lugar tem uma cor diferente', () => {
    const room = makeRoom();
    room.join('c1', profile('Bia'));
    for (let i = 0; i < 7; i++) room.handle('c1', { t: 'addBot' });
    expect(new Set(room.info().seats.map((s) => s.color)).size).toBe(8);
  });

  test('nunca passa de 8 lugares; sala cheia de gente recusa mais um, com motivo', () => {
    const bots = makeRoom();
    bots.join('c1', profile('Bia'));
    for (let i = 0; i < 9; i++) bots.handle('c1', { t: 'addBot' });
    expect(bots.info().seats).toHaveLength(8);

    const people = makeRoom();
    for (let i = 1; i <= 8; i++) expect(people.join(`c${i}`, profile(`P${i}`))).toBeNull();
    expect(people.join('c9', profile('Leo'))).toBe('full');
  });

  test('bot cede o lugar quando chega uma pessoa e não há vaga', () => {
    const room = makeRoom();
    room.join('c1', profile('Bia'));
    for (let i = 0; i < 7; i++) room.handle('c1', { t: 'addBot' });
    expect(room.join('c2', profile('Leo'))).toBeNull();
    const seats = room.info().seats;
    expect(seats).toHaveLength(8);
    expect(seats.filter((s) => s.bot)).toHaveLength(6);
    expect(seats.some((s) => s.name === 'Leo')).toBe(true);
  });

  test('se o anfitrião sai, a próxima pessoa assume', () => {
    const room = makeRoom();
    room.join('c1', profile('Bia'));
    room.join('c2', profile('Leo'));
    room.leave('c1');
    expect(room.info().host).toBe('c2');
    expect(seatNames(room)).toEqual(['Leo']);
  });

  test('sair do app no lobby não perde o lugar nem o posto de anfitrião', () => {
    const room = makeRoom();
    room.join('c1', profile('Bia'));
    room.away('c1'); // foi ao WhatsApp mandar o código
    expect(room.isEmpty).toBe(false);
    expect(room.join('c2', profile('Leo'))).toBeNull();
    // Enquanto ela está fora, quem está presente pode tocar a sala.
    expect(room.info().host).toBe('c2');
    room.back('c1');
    expect(room.info().host).toBe('c1');
    expect(seatNames(room)).toEqual(['Bia', 'Leo']);
  });

  test('ausente não conta como pronto', () => {
    const room = makeRoom();
    room.join('c1', profile('Bia'));
    room.join('c2', profile('Leo'));
    room.handle('c2', { t: 'ready', ready: true });
    room.away('c2');
    room.handle('c1', { t: 'start' });
    expect(errorsTo('c1')).toEqual(['not-ready']);
  });

  test('só o anfitrião mexe na sala', () => {
    const room = makeRoom();
    room.join('c1', profile('Bia'));
    room.join('c2', profile('Leo'));
    room.handle('c2', { t: 'addBot' });
    room.handle('c2', { t: 'config', rounds: 3 });
    room.handle('c2', { t: 'start' });
    expect(room.info().seats).toHaveLength(2);
    expect(room.info().rounds).toBe(5);
    expect(room.info().stage).toBe('lobby');
    expect(errorsTo('c2')).toEqual(['not-host', 'not-host', 'not-host']);
  });

  test('troca de skin no lobby aparece para todos', () => {
    const room = makeRoom();
    room.join('c1', profile('Bia'));
    room.handle('c1', { t: 'profile', profile: { name: 'Bia', loadout: { ...loadout, hat: 'cone' } } });
    expect(room.info().seats[0]?.loadout.hat).toBe('cone');
  });

  test('convidado no mesmo aparelho ocupa outro lugar da mesma conexão', () => {
    const room = makeRoom('local');
    room.join('c1', profile('Bia'));
    room.handle('c1', { t: 'addGuest', profile: profile('Leo') });
    const seats = room.info().seats;
    expect(seats.map((s) => s.client)).toEqual(['c1', 'c1']);
    room.handle('c1', { t: 'remove', seat: seats[1]?.id as string });
    expect(seatNames(room)).toEqual(['Bia']);
  });

  test('número de rodadas fora do permitido é ignorado', () => {
    const room = makeRoom();
    room.join('c1', profile('Bia'));
    room.handle('c1', { t: 'config', rounds: 999 });
    expect(room.info().rounds).toBe(5);
    room.handle('c1', { t: 'config', rounds: 3 });
    expect(room.info().rounds).toBe(3);
  });
});

describe('início da partida', () => {
  test('espera todas as pessoas ficarem prontas', () => {
    const room = makeRoom();
    room.join('c1', profile('Bia'));
    room.join('c2', profile('Leo'));
    room.handle('c1', { t: 'start' });
    expect(room.info().stage).toBe('lobby');
    expect(errorsTo('c1')).toEqual(['not-ready']);
    room.handle('c2', { t: 'ready', ready: true });
    room.handle('c1', { t: 'start' });
    expect(room.info().stage).toBe('match');
  });

  test('não começa com uma pessoa só', () => {
    const room = makeRoom();
    room.join('c1', profile('Bia'));
    room.handle('c1', { t: 'start' });
    expect(errorsTo('c1')).toEqual(['need-players']);
    room.handle('c1', { t: 'addBot' });
    room.handle('c1', { t: 'start' });
    expect(room.info().stage).toBe('match');
  });

  test('ninguém entra no meio da partida', () => {
    const room = makeRoom();
    room.join('c1', profile('Bia'));
    room.handle('c1', { t: 'addBot' });
    room.handle('c1', { t: 'start' });
    expect(room.join('c2', profile('Leo'))).toBe('in-match');
  });

  test('sala pública começa sozinha, completada com bots', () => {
    const room = makeRoom('public');
    room.join('c1', profile('Bia'));
    expect(room.info().startsIn).toBeGreaterThan(0);
    run(room, 25);
    expect(room.info().stage).toBe('match');
    expect(room.info().seats.length).toBeGreaterThanOrEqual(6);
    expect(room.info().seats.filter((s) => s.bot).length).toBeGreaterThanOrEqual(5);
  });

  test('sala pública começa mesmo com alguém ausente, que joga por um bot até voltar', () => {
    const room = makeRoom('public');
    room.join('c1', profile('Bia'));
    room.join('c2', profile('Leo'));
    room.away('c2');
    run(room, 25);
    expect(room.info().stage).toBe('match');
    expect(room.info().seats[1]).toMatchObject({ name: 'Leo', client: 'c2', bot: false, away: true });
  });

  test('sala pública com todos prontos não espera o relógio', () => {
    const room = makeRoom('public');
    room.join('c1', profile('Bia'));
    room.join('c2', profile('Leo'));
    room.handle('c1', { t: 'ready', ready: true });
    room.handle('c2', { t: 'ready', ready: true });
    run(room, 4);
    expect(room.info().stage).toBe('match');
  });
});

describe('durante a partida', () => {
  const started = (kind: RoomKind = 'private') => {
    const room = makeRoom(kind);
    room.join('c1', profile('Bia'));
    room.join('c2', profile('Leo'));
    room.handle('c1', { t: 'config', rounds: 3 });
    room.handle('c2', { t: 'ready', ready: true });
    room.handle('c1', { t: 'start' });
    return room;
  };
  const lastSnap = (client: string) => {
    const found = sent.findLast((s) => s.to === client && s.msg.t === 'snap')?.msg;
    if (found?.t !== 'snap') throw new Error('nenhum estado enviado');
    return found;
  };

  test('todos recebem o cabeçalho e os estados', () => {
    const room = started();
    run(room, 0.5);
    for (const client of ['c1', 'c2']) {
      expect(sent.some((s) => s.to === client && s.msg.t === 'match' && s.msg.match?.phase === 'intro')).toBe(true);
      expect(lastSnap(client).snap.players).toHaveLength(2);
    }
  });

  test('ninguém controla o personagem dos outros', () => {
    const room = started();
    const seatOfLeo = room.info().seats[1]?.id as string;
    run(room, 7.2);
    const before = lastSnap('c1').snap.players.find((p) => p.id === seatOfLeo);
    for (let i = 0; i < 20; i++) {
      room.handle('c1', { t: 'input', seat: seatOfLeo, x: 1, y: 0, press: 0, n: 1 });
      room.step(TICK);
    }
    const after = lastSnap('c1').snap.players.find((p) => p.id === seatOfLeo);
    expect(after?.vx).toBe(0);
    expect(after?.face).toBe(before?.face);
  });

  test('quem cai da rede vira bot e a partida continua para os outros', () => {
    const room = started();
    run(room, 1);
    room.leave('c2');
    const seat = room.info().seats[1];
    expect(seat).toMatchObject({ name: 'Leo', bot: true, client: null });
    expect(room.info().stage).toBe('match');
    expect(room.isEmpty).toBe(false);
    room.leave('c1');
    expect(room.isEmpty).toBe(true);
  });

  test('quem perde a conexão tem o lugar guardado: um bot joga até a pessoa voltar', () => {
    const room = started();
    run(room, 1);
    room.away('c2');
    expect(room.info().seats[1]).toMatchObject({ name: 'Leo', client: 'c2', bot: false, away: true });
    run(room, 7);
    expect(room.info().stage).toBe('match');

    sent = [];
    room.back('c2');
    expect(room.info().seats[1]).toMatchObject({ client: 'c2', away: false });
    // Recebe de novo tudo o que precisa para redesenhar a tela.
    const got = sent.filter((s) => s.to === 'c2').map((s) => s.msg.t);
    expect(got).toContain('room');
    expect(got).toContain('match');

    const seat = room.info().seats[1]?.id as string;
    const x = () => lastSnap('c2').snap.players.find((p) => p.id === seat)?.vx ?? 0;
    for (let i = 0; i < 12; i++) {
      room.handle('c2', { t: 'input', seat, x: 1, y: 0, press: 0, n: 1 });
      room.step(TICK);
    }
    expect(Math.abs(x())).toBeGreaterThan(1);
  });

  test('ausente não recebe estados, para não gastar dados com quem não está vendo', () => {
    const room = started();
    run(room, 1);
    room.away('c2');
    sent = [];
    run(room, 1);
    expect(sent.some((s) => s.to === 'c1' && s.msg.t === 'snap')).toBe(true);
    expect(sent.some((s) => s.to === 'c2')).toBe(false);
  });

  test('trocar de app avisa a sala sem derrubar a conexão, e voltar devolve o boneco', () => {
    const room = started();
    run(room, 1);
    room.handle('c2', { t: 'away', on: true });
    expect(room.info().seats[1]?.away).toBe(true);
    room.handle('c2', { t: 'away', on: false });
    expect(room.info().seats[1]?.away).toBe(false);
  });

  test('sem ninguém olhando a partida espera parada, em vez de acabar sozinha', () => {
    const room = started();
    run(room, 1);
    room.away('c1');
    room.away('c2');
    run(room, 60);
    sent = [];
    room.back('c1');
    const header = sent.find((s) => s.to === 'c1' && s.msg.t === 'match')?.msg;
    // Exatamente onde parou: 1 s depois do início do primeiro anúncio, que dura 4.
    expect(header?.t === 'match' && header.match).toMatchObject({ round: 1, phase: 'intro', phaseLeft: 3 });
  });

  test('quem saiu de vez enquanto estava ausente libera o lugar', () => {
    const room = started();
    room.away('c2');
    room.leave('c2');
    expect(room.info().seats[1]).toMatchObject({ client: null, bot: true, away: false });
  });

  test('cada partida tem uma identidade própria, para o prêmio nunca ser pago duas vezes', () => {
    const room = started();
    run(room, 0.1);
    const idNow = () => {
      const found = sent.findLast((s) => s.msg.t === 'match' && s.msg.match)?.msg;
      return found?.t === 'match' ? found.match?.id : undefined;
    };
    const first = idNow();
    expect(first).toBeTruthy();
    run(room, 300);
    expect(idNow()).toBe(first);
    room.handle('c1', { t: 'lobby' });
    room.handle('c2', { t: 'ready', ready: true });
    room.handle('c1', { t: 'start' });
    run(room, 0.1);
    expect(idNow()).not.toBe(first);
  });

  test('ao fim, o anfitrião leva todos de volta ao lobby para a revanche', () => {
    const room = started();
    room.handle('c1', { t: 'lobby' });
    expect(room.info().stage).toBe('match'); // no meio da partida não vale
    room.leave('c2');
    run(room, 260);
    const over = sent.findLast((s) => s.msg.t === 'match')?.msg;
    expect(over?.t === 'match' && over.match?.phase).toBe('over');
    room.handle('c1', { t: 'lobby' });
    expect(room.info().stage).toBe('lobby');
    // O lugar de quem saiu é liberado e ninguém começa a revanche já "pronto".
    expect(seatNames(room)).toEqual(['Bia']);
    expect(room.info().seats.every((s) => !s.ready || s.bot)).toBe(true);
  });

  test('na revanche ficam os bots chamados pelo anfitrião, não o que cobriu quem saiu', () => {
    const room = makeRoom();
    room.join('c1', profile('Bia'));
    room.join('c2', profile('Cleitinho')); // pessoa com nome de bot
    room.handle('c1', { t: 'addBot' });
    const hired = room.info().seats[2]?.name as string;
    room.handle('c1', { t: 'config', rounds: 3 });
    room.handle('c2', { t: 'ready', ready: true });
    room.handle('c1', { t: 'start' });
    room.leave('c2');
    run(room, 300);
    room.handle('c1', { t: 'lobby' });
    expect(seatNames(room)).toEqual(['Bia', hired]);
  });

  test('pausar só existe em sala local; online o jogo segue', () => {
    const online = started();
    online.handle('c1', { t: 'pause', on: true });
    expect(online.info().paused).toBe(false);

    const local = makeRoom('local');
    local.join('c1', profile('Bia'));
    local.handle('c1', { t: 'addBot' });
    local.handle('c1', { t: 'start' });
    run(local, 1);
    local.handle('c1', { t: 'pause', on: true });
    expect(local.info().paused).toBe(true);
    const frozen = JSON.stringify(lastSnap('c1').snap);
    run(local, 1);
    expect(JSON.stringify(lastSnap('c1').snap)).toBe(frozen);
    local.handle('c1', { t: 'pause', on: false });
    expect(local.info().paused).toBe(false);
  });
});

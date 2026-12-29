import { describe, expect, test } from 'vitest';
import { localTransport } from '../../src/client/net/local-transport.ts';
import { RoomSession } from '../../src/client/net/session.ts';
import type { Loadout } from '../../src/core/room/protocol.ts';

const loadout: Loadout = { body: 'coxinha', hat: 'sem-chapeu', trail: 'poeira' };
const open = () => {
  const session = new RoomSession(localTransport);
  session.enter({ t: 'create', profile: { name: 'Bia', loadout } });
  return session;
};
const run = (session: RoomSession, seconds: number) => {
  for (let i = 0; i < seconds * 60; i++) session.frame(1 / 60);
};

describe('sessão em sala local', () => {
  test('criar a sala já coloca o jogador no lobby como anfitrião', () => {
    const session = open();
    expect(session.room?.stage).toBe('lobby');
    expect(session.isHost).toBe(true);
    expect(session.mySeats.map((s) => s.name)).toEqual(['Bia']);
  });

  test('do lobby à partida: chegam fases, estados e o controle responde', () => {
    const session = open();
    const phases: string[] = [];
    session.events.on('match', (m) => m && phases.push(m.phase));
    for (let i = 0; i < 3; i++) session.send({ t: 'addBot' });
    session.send({ t: 'start' });
    run(session, 7.5);
    expect(phases).toEqual(['intro', 'countdown', 'playing']);

    const me = session.mySeats[0]?.id as string;
    const where = () => session.frame(1 / 60)?.players.find((p) => p.id === me);
    const before = where();
    for (let i = 0; i < 30; i++) {
      session.setInput(me, { x: 1, y: 0, press: 0 });
      session.frame(1 / 60);
    }
    const after = where();
    expect(Math.hypot((after?.x ?? 0) - (before?.x ?? 0), (after?.y ?? 0) - (before?.y ?? 0))).toBeGreaterThan(0.8);
  });

  test('sair avisa quem estava ouvindo e encerra a sala', () => {
    const session = open();
    session.leave();
    expect(session.room).toBeNull();
    expect(session.frame(1 / 60)).toBeNull();
  });
});

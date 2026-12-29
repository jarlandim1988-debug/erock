import { describe, expect, test } from 'vitest';
import { RoomClock } from '../../src/client/net/room-clock.ts';
import { TICK } from '../../src/core/sim/tuning.ts';

/** Sala cujo relógio está 100 s à frente do daqui, a 80 ms de distância em cada sentido. */
const ONE_WAY = 0.08;
const hear = (clock: RoomClock, sentAt: number, late = 0) => clock.arrived(100 + sentAt, sentAt + ONE_WAY + late);

describe('RoomClock', () => {
  test('sabe em que instante da sala vale um comando enviado agora', () => {
    const clock = new RoomClock();
    clock.pong(ONE_WAY * 2);
    for (let t = 0; t < 1; t += 1 / 30) hear(clock, t);
    // Enviado em t = 1, chega em t = 1.08, quando o relógio da sala marca 101.08.
    expect(clock.reach(1)).toBeCloseTo(101.08 + TICK, 2);
  });

  test('pacotes atrasados não sacodem a estimativa', () => {
    const clock = new RoomClock();
    clock.pong(ONE_WAY * 2);
    for (let i = 0; i < 90; i++) hear(clock, i / 30, i % 3 === 0 ? 0 : 0.05);
    expect(clock.reach(3)).toBeCloseTo(103.08 + TICK, 1);
  });

  test('percebe na hora quando o relógio da sala ficou parado (todos fora) e voltou', () => {
    const clock = new RoomClock();
    clock.pong(ONE_WAY * 2);
    for (let t = 0; t < 1; t += 1 / 30) hear(clock, t);
    // Parou 40 s: em t = 41 a sala ainda marca 101.
    clock.arrived(101, 41 + ONE_WAY);
    expect(clock.reach(41 + ONE_WAY)).toBeCloseTo(101 + ONE_WAY * 2 + TICK, 2);
  });
});

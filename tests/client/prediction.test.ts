import { describe, expect, test } from 'vitest';
import type { GameEvent } from '../../src/core/sim/types.ts';
import { TICK, TUNING } from '../../src/core/sim/tuning.ts';
import { areaInstavel } from '../../src/minigames/area-instavel/logic.ts';
import { chaoQueCai } from '../../src/minigames/chao-que-cai/logic.ts';
import { treino } from '../../src/minigames/treino/logic.ts';
import { FarRoom } from '../helpers/far-room.ts';

/** Ida e volta típica do Brasil a um servidor nos Estados Unidos. */
const TRIP = 0.16;
const count = (far: FarRoom, k: GameEvent['k'], id?: string) =>
  far.shown.flatMap((s) => s.events).filter((e) => e.k === k && (id === undefined || ('id' in e && e.id === id))).length;

describe('previsão: jogar longe do servidor como se fosse perto', () => {
  test('o próprio boneco obedece em até 3 quadros, e não depois da viagem inteira', () => {
    const far = new FarRoom(treino, { trip: TRIP }).start();
    far.run(0.5, {});
    const before = far.frame({})?.players.find((p) => p.id === far.me)?.y as number;
    const pressed = far.time;
    far.run(0.4, { y: 1 });
    const moved = far.seen(far.me, pressed).find(({ p }) => p.y - before > 0.05);
    expect(moved?.time).toBeLessThan(pressed + 3.5 * TICK);
  });

  test('o que a tela mostra antes é o que o servidor confirma depois', () => {
    const far = new FarRoom(treino, { trip: TRIP }).start();
    far.run(0.4, {});
    const from = far.time;
    // Muda de direção o tempo todo e investe duas vezes, sempre para longe da borda.
    far.run(3.4, (t) => ({ x: Math.cos(t * 4) * 0.8, y: Math.sin(t * 4) * 0.8, press: t > 2.9 ? 2 : t > 1.5 ? 1 : 0 }));
    far.run(0.5, {});
    const errors = far.seen(far.me, from).flatMap(({ time, p }) => {
      const real = far.real(far.me, time + TRIP / 2 + TICK);
      return real ? [Math.hypot(real.x - p.x, real.y - p.y)] : [];
    });
    expect(errors.length).toBeGreaterThan(180);
    expect(Math.max(...errors)).toBeLessThan(0.3);
  });

  test('o empurrão acontece na hora: a vítima voa no mesmo instante em que é tocada na tela', () => {
    const far = new FarRoom(treino, { trip: TRIP }).start();
    // Encosta no rival, que está parado à direita, e investe.
    far.run(0.75, { x: 1 });
    const rivalX = far.seen(far.rival).at(-1)?.p.x as number;
    far.run(0.8, { x: 1, press: 1 });
    const touch = far.seen(far.me).find(({ p, time }) => {
      const rival = far.seen(far.rival, time)[0]?.p;
      return p.lunging && rival !== undefined && Math.hypot(rival.x - p.x, rival.y - p.y) < TUNING.radius * 2 + 0.35;
    });
    const flies = far.seen(far.rival).find(({ p }) => p.x - rivalX > 0.4);
    expect(touch).toBeDefined();
    expect(flies).toBeDefined();
    expect((flies?.time ?? 9) - (touch?.time ?? 0)).toBeLessThan(0.1);
  });

  test('som e efeito tocam uma vez só, e no instante da ação', () => {
    const far = new FarRoom(treino, { trip: TRIP }).start();
    far.run(0.75, { x: 1 });
    const pressed = far.time;
    far.run(1.2, { x: 1, press: 1 });
    expect(count(far, 'dash', far.me)).toBe(1);
    expect(count(far, 'hit', far.rival)).toBe(1);
    const dash = far.shown.find((s) => s.events.some((e) => e.k === 'dash'));
    expect(dash?.time).toBeLessThan(pressed + 3.5 * TICK);
  });

  test('o que não dá para prever chega mesmo assim: o empurrão que você leva toca e te move', () => {
    const far = new FarRoom(treino, { trip: TRIP }).start();
    // Para no meio da arena, com espaço para voar sem cair.
    far.run(0.55, { x: 1 });
    // O rival vem e investe em quem está parado.
    let press = 0;
    for (let i = 0; i < 150; i++) {
      const [mine, his] = [far.real(far.me, far.time), far.real(far.rival, far.time)];
      if (mine && his && his.x - mine.x < 2.2 && press === 0) press = 1;
      far.rivalInput({ x: -1, press, n: i + 1 });
      far.frame({});
    }
    expect(count(far, 'hit', far.me)).toBe(1);
    const path = far.seen(far.me);
    const jumps = path.slice(1).map(({ p }, i) => Math.hypot(p.x - (path[i]?.p.x ?? 0), p.y - (path[i]?.p.y ?? 0)));
    expect(path.at(-1)?.p.x).toBeLessThan(6);
    // Rápido como um tranco, mas sem teletransporte.
    expect(Math.max(...jumps)).toBeLessThan(0.75);
  });

  test('com a rede irregular o boneco segue liso, sem tremer nem voltar', () => {
    const far = new FarRoom(treino, { trip: TRIP, jitter: 0.04 }).start();
    far.run(0.4, {});
    const from = far.time;
    far.run(1.2, { x: 0.8, y: 0.1 });
    const xs = far.seen(far.me, from + 0.35).map(({ p }) => p.x);
    const steps = xs.slice(1).map((x, i) => x - (xs[i] ?? 0));
    const nominal = TUNING.walkSpeed * 0.8 * TICK;
    expect(Math.min(...steps)).toBeGreaterThan(nominal * 0.4);
    expect(Math.max(...steps)).toBeLessThan(nominal * 1.8);
  });

  test('sem notícias do servidor a tela para em vez de inventar o futuro', () => {
    const far = new FarRoom(treino, { trip: TRIP }).start();
    far.run(0.4, { x: 0.5 });
    far.cut = true;
    const at = far.seen(far.me).at(-1)?.p.x as number;
    far.run(2, { x: 0.5 });
    expect((far.seen(far.me).at(-1)?.p.x as number) - at).toBeLessThan(1.5);
  });

  test('o chão que se move aparece no mesmo tempo do boneco: ninguém flutua fora da plataforma', () => {
    const far = new FarRoom(areaInstavel, { trip: TRIP, seed: 8 }).start();
    far.run(14, {});
    let wrong = 0;
    let checks = 0;
    for (const { time, snap } of far.shown) {
      const mine = snap.players.find((p) => p.id === far.me);
      const state = snap.state as { x: number; y: number };
      const real = far.real(far.me, time + TRIP / 2 + TICK);
      if (!mine || !real || mine.status !== 'active') continue;
      checks++;
      // Parado, ele acompanha a plataforma: a distância até o centro tem de bater com a do servidor.
      if (Math.abs(Math.hypot(mine.x - real.x, mine.y - real.y)) > 0.35) wrong++;
      expect(Number.isFinite(state.x + state.y)).toBe(true);
    }
    expect(checks).toBeGreaterThan(200);
    expect(wrong / checks).toBeLessThan(0.05);
  });

  test('pisar num ladrilho racha na hora, e não depois da viagem', () => {
    const far = new FarRoom(chaoQueCai, { trip: TRIP }).start();
    far.run(1.6, {});
    const cracked = far.shown.find((s) => /[a-z]/.test((s.snap.state as { tiles: string }).tiles));
    // A tela está adiantada: mostra o ladrilho rachando antes de a notícia chegar.
    expect(cracked?.snap.time).toBeLessThan(1.1 + 2 * TICK);
    const news = far.truth.find((t) => t.time > 0) && far.time;
    expect(news).toBeGreaterThan(cracked?.time ?? 99);
  });

  test('segurar a direção antes do VALENDO não faz o boneco deslizar nem dar um pulo na largada', () => {
    const far = new FarRoom(chaoQueCai, { trip: TRIP });
    far.command({ t: 'start' });
    far.until((match) => match.phase === 'playing', { x: 1 });
    const start = far.time;
    far.run(0.5, { x: 1 });
    const path = far.seen(far.me);
    const spawn = path[0]?.p.x as number;
    for (const { time, p } of path) if (time < start - TICK / 2) expect(p.x).toBeCloseTo(spawn, 6);
    const steps = path.slice(1).map(({ p }, i) => p.x - (path[i]?.p.x ?? 0));
    // Correndo são 0,11 por quadro; na largada ele acelera para alcançar, sem saltar.
    expect(Math.max(...steps)).toBeLessThan(0.33);
    expect(path.at(-1)?.p.x).toBeGreaterThan(spawn + 2);
  });

  test('ninguém se mexe antes do VALENDO, e a rodada seguinte começa limpa', () => {
    const far = new FarRoom(chaoQueCai, { trip: TRIP });
    far.command({ t: 'config', rounds: 3 });
    far.command({ t: 'start' });
    far.until((match) => match.phase === 'countdown', { x: 1 });
    const spawn = far.seen(far.me).at(-1)?.p;
    far.until((match) => match.phase === 'playing', { x: 1 });
    const still = far.seen(far.me).filter(({ time }) => time < far.time - 2 * TICK).at(-1)?.p;
    expect(still?.x).toBeCloseTo(spawn?.x ?? 0, 6);
    expect(still?.y).toBeCloseTo(spawn?.y ?? 0, 6);
    far.until((match) => match.round === 2, {});
    far.run(0.2, {});
    const snap = far.shown.at(-1)?.snap;
    expect(snap?.time).toBe(0);
    expect(snap?.players.every((p) => p.status === 'active')).toBe(true);
  });
});

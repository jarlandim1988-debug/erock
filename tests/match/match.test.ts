import { describe, expect, test } from 'vitest';
import { Match, type MatchPhase } from '../../src/core/match/match.ts';
import { TICK } from '../../src/core/sim/tuning.ts';
import { MINIGAMES } from '../../src/minigames/catalog.ts';
import { FLOOR, plainDef } from '../helpers/plain-game.ts';

const human = (id: string) => ({ id, bot: false });
const bot = (id: string) => ({ id, bot: true });

const ledge = plainDef({
  ground: (x) => (x < 7 ? FLOOR : null),
  spawns: [{ x: 5, y: 4 }, { x: 5, y: 8 }, { x: 5, y: 12 }],
  seconds: 5,
});

const makeMatch = (rounds: number, players = [human('a'), human('b')], minigames = [ledge]) =>
  new Match({ id: 'm1', players, minigames, rounds, seed: 9 });

/** Avança até a condição valer; falha se demorar demais. */
function until(match: Match, done: () => boolean, limit = 600): void {
  for (let i = 0; i < limit / TICK; i++) {
    if (done()) return;
    match.step(TICK);
  }
  throw new Error('a partida travou');
}

describe('Match', () => {
  test('cada rodada passa por anúncio, contagem, jogo, comemoração e placar', () => {
    const match = makeMatch(2);
    const seen: MatchPhase[] = [match.phase];
    until(match, () => {
      if (match.phase !== seen.at(-1)) seen.push(match.phase);
      return match.phase === 'over';
    });
    const round: MatchPhase[] = ['intro', 'countdown', 'playing', 'finish', 'result'];
    expect(seen).toEqual([...round, ...round, 'over']);
  });

  test('ninguém se mexe antes do VALENDO', () => {
    const match = makeMatch(1);
    const places = () => match.snapshot().players.map(({ x, y, z }) => [x, y, z]);
    const spawned = places();
    match.setInput('a', { x: 1, y: 0, press: 0 });
    until(match, () => match.phase === 'playing');
    expect(places()).toEqual(spawned);
  });

  test('apertar o botão durante a contagem não vira uma investida no VALENDO', () => {
    const match = makeMatch(1);
    until(match, () => match.phase === 'countdown');
    match.setInput('a', { x: 0, y: 0, press: 4 });
    until(match, () => match.phase === 'playing');
    match.drainEvents();
    for (let i = 0; i < 20; i++) match.step(TICK);
    expect(match.drainEvents().filter((e) => e.k === 'dash')).toEqual([]);
    match.setInput('a', { x: 0, y: 0, press: 5 });
    for (let i = 0; i < 3; i++) match.step(TICK);
    expect(match.drainEvents().filter((e) => e.k === 'dash')).toHaveLength(1);
  });

  test('soma pontos por rodada e a última vale o dobro', () => {
    const match = makeMatch(2);
    match.setInput('b', { x: 1, y: 0, press: 0 }); // b sempre corre para o buraco
    until(match, () => match.phase === 'result');
    expect(match.header().double).toBe(false);
    expect(match.header().scores).toEqual({ a: 10, b: 7 });
    until(match, () => match.phase === 'over');
    expect(match.header().double).toBe(true);
    expect(match.header().scores).toEqual({ a: 30, b: 21 });
  });

  test('na comemoração já se sabe quem venceu a rodada', () => {
    const match = makeMatch(1);
    match.setInput('b', { x: 1, y: 0, press: 0 });
    until(match, () => match.phase === 'finish');
    expect(match.header().last).toEqual([
      { id: 'a', place: 1, points: 10 },
      { id: 'b', place: 2, points: 7 },
    ]);
  });

  test('partida de uma rodada só não dobra', () => {
    const match = makeMatch(1);
    match.setInput('b', { x: 1, y: 0, press: 0 });
    until(match, () => match.phase === 'over');
    expect(match.header().scores).toEqual({ a: 10, b: 7 });
  });

  test('se todas as pessoas apertam o botão, o anúncio é pulado; bots não atrapalham', () => {
    const match = makeMatch(1, [human('a'), human('b'), bot('c')]);
    match.step(TICK);
    match.setInput('a', { x: 0, y: 0, press: 1 });
    match.step(TICK);
    expect(match.phase).toBe('intro');
    expect(match.header().skips).toBe(1);
    match.setInput('b', { x: 0, y: 0, press: 1 });
    for (let i = 0; i < 20; i++) match.step(TICK);
    expect(match.phase).toBe('countdown');
  });

  test('conta empurrões, tombos causados e rodadas vencidas para as missões', () => {
    const arena = plainDef({
      ground: (x) => (x < 13 ? FLOOR : null),
      spawns: [{ x: 10, y: 10 }, { x: 12, y: 10 }],
      seconds: 6,
    });
    const match = makeMatch(1, [human('a'), human('b')], [arena]);
    until(match, () => match.phase === 'playing');
    // A ordem de nascimento é sorteada: quem ficou à esquerda empurra o outro para fora.
    const [left, right] = match.snapshot().players.sort((p, q) => p.x - q.x).map((p) => p.id) as [string, string];
    match.setInput(left, { x: 1, y: 0, press: 1 });
    for (let i = 0; i < 12; i++) match.step(TICK);
    match.setInput(left, { x: 0, y: 0, press: 1 });
    until(match, () => match.phase === 'over');
    expect(match.header().stats[left]).toEqual({ wins: 1, hits: 1, kos: 1 });
    expect(match.header().stats[right]).toEqual({ wins: 0, hits: 0, kos: 0 });
  });

  test('um bot assume quem saiu e a partida segue até o fim', () => {
    const match = makeMatch(3, [human('a'), human('b'), human('c')], [...MINIGAMES]);
    until(match, () => match.phase === 'playing');
    match.takeOver('a');
    match.takeOver('b');
    match.takeOver('c');
    until(match, () => match.phase === 'over');
    const scores = Object.values(match.header().scores);
    expect(scores).toHaveLength(3);
    expect(Math.max(...scores)).toBeGreaterThan(0);
  });

  test('quem volta reassume o próprio boneco, e apertos antigos não viram investida', () => {
    const flat = plainDef({ seconds: 30 });
    const match = makeMatch(1, [human('a'), human('b')], [flat]);
    match.setInput('a', { x: 0, y: 0, press: 6 });
    until(match, () => match.phase === 'playing');
    match.takeOver('a');
    for (let i = 0; i < 30; i++) match.step(TICK);
    match.giveBack('a');
    match.drainEvents();
    match.setInput('a', { x: 0, y: 0, press: 9 });
    for (let i = 0; i < 30; i++) match.step(TICK);
    expect(match.drainEvents().filter((e) => e.k === 'dash')).toEqual([]);

    const where = () => match.snapshot().players.find((p) => p.id === 'a') as { x: number };
    const before = where().x;
    match.setInput('a', { x: 1, y: 0, press: 9 });
    for (let i = 0; i < 30; i++) match.step(TICK);
    expect(where().x - before).toBeGreaterThan(1.5);
    match.setInput('a', { x: 0, y: 0, press: 10 });
    for (let i = 0; i < 3; i++) match.step(TICK);
    expect(match.drainEvents().filter((e) => e.k === 'dash')).toHaveLength(1);
  });

  test('o cabeçalho muda de versão quando algo muda, e só então', () => {
    const match = makeMatch(1);
    const first = match.version;
    match.step(TICK);
    expect(match.version).toBe(first);
    until(match, () => match.phase === 'countdown');
    expect(match.version).toBeGreaterThan(first);
  });
});

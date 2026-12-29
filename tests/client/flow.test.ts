import { describe, expect, test } from 'vitest';
import { APP_FLOW, type AppState } from '../../src/client/app/flow.ts';
import { screenToWorld } from '../../src/client/render/framing.ts';

const states = Object.keys(APP_FLOW) as AppState[];

const reachable = (from: AppState): Set<AppState> => {
  const seen = new Set<AppState>([from]);
  for (const state of seen) for (const next of APP_FLOW[state]) seen.add(next);
  return seen;
};

describe('fluxo de telas', () => {
  test('toda tela é alcançável a partir da abertura', () => {
    expect([...reachable('boot')].sort()).toEqual([...states].sort());
  });

  test('nenhuma tela é um beco sem saída: de todas se volta ao início', () => {
    for (const state of states) expect(reachable(state).has('home'), state).toBe(true);
  });

  test('a partida começa no lobby ou, na partida rápida contra bots, direto da tela Jogar', () => {
    expect(states.filter((s) => APP_FLOW[s].includes('match'))).toEqual(['play', 'lobby']);
  });

  test('a queda da conexão pode tirar a pessoa da sala em qualquer momento dela', () => {
    for (const state of ['lobby', 'match', 'podium'] as const) expect(APP_FLOW[state]).toContain('home');
  });
});

describe('controle relativo à câmera', () => {
  const close = (v: { x: number; y: number }, x: number, y: number) => {
    expect(v.x).toBeCloseTo(x, 5);
    expect(v.y).toBeCloseTo(y, 5);
  };
  test('com a câmera de frente, o direcional é o próprio mundo', () => {
    close(screenToWorld(1, 0, 0), 1, 0);
    close(screenToWorld(0, -1, 0), 0, -1);
  });
  test('na corrida, "para cima" é avançar na pista e "direita" é a direita de quem corre', () => {
    close(screenToWorld(0, -1, Math.PI / 2), 1, 0);
    close(screenToWorld(1, 0, Math.PI / 2), 0, 1);
  });
});

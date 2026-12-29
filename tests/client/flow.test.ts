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

  test('quem volta para a sala cai onde ela estiver: lobby, partida ou pódio', () => {
    const inRoom = ['lobby', 'match', 'podium'] as const;
    for (const from of ['play', ...inRoom] as const) {
      for (const to of inRoom) if (from !== to) expect(APP_FLOW[from], `de ${from} para ${to}`).toContain(to);
    }
  });

  test('de fora da sala não se cai no meio de uma partida', () => {
    for (const from of ['boot', 'home', 'skins', 'shop', 'rewards', 'tutorial'] as const) expect(APP_FLOW[from]).not.toContain('match');
  });

  test('um convite abre o jogo direto na tela Jogar', () => {
    expect(APP_FLOW.boot).toContain('play');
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

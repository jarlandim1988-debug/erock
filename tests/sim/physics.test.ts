import { describe, expect, test } from 'vitest';
import type { GameEvent } from '../../src/core/sim/types.ts';
import { FLOOR, ICE, hold, plainRound, player, press, run } from '../helpers/plain-game.ts';

const kinds = (events: GameEvent[]): string[] => events.map((e) => e.k);

describe('movimento', () => {
  test('anda na direção do controle e para logo depois de soltar', () => {
    const round = plainRound(['a', 'b']);
    const a = player(round, 'a');
    hold(a, 0, -1);
    run(round, 1);
    expect(a.y).toBeLessThan(6);
    expect(a.x).toBeCloseTo(5, 1);

    hold(a, 0, 0);
    run(round, 0.5);
    expect(Math.hypot(a.vx, a.vy)).toBeLessThan(0.1);
  });

  test('entrada maior que 1 não deixa ninguém mais rápido (cliente adulterado)', () => {
    const round = plainRound(['a', 'b'], { spawns: [{ x: 5, y: 5 }, { x: 5, y: 15 }] });
    hold(player(round, 'a'), 1, 0);
    hold(player(round, 'b'), 50, 0);
    run(round, 1);
    expect(player(round, 'b').x).toBeCloseTo(player(round, 'a').x, 5);
  });

  test('piso escorregadio continua deslizando onde o piso comum já parou', () => {
    const slide = (ground: typeof FLOOR): number => {
      const round = plainRound(['a', 'b'], { ground: () => ground });
      const a = player(round, 'a');
      a.vy = -8;
      const start = a.y;
      run(round, 1.5);
      return start - a.y;
    };
    expect(slide(ICE)).toBeGreaterThan(slide(FLOOR) * 3);
  });

  test('piso em movimento carrega quem está parado em cima', () => {
    const round = plainRound(['a', 'b'], { ground: () => ({ grip: 1, speed: 1, vx: 3, vy: 0 }) });
    const a = player(round, 'a');
    run(round, 1);
    expect(a.x).toBeGreaterThan(7);
  });
});

describe('investida', () => {
  test('dá um arranque bem maior que o passo normal', () => {
    const round = plainRound(['a', 'b'], { spawns: [{ x: 5, y: 5 }, { x: 5, y: 15 }] });
    const a = player(round, 'a');
    const b = player(round, 'b');
    hold(a, 1, 0);
    hold(b, 1, 0);
    press(a);
    run(round, 0.3);
    expect(a.x - 5).toBeGreaterThan((b.x - 5) * 1.7);
  });

  test('segurar o botão não repete; apertar de novo só vale depois da recarga', () => {
    const round = plainRound(['a', 'b'], { spawns: [{ x: 5, y: 5 }, { x: 5, y: 15 }] });
    const a = player(round, 'a');
    press(a);
    run(round, 0.05);
    press(a);
    run(round, 0.4);
    const dashes = round.world.drainEvents().filter((e) => e.k === 'dash');
    expect(dashes).toHaveLength(1);

    run(round, 1);
    press(a);
    run(round, 0.05);
    expect(kinds(round.world.drainEvents())).toContain('dash');
  });

  test('atravessa um buraco que derrubaria quem só anda', () => {
    // buraco de 2.2 unidades entre x = 10 e x = 12.2
    const ground = (x: number) => (x > 10 && x < 12.2 ? null : FLOOR);
    const cross = (useDash: boolean) => {
      const round = plainRound(['a', 'b', 'c'], { ground, spawns: [{ x: 6, y: 5 }, { x: 2, y: 15 }, { x: 2, y: 18 }] });
      const a = player(round, 'a');
      hold(a, 1, 0);
      let dashed = false;
      run(round, 2, () => {
        if (useDash && !dashed && a.x > 9.4) {
          press(a);
          dashed = true;
        }
      });
      return a;
    };
    expect(cross(false).status).toBe('out');
    const jumper = cross(true);
    expect(jumper.status).toBe('active');
    expect(jumper.x).toBeGreaterThan(12.2);
  });
});

describe('empurrão', () => {
  const duel = () => {
    const round = plainRound(['a', 'b'], { spawns: [{ x: 10, y: 10 }, { x: 12, y: 10 }] });
    const a = player(round, 'a');
    const b = player(round, 'b');
    hold(a, 1, 0);
    press(a);
    return { round, a, b };
  };

  test('investida arremessa a vítima longe, para o lado do golpe', () => {
    const { round, a, b } = duel();
    run(round, 0.6);
    expect(b.x - 12).toBeGreaterThan(5);
    expect(Math.abs(b.y - 10)).toBeLessThan(0.5);
    // quem bateu freia no impacto em vez de voar junto
    expect(a.x).toBeLessThan(b.x - 3);
  });

  test('avisa quem bateu em quem, para som, partículas e placar', () => {
    const { round } = duel();
    run(round, 0.4);
    const hit = round.world.drainEvents().find((e) => e.k === 'hit');
    expect(hit).toMatchObject({ k: 'hit', id: 'b', by: 'a' });
  });

  test('quem apanha perde o controle por um instante', () => {
    const { round, b } = duel();
    hold(b, -1, 0);
    run(round, 0.4);
    expect(b.stun).toBeGreaterThan(0);
    expect(b.vx).toBeGreaterThan(3);
  });

  test('dois que investem de frente voam para lados opostos', () => {
    const round = plainRound(['a', 'b'], { spawns: [{ x: 10, y: 10 }, { x: 13, y: 10 }] });
    const a = player(round, 'a');
    const b = player(round, 'b');
    hold(a, 1, 0);
    hold(b, -1, 0);
    press(a);
    press(b);
    run(round, 0.7);
    expect(a.x).toBeLessThan(9);
    expect(b.x).toBeGreaterThan(14);
  });

  test('o modificador global de knockback aumenta a distância', () => {
    const fling = (knock: number) => {
      const { round, b } = duel();
      round.world.mods.knock = knock;
      run(round, 1.2);
      return b.x;
    };
    expect(fling(1.6)).toBeGreaterThan(fling(1) + 2);
  });

  test('encostar sem investir só empurra de leve e nunca deixa um dentro do outro', () => {
    const round = plainRound(['a', 'b'], { spawns: [{ x: 10, y: 10 }, { x: 11.3, y: 10 }] });
    const a = player(round, 'a');
    const b = player(round, 'b');
    hold(a, 1, 0);
    run(round, 1);
    expect(b.x - a.x).toBeGreaterThanOrEqual(1.09);
    expect(b.stun).toBe(0);
    expect((round.game.state() as { touches: number }).touches).toBeGreaterThan(0);
  });
});

describe('queda', () => {
  test('sem chão embaixo, cai e é eliminado', () => {
    const round = plainRound(['a', 'b', 'c'], { ground: (x) => (x < 7 ? FLOOR : null), spawns: [{ x: 5, y: 5 }, { x: 5, y: 10 }, { x: 5, y: 15 }] });
    const a = player(round, 'a');
    hold(a, 1, 0);
    run(round, 2);
    expect(a.status).toBe('out');
    expect(player(round, 'b').status).toBe('active');
  });

  test('ficar com a pontinha do pé na borda ainda segura', () => {
    const round = plainRound(['a', 'b'], { ground: (x) => (x < 7 ? FLOOR : null) });
    const a = player(round, 'a');
    a.x = 7.15;
    run(round, 1);
    expect(a.status).toBe('active');
  });

  test('o tombo é creditado a quem empurrou há pouco', () => {
    const round = plainRound(['a', 'b', 'c'], {
      ground: (x) => (x < 13 ? FLOOR : null),
      spawns: [{ x: 10, y: 10 }, { x: 12, y: 10 }, { x: 2, y: 2 }],
    });
    const a = player(round, 'a');
    hold(a, 1, 0);
    press(a);
    run(round, 0.3);
    hold(a, 0, 0);
    run(round, 2);
    const out = round.world.drainEvents().find((e) => e.k === 'out');
    expect(out).toMatchObject({ id: 'b', by: 'a' });
  });

  test('cair sozinho não dá crédito a ninguém', () => {
    const round = plainRound(['a', 'b', 'c'], { ground: (x) => (x < 7 ? FLOOR : null) , spawns: [{ x: 5, y: 5 }, { x: 5, y: 10 }, { x: 5, y: 15 }]});
    hold(player(round, 'a'), 1, 0);
    run(round, 2);
    const out = round.world.drainEvents().find((e) => e.k === 'out');
    expect(out).toMatchObject({ id: 'a', by: null });
  });
});

describe('salvamento no ar', () => {
  /** Vítima arremessada para fora de uma plataforma que termina em x = 13. */
  const flung = (rescue: boolean) => {
    const round = plainRound(['a', 'b', 'c'], {
      ground: (x) => (x < 13 ? FLOOR : null),
      spawns: [{ x: 10, y: 10 }, { x: 12, y: 10 }, { x: 2, y: 2 }],
    });
    const a = player(round, 'a');
    const b = player(round, 'b');
    hold(a, 1, 0);
    press(a);
    let pressed = false;
    run(round, 2, (t) => {
      if (t > 0.2) hold(a, 0, 0);
      if (t > 0.1) hold(b, -1, 0);
      if (rescue && !pressed && t > 0.1 && b.stun === 0) {
        press(b);
        pressed = true;
      }
    });
    return b.status;
  };

  test('quem foi arremessado volta se investir no ar a tempo', () => {
    expect(flung(false)).toBe('out');
    expect(flung(true)).toBe('active');
  });

  test('atordoado não investe: há um instante em que o golpe vale', () => {
    const round = plainRound(['a', 'b'], { spawns: [{ x: 10, y: 10 }, { x: 12, y: 10 }] });
    const a = player(round, 'a');
    const b = player(round, 'b');
    hold(a, 1, 0);
    press(a);
    run(round, 0.15);
    expect(b.stun).toBeGreaterThan(0);
    round.world.drainEvents();
    press(b);
    run(round, 0.05);
    expect(kinds(round.world.drainEvents())).not.toContain('dash');
  });
});

describe('obstáculos e paredes', () => {
  const bumper = { id: 'p', ax: 14, ay: 10, bx: 14, by: 10, r: 1, vx: 0, vy: 0, spin: 0, px: 14, py: 10, kick: 9 };

  test('amortecedor devolve o jogador para trás com força', () => {
    const round = plainRound(['a', 'b'], { obstacles: [bumper], spawns: [{ x: 11, y: 10 }, { x: 2, y: 2 }] });
    const a = player(round, 'a');
    hold(a, 1, 0);
    run(round, 0.45);
    expect(a.vx).toBeLessThan(0);
    expect(kinds(round.world.drainEvents())).toContain('bounce');
  });

  test('barra giratória arremessa quem está parado no caminho', () => {
    const bar = { id: 'b', ax: 10, ay: 10, bx: 14, by: 10, r: 0.4, vx: 0, vy: 0, spin: 4, px: 10, py: 10, kick: 0 };
    const round = plainRound(['a', 'b'], { obstacles: [bar], spawns: [{ x: 13, y: 10.8 }, { x: 2, y: 2 }] });
    const a = player(round, 'a');
    run(round, 0.3);
    expect(a.vy).toBeGreaterThan(2);
  });

  test('com paredes, nem o knockback tira alguém da arena', () => {
    const round = plainRound(['a', 'b'], { walls: true, spawns: [{ x: 38, y: 10 }, { x: 2, y: 2 }] });
    const a = player(round, 'a');
    a.vx = 60;
    run(round, 1);
    expect(a.x).toBeLessThanOrEqual(40);
    expect(a.status).toBe('active');
  });
});

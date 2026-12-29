import { describe, expect, test } from 'vitest';
import { SnapshotBuffer } from '../../src/client/net/snapshot-buffer.ts';
import type { PlayerSnap, RoundSnapshot } from '../../src/core/minigame/round.ts';
import type { GameEvent } from '../../src/core/sim/types.ts';

const at = (id: string, x: number): PlayerSnap => ({
  id, x, y: 0, z: 0, vx: 0, vy: 0, face: 0, status: 'active', stunned: false, dashing: false, recharge: 0,
});
const snap = (time: number, ...players: PlayerSnap[]): RoundSnapshot => ({ time, left: 0, players, state: null });
const hit: GameEvent = { k: 'hit', id: 'a', by: null, x: 0, y: 0 };

const xOf = (frame: { snap: RoundSnapshot | null }, id = 'a') => frame.snap?.players.find((p) => p.id === id)?.x;

describe('SnapshotBuffer', () => {
  test('entre dois estados recebidos, mostra uma posição intermediária', () => {
    const buffer = new SnapshotBuffer(0.1);
    buffer.push(1.0, snap(1, at('a', 0)), []);
    buffer.push(1.1, snap(1.1, at('a', 10)), []);
    // mostra 0.1 s atrás do mais novo: exatamente o primeiro estado
    expect(xOf(buffer.advance(0))).toBeCloseTo(0, 1);
    buffer.push(1.2, snap(1.2, at('a', 20)), []);
    const x = xOf(buffer.advance(0.05)) as number;
    expect(x).toBeGreaterThan(3);
    expect(x).toBeLessThan(8);
  });

  test('sem nada recebido não há o que desenhar', () => {
    expect(new SnapshotBuffer(0.1).advance(0.016).snap).toBeNull();
  });

  test('anda sempre para a frente, mesmo com pacotes chegando aos trancos', () => {
    const buffer = new SnapshotBuffer(0.1);
    let last = -Infinity;
    let sent = 0;
    for (let frame = 0; frame < 240; frame++) {
      // Rede irregular: às vezes nada, às vezes três de uma vez.
      if (frame % 7 === 0) {
        for (let i = 0; i < 3 && sent <= frame / 60 + 0.05; i++) {
          buffer.push(sent, snap(sent, at('a', sent * 100)), []);
          sent += 1 / 30;
        }
      }
      const x = xOf(buffer.advance(1 / 60));
      if (x === undefined) continue;
      expect(x).toBeGreaterThanOrEqual(last - 1e-6);
      last = x;
    }
    expect(last).toBeGreaterThan(300);
  });

  test('depois de uma pausa longa (aba escondida) pula para o presente em vez de correr atrás', () => {
    const buffer = new SnapshotBuffer(0.1);
    buffer.push(0, snap(0, at('a', 0)), []);
    buffer.advance(0.016);
    buffer.push(30, snap(30, at('a', 3000)), []);
    buffer.push(30.1, snap(30.1, at('a', 3010)), []);
    expect(xOf(buffer.advance(0.016)) as number).toBeGreaterThan(2990);
  });

  test('acontecimentos saem uma vez só, junto com o estado a que pertencem', () => {
    const buffer = new SnapshotBuffer(0.1);
    buffer.push(1.0, snap(1, at('a', 0)), []);
    buffer.push(1.1, snap(1.1, at('a', 0)), [hit]);
    expect(buffer.advance(0).events).toEqual([]);
    buffer.push(1.2, snap(1.2, at('a', 0)), []);
    buffer.push(1.3, snap(1.3, at('a', 0)), []);
    const seen = [buffer.advance(0.05), buffer.advance(0.1), buffer.advance(0.1)].flatMap((f) => f.events);
    expect(seen).toEqual([hit]);
  });

  test('o próprio personagem aparece mais perto do presente que os outros', () => {
    const buffer = new SnapshotBuffer(0.1);
    for (let i = 0; i <= 10; i++) buffer.push(i / 30, snap(i / 30, at('a', i), at('b', i)), []);
    const frame = buffer.advance(0, ['a']);
    expect(xOf(frame, 'a') as number).toBeGreaterThan((xOf(frame, 'b') as number) + 1);
  });

  test('ao limpar (rodada nova), não mistura o mapa velho com o novo', () => {
    const buffer = new SnapshotBuffer(0.1);
    buffer.push(1, snap(60, at('a', 500)), [hit]);
    buffer.clear();
    expect(buffer.advance(0.016)).toEqual({ snap: null, events: [] });
    buffer.push(1.1, snap(0, at('a', 0)), []);
    expect(xOf(buffer.advance(0.016))).toBe(0);
  });
});

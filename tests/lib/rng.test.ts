import { describe, expect, test } from 'vitest';
import { Rng, hashSeed } from '../../src/core/lib/rng.ts';

describe('Rng', () => {
  test('a mesma semente produz a mesma sequência (rodadas reproduzíveis)', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    expect([a.next(), a.next(), a.next()]).toEqual([b.next(), b.next(), b.next()]);
  });

  test('sementes diferentes produzem sequências diferentes', () => {
    expect(new Rng(1).next()).not.toBe(new Rng(2).next());
  });

  test('int inclui as duas pontas do intervalo e nunca sai dele', () => {
    const rng = new Rng(7);
    const seen = new Set<number>();
    for (let i = 0; i < 500; i++) seen.add(rng.int(1, 3));
    expect([...seen].sort()).toEqual([1, 2, 3]);
  });

  test('shuffle devolve uma nova lista com os mesmos itens', () => {
    const original = [1, 2, 3, 4, 5, 6];
    const shuffled = new Rng(3).shuffle(original);
    expect(original).toEqual([1, 2, 3, 4, 5, 6]);
    expect([...shuffled].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(shuffled).not.toEqual(original);
  });

  test('pick em lista vazia é erro de programação, não undefined silencioso', () => {
    expect(() => new Rng(1).pick([])).toThrow();
  });

  test('hashSeed separa textos parecidos (usado na vitrine e nas missões do dia)', () => {
    expect(hashSeed('2026-12-29')).not.toBe(hashSeed('2026-12-30'));
    expect(hashSeed('loja')).toBe(hashSeed('loja'));
  });
});

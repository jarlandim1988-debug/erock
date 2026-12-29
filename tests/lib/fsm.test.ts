import { describe, expect, test } from 'vitest';
import { StateMachine } from '../../src/core/lib/fsm.ts';

const semaforo = () =>
  new StateMachine('verde', {
    verde: ['amarelo'],
    amarelo: ['vermelho'],
    vermelho: ['verde'],
  });

describe('StateMachine', () => {
  test('anda pelas transições declaradas', () => {
    const fsm = semaforo();
    fsm.go('amarelo');
    fsm.go('vermelho');
    expect(fsm.current).toBe('vermelho');
  });

  test('recusa transição não declarada e continua onde estava', () => {
    const fsm = semaforo();
    expect(() => fsm.go('vermelho')).toThrow(/verde.*vermelho/);
    expect(fsm.current).toBe('verde');
  });

  test('avisa os ouvintes com origem e destino, na ordem', () => {
    const fsm = semaforo();
    const log: string[] = [];
    fsm.onChange((to, from) => log.push(`${from}>${to}`));
    fsm.go('amarelo');
    fsm.go('vermelho');
    expect(log).toEqual(['verde>amarelo', 'amarelo>vermelho']);
  });

  test('cancelar a inscrição para de receber avisos', () => {
    const fsm = semaforo();
    const log: string[] = [];
    const off = fsm.onChange((to) => log.push(to));
    off();
    fsm.go('amarelo');
    expect(log).toEqual([]);
  });

  test('can responde sem mudar de estado', () => {
    const fsm = semaforo();
    expect(fsm.can('amarelo')).toBe(true);
    expect(fsm.can('vermelho')).toBe(false);
    expect(fsm.current).toBe('verde');
  });
});

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ServerWatch, type ServerState } from '../../src/client/net/server-watch.ts';

/** Um servidor de mentira que só passa a responder depois de `wakesIn` segundos. */
const sleeper = (wakesIn: number, answer = 0.1) => {
  const bornAt = Date.now();
  let calls = 0;
  const probe = (timeout: number) => {
    calls++;
    const left = Math.max(0, wakesIn * 1000 - (Date.now() - bornAt)) + answer * 1000;
    return new Promise<boolean>((resolve) => setTimeout(() => resolve(left <= timeout), Math.min(left, timeout)));
  };
  return { probe, calls: () => calls };
};

const follow = (watch: ServerWatch): ServerState[] => {
  const states: ServerState[] = [watch.state];
  watch.events.on('change', (s) => states.push(s));
  return states;
};

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('procurar o servidor', () => {
  test('acordado: responde e pronto', async () => {
    const watch = new ServerWatch(sleeper(0).probe, { patient: true });
    const states = follow(watch);
    watch.check();
    await vi.advanceTimersByTimeAsync(500);
    expect(states).toEqual(['checking', 'online']);
  });

  test('hospedagem grátis dormindo: avisa que está acordando e espera até ele responder', async () => {
    const watch = new ServerWatch(sleeper(48).probe, { patient: true });
    const states = follow(watch);
    watch.check();
    const ready = watch.ready();
    await vi.advanceTimersByTimeAsync(4000);
    expect(states).toEqual(['checking', 'waking']);
    await vi.advanceTimersByTimeAsync(50_000);
    expect(states).toEqual(['checking', 'waking', 'online']);
    expect(await ready).toBe(true);
  });

  test('nunca responde: depois de um bom tempo, desiste', async () => {
    const watch = new ServerWatch(sleeper(9999).probe, { patient: true });
    const states = follow(watch);
    watch.check();
    const ready = watch.ready();
    await vi.advanceTimersByTimeAsync(130_000);
    expect(states).toEqual(['checking', 'waking', 'offline']);
    expect(await ready).toBe(false);
  });

  test('site só de arquivos, sem servidor configurado: não faz ninguém esperar', async () => {
    const watch = new ServerWatch(sleeper(9999).probe, { patient: false });
    const states = follow(watch);
    watch.check();
    await vi.advanceTimersByTimeAsync(3000);
    expect(states).toEqual(['checking', 'offline']);
  });

  test('chamar de novo enquanto procura não abre buscas em paralelo', async () => {
    const server = sleeper(0);
    const watch = new ServerWatch(server.probe, { patient: true });
    watch.check();
    watch.check();
    await vi.advanceTimersByTimeAsync(300);
    expect(server.calls()).toBe(1);
  });

  test('uma resposta recente vale: entrar na sala logo depois não espera outra busca', async () => {
    const server = sleeper(0);
    const watch = new ServerWatch(server.probe, { patient: true });
    watch.check();
    await vi.advanceTimersByTimeAsync(300);
    expect(await watch.ready()).toBe(true);
    expect(server.calls()).toBe(1);
    // Mas não para sempre: ele pode ter voltado a dormir.
    await vi.advanceTimersByTimeAsync(60_000);
    watch.check();
    await vi.advanceTimersByTimeAsync(300);
    expect(server.calls()).toBe(2);
  });

  test('depois de desistir, dá para tentar de novo', async () => {
    let up = false;
    const watch = new ServerWatch(async () => up, { patient: false });
    const states = follow(watch);
    watch.check();
    await vi.advanceTimersByTimeAsync(3000);
    up = true;
    watch.check();
    await vi.advanceTimersByTimeAsync(100);
    expect(states).toEqual(['checking', 'offline', 'checking', 'online']);
  });
});
